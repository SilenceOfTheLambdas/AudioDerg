use std::fs;
use std::io::{self, Write};
use std::path::Path;

use ad_core::{AppError, ErrorCode, Result};
use serde::Serialize;

pub fn io_error(what: &str, path: &Path, error: io::Error) -> AppError {
    AppError::new(
        ErrorCode::Io,
        format!("Could not {what} {}.", path.display()),
    )
    .detail(error)
}

/// Replace a JSON file without ever leaving a half-written one behind.
pub fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    let temp = path.with_extension("json.tmp");
    let write = || -> io::Result<()> {
        let mut file = fs::File::create(&temp)?;
        serde_json::to_writer_pretty(&mut file, value)?;
        file.write_all(b"\n")?;
        file.sync_all()?;
        fs::rename(&temp, path)?;
        // Make the rename itself durable.
        if let Some(parent) = path.parent() {
            fs::File::open(parent)?.sync_all()?;
        }
        Ok(())
    };
    write().map_err(|e| io_error("write", path, e))
}
