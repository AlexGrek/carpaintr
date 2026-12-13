//! Authenticated photo management endpoints (JWT + license): list, upload, delete.

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{multipart::MultipartError, Multipart, Path as AxPath, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use chrono::Utc;

use crate::errors::AppError;
use crate::exlogging::{log_event, LogLevel};
use crate::middleware::AuthenticatedUser;
use crate::state::AppState;
use crate::utils::{safe_join, safe_write_overwrite, user_personal_directory_from_email};

use super::model::{
    PhotoEntry, PhotoLink, PhotoListResponse, PhotoManifest, PhotoView, MAX_PHOTOS_PER_CALCULATION,
    MAX_PHOTO_BYTES,
};
use super::storage::{
    insert_link, load_manifest, new_storage_name, photo_rel, photo_set_rel, remove_file_quiet,
    remove_link, save_manifest, saved_calculation_exists, MANIFEST_FILE,
};
use super::validation::{
    display_name, ensure_valid_calculation_id, is_valid_token, new_token, sniff_image,
};

fn multipart_error(err: MultipartError) -> AppError {
    if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
        AppError::PayloadTooLarge(format!(
            "Photo exceeds the {} MiB limit",
            MAX_PHOTO_BYTES / (1024 * 1024)
        ))
    } else {
        AppError::BadRequest("Malformed multipart upload".to_string())
    }
}

pub async fn list_photos(
    AuthenticatedUser(user_email): AuthenticatedUser,
    State(app_state): State<Arc<AppState>>,
    AxPath(calculation_id): AxPath<String>,
) -> Result<impl IntoResponse, AppError> {
    ensure_valid_calculation_id(&calculation_id)?;
    let user_path = user_personal_directory_from_email(&app_state.data_dir_path, &user_email)?;
    let manifest = load_manifest(&user_path, &calculation_id).await?;
    let response = match manifest {
        Some(manifest) => PhotoListResponse {
            photos: manifest.photos.iter().map(PhotoView::from).collect(),
            max: MAX_PHOTOS_PER_CALCULATION,
            saved: manifest.saved,
        },
        None => PhotoListResponse {
            photos: Vec::new(),
            max: MAX_PHOTOS_PER_CALCULATION,
            saved: false,
        },
    };
    Ok(Json(response))
}

