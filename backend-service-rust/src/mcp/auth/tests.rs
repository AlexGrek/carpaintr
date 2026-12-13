//! End-to-end OAuth flow across `authorize`, `consent` and the token endpoint.

use super::authorize::Authorization;
use super::client::parse_client;
use super::token::{token_inner, TokenRequest};
use super::{authorize, consent};
use crate::mcp::{digest, put};
use crate::middleware::AuthenticatedUser;
use axum::{
    extract::State,
    http::{header, StatusCode},
    response::IntoResponse,
    Json,
};
use serde_json::json;

#[tokio::test]
async fn metadata_client_loopback_oauth_preserves_callback_and_pkce_binding() {
    let (_dir, state) = crate::mcp::test_state();
    let client_id = "https://chatgpt.com/oauth/codex/client.json";
    let client = parse_client(
        json!({"client_name":"Codex","redirect_uris":["http://127.0.0.1/callback","http://localhost/callback"],"token_endpoint_auth_method":"none"}),
        client_id.into(),
        None,
    )
    .unwrap();
    // Cache the published metadata shape so the test needs no external DNS.
    put(&state, &format!("client:{client_id}"), &client).unwrap();
    let verifier = "x".repeat(64);
    let redirect_uri = "http://127.0.0.1:59868/callback";
    let authorization = authorize(
        State(state.clone()),
        axum::extract::Query(Authorization {
            client_id: client_id.into(),
            redirect_uri: redirect_uri.into(),
            response_type: "code".into(),
            code_challenge: digest(verifier.as_bytes()),
            code_challenge_method: "S256".into(),
            state: Some("desktop-state".into()),
            scope: Some("company:read".into()),
            resource: state.mcp.resource(),
        }),
    )
    .await
    .unwrap()
    .into_response();
    assert_eq!(authorization.status(), StatusCode::SEE_OTHER);
    let location =
        url::Url::parse(authorization.headers()[header::LOCATION].to_str().unwrap()).unwrap();
    assert_eq!(location.path(), "/app/mcp/authorize");
    let pending_id = location
        .query_pairs()
        .find(|(key, _)| key == "request")
        .unwrap()
        .1
        .into_owned();
    let Json(consented) = consent(
        AuthenticatedUser("mcp-test@example.com".into()),
        State(state.clone()),
        Json(json!({"request":pending_id,"decision":"approve"})),
    )
    .await
    .unwrap();
    let callback = url::Url::parse(consented["redirect"].as_str().unwrap()).unwrap();
    assert_eq!(callback.port(), Some(59868));
    assert_eq!(callback.path(), "/callback");
    assert!(callback
        .query_pairs()
        .any(|(key, value)| key == "state" && value == "desktop-state"));
    let code = callback
        .query_pairs()
        .find(|(key, _)| key == "code")
        .unwrap()
        .1
        .into_owned();
    let request = |redirect: &str, verifier: &str| TokenRequest {
        grant_type: "authorization_code".into(),
        code: Some(code.clone()),
        code_verifier: Some(verifier.into()),
        redirect_uri: Some(redirect.into()),
        resource: Some(state.mcp.resource()),
        refresh_token: None,
        client_id: Some(client_id.into()),
        client_secret: None,
    };
    assert!(token_inner(
        &state,
        axum::http::HeaderMap::new(),
        request("http://127.0.0.1:59869/callback", &verifier)
    )
    .await
    .is_err());
    assert!(token_inner(
        &state,
        axum::http::HeaderMap::new(),
        request(redirect_uri, &"y".repeat(64))
    )
    .await
    .is_err());
    let tokens = token_inner(
        &state,
        axum::http::HeaderMap::new(),
        request(redirect_uri, &verifier),
    )
    .await
    .unwrap();
    assert!(tokens["access_token"].is_string());
    assert!(token_inner(
        &state,
        axum::http::HeaderMap::new(),
        request(redirect_uri, &verifier)
    )
    .await
    .is_err());
}
