//! Request middleware: validates the bearer credential, origin and per-tool scope.

use super::connections::Connection;
use super::{owner_id, Credential, Identity, SCOPES};
use crate::mcp::{digest, get};
use crate::{errors::AppError, state::AppState};
use axum::{
    body::Body,
    extract::State,
    http::{header, Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use chrono::Utc;
use serde_json::{json, Value};
use std::sync::Arc;

pub async fn authenticate(
    State(state): State<Arc<AppState>>,
    mut request: Request<Body>,
    next: Next,
) -> Response {
    if let Some(origin) = request.headers().get(header::ORIGIN) {
        let allowed = origin.to_str().ok().is_some_and(|value| {
            state
                .mcp
                .allowed_origins
                .iter()
                .any(|origin| origin == value)
        });
        if !allowed {
            return AppError::Forbidden.into_response();
        }
    }
    let token = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split_once(' '))
        .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("Bearer"))
        .map(|(_, token)| token.trim());
    let result = (|| -> Result<Identity, AppError> {
        let token = token.ok_or(AppError::Unauthorized)?;
        let credential =
            get::<Credential>(&state, &format!("credential:{}", digest(token.as_bytes())))?
                .ok_or(AppError::Unauthorized)?;
        if credential.revoked
            || credential.expires <= Utc::now().timestamp()
            || credential.kind == "refresh"
            || credential.audience != state.mcp.resource()
            || owner_id(&state, &credential.owner)? != credential.owner_id
        {
            return Err(AppError::Unauthorized);
        }
        if let Some(id) = &credential.connection {
            let connection = get::<Connection>(&state, &format!("connection:{id}"))?
                .ok_or(AppError::Unauthorized)?;
            if connection.revoked {
                return Err(AppError::Unauthorized);
            }
        }
        Ok(Identity {
            email: credential.owner,
            scopes: credential.scopes,
        })
    })();
    match result {
        Ok(identity) => {
            if request.method() == axum::http::Method::POST {
                let (parts, body) = request.into_parts();
                let body = match axum::body::to_bytes(body, 2 * 1024 * 1024).await {
                    Ok(bytes) => bytes,
                    Err(_) => return StatusCode::PAYLOAD_TOO_LARGE.into_response(),
                };
                if let Ok(value) = serde_json::from_slice::<Value>(&body) {
                    if value["method"] == "tools/call" {
                        let name = value["params"]["name"].as_str().unwrap_or("");
                        let scope =
                            crate::mcp::tools::scope(name, &value["params"]["arguments"]);
                        if !identity.scopes.iter().any(|s| s == scope) {
                            let challenge = format!("Bearer error=\"insufficient_scope\", resource_metadata=\"{}/.well-known/oauth-protected-resource/mcp\", scope=\"{}\"", state.mcp.base_url, scope);
                            return (
                                StatusCode::FORBIDDEN,
                                [(header::WWW_AUTHENTICATE, challenge)],
                                Json(json!({"error":"insufficient_scope"})),
                            )
                                .into_response();
                        }
                    }
                }
                request = Request::from_parts(parts, Body::from(body));
            }
            request.extensions_mut().insert(identity);
            next.run(request).await
        }
        Err(_) => {
            let challenge = format!("Bearer resource_metadata=\"{}/.well-known/oauth-protected-resource/mcp\", scope=\"{}\"", state.mcp.base_url, SCOPES.join(" "));
            (
                StatusCode::UNAUTHORIZED,
                [(header::WWW_AUTHENTICATE, challenge)],
                Json(json!({"error":"invalid_token"})),
            )
                .into_response()
        }
    }
}