pub async fn upload_photo(
    AuthenticatedUser(user_email): AuthenticatedUser,
    State(app_state): State<Arc<AppState>>,
    AxPath(calculation_id): AxPath<String>,
    mut multipart: Multipart,
) -> Result<impl IntoResponse, AppError> {
    ensure_valid_calculation_id(&calculation_id)?;

    let mut file: Option<(String, Bytes)> = None;
    let mut store_file_name: Option<String> = None;
    while let Some(field) = multipart.next_field().await.map_err(multipart_error)? {
        match field.name() {
            Some("file") => {
                let name = field.file_name().unwrap_or("photo").to_string();
                let data = field.bytes().await.map_err(multipart_error)?;
                file = Some((name, data));
            }
            Some("storeFileName") => {
                store_file_name = Some(field.text().await.map_err(multipart_error)?);
            }
            _ => {}
        }
    }
    let (raw_name, data) = file.ok_or_else(|| AppError::BadRequest("No file uploaded".into()))?;
    if data.is_empty() {
        return Err(AppError::BadRequest("Empty file".into()));
    }
    if data.len() > MAX_PHOTO_BYTES {
        return Err(AppError::PayloadTooLarge(format!(
            "Photo exceeds the {} MiB limit",
            MAX_PHOTO_BYTES / (1024 * 1024)
        )));
    }
    let kind = sniff_image(&data).ok_or_else(|| {
        AppError::UnsupportedMediaType("Only JPEG, PNG and WebP images are accepted".into())
    })?;

    // Serialize with other writes for this user (calculation saves, other uploads) so the
    // 15-photo cap and the manifest read-modify-write are race free.
    let account_lock = app_state.mcp.account_lock(&user_email).await;
    let _lock = account_lock.lock().await;
    let user_path = user_personal_directory_from_email(&app_state.data_dir_path, &user_email)?;
    let mut manifest = load_manifest(&user_path, &calculation_id)
        .await?
        .unwrap_or_else(|| PhotoManifest::new(&calculation_id));
    if manifest.photos.len() >= MAX_PHOTOS_PER_CALCULATION {
        return Err(AppError::Conflict(format!(
            "A calculation can have at most {MAX_PHOTOS_PER_CALCULATION} photos"
        )));
    }

    let token = new_token();
    let file = new_storage_name(kind);
    let rel = photo_rel(&calculation_id, &file);
    safe_write_overwrite(user_path.clone(), rel.clone(), &data, &app_state.cache).await?;

    let link = PhotoLink {
        owner: user_email.clone(),
        calculation_id: calculation_id.clone(),
        file: rel.to_string_lossy().replace('\\', "/"),
        content_type: kind.content_type().to_string(),
    };
    if let Err(e) = insert_link(&app_state, &token, &link) {
        remove_file_quiet(&user_path, &rel, &app_state.cache).await;
        return Err(e);
    }

    let entry = PhotoEntry {
        id: token.clone(),
        file,
        file_name: display_name(&raw_name),
        content_type: kind.content_type().to_string(),
        size: data.len(),
        created_at: Utc::now(),
        part_name: None,
    };
    manifest.photos.push(entry.clone());
    manifest.updated_at = Utc::now();
    if let Some(name) = store_file_name.as_deref() {
        if saved_calculation_exists(&user_path, name) {
            manifest.calc_file = Some(name.to_string());
            manifest.saved = true;
        }
    }
    if let Err(e) = save_manifest(&user_path, &manifest, &app_state.cache).await {
        remove_link(&app_state, &token);
        remove_file_quiet(&user_path, &rel, &app_state.cache).await;
        return Err(e);
    }

    log_event(
        LogLevel::Info,
        format!(
            "Photo uploaded to calculation {calculation_id} ({} bytes, {})",
            entry.size, entry.content_type
        ),
        Some(&user_email),
    );
    Ok((StatusCode::CREATED, Json(PhotoView::from(&entry))))
}

pub async fn delete_photo(
    AuthenticatedUser(user_email): AuthenticatedUser,
    State(app_state): State<Arc<AppState>>,
    AxPath((calculation_id, photo_id)): AxPath<(String, String)>,
) -> Result<impl IntoResponse, AppError> {
    ensure_valid_calculation_id(&calculation_id)?;
    if !is_valid_token(&photo_id) {
        return Err(AppError::NotFound);
    }

    let account_lock = app_state.mcp.account_lock(&user_email).await;
    let _lock = account_lock.lock().await;
    let user_path = user_personal_directory_from_email(&app_state.data_dir_path, &user_email)?;
    let mut manifest = load_manifest(&user_path, &calculation_id)
        .await?
        .ok_or(AppError::NotFound)?;
    let index = manifest
        .photos
        .iter()
        .position(|p| p.id == photo_id)
        .ok_or(AppError::NotFound)?;
    let entry = manifest.photos.remove(index);

    // Revoke the permalink first, then remove the bytes.
    remove_link(&app_state, &entry.id);
    remove_file_quiet(
        &user_path,
        &photo_rel(&calculation_id, &entry.file),
        &app_state.cache,
    )
    .await;

    if manifest.photos.is_empty() {
        // Nothing left: drop the whole set directory (manifest included).
        if let Ok(dir) = safe_join(&user_path, &photo_set_rel(&calculation_id)) {
            app_state.cache.invalidate(&dir.join(MANIFEST_FILE)).await;
            let _ = tokio::fs::remove_dir_all(dir).await;
        }
    } else {
        manifest.updated_at = Utc::now();
        save_manifest(&user_path, &manifest, &app_state.cache).await?;
    }

    log_event(
        LogLevel::Info,
        format!("Photo deleted from calculation {calculation_id}"),
        Some(&user_email),
    );
    Ok(StatusCode::NO_CONTENT)
}
