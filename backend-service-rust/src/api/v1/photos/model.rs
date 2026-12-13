//! Photo data model: the on-disk manifest, the permalink index entry and the API views.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

pub const MAX_PHOTOS_PER_CALCULATION: usize = 15;
pub const MAX_PHOTO_BYTES: usize = 10 * 1024 * 1024;
/// Multipart framing overhead allowed on top of the photo itself.
pub const MAX_UPLOAD_BODY_BYTES: usize = MAX_PHOTO_BYTES + 64 * 1024;
/// A photo set whose calculation was never saved is deleted after this many days.
pub(super) const UNSAVED_TTL_DAYS: i64 = 7;
pub(super) const PUBLIC_URL_PREFIX: &str = "/api/v1/public/photos";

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
    pub(super) fn new(calculation_id: &str) -> Self {
        Self {
            calculation_id: calculation_id.to_string(),
            calc_file: None,
            saved: false,
            updated_at: Utc::now(),
            photos: Vec::new(),
        }
    }
}

pub fn is_expired(manifest: &PhotoManifest, now: DateTime<Utc>) -> bool {
    !manifest.saved && now - manifest.updated_at > Duration::days(UNSAVED_TTL_DAYS)
}

/// Sled value for a permalink token: where the file lives.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct PhotoLink {
    pub(super) owner: String,
    pub(super) calculation_id: String,
    /// Path relative to the owner's user directory.
    pub(super) file: String,
    pub(super) content_type: String,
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
pub(super) struct PhotoListResponse {
    pub(super) photos: Vec<PhotoView>,
    pub(super) max: usize,
    pub(super) saved: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn manifest_without_optional_fields_still_parses() {
        let json = r#"{"calculationId":"0b9b6f2e-3c1d","updatedAt":"2026-01-01T00:00:00Z","photos":[]}"#;
        let m: PhotoManifest = serde_json::from_str(json).unwrap();
        assert!(!m.saved);
        assert!(m.calc_file.is_none());
    }
}
