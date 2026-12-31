//! Designs in progress: what is on the graph canvas and the Synth parents. The
//! webview owns their shape; here they are kept and handed back.

use ad_core::{AppError, ErrorCode, Result};
use rusqlite::OptionalExtension;

use crate::project::{Project, database_error};

const KEYS: [&str; 2] = ["sound", "family"];
const MAX_BYTES: usize = 1024 * 1024;

fn checked(key: &str) -> Result<&str> {
    KEYS.contains(&key)
        .then_some(key)
        .ok_or_else(|| AppError::new(ErrorCode::InvalidInput, "There is no such draft."))
}

impl Project {
    pub fn draft(&self, key: &str) -> Result<Option<String>> {
        self.db
            .query_row(
                "SELECT json FROM draft WHERE key=?1",
                [checked(key)?],
                |r| r.get(0),
            )
            .optional()
            .map_err(database_error)
    }

    pub fn save_draft(&mut self, key: &str, json: &str) -> Result<()> {
        let readable = json.len() <= MAX_BYTES
            && serde_json::from_str::<serde_json::Value>(json).is_ok_and(|v| v.is_object());
        if !readable {
            return Err(AppError::new(
                ErrorCode::InvalidInput,
                "That design is too large or damaged to keep.",
            ));
        }
        self.db
            .execute(
                "INSERT INTO draft (key, json) VALUES (?1, ?2)
                 ON CONFLICT (key) DO UPDATE SET json = excluded.json",
                [checked(key)?, json],
            )
            .map_err(database_error)?;
        Ok(())
    }
}
