//! Calculation photo attachments.
//!
//! Each calculation (identified by its client-side `calculationId`) can carry up to
//! [`MAX_PHOTOS_PER_CALCULATION`] photos. Files live in a dedicated per-user space:
//!
//! ```text
//! users/{enc_email}/photos/{calculationId}/manifest.json
//! users/{enc_email}/photos/{calculationId}/{uuid}.{jpg|png|webp}
//! ```
//!
//! The on-disk `{uuid}` is NOT the permalink token: `utils::filesystem` logs every path it
//! touches, and a token in a log line would hand the photo to anyone who can read the logs.
//!
//! Managing photos (list / upload / delete) requires JWT + license. Viewing a photo does
//! **not**: every photo has a permalink `/api/v1/public/photos/{id}` where `id` is a 256-bit
//! random token. The URL is the secret (capability URL); deleting the photo revokes it.
//!
//! `partName` is reserved for assigning a photo to a specific car part. It is always `null`
//! for now; see `docs/photo-attachments.md` for the planned implementation.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{multipart::MultipartError, Multipart, Path as AxPath, State};
use axum::http::{header, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use chrono::{DateTime, Duration, Utc};
use percent_encoding::percent_decode_str;
use rand::Rng;
use serde::{Deserialize, Serialize};

use crate::api::v1::calc::persistence_endpoints::CALCULATIONS;
use crate::errors::AppError;
use crate::exlogging::{log_event, LogLevel};
use crate::middleware::AuthenticatedUser;
use crate::state::AppState;
use crate::utils::filesystem::sanitize_email_for_path;
use crate::utils::{
    get_file_bytes_no_cache, safe_join, safe_write_overwrite, user_personal_directory_from_email,
    DataStorageCache, USERS,
};

pub const MAX_PHOTOS_PER_CALCULATION: usize = 15;
pub const MAX_PHOTO_BYTES: usize = 10 * 1024 * 1024;
/// Multipart framing overhead allowed on top of the photo itself.
pub const MAX_UPLOAD_BODY_BYTES: usize = MAX_PHOTO_BYTES + 64 * 1024;
/// A photo set whose calculation was never saved is deleted after this many days.
const UNSAVED_TTL_DAYS: i64 = 7;

const PHOTOS_DIR: &str = "photos";
const MANIFEST_FILE: &str = "manifest.json";
const TOKEN_LEN: usize = 64;
const DISPLAY_NAME_MAX_CHARS: usize = 100;
const PUBLIC_URL_PREFIX: &str = "/api/v1/public/photos";

// ---------------------------------------------------------------------------
// Data model
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoEntry {
    /// 256-bit random token (64 hex chars). Doubles as the permalink secret, so it must never
    /// appear in a file name or a log line (the filesystem helpers log every path they touch).
    pub id: String,
    /// On-disk file name inside the photo set directory (`<uuid>.<ext>`). Deliberately unrelated
    /// to `id`: it is safe to log, unlike the token.
    pub file: String,
    /// Sanitized original name, display only. Never used for disk names or headers.
    pub file_name: String,
    pub content_type: String,
    pub size: usize,
    pub created_at: DateTime<Utc>,
    /// Reserved: name of the car part this photo is assigned to. Always `None` for now.
    #[serde(default)]
    pub part_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoManifest {
    pub calculation_id: String,
    /// Stored calculation file (`stored_calculations/<calc_file>`) once the calculation is saved.
    #[serde(default)]
    pub calc_file: Option<String>,
    /// False until the owning calculation has been saved at least once.
    #[serde(default)]
    pub saved: bool,
    pub updated_at: DateTime<Utc>,
    pub photos: Vec<PhotoEntry>,
}

impl PhotoManifest {
    fn new(calculation_id: &str) -> Self {
        Self {
            calculation_id: calculation_id.to_string(),
            calc_file: None,
            saved: false,
            updated_at: Utc::now(),
            photos: Vec::new(),
        }
    }
}

/// Sled value for a permalink token: where the file lives.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PhotoLink {
    owner: String,
    calculation_id: String,
    /// Path relative to the owner's user directory.
    file: String,
    content_type: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoView {
    id: String,
    file_name: String,
    content_type: String,
    size: usize,
    created_at: DateTime<Utc>,
    part_name: Option<String>,
    url: String,
}

impl From<&PhotoEntry> for PhotoView {
    fn from(entry: &PhotoEntry) -> Self {
        Self {
            id: entry.id.clone(),
            file_name: entry.file_name.clone(),
            content_type: entry.content_type.clone(),
            size: entry.size,
            created_at: entry.created_at,
            part_name: entry.part_name.clone(),
            url: format!("{PUBLIC_URL_PREFIX}/{}", entry.id),
        }
    }
}

#[derive(Debug, Serialize)]
struct PhotoListResponse {
    photos: Vec<PhotoView>,
    max: usize,
    saved: bool,
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageKind {
    Jpeg,
    Png,
    Webp,
}

impl ImageKind {
    pub fn content_type(self) -> &'static str {
        match self {
            ImageKind::Jpeg => "image/jpeg",
            ImageKind::Png => "image/png",
            ImageKind::Webp => "image/webp",
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            ImageKind::Jpeg => "jpg",
            ImageKind::Png => "png",
            ImageKind::Webp => "webp",
        }
    }

    fn from_content_type(content_type: &str) -> Option<Self> {
        match content_type {
            "image/jpeg" => Some(ImageKind::Jpeg),
            "image/png" => Some(ImageKind::Png),
            "image/webp" => Some(ImageKind::Webp),
            _ => None,
        }
    }
}

/// Identify the image format from magic bytes. Only formats browsers render safely are accepted;
/// SVG/HTML and everything else is rejected.
pub fn sniff_image(bytes: &[u8]) -> Option<ImageKind> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(ImageKind::Jpeg)
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some(ImageKind::Png)
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(ImageKind::Webp)
    } else {
        None
    }
}

