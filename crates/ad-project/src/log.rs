//! A local file of what went wrong, for reporting odd behaviour. Nothing in it
//! leaves the machine.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// The log is set aside, replacing the one before, once it reaches this size.
const MAX_BYTES: u64 = 512 * 1024;
const MAX_MESSAGE: usize = 2000;

/// Add one line. Failing to write is ignored: there is nowhere left to say so.
pub fn append_log(path: &Path, message: &str) {
    if fs::metadata(path).is_ok_and(|m| m.len() >= MAX_BYTES) {
        let _ = fs::rename(path, path.with_extension("old.log"));
    }
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let line: String = message
        .chars()
        .take(MAX_MESSAGE)
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{} {line}", utc(seconds));
    }
}

/// `2026-12-31T10:00:00Z` from seconds since 1970.
fn utc(seconds: u64) -> String {
    let (days, rest) = (seconds / 86_400, seconds % 86_400);
    // Howard Hinnant's civil-from-days, with years starting in March.
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + u64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        rest / 3600,
        rest / 60 % 60,
        rest % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_are_dated_and_the_file_stays_small() -> Result<(), Box<dyn std::error::Error>> {
        assert_eq!(utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(utc(1_709_251_199), "2024-02-29T23:59:59Z");
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("errors.log");
        append_log(&path, "one\ntwo");
        assert!(fs::read_to_string(&path)?.ends_with("Z one two\n"));
        fs::write(&path, vec![b'x'; MAX_BYTES as usize])?;
        append_log(&path, "after");
        assert!(fs::read_to_string(&path)?.ends_with("Z after\n"));
        assert!(dir.path().join("errors.old.log").is_file());
        Ok(())
    }
}
