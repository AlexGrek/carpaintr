//! Periodic cleanup of photo sets whose calculation was never saved.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::Utc;
use percent_encoding::percent_decode_str;

use crate::exlogging::{log_event, LogLevel};
use crate::state::AppState;
use crate::utils::{safe_join, USERS};

use super::model::is_expired;
use super::storage::{load_manifest, photo_set_rel, remove_link, MANIFEST_FILE, PHOTOS_DIR};
use super::validation::is_valid_calculation_id;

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
