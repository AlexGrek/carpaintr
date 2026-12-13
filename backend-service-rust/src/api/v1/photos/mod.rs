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
//!
//! Layout:
//! - `model`      - manifest, permalink index entry, API views, limits
//! - `validation` - image sniffing, id/token checks, name sanitizing, token generation
//! - `storage`    - paths, manifest files, permalink index
//! - `handlers`   - authenticated list / upload / delete endpoints
//! - `public`     - no-auth permalink endpoint
//! - `cleanup`    - expiry of never-saved photo sets
//! - `redaction`  - masks photo tokens in logged request URIs

mod cleanup;
mod handlers;
mod model;
mod public;
mod redaction;
mod storage;
mod validation;

pub use cleanup::cleanup_unsaved;
pub use handlers::{delete_photo, list_photos, upload_photo};
pub use model::MAX_UPLOAD_BODY_BYTES;
pub use public::get_public_photo;
pub use redaction::redact_photo_tokens;
pub use storage::mark_saved_locked;
