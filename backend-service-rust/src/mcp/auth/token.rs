//! Token endpoint (authorization-code and refresh grants), client authentication, revocation.

use super::authorize::Code;
use super::client::Client;
use super::connections::Connection;
use super::{bad, owner_id, Credential};
use crate::mcp::{digest, get, put, random_token, ACCESS_LIFETIME};
use crate::{errors::AppError, state::AppState};
use axum::{
    extract::State,
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Form, Json,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::Utc;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Arc;

#[derive(Deserialize)]
pub struct TokenRequest {
    pub(super) grant_type: String,
    pub(super) code: Option<String>,
    pub(super) code_verifier: Option<String>,
    pub(super) redirect_uri: Option<String>,
    pub(super) resource: Option<String>,
    pub(super) refresh_token: Option<String>,
    pub(super) client_id: Option<String>,
    pub(super) client_secret: Option<String>,
}
fn check_client(
    client: &Client,
    request: &TokenRequest,
    headers: &axum::http::HeaderMap,
) -> Result<(), AppError> {
    let basic = headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Basic "))
        .and_then(|h| STANDARD.decode(h).ok())
        .and_then(|b| String::from_utf8(b).ok())
        .and_then(|s| {
            s.split_once(':')
                .map(|(id, secret)| (id.to_string(), secret.to_string()))
        });
    let (id, secret) = if client.method == "client_secret_basic" {
        basic.ok_or(AppError::Unauthorized)?
    } else {
        (
            request.client_id.clone().unwrap_or_default(),
            request.client_secret.clone().unwrap_or_default(),
        )
    };
    if id != client.id
        || client
            .secret_hash
            .as_ref()
            .is_some_and(|hash| *hash != digest(secret.as_bytes()))
    {
        return Err(AppError::Unauthorized);
    }
    Ok(())
}
fn issue(state: &AppState, connection: &Connection) -> Result<Value, AppError> {
    let access = random_token();
    let refresh = random_token();
    let now = Utc::now().timestamp();
    for (token, kind, expires) in [
        (&access, "access", now + ACCESS_LIFETIME.as_secs() as i64),
        (&refresh, "refresh", now + 30 * 86400),
    ] {
        put(
            state,
            &format!("credential:{}", digest(token.as_bytes())),
            &Credential {
                id: random_token(),
                owner: connection.owner.clone(),
                owner_id: connection.owner_id.clone(),
                name: connection.client.name.clone(),
                scopes: connection.scopes.clone(),
                expires,
                revoked: false,
                kind: kind.into(),
                connection: Some(connection.id.clone()),
                audience: state.mcp.resource(),
            },
        )?;
    }
    Ok(
        json!({"access_token":access,"refresh_token":refresh,"token_type":"Bearer","expires_in":ACCESS_LIFETIME.as_secs(),"scope":connection.scopes.join(" ")}),
    )
}
pub async fn token(
    State(state): State<Arc<AppState>>,
    headers: axum::http::HeaderMap,
    Form(request): Form<TokenRequest>,
) -> Response {
    let result = token_inner(&state, headers, request).await;
    match result {
        Ok(value) => (
            [
                (header::CACHE_CONTROL, "no-store"),
                (header::PRAGMA, "no-cache"),
            ],
            Json(value),
        )
            .into_response(),
        Err(_) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"error":"invalid_grant"})),
        )
            .into_response(),
    }
}
pub(super) async fn token_inner(
    state: &Arc<AppState>,
    headers: axum::http::HeaderMap,
    request: TokenRequest,
) -> Result<Value, AppError> {
    let _lock = state.mcp.mutation.lock().await;
    if request.resource.as_deref() != Some(&state.mcp.resource()) {
        return Err(bad("Wrong resource"));
    }
    let connection = match request.grant_type.as_str() {
        "authorization_code" => {
            let key = format!(
                "code:{}",
                digest(
                    request
                        .code
                        .as_deref()
                        .ok_or_else(|| bad("Missing code"))?
                        .as_bytes()
                )
            );
            let mut code = get::<Code>(state, &key)?.ok_or(AppError::Unauthorized)?;
            check_client(&code.connection.client, &request, &headers)?;
            let verifier = request.code_verifier.as_deref().unwrap_or("");
            if code.used
                || code.expires <= Utc::now().timestamp()
                || request.redirect_uri.as_deref() != Some(&code.redirect)
                || request.resource.as_deref() != Some(&code.resource)
                || (!(43..=128).contains(&verifier.len())
                    || !verifier
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"-._~".contains(&b)))
                || code.challenge != digest(verifier.as_bytes())
            {
                return Err(AppError::Unauthorized);
            }
            code.used = true;
            put(state, &key, &code)?;
            code.connection
        }
        "refresh_token" => {
            let key = format!(
                "credential:{}",
                digest(
                    request
                        .refresh_token
                        .as_deref()
                        .ok_or_else(|| bad("Missing refresh token"))?
                        .as_bytes()
                )
            );
            let mut credential = get::<Credential>(state, &key)?.ok_or(AppError::Unauthorized)?;
            let mut connection = get::<Connection>(
                state,
                &format!(
                    "connection:{}",
                    credential.connection.as_deref().unwrap_or("")
                ),
            )?
            .ok_or(AppError::Unauthorized)?;
            check_client(&connection.client, &request, &headers)?;
            if credential.revoked {
                connection.revoked = true;
                put(state, &format!("connection:{}", connection.id), &connection)?;
                return Err(AppError::Unauthorized);
            }
            if credential.kind != "refresh" || credential.expires <= Utc::now().timestamp() {
                return Err(AppError::Unauthorized);
            }
            credential.revoked = true;
            put(state, &key, &credential)?;
            connection
        }
        _ => return Err(bad("Unsupported grant")),
    };
    let connection = get::<Connection>(state, &format!("connection:{}", connection.id))?
        .ok_or(AppError::Unauthorized)?;
    if connection.revoked || owner_id(state, &connection.owner)? != connection.owner_id {
        return Err(AppError::Unauthorized);
    }
    issue(state, &connection)
}
pub async fn revoke_token(
    State(state): State<Arc<AppState>>,
    headers: axum::http::HeaderMap,
    Form(value): Form<std::collections::HashMap<String, String>>,
) -> Result<Json<Value>, AppError> {
    let _lock = state.mcp.mutation.lock().await;
    let key = format!(
        "credential:{}",
        digest(
            value
                .get("token")
                .map(String::as_str)
                .unwrap_or("")
                .as_bytes()
        )
    );
    if let Some(mut credential) = get::<Credential>(&state, &key)? {
        if let Some(id) = &credential.connection {
            if let Some(mut connection) = get::<Connection>(&state, &format!("connection:{id}"))? {
                let request = TokenRequest {
                    grant_type: String::new(),
                    code: None,
                    code_verifier: None,
                    redirect_uri: None,
                    resource: None,
                    refresh_token: None,
                    client_id: value.get("client_id").cloned(),
                    client_secret: value.get("client_secret").cloned(),
                };
                check_client(&connection.client, &request, &headers)?;
                connection.revoked = true;
                put(&state, &format!("connection:{id}"), &connection)?;
            }
        }
        credential.revoked = true;
        put(&state, &key, &credential)?;
    }
    Ok(Json(json!({})))
}
