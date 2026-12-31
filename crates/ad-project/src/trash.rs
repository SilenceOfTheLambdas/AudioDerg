//! Deleting library sounds, and getting them back.

use std::fs;
use std::path::PathBuf;

use ad_core::{
    AppError, AssetUsage, ClipSource, ErrorCode, Instrument, Part, Restored, Result, Song,
    SongClip, TrashedSound,
};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};

use crate::fsutil::io_error;
use crate::project::{Project, database_error};

/// Most parts a pattern may hold.
const MAX_PARTS: usize = 16;

/// What deleting a sound took out of the arrangement.
#[derive(Default, Serialize, Deserialize)]
struct Removed {
    /// With the id of the track each was on.
    clips: Vec<(String, SongClip)>,
    /// With the id of the pattern and the row each was in.
    pads: Vec<(String, usize, Part)>,
}

fn uses(clip: &SongClip, asset_id: &str) -> bool {
    matches!(&clip.source, ClipSource::Asset { id } if id == asset_id)
}

fn plays(part: &Part, asset_id: &str) -> bool {
    matches!(&part.instrument, Instrument::Sample { asset_id: id } if id == asset_id)
}

/// Take every use of a sound out of `song`.
fn take(song: &mut Song, asset_id: &str) -> Removed {
    let mut removed = Removed::default();
    for track in &mut song.tracks {
        track.clips.retain(|clip| {
            let used = uses(clip, asset_id);
            if used {
                removed.clips.push((track.id.clone(), clip.clone()));
            }
            !used
        });
    }
    for pattern in &mut song.patterns {
        let mut row = 0;
        pattern.parts.retain(|part| {
            let used = plays(part, asset_id);
            if used {
                removed.pads.push((pattern.id.clone(), row, part.clone()));
            }
            row += 1;
            !used
        });
    }
    removed
}

/// Put back what still has room. Nothing added since is moved or replaced.
fn put_back(song: &mut Song, removed: Removed) -> Restored {
    let mut report = Restored::default();
    for (track_id, clip) in removed.clips {
        let end = clip.start.saturating_add(clip.length);
        let free = |c: &SongClip| end <= c.start || clip.start >= c.start.saturating_add(c.length);
        match song.tracks.iter_mut().find(|t| t.id == track_id) {
            Some(track) if track.clips.iter().all(free) => {
                track.clips.push(clip);
                track.clips.sort_by_key(|c| c.start);
                report.restored += 1;
            }
            _ => report.skipped += 1,
        }
    }
    for (pattern_id, row, part) in removed.pads {
        match song.patterns.iter_mut().find(|p| p.id == pattern_id) {
            Some(pattern) if pattern.parts.len() < MAX_PARTS => {
                pattern.parts.insert(row.min(pattern.parts.len()), part);
                report.restored += 1;
            }
            _ => report.skipped += 1,
        }
    }
    report
}

impl Project {
    /// Where a sound is used in the arrangement.
    pub fn asset_usage(&self, id: &str) -> Result<AssetUsage> {
        let mut song = self.song()?;
        let tracks: Vec<String> = song
            .tracks
            .iter()
            .filter(|t| t.clips.iter().any(|c| uses(c, id)))
            .map(|t| t.name.clone())
            .collect();
        let patterns = song
            .patterns
            .iter()
            .filter(|p| p.parts.iter().any(|part| plays(part, id)))
            .map(|p| p.name.clone())
            .collect();
        let clips = take(&mut song, id).clips.len() as u32;
        Ok(AssetUsage {
            clips,
            tracks,
            patterns,
        })
    }

