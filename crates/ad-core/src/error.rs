use serde::Serialize;
use ts_rs::TS;

/// Stable codes the UI can branch on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub enum ErrorCode {
    #[serde(rename = "input.invalid")]
    InvalidInput,
    #[serde(rename = "project.not_found")]
    ProjectNotFound,
    #[serde(rename = "project.exists")]
    ProjectExists,
    #[serde(rename = "project.locked")]
    ProjectLocked,
    #[serde(rename = "project.too_new")]
    ProjectTooNew,
    #[serde(rename = "project.damaged")]
    ProjectDamaged,
    #[serde(rename = "project.none_open")]
    NoProject,
    #[serde(rename = "io.failed")]
    Io,
    #[serde(rename = "database.failed")]
    Database,
    #[serde(rename = "audio.unavailable")]
    Audio,
}

#[derive(Debug, Clone, Serialize, TS, thiserror::Error)]
#[error("{message}")]
#[ts(export)]
pub struct AppError {
    pub code: ErrorCode,
    /// Plain-language text that is safe to show to the user.
    pub message: String,
    pub detail: Option<String>,
    pub retryable: bool,
}

pub type Result<T> = std::result::Result<T, AppError>;

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            detail: None,
            retryable: matches!(code, ErrorCode::Io | ErrorCode::ProjectLocked),
        }
    }

    pub fn detail(mut self, detail: impl ToString) -> Self {
        self.detail = Some(detail.to_string());
        self
    }
}
