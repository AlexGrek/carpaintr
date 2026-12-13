//! Authorization request (PKCE, S256 only) and user consent.

use super::client::{resolve, Client};
use super::connections::Connection;
use super::redirect::redirect_matches;
use super::{bad, owner_id, validate_scopes, SCOPES};
use crate::mcp::{digest, get, put, random_token};
use crate::{errors::AppError, middleware::AuthenticatedUser, state::AppState};
use axum::{response::Redirect, Json};
use axum::extract::State;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;

#[derive(Clone, Serialize, Deserialize)]
struct Pending {
    query: Authorization,
    client: Client,
    expires: i64,
}
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Code {
    pub(super) connection: Connection,
    pub(super) challenge: String,
    pub(super) redirect: String,
    pub(super) resource: String,
    pub(super) expires: i64,
    pub(super) used: bool,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Authorization {
    pub(super) client_id: String,
    pub(super) redirect_uri: String,
    pub(super) response_type: String,
    pub(super) code_challenge: String,
    pub(super) code_challenge_method: String,
    pub(super) state: Option<String>,
    pub(super) scope: Option<String>,
    pub(super) resource: String,
}

pub async fn authorize(
    State(state): State<Arc<AppState>>,
    axum::extract::Query(mut query): axum::extract::Query<Authorization>,
) -> Result<Redirect, AppError> {
    let client = resolve(&state, &query.client_id).await?;
    if query.state.as_ref().is_some_and(|s| s.len() > 1024) {
        return Err(bad("State too large"));
    }
    if query.response_type != "code"
        || query.code_challenge_method != "S256"
        || query.code_challenge.len() != 43
        || !query
            .code_challenge
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        || query.resource != state.mcp.resource()
        || !client
            .redirect_uris
            .iter()
            .any(|registered| redirect_matches(registered, &query.redirect_uri))
    {
        return Err(bad("Invalid authorization request"));
    }
    if query.scope.as_deref().unwrap_or("").is_empty() {
        query.scope = Some(SCOPES.join(" "));
    }
    let scopes = query
        .scope
        .as_deref()
        .unwrap_or("")
        .split_whitespace()
        .map(String::from)
        .collect::<Vec<_>>();
    validate_scopes(&scopes)?;
    let id = random_token();
    put(
        &state,
        &format!("pending:{id}"),
        &Pending {
            query,
            client,
            expires: Utc::now().timestamp() + 600,
        },
    )?;
    Ok(Redirect::to(&format!(
        "{}/app/mcp/authorize?request={id}",
        state.mcp.base_url
    )))
}
pub async fn consent(
    AuthenticatedUser(email): AuthenticatedUser,
    State(state): State<Arc<AppState>>,
    Json(value): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let _lock = state.mcp.mutation.lock().await;
    let id = value["request"]
        .as_str()
        .ok_or_else(|| bad("Missing authorization request"))?;
    let pending = get::<Pending>(&state, &format!("pending:{id}"))?.ok_or(AppError::NotFound)?;
    if pending.expires <= Utc::now().timestamp() {
        return Err(AppError::NotFound);
    }
    if value["decision"].is_null() {
        return Ok(Json(
            json!({"client_name":pending.client.name,"redirect_uri":pending.query.redirect_uri,"scopes":pending.query.scope,"expires_at":pending.expires}),
        ));
    }
    state.db.mcp_tree.remove(format!("pending:{id}"))?;
    state.db.mcp_tree.flush()?;
    let mut redirect =
        url::Url::parse(&pending.query.redirect_uri).map_err(|_| bad("Invalid redirect"))?;
    let mut params = redirect.query_pairs_mut();
    params.append_pair("iss", &state.mcp.base_url);
    if let Some(s) = &pending.query.state {
        params.append_pair("state", s);
    }
    if value["decision"].as_str() == Some("approve") {
        let connection = Connection {
            id: random_token(),
            owner: email.clone(),
            owner_id: owner_id(&state, &email)?,
            client: pending.client,
            scopes: pending
                .query
                .scope
                .unwrap_or_default()
                .split_whitespace()
                .map(String::from)
                .collect(),
            revoked: false,
        };
        put(
            &state,
            &format!("connection:{}", connection.id),
            &connection,
        )?;
        let code = random_token();
        put(
            &state,
            &format!("code:{}", digest(code.as_bytes())),
            &Code {
                connection,
                challenge: pending.query.code_challenge,
                redirect: pending.query.redirect_uri,
                resource: pending.query.resource,
                expires: Utc::now().timestamp() + 300,
                used: false,
            },
        )?;
        params.append_pair("code", &code);
    } else {
        params.append_pair("error", "access_denied");
    }
    drop(params);
    Ok(Json(json!({"redirect":redirect.as_str()})))
}
