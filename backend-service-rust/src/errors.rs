use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;
use thiserror::Error;

use crate::exlogging;
use crate::transactionalfs::TransactionalFsError;
use crate::utils::SafeFsError;

#[derive(Error, Debug)]
pub enum AppError {
    #[error("Database error")]
    DbError(#[from] sled::Error),
    #[error("Serialization/Deserialization error")]
    CsvAsyncError(#[from] csv_async::Error),
    #[error("Serialization/Deserialization json error: {0}")]
    SerdeError(#[from] serde_json::Error),
    #[error("Serialization/Deserialization yaml error: {0}")]
    SerdeYamlError(#[from] serde_yaml::Error),
    #[error("JWT error")]
    JwtError(#[from] jsonwebtoken::errors::Error),
    #[error("Password hashing error")]
    BcryptError(#[from] bcrypt::BcryptError),
    #[error("I/O error: {0}")]
    IoError(#[from] std::io::Error),
    // #[error("Safe FS error: {0}")]
    // SafeFsError(#[from] SafeFsError),
    #[error("File not found")]
    FileNotFound,
    #[error("Not found")]
    NotFound,
    #[error("Unauthorized")]
    Unauthorized,
    #[error("Forbidden")]
    Forbidden,
    #[error("License expired")]
    LicenseExpired,
    #[error("License not found")]
    LicenseNotFound,
    #[error("User not found")]
    UserNotFound,
    #[error("Invalid credentials")]
    InvalidCredentials,
    #[error("User already exists")]
    UserExists,
    #[error("Admin check failed")] // Used internally by admin middleware
    AdminCheckFailed,
    #[error("Configuration error: {0}")]
    ConfigError(String),
    #[error("Invalid data: {0}")]
    InvalidData(String),
    // #[error("Cache error: {0}")]
    // CacheError(String),
    #[error("Missing expected extension: {0}")]
    MissingExtension(String),
    // #[error("Unknown error")]
    // Unknown,
    #[error("Internal server error: {0}")]
    InternalServerError(String),
    #[error("Bad request: {0}")]
    BadRequest(String),
    #[error("Payload too large: {0}")]
    PayloadTooLarge(String),
    #[error("Unsupported media type: {0}")]
    UnsupportedMediaType(String),
    #[error("Conflict: {0}")]
    Conflict(String),
}

// Implement the From trait for TransactionalFsError to AppError
impl From<TransactionalFsError> for AppError {
    fn from(err: TransactionalFsError) -> Self {
        match err {
            TransactionalFsError::Io(e) => AppError::IoError(e),
            TransactionalFsError::FileNotFound(_) => AppError::FileNotFound, // Map TransactionalFs's specific FileNotFound to AppError's
            TransactionalFsError::GitCommand(msg) => AppError::InternalServerError(format!("Git command failed: {}", msg)),
            // TransactionalFsError::Path(msg) => AppError::InternalServerError(format!("Path error: {}", msg)),
            TransactionalFsError::CommitNotFound(hash) => AppError::BadRequest(format!("Git commit not found: {}", hash)), // Might be a bad request if user provided hash
            TransactionalFsError::GitLogParseError(msg) => AppError::InternalServerError(format!("Git log parsing error: {}", msg)),
            TransactionalFsError::SafetyError(_) => AppError::Forbidden
            // _ => AppError::TransactionalFs(err.to_string()),
        }
    }
}

impl From<SafeFsError> for AppError {
    fn from(err: SafeFsError) -> Self {
        match err {
            SafeFsError::PathTraversalDetected => AppError::Forbidden,
            SafeFsError::Io(e) => AppError::IoError(e)
        }
    }
}

#[derive(Serialize)]
struct ErrorResponse {
    message: String,
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let status_code = match &self {
            AppError::Unauthorized => StatusCode::UNAUTHORIZED,
            AppError::Forbidden => StatusCode::FORBIDDEN,
            AppError::LicenseExpired => StatusCode::FORBIDDEN,
            AppError::LicenseNotFound => StatusCode::FORBIDDEN,
            AppError::UserNotFound => StatusCode::NOT_FOUND,
            AppError::InvalidCredentials => StatusCode::UNAUTHORIZED,
            AppError::UserExists => StatusCode::CONFLICT,
            AppError::AdminCheckFailed => StatusCode::NOT_FOUND, // As requested for admin check
            AppError::FileNotFound => StatusCode::NOT_FOUND,
            AppError::NotFound => StatusCode::NOT_FOUND,
            AppError::ConfigError(_) => StatusCode::INTERNAL_SERVER_ERROR,
            AppError::InvalidData(_) | AppError::BadRequest(_) => StatusCode::BAD_REQUEST,
            AppError::PayloadTooLarge(_) => StatusCode::PAYLOAD_TOO_LARGE,
            AppError::UnsupportedMediaType(_) => StatusCode::UNSUPPORTED_MEDIA_TYPE,
            AppError::Conflict(_) => StatusCode::CONFLICT,
            AppError::MissingExtension(_) => StatusCode::INTERNAL_SERVER_ERROR, // Indicates a middleware setup issue
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        };

        let body = Json(ErrorResponse {
            message: self.to_string(),
        });

        log::warn!("Error response sent: {}", self);
        exlogging::log_event(exlogging::LogLevel::Warn, format!("Error response: {:?}", self.to_string()), None::<&str>);

        (status_code, body).into_response()
    }
}