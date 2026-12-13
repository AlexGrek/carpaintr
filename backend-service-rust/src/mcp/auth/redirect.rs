//! Redirect URI validation and matching, including the RFC 8252 loopback port exception.

pub(super) fn valid_redirect(value: &str) -> bool {
    url::Url::parse(value)
        .map(|u| {
            u.fragment().is_none()
                && u.username().is_empty()
                && u.password().is_none()
                && (u.scheme() == "https"
                    || u.scheme() == "http"
                        && matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))
        })
        .unwrap_or(false)
}
fn loopback_redirect_without_port(value: &str) -> Option<String> {
    if !valid_redirect(value) {
        return None;
    }
    let url = url::Url::parse(value).ok()?;
    let host = url.host_str()?;
    if url.scheme() != "http" || !matches!(host, "localhost" | "127.0.0.1" | "[::1]") {
        return None;
    }
    // Preserve the original host, path and query spelling. RFC 8252 permits
    // only the port to differ, not URL normalization or callback host aliases.
    let remainder = value.strip_prefix("http://")?;
    let authority_end = remainder.find(['/', '?', '#']).unwrap_or(remainder.len());
    let authority = &remainder[..authority_end];
    if authority != host && !authority.strip_prefix(host)?.starts_with(':') {
        return None;
    }
    Some(format!("http://{host}{}", &remainder[authority_end..]))
}
pub(super) fn redirect_matches(registered: &str, requested: &str) -> bool {
    if registered == requested {
        return true;
    }
    // Native apps obtain an available loopback port when starting OAuth.
    // Keep the exact requested URI on the code for token-exchange validation.
    match (
        loopback_redirect_without_port(registered),
        loopback_redirect_without_port(requested),
    ) {
        (Some(registered), Some(requested)) => registered == requested,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_loopback_callbacks_allow_ephemeral_ports() {
        for host in ["127.0.0.1", "localhost", "[::1]"] {
            let registered = format!("http://{host}/callback");
            for port in [1, 59868, 65535] {
                assert!(redirect_matches(
                    &registered,
                    &format!("http://{host}:{port}/callback")
                ));
            }
            assert!(redirect_matches(
                &format!("http://{host}:19000/callback?client=desktop"),
                &format!("http://{host}:59868/callback?client=desktop")
            ));
        }
    }

    #[test]
    fn port_exception_keeps_other_callback_components_exact() {
        let registered = "http://127.0.0.1/callback?client=desktop";
        for requested in [
            "http://localhost:59868/callback?client=desktop",
            "http://[::1]:59868/callback?client=desktop",
            "http://127.0.0.2:59868/callback?client=desktop",
            "http://127.0.0.1.evil.example:59868/callback?client=desktop",
            "http://127.0.0.1:59868/other?client=desktop",
            "http://127.0.0.1:59868/x/../callback?client=desktop",
            "http://127.0.0.1:59868/%63allback?client=desktop",
            "http://127.0.0.1:59868/callback/?client=desktop",
            "http://127.0.0.1:59868/callback?client=other",
            "http://127.0.0.1:59868/callback?client=desktop#fragment",
            "http://user@127.0.0.1:59868/callback?client=desktop",
            "https://127.0.0.1:59868/callback?client=desktop",
        ] {
            assert!(!redirect_matches(registered, requested), "{requested}");
        }
        for registered in [
            "https://client.example/callback",
            "https://127.0.0.1/callback",
        ] {
            assert!(redirect_matches(registered, registered));
            let mut requested = url::Url::parse(registered).unwrap();
            requested.set_port(Some(59868)).unwrap();
            assert!(!redirect_matches(registered, requested.as_str()));
        }
    }
}