/// `calculationId` becomes a directory name, so it is restricted to a safe charset.
pub fn is_valid_calculation_id(id: &str) -> bool {
    (8..=128).contains(&id.len())
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub fn is_valid_token(token: &str) -> bool {
    token.len() == TOKEN_LEN && token.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// 256 random bits from the OS-seeded CSPRNG (`rand::rng()`), hex encoded.
/// Deliberately not `utils::random::generate_random_id` (short, not meant to be a secret).
fn new_token() -> String {
    let bytes: [u8; 32] = rand::rng().random();
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Strip path parts and control characters from a client-supplied name (display only).
pub fn display_name(raw: &str) -> String {
    let no_control: String = raw.chars().filter(|c| !c.is_control()).collect();
    let base = no_control.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let name: String = base.chars().take(DISPLAY_NAME_MAX_CHARS).collect();
    if name.is_empty() {
        "photo".to_string()
    } else {
        name
    }
}

/// Request URI (path and optional query) safe to write to logs: photo tokens are masked.
///
/// A photo's token is its credential, and the request logger prints every URI at DEBUG (what
/// `RUST_LOG=debug` turns on). Masks the token in `/public/photos/{token}` and the photo id in
/// `/calc-photos/{calculationId}/{photoId}`; everything else is returned unchanged.
pub fn redact_photo_tokens(uri: &str) -> String {
    let (path, query) = match uri.split_once('?') {
        Some((path, query)) => (path, Some(query)),
        None => (uri, None),
    };
    let mut segments: Vec<&str> = path.split('/').collect();
    for i in 0..segments.len() {
        let secret_at = match segments[i] {
            "photos" if i > 0 && segments[i - 1] == "public" => Some(i + 1),
            "calc-photos" => Some(i + 2),
            _ => None,
        };
        if let Some(j) = secret_at {
            if j < segments.len() && !segments[j].is_empty() {
                segments[j] = "<redacted>";
            }
        }
    }
    let path = segments.join("/");
    match query {
        Some(query) => format!("{path}?{query}"),
        None => path,
    }
}

pub fn is_expired(manifest: &PhotoManifest, now: DateTime<Utc>) -> bool {
    !manifest.saved && now - manifest.updated_at > Duration::days(UNSAVED_TTL_DAYS)
}

fn photo_set_rel(calculation_id: &str) -> PathBuf {
    PathBuf::from(PHOTOS_DIR).join(calculation_id)
}

fn manifest_rel(calculation_id: &str) -> PathBuf {
    photo_set_rel(calculation_id).join(MANIFEST_FILE)
}

fn photo_rel(calculation_id: &str, file: &str) -> PathBuf {
    photo_set_rel(calculation_id).join(file)
}

/// Random on-disk name, independent of the permalink token (see [`PhotoEntry::file`]).
fn new_storage_name(kind: ImageKind) -> String {
    format!("{}.{}", uuid::Uuid::new_v4().simple(), kind.extension())
}

fn ensure_valid_calculation_id(id: &str) -> Result<(), AppError> {
    if is_valid_calculation_id(id) {
        Ok(())
    } else {
        Err(AppError::BadRequest("Invalid calculation id".to_string()))
    }
}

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

// ---------------------------------------------------------------------------
// Storage (callers hold the per-user account lock unless noted)
// ---------------------------------------------------------------------------

async fn load_manifest(
    user_path: &PathBuf,
    calculation_id: &str,
) -> Result<Option<PhotoManifest>, AppError> {
    let full = safe_join(user_path, &manifest_rel(calculation_id))?;
    if !tokio::fs::try_exists(&full).await? {
        return Ok(None);
    }
    let bytes = get_file_bytes_no_cache(&full, user_path).await?;
    Ok(Some(serde_json::from_slice(&bytes)?))
}

async fn save_manifest(
    user_path: &PathBuf,
    manifest: &PhotoManifest,
    cache: &DataStorageCache,
) -> Result<(), AppError> {
    let json = serde_json::to_vec_pretty(manifest)?;
    safe_write_overwrite(
        user_path.clone(),
        manifest_rel(&manifest.calculation_id),
        json,
        cache,
    )
    .await?;
    Ok(())
}

async fn remove_file_quiet(user_path: &PathBuf, rel: &PathBuf, cache: &DataStorageCache) {
    if let Ok(full) = safe_join(user_path, rel) {
        cache.invalidate(&full).await;
        let _ = tokio::fs::remove_file(&full).await;
    }
}

fn insert_link(state: &AppState, token: &str, link: &PhotoLink) -> Result<(), AppError> {
    state
        .db
        .photo_links_tree
        .insert(token.as_bytes(), serde_json::to_vec(link)?)?;
    state.db.photo_links_tree.flush()?;
    Ok(())
}

fn remove_link(state: &AppState, token: &str) {
    if let Err(e) = state.db.photo_links_tree.remove(token.as_bytes()) {
        log_event(
            LogLevel::Error,
            format!("Failed to remove photo link: {e}"),
            None::<&str>,
        );
    }
}

/// True if `stored_calculations/<name>` exists for this user.
fn saved_calculation_exists(user_path: &PathBuf, name: &str) -> bool {
    safe_join(user_path, &PathBuf::from(CALCULATIONS).join(name))
        .map(|p| p.is_file())
        .unwrap_or(false)
}

/// Called from `save_calculation` while it already holds the user's account lock: link the
/// photo set to the saved file so cleanup never treats it as abandoned. Best-effort.
pub async fn mark_saved_locked(
    state: &AppState,
    user_email: &str,
    user_path: &PathBuf,
    calculation_id: &str,
    calc_file: &str,
) {
    if !is_valid_calculation_id(calculation_id) {
        return;
    }
    let result: Result<(), AppError> = async {
        if let Some(mut manifest) = load_manifest(user_path, calculation_id).await? {
            if !manifest.saved || manifest.calc_file.as_deref() != Some(calc_file) {
                manifest.saved = true;
                manifest.calc_file = Some(calc_file.to_string());
                manifest.updated_at = Utc::now();
                save_manifest(user_path, &manifest, &state.cache).await?;
            }
        }
        Ok(())
    }
    .await;
    if let Err(e) = result {
        log_event(
            LogLevel::Warn,
            format!("Could not mark photos saved for {calculation_id}: {e}"),
            Some(user_email),
        );
    }
}

// ---------------------------------------------------------------------------
// Authenticated handlers (JWT + license)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Public permalink (no JWT, no license)
// ---------------------------------------------------------------------------

/// Resolve a permalink token to `(bytes, content type)`. Any failure is `None`; the handler turns
/// them all into the same 404 so callers can't tell "never existed" from "revoked".
async fn resolve_public_photo(state: &AppState, token: &str) -> Option<(Vec<u8>, &'static str)> {
    if !is_valid_token(token) {
        return None;
    }
    let raw = state.db.photo_links_tree.get(token.as_bytes()).ok()??;
    let link: PhotoLink = serde_json::from_slice(&raw).ok()?;
    let content_type = ImageKind::from_content_type(&link.content_type)?.content_type();

    // Compute the path directly: `user_personal_directory_from_email` would create the
    // directory as a side effect, and a soft-deleted user must stay gone.
    let user_dir = state
        .data_dir_path
        .join(USERS)
        .join(sanitize_email_for_path(&link.owner));
    let full = safe_join(&user_dir, &PathBuf::from(&link.file)).ok()?;
    match get_file_bytes_no_cache(&full, &user_dir).await {
        Ok(bytes) => Some((bytes, content_type)),
        Err(crate::utils::SafeFsError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => {
            // Owner deleted or file gone: the link is dead, drop it.
            remove_link(state, token);
            None
        }
        Err(_) => None,
    }
}

pub async fn get_public_photo(
    State(app_state): State<Arc<AppState>>,
    AxPath(token): AxPath<String>,
) -> Response {
    match resolve_public_photo(&app_state, &token).await {
        Some((bytes, content_type)) => (
            [
                (header::CONTENT_TYPE, HeaderValue::from_static(content_type)),
                (header::CONTENT_DISPOSITION, HeaderValue::from_static("inline")),
                (
                    header::X_CONTENT_TYPE_OPTIONS,
                    HeaderValue::from_static("nosniff"),
                ),
                // The URL is a secret: don't leak it through Referer, don't get indexed.
                (header::REFERRER_POLICY, HeaderValue::from_static("no-referrer")),
                (
                    HeaderName::from_static("x-robots-tag"),
                    HeaderValue::from_static("noindex, nofollow"),
                ),
                (
                    header::CACHE_CONTROL,
                    HeaderValue::from_static("public, max-age=3600"),
                ),
            ],
            bytes,
        )
            .into_response(),
        // Plain 404 on purpose: no AppError, so scanners don't spam the application log.
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

// ---------------------------------------------------------------------------
// Cleanup of photo sets whose calculation was never saved
// ---------------------------------------------------------------------------

async fn child_dirs(path: &Path) -> Vec<(String, PathBuf)> {
    let mut out = Vec::new();
    let Ok(mut entries) = tokio::fs::read_dir(path).await else {
        return out;
    };
    while let Ok(Some(entry)) = entries.next_entry().await {
        if entry.file_type().await.map(|t| t.is_dir()).unwrap_or(false) {
            if let Some(name) = entry.file_name().to_str() {
                out.push((name.to_string(), entry.path()));
            }
        }
    }
    out
}

/// Delete photo sets that were never linked to a saved calculation and are older than the TTL.
/// Runs from the periodic cleanup task.
pub async fn cleanup_unsaved(state: &Arc<AppState>) {
    let users_dir = state.data_dir_path.join(USERS);
    let mut removed_sets = 0usize;
    for (encoded_email, user_dir) in child_dirs(&users_dir).await {
        let photos_dir = user_dir.join(PHOTOS_DIR);
        for (calculation_id, _) in child_dirs(&photos_dir).await {
            if !is_valid_calculation_id(&calculation_id) {
                continue;
            }
            let Ok(email) = percent_decode_str(&encoded_email).decode_utf8() else {
                continue;
            };
            let email = email.to_string();
            let user_path = user_dir.clone();

            // Cheap unlocked pre-check, then re-check under the user's lock before deleting.
            match load_manifest(&user_path, &calculation_id).await {
                Ok(Some(m)) if is_expired(&m, Utc::now()) => {}
                _ => continue,
            }
            let account_lock = state.mcp.account_lock(&email).await;
            let _lock = account_lock.lock().await;
            let Ok(Some(manifest)) = load_manifest(&user_path, &calculation_id).await else {
                continue;
            };
            if !is_expired(&manifest, Utc::now()) {
                continue;
            }
            for photo in &manifest.photos {
                remove_link(state, &photo.id);
            }
            if let Ok(dir) = safe_join(&user_path, &photo_set_rel(&calculation_id)) {
                state.cache.invalidate(&dir.join(MANIFEST_FILE)).await;
                if tokio::fs::remove_dir_all(&dir).await.is_ok() {
                    removed_sets += 1;
                }
            }
        }
    }
    if removed_sets > 0 {
        log_event(
            LogLevel::Info,
            format!("Removed {removed_sets} abandoned photo set(s)"),
            None::<&str>,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniffs_supported_formats_only() {
        assert_eq!(sniff_image(&[0xFF, 0xD8, 0xFF, 0xE0, 0, 0]), Some(ImageKind::Jpeg));
        assert_eq!(
            sniff_image(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0]),
            Some(ImageKind::Png)
        );
        assert_eq!(sniff_image(b"RIFF\x10\0\0\0WEBPVP8 "), Some(ImageKind::Webp));
        assert_eq!(sniff_image(b"RIFF\x10\0\0\0WAVEfmt "), None);
        assert_eq!(sniff_image(b"<svg xmlns='http://www.w3.org/2000/svg'/>"), None);
        assert_eq!(sniff_image(b"<html><script>alert(1)</script>"), None);
        assert_eq!(sniff_image(b"GIF89a"), None);
        assert_eq!(sniff_image(&[]), None);
    }

    #[test]
    fn calculation_id_is_restricted_to_a_safe_charset() {
        assert!(is_valid_calculation_id("0b9b6f2e-3c1d-4f6a-9d1e-0a1b2c3d4e5f"));
        assert!(is_valid_calculation_id("legacy-Audi_A4_2020"));
        assert!(!is_valid_calculation_id("short"));
        assert!(!is_valid_calculation_id("../../etc/passwd"));
        assert!(!is_valid_calculation_id("abcdefgh/ijkl"));
        assert!(!is_valid_calculation_id("abcdefgh\\ijkl"));
        assert!(!is_valid_calculation_id("abcdefgh.json"));
        assert!(!is_valid_calculation_id(&"a".repeat(129)));
        assert!(is_valid_calculation_id(&"a".repeat(128)));
    }

    #[test]
    fn tokens_are_64_lowercase_hex_and_unique() {
        let a = new_token();
        let b = new_token();
        assert!(is_valid_token(&a));
        assert!(is_valid_token(&b));
        assert_ne!(a, b);
        assert!(!is_valid_token(&a.to_uppercase()));
        assert!(!is_valid_token(&a[..63]));
        assert!(!is_valid_token(&format!("{a}0")));
        assert!(!is_valid_token(&"../".repeat(21).chars().take(64).collect::<String>()));
    }

    #[test]
    fn display_name_drops_paths_and_control_chars() {
        assert_eq!(display_name("IMG_1.jpg"), "IMG_1.jpg");
        assert_eq!(display_name("C:\\Users\\me\\IMG_2.jpg"), "IMG_2.jpg");
        assert_eq!(display_name("../../etc/passwd"), "passwd");
        assert_eq!(display_name("a\r\nb\0.jpg"), "ab.jpg");
        assert_eq!(display_name(""), "photo");
        assert_eq!(display_name("///"), "photo");
        assert_eq!(display_name(&"x".repeat(500)).chars().count(), 100);
    }

    #[test]
    fn photo_tokens_are_masked_in_logged_uris() {
        let token = "ab".repeat(32);
        assert_eq!(
            redact_photo_tokens(&format!("/api/v1/public/photos/{token}")),
            "/api/v1/public/photos/<redacted>"
        );
        assert_eq!(
            redact_photo_tokens(&format!("/api/v1/user/calc-photos/0b9b6f2e-3c1d/{token}")),
            "/api/v1/user/calc-photos/0b9b6f2e-3c1d/<redacted>"
        );
        // Query strings survive, and the token is masked even with one attached.
        assert_eq!(
            redact_photo_tokens(&format!("/api/v1/public/photos/{token}?download=1")),
            "/api/v1/public/photos/<redacted>?download=1"
        );
        // Nothing to mask: unchanged, including the calculation id and list/upload routes.
        for untouched in [
            "/api/v1/health",
            "/api/v1/user/calculationstore?filename=a.json",
            "/api/v1/user/calc-photos/0b9b6f2e-3c1d",
            "/api/v1/user/calc-photos/",
            "/api/v1/public/photos/",
            "/api/v1/public/photos",
            "/",
            "",
        ] {
            assert_eq!(redact_photo_tokens(untouched), untouched);
        }
    }

    #[test]
    fn only_old_unsaved_sets_expire() {
        let now = Utc::now();
        let mut m = PhotoManifest::new("0b9b6f2e-3c1d-4f6a-9d1e-0a1b2c3d4e5f");
        m.updated_at = now - Duration::days(UNSAVED_TTL_DAYS + 1);
        assert!(is_expired(&m, now));
        m.updated_at = now - Duration::days(UNSAVED_TTL_DAYS - 1);
        assert!(!is_expired(&m, now));
        m.updated_at = now - Duration::days(365);
        m.saved = true;
        assert!(!is_expired(&m, now));
    }

    #[test]
    fn view_exposes_permalink_and_reserved_part_name() {
        let entry = PhotoEntry {
            id: "a".repeat(64),
            file: "b".repeat(32) + ".jpg",
            file_name: "x.jpg".into(),
            content_type: "image/jpeg".into(),
            size: 3,
            created_at: Utc::now(),
            part_name: None,
        };
        let json = serde_json::to_value(PhotoView::from(&entry)).unwrap();
        assert_eq!(json["url"], format!("/api/v1/public/photos/{}", "a".repeat(64)));
        assert!(json["partName"].is_null());
        assert_eq!(json["fileName"], "x.jpg");
        // The on-disk name is internal and never sent to clients.
        assert!(json.get("file").is_none());
    }

    #[test]
    fn storage_names_are_independent_of_the_permalink_token() {
        // Regression: the filesystem helpers log every path at DEBUG, so a file named after the
        // token leaked the secret into the logs.
        for kind in [ImageKind::Jpeg, ImageKind::Png, ImageKind::Webp] {
            let name = new_storage_name(kind);
            let (stem, ext) = name.rsplit_once('.').unwrap();
            assert_eq!(ext, kind.extension());
            assert_eq!(stem.len(), 32);
            assert!(stem.bytes().all(|b| b.is_ascii_hexdigit()));
            assert!(!is_valid_token(stem));
        }
        assert_ne!(new_storage_name(ImageKind::Jpeg), new_storage_name(ImageKind::Jpeg));
        let rel = photo_rel("0b9b6f2e-3c1d-4f6a", "f".repeat(32).as_str());
        assert!(!rel.to_string_lossy().contains(&new_token()));
    }

    #[test]
    fn manifest_without_optional_fields_still_parses() {
        let json = r#"{"calculationId":"0b9b6f2e-3c1d","updatedAt":"2026-01-01T00:00:00Z","photos":[]}"#;
        let m: PhotoManifest = serde_json::from_str(json).unwrap();
        assert!(!m.saved);
        assert!(m.calc_file.is_none());
    }
}