    /// Remove an asset and its uses in the arrangement. Its audio moves to the
    /// project's `trash` folder once nothing else needs it.
    pub fn delete_asset(&mut self, id: &str) -> Result<()> {
        let (source, path) = self.source_file(id, false)?;
        self.transaction(|| {
            let mut song = self.song()?;
            let removed = take(&mut song, id);
            if !removed.clips.is_empty() || !removed.pads.is_empty() {
                let json = serde_json::to_string(&removed).map_err(database_error)?;
                self.db
                    .execute(
                        "INSERT OR REPLACE INTO removed_use (asset_id, json) VALUES (?1, ?2)",
                        [id, &json],
                    )
                    .map_err(database_error)?;
                self.write_song(song)?;
            }
            self.db
                .execute(
                    "UPDATE asset SET deleted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?1",
                    [id],
                )
                .map_err(database_error)
        })?;
        // Only once that is recorded. If the move fails the file stays where it
        // was, and restoring looks in both places.
        let in_use: u32 = self
            .db
            .query_row(
                // Another sound's earlier version may still need the file.
                "SELECT (SELECT count(*) FROM asset WHERE source_id=?1 AND deleted_at IS NULL)
                      + (SELECT count(*) FROM asset_version v JOIN asset a ON a.id = v.asset_id
                         WHERE v.source_id=?1 AND a.deleted_at IS NULL AND a.source_id<>?1)",
                [&source],
                |r| r.get(0),
            )
            .map_err(database_error)?;
        if in_use == 0
            && path.is_file()
            && let Some(target) = self.trashed(&path)
        {
            fs::rename(&path, &target).map_err(|e| io_error("move", &path, e))?;
        }
        Ok(())
    }

    /// Deleted sounds whose audio is still here, the latest first.
    pub fn trash(&self) -> Result<Vec<TrashedSound>> {
        let mut statement = self
            .db
            .prepare(
                "SELECT a.id, a.name, s.path FROM asset a JOIN source s ON s.id = a.source_id
                 WHERE a.deleted_at IS NOT NULL ORDER BY a.deleted_at DESC, a.id DESC",
            )
            .map_err(database_error)?;
        let rows: Vec<(String, String, String)> = statement
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .and_then(Iterator::collect)
            .map_err(database_error)?;
        Ok(rows
            .into_iter()
            .filter(|(.., path)| {
                let path = self.dir.join(path);
                path.is_file() || self.trashed(&path).is_some_and(|p| p.is_file())
            })
            .map(|(id, name, _)| TrashedSound { id, name })
            .collect())
    }

    /// Bring a deleted sound back, and what it was taken out of where there
    /// is still room.
    pub fn restore_asset(&mut self, id: &str) -> Result<Restored> {
        let (_, path) = self.source_file(id, true)?;
        if !path.is_file() {
            let held = self.trashed(&path).filter(|p| p.is_file()).ok_or_else(|| {
                AppError::new(
                    ErrorCode::Io,
                    "Its audio file is no longer in the project's trash.",
                )
            })?;
            fs::rename(&held, &path).map_err(|e| io_error("move", &held, e))?;
        }
        self.transaction(|| {
            let json: Option<String> = self
                .db
                .query_row(
                    "SELECT json FROM removed_use WHERE asset_id=?1",
                    [id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(database_error)?;
            let mut report = Restored::default();
            if let Some(json) = json {
                let removed = serde_json::from_str(&json).map_err(database_error)?;
                let mut song = self.song()?;
                report = put_back(&mut song, removed);
                if report.restored > 0 {
                    self.write_song(song)?;
                }
                self.db
                    .execute("DELETE FROM removed_use WHERE asset_id=?1", [id])
                    .map_err(database_error)?;
            }
            self.db
                .execute("UPDATE asset SET deleted_at=NULL WHERE id=?1", [id])
                .map_err(database_error)?;
            Ok(report)
        })
    }

    /// An asset's source id and file, whether or not it has been deleted.
    fn source_file(&self, id: &str, deleted: bool) -> Result<(String, PathBuf)> {
        self.db
            .query_row(
                "SELECT a.source_id, s.path FROM asset a JOIN source s ON s.id = a.source_id
                 WHERE a.id = ?1 AND (a.deleted_at IS NOT NULL) = ?2",
                rusqlite::params![id, deleted],
                |r| Ok((r.get(0)?, self.dir.join(r.get::<_, String>(1)?))),
            )
            .optional()
            .map_err(database_error)?
            .ok_or_else(|| AppError::new(ErrorCode::InvalidInput, "That sound is no longer there."))
    }

    fn trashed(&self, source: &std::path::Path) -> Option<PathBuf> {
        Some(self.dir.join("trash").join(source.file_name()?))
    }
}
