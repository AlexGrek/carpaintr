//! Log hygiene: masks photo credentials in request URIs before they reach the request logger.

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

#[cfg(test)]
mod tests {
    use super::*;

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
}
