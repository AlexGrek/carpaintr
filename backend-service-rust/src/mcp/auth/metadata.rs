//! OAuth discovery documents (RFC 9728 protected resource, RFC 8414 authorization server).

use super::SCOPES;
use crate::state::AppState;
use axum::{extract::State, Json};
use serde_json::{json, Value};
use std::sync::Arc;

pub async fn resource_metadata(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(
        json!({"resource":state.mcp.resource(),"authorization_servers":[state.mcp.base_url],"scopes_supported":SCOPES,"bearer_methods_supported":["header"]}),
    )
}
pub async fn server_metadata(State(state): State<Arc<AppState>>) -> Json<Value> {
    let base = &state.mcp.base_url;
    Json(
        json!({"issuer":base,"authorization_endpoint":format!("{base}/oauth/authorize"),"token_endpoint":format!("{base}/oauth/token"),"registration_endpoint":format!("{base}/oauth/register"),"revocation_endpoint":format!("{base}/oauth/revoke"),"response_types_supported":["code"],"grant_types_supported":["authorization_code","refresh_token"],"code_challenge_methods_supported":["S256"],"token_endpoint_auth_methods_supported":["none","client_secret_post","client_secret_basic"],"scopes_supported":SCOPES,"client_id_metadata_document_supported":true,"authorization_response_iss_parameter_supported":true}),
    )
}
