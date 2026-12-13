//! Public permalink endpoint (no JWT, no license): the unguessable token is the credential.

use std::path::PathBuf;
use std::sync::Arc;

use axum::extract::{Path as AxPath, State};
use axum::http::{header, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};

use crate::state::AppState;
use crate::utils::filesystem::sanitize_email_for_path;
use crate::utils::{get_file_bytes_no_cache, safe_join, USERS};

use super::model::PhotoLink;
use super::storage::remove_link;
use super::validation::{is_valid_token, ImageKind};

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
