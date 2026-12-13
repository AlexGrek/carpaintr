//! OAuth connections: a user's approved grants to MCP clients.

use super::client::Client;
use super::owner_id;
use crate::mcp::{get, put};
use crate::{errors::AppError, middleware::AuthenticatedUser, state::AppState};
use axum::{
    extract::{Path, State},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Connection {
    pub(super) id: String,
    pub(super) owner: String,
    pub(super) owner_id: String,
    pub(super) client: Client,
    pub(super) scopes: Vec<String>,
    pub(super) revoked: bool,
}

pub async fn list_connections(
    AuthenticatedUser(email): AuthenticatedUser,
    State(state): State<Arc<AppState>>,
) -> Result<Json<Value>, AppError> {
    let owner = owner_id(&state, &email)?;
    let mut entries = Vec::new();
    for entry in state.db.mcp_tree.scan_prefix("connection:") {
        let (_, v) = entry?;
        let c: Connection = serde_json::from_slice(&v)?;
        if c.owner_id == owner && !c.revoked {
            entries.push(json!({"id":c.id,"name":c.client.name,"scopes":c.scopes}));
        }
    }
    Ok(Json(json!(entries)))
}
pub async fn revoke_connection(
    AuthenticatedUser(email): AuthenticatedUser,
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    let _lock = state.mcp.mutation.lock().await;
    let mut connection =
        get::<Connection>(&state, &format!("connection:{id}"))?.ok_or(AppError::NotFound)?;
    if connection.owner_id != owner_id(&state, &email)? {
        return Err(AppError::NotFound);
    }
    connection.revoked = true;
    put(&state, &format!("connection:{id}"), &connection)?;
    Ok(Json(json!({"revoked":true})))
}
