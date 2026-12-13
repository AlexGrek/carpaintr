//! Persistence: per-user photo set paths, manifest files and the permalink index (Sled).
//!
//! Callers hold the per-user account lock unless noted.

use std::path::PathBuf;

use chrono::Utc;

use crate::api::v1::calc::persistence_endpoints::CALCULATIONS;
use crate::errors::AppError;
use crate::exlogging::{log_event, LogLevel};
use crate::state::AppState;
use crate::utils::{get_file_bytes_no_cache, safe_join, safe_write_overwrite, DataStorageCache};

use super::model::{PhotoLink, PhotoManifest};
use super::validation::{is_valid_calculation_id, ImageKind};

pub(super) const PHOTOS_DIR: &str = "photos";
pub(super) const MANIFEST_FILE: &str = "manifest.json";

pub(super) fn photo_set_rel(calculation_id: &str) -> PathBuf {
    PathBuf::from(PHOTOS_DIR).join(calculation_id)
}

fn manifest_rel(calculation_id: &str) -> PathBuf {
    photo_set_rel(calculation_id).join(MANIFEST_FILE)
}

pub(super) fn photo_rel(calculation_id: &str, file: &str) -> PathBuf {
    photo_set_rel(calculation_id).join(file)
}

/// Random on-disk name, independent of the permalink token (see [`super::model::PhotoEntry::file`]).
pub(super) fn new_storage_name(kind: ImageKind) -> String {
    format!("{}.{}", uuid::Uuid::new_v4().simple(), kind.extension())
}

pub(super) async fn load_manifest(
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

pub(super) async fn save_manifest(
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

pub(super) async fn remove_file_quiet(user_path: &PathBuf, rel: &PathBuf, cache: &DataStorageCache) {
    if let Ok(full) = safe_join(user_path, rel) {
        cache.invalidate(&full).await;
        let _ = tokio::fs::remove_file(&full).await;
    }
}

pub(super) fn insert_link(state: &AppState, token: &str, link: &PhotoLink) -> Result<(), AppError> {
    state
        .db
        .photo_links_tree
        .insert(token.as_bytes(), serde_json::to_vec(link)?)?;
    state.db.photo_links_tree.flush()?;
    Ok(())
}

pub(super) fn remove_link(state: &AppState, token: &str) {
    if let Err(e) = state.db.photo_links_tree.remove(token.as_bytes()) {
        log_event(
            LogLevel::Error,
            format!("Failed to remove photo link: {e}"),
            None::<&str>,
        );
    }
}

/// True if `stored_calculations/<name>` exists for this user.
pub(super) fn saved_calculation_exists(user_path: &PathBuf, name: &str) -> bool {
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

#[cfg(test)]
mod tests {
    use super::super::validation::{is_valid_token, new_token};
    use super::*;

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
}
