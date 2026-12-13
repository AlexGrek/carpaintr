//! MCP authentication and OAuth 2.1 authorization server.
//!
//! - `redirect`     - redirect URI validation and loopback matching (RFC 8252)
//! - `client`       - OAuth clients: metadata-document fetch (SSRF-guarded) and dynamic registration
//! - `metadata`     - protected-resource and authorization-server metadata documents
//! - `authorize`    - authorization request and user consent
//! - `token`        - token endpoint (code / refresh grants) and revocation
//! - `keys`         - long-lived API keys
//! - `connections`  - user-visible OAuth connections
//! - `authenticate` - request middleware that validates bearer credentials and scopes

use crate::{errors::AppError, state::AppState};
use serde::{Deserialize, Serialize};

mod authenticate;
mod authorize;
mod client;
mod connections;
mod keys;
mod metadata;
mod redirect;
mod token;

#[cfg(test)]
mod tests;

pub use authenticate::authenticate;
pub use authorize::{authorize, consent};
pub use client::register;
pub use connections::{list_connections, revoke_connection};
pub use keys::{create_key, list_keys, revoke_key};
pub use metadata::{resource_metadata, server_metadata};
pub use token::{revoke_token, token};

pub const SCOPES: &[&str] = &[
    "company:read",
    "company:write",
    "calculations:read",
    "calculations:write",
    "pdfs:publish",
];
#[derive(Clone, Serialize, Deserialize)]
pub struct Credential {
    pub id: String,
    pub owner: String,
    pub owner_id: String,
    pub name: String,
    pub scopes: Vec<String>,
    pub expires: i64,
    pub revoked: bool,
    pub kind: String,
    pub connection: Option<String>,
    pub audience: String,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Identity {
    pub email: String,
    pub scopes: Vec<String>,
}

fn bad(message: &str) -> AppError {
    AppError::BadRequest(message.into())
}
fn validate_scopes(scopes: &[String]) -> Result<(), AppError> {
    if scopes.is_empty() || scopes.iter().any(|s| !SCOPES.contains(&s.as_str())) {
        return Err(bad("Unknown or empty MCP scopes"));
    }
    Ok(())
}
fn owner_id(state: &AppState, email: &str) -> Result<String, AppError> {
    Ok(state
        .db
        .find_user_by_email(email)?
        .ok_or(AppError::Unauthorized)?
        .id
        .to_string())
}
