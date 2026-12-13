//! OAuth clients: URL metadata documents (SSRF-guarded fetch) and dynamic registration.

use super::redirect::valid_redirect;
use super::bad;
use crate::mcp::{digest, get, put, random_token};
use crate::{errors::AppError, state::AppState};
use axum::{
    extract::State,
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Client {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) redirect_uris: Vec<String>,
    pub(super) secret_hash: Option<String>,
    pub(super) method: String,
}

fn safe_public_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v) => {
            !v.is_private()
                && !v.is_loopback()
                && !v.is_link_local()
                && !v.is_broadcast()
                && !v.is_unspecified()
                && !v.is_multicast()
                && !v.is_documentation()
                && v.octets()[0] != 0
                && v.octets()[0] < 224
                && !(v.octets()[0] == 198 && [18, 19].contains(&v.octets()[1]))
                && !(v.octets()[0] == 192 && v.octets()[1] == 0 && v.octets()[2] == 0)
                && !(v.octets()[0] == 100 && (64..=127).contains(&v.octets()[1]))
        }
        std::net::IpAddr::V6(v) => v
            .to_ipv4_mapped()
            .map(|v| safe_public_ip(v.into()))
            .unwrap_or_else(|| {
                v.segments()[0] & 0xe000 == 0x2000
                    && ![0x2002, 0x3ffe, 0x3fff].contains(&v.segments()[0])
                    && !(v.segments()[0] == 0x2001
                        && (v.segments()[1] < 0x200 || v.segments()[1] == 0xdb8))
            }),
    }
}
/// Look up a registered client, or fetch its URL metadata document.
pub(super) async fn resolve(state: &AppState, id: &str) -> Result<Client, AppError> {
    if let Some(client) = get::<Client>(state, &format!("client:{id}"))? {
        return Ok(client);
    }
    let url = url::Url::parse(id).map_err(|_| bad("Unknown OAuth client"))?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err(bad("Client metadata requires a public HTTPS URL"));
    }
    let host = url
        .host_str()
        .ok_or_else(|| bad("Missing metadata host"))?
        .trim_matches(['[', ']']);
    let addresses: Vec<_> = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        tokio::net::lookup_host((host, url.port_or_known_default().unwrap_or(443))),
    )
    .await
    .map_err(|_| bad("Metadata DNS lookup timed out"))?
    .map_err(|_| bad("Cannot resolve metadata host"))?
    .collect();
    if addresses.is_empty() || addresses.iter().any(|a| !safe_public_ip(a.ip())) {
        return Err(bad("Client metadata host is not public"));
    }
    // Pin validated DNS addresses to prevent DNS rebinding; never follow redirects.
    let http = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .resolve_to_addrs(host, &addresses)
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .map_err(|_| bad("Metadata client failed"))?;
    let response = http
        .get(url.clone())
        .send()
        .await
        .map_err(|_| bad("Cannot fetch client metadata"))?;
    if !response.status().is_success() {
        return Err(bad("Cannot fetch client metadata"));
    }
    let mut response = response;
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| bad("Cannot read metadata"))?
    {
        if bytes.len() + chunk.len() > 65536 {
            return Err(bad("Client metadata too large"));
        }
        bytes.extend_from_slice(&chunk);
    }
    let value: Value =
        serde_json::from_slice(&bytes).map_err(|_| bad("Invalid client metadata JSON"))?;
    if value["client_id"].as_str() != Some(id) {
        return Err(bad("Client metadata ID mismatch"));
    }
    if value["token_endpoint_auth_method"]
        .as_str()
        .unwrap_or("none")
        != "none"
    {
        return Err(bad(
            "URL metadata clients must use public-client authentication",
        ));
    }
    parse_client(value, id.to_string(), None)
}
pub(super) fn parse_client(
    value: Value,
    id: String,
    secret_hash: Option<String>,
) -> Result<Client, AppError> {
    let redirects: Vec<String> = serde_json::from_value(value["redirect_uris"].clone())
        .map_err(|_| bad("redirect_uris must be a list of callback URLs"))?;
    if redirects.is_empty() || redirects.len() > 20 || redirects.iter().any(|u| !valid_redirect(u))
    {
        return Err(bad("Invalid redirect URIs"));
    }
    let method = value["token_endpoint_auth_method"]
        .as_str()
        .unwrap_or("none");
    if !["none", "client_secret_post", "client_secret_basic"].contains(&method) {
        return Err(bad("Unsupported client authentication method"));
    }
    Ok(Client {
        id,
        name: value["client_name"]
            .as_str()
            .unwrap_or("MCP client")
            .chars()
            .take(120)
            .collect(),
        redirect_uris: redirects,
        secret_hash,
        method: method.into(),
    })
}
pub async fn register(
    State(state): State<Arc<AppState>>,
    Json(value): Json<Value>,
) -> Result<Response, AppError> {
    let _lock = state.mcp.mutation.lock().await;
    let mut limit = state.mcp.registrations.lock().await;
    if limit.0.elapsed().as_secs() >= 60 {
        *limit = (std::time::Instant::now(), 0);
    }
    if limit.1 >= 100 {
        return Err(bad("OAuth registration rate limit reached"));
    }
    limit.1 += 1;
    drop(limit);
    let id = random_token();
    let secret = if value["token_endpoint_auth_method"]
        .as_str()
        .unwrap_or("none")
        != "none"
    {
        Some(random_token())
    } else {
        None
    };
    let client = parse_client(
        value,
        id.clone(),
        secret.as_ref().map(|s| digest(s.as_bytes())),
    )?;
    put(&state, &format!("client:{id}"), &client)?;
    let mut response = json!({"client_id":id,"client_name":client.name,"redirect_uris":client.redirect_uris,"token_endpoint_auth_method":client.method,"grant_types":["authorization_code","refresh_token"],"response_types":["code"]});
    response["client_id_issued_at"] = json!(Utc::now().timestamp());
    if let Some(secret) = secret {
        response["client_secret"] = json!(secret);
        response["client_secret_expires_at"] = json!(0);
    }
    Ok((
        StatusCode::CREATED,
        [(header::CACHE_CONTROL, "no-store")],
        Json(response),
    )
        .into_response())
}
