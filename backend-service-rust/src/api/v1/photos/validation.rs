//! Pure input validation and identifier generation: image sniffing, id/token checks, names.

use rand::Rng;

use crate::errors::AppError;

const TOKEN_LEN: usize = 64;
const DISPLAY_NAME_MAX_CHARS: usize = 100;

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

    pub(super) fn from_content_type(content_type: &str) -> Option<Self> {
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

pub(super) fn ensure_valid_calculation_id(id: &str) -> Result<(), AppError> {
    if is_valid_calculation_id(id) {
        Ok(())
    } else {
        Err(AppError::BadRequest("Invalid calculation id".to_string()))
    }
}

/// 256 random bits from the OS-seeded CSPRNG (`rand::rng()`), hex encoded.
/// Deliberately not `utils::random::generate_random_id` (short, not meant to be a secret).
pub(super) fn new_token() -> String {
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
}
