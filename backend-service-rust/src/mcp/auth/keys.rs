//! Long-lived API keys (credentials of kind `key`).

use super::{bad, owner_id, validate_scopes, Credential, SCOPES};
use crate::mcp::{digest, put, random_token};
use crate::{errors::AppError, middleware::AuthenticatedUser, state::AppState};
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::Utc;
use serde_json::{json, Value};
use std::sync::Arc;

pub async fn create_key(
    AuthenticatedUser(email): AuthenticatedUser,
    State(state): State<Arc<AppState>>,
    Json(value): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let _lock = state.mcp.mutation.lock().await;
    let scopes: Vec<String> =
        serde_json::from_value(value.get("scopes").cloned().unwrap_or(json!(SCOPES)))
            .map_err(|_| bad("scopes must be a list"))?;
    validate_scopes(&scopes)?;
    let secret = random_token();
    let credential = Credential {
        id: random_token(),
        owner: email.clone(),
        owner_id: owner_id(&state, &email)?,
        name: value["name"]
            .as_str()
            .unwrap_or("MCP key")
            .chars()
            .take(120)
            .collect(),
        scopes,
        expires: Utc::now().timestamp() + 365 * 86400,
        revoked: false,
        kind: "key".into(),
        connection: None,
        audience: state.mcp.resource(),
    };
    put(
        &state,
        &format!("credential:{}", digest(secret.as_bytes())),
        &credential,
    )?;
    Ok(Json(
        json!({"id":credential.id,"key":secret,"name":credential.name,"expires_at":credential.expires,"mcp_url":state.mcp.resource()}),
    ))
}
pub async fn list_keys(
    AuthenticatedUser(email): AuthenticatedUser,
    State(state): State<Arc<AppState>>,
) -> Result<Json<Value>, AppError> {
    let id = owner_id(&state, &email)?;
    let mut keys = Vec::new();
    for entry in state.db.mcp_tree.scan_prefix("credential:") {
        let (_, v) = entry?;
        let c: Credential = serde_json::from_slice(&v)?;
        if c.kind == "key" && c.owner_id == id && !c.revoked {
            keys.push(json!({"id":c.id,"name":c.name,"scopes":c.scopes,"expires_at":c.expires}));
        }
    }
    Ok(Json(
        json!({"keys":keys,"mcp_url":state.mcp.resource(),"scopes":SCOPES}),
    ))
}
pub async fn revoke_key(
    AuthenticatedUser(email): AuthenticatedUser,
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    let _lock = state.mcp.mutation.lock().await;
    let owner = owner_id(&state, &email)?;
    for entry in state.db.mcp_tree.scan_prefix("credential:") {
        let (key, v) = entry?;
        let mut c: Credential = serde_json::from_slice(&v)?;
        if c.kind == "key" && c.id == id && c.owner_id == owner {
            c.revoked = true;
            put(&state, std::str::from_utf8(&key).unwrap(), &c)?;
            return Ok(Json(json!({"revoked":true})));
        }
    }
    Err(AppError::NotFound)
}
