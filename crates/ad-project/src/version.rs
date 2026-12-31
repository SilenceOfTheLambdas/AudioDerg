//! Saving over a library sound. Nothing is overwritten on disk: the sound is
//! pointed at new audio, and what it was is kept as a version.

use ad_core::{
    AppError, AssetVersion, ClipSource, EditOp, ErrorCode, MAX_SONG_FRAMES, Result, Song,
    SoundUpdate,
};
use rusqlite::{OptionalExtension, params};

use crate::library::Generated;
use crate::project::{Project, database_error};

const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/// What an asset plays: everything a version keeps.
struct Content {
    source: String,
    generation: Option<String>,
    edits: String,
    loop_points: (Option<u32>, Option<u32>),
}

/// Give every clip of this sound its new length. A clip that played the whole
/// sound goes on playing the whole of it, as far as the next clip allows;
/// the returned number is how many could not.
fn refit(song: &mut Song, id: &str, before: u32, after: u32) -> u32 {
    let mut cut = 0;
    for track in &mut song.tracks {
        track.clips.sort_by_key(|c| c.start);
        let starts: Vec<u32> = track.clips.iter().map(|c| c.start).collect();
        for (index, clip) in track.clips.iter_mut().enumerate() {
            if !matches!(&clip.source, ClipSource::Asset { id: used } if used == id) {
                continue;
            }
            if clip.source_in == 0 && clip.length == before {
                let next = starts.get(index + 1).copied().unwrap_or(MAX_SONG_FRAMES);
                clip.length = after.min(next.saturating_sub(clip.start)).max(1);
                cut += u32::from(clip.length < after);
            } else {
                // A trimmed clip keeps its trim while there is sound there.
                if clip.source_in >= after {
                    clip.source_in = 0;
                }
                clip.length = clip.length.min(after - clip.source_in).max(1);
            }
        }
    }
    cut
}

impl Project {
    fn content(&self, id: &str) -> Result<(u32, Content)> {
        self.db
            .query_row(
                "SELECT revision, source_id, generation_id, edits_json, loop_start, loop_end
                 FROM asset WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |r| {
                    Ok((
                        r.get(0)?,
                        Content {
                            source: r.get(1)?,
                            generation: r.get(2)?,
                            edits: r.get(3)?,
                            loop_points: (r.get(4)?, r.get(5)?),
                        },
                    ))
                },
            )
            .optional()
            .map_err(database_error)?
            .ok_or_else(|| {
                AppError::new(
                    ErrorCode::InvalidInput,
                    "That sound is no longer in the project.",
                )
            })
    }

    /// Point the asset at `next`, keep what it was, and fit its clips. Must
    /// run inside a transaction. Returns how many clips had no room.
    fn replace(&self, id: &str, next: &Content, before: u32) -> Result<u32> {
        let (revision, old) = self.content(id)?;
        self.db
            .execute(
                &format!(
                    "INSERT INTO asset_version (asset_id, revision, source_id, generation_id,
                     edits_json, loop_start, loop_end, replaced_at)
                     VALUES (?1,?2,?3,?4,?5,?6,?7,{NOW})"
                ),
                params![
                    id,
                    revision,
                    old.source,
                    old.generation,
                    old.edits,
                    old.loop_points.0,
                    old.loop_points.1
                ],
            )
            .and_then(|_| {
                self.db.execute(
                    &format!(
                        "UPDATE asset SET source_id=?2, generation_id=?3, edits_json=?4,
                         loop_start=?5, loop_end=?6, revision=revision+1, updated_at={NOW}
                         WHERE id=?1"
                    ),
                    params![
                        id,
                        next.source,
                        next.generation,
                        next.edits,
                        next.loop_points.0,
                        next.loop_points.1
                    ],
                )
            })
            .map_err(database_error)?;
        let after = self.asset(id)?.frames;
        let mut song = self.song()?;
        let unchanged = song.clone();
        let cut = refit(&mut song, id, before, after);
        if song != unchanged {
            self.write_song(song)?;
        }
        Ok(cut)
    }

    /// Save a sound over the asset `id`, everywhere it is used.
    pub fn update_generated(&mut self, id: &str, sound: &Generated<'_>) -> Result<SoundUpdate> {
        let current = self.asset(id)?;
        let plays_itself = sound
            .request
            .graph
            .as_ref()
            .is_some_and(|g| g.sample_ids().any(|sample| sample == id));
        if plays_itself {
            return Err(AppError::new(
                ErrorCode::InvalidInput,
                "This sound uses itself as a sample. Use Save as new instead.",
            ));
        }
        // Positions in the old audio mean nothing in the new; the rest of the
        // library's edits still apply.
        let edits: Vec<EditOp> = current
            .edits
            .iter()
            .copied()
            .filter(|e| !matches!(e, EditOp::Trim { .. }))
            .collect();
        let trim_cleared = edits.len() < current.edits.len();
        let (source, generation) =
            self.write_generated(&crate::library::SavedSound::from(sound))?;
        let cut = self.transaction(|| {
            self.record_generated(
                &source,
                &generation,
                &crate::library::SavedSound::from(sound),
            )?;
            let next = Content {
                source: source.clone(),
                generation: Some(generation.clone()),
                edits: serde_json::to_string(&edits).map_err(database_error)?,
                loop_points: (None, None),
            };
            self.replace(id, &next, current.frames)
        })?;
        Ok(SoundUpdate {
            asset: self.asset(id)?,
            cut,
            trim_cleared,
        })
    }

    /// Earlier versions of a sound, the latest first.
    pub fn versions(&self, id: &str) -> Result<Vec<AssetVersion>> {
        let mut statement = self
            .db
            .prepare(
                "SELECT revision, replaced_at FROM asset_version WHERE asset_id = ?1
                 ORDER BY revision DESC",
            )
            .map_err(database_error)?;
        statement
            .query_map([id], |r| {
                Ok(AssetVersion {
                    revision: r.get(0)?,
                    replaced_at: r.get(1)?,
                })
            })
            .and_then(Iterator::collect)
            .map_err(database_error)
    }

    /// Bring an earlier version back. What it replaces becomes a version too.
    pub fn restore_version(&mut self, id: &str, revision: u32) -> Result<SoundUpdate> {
        let before = self.asset(id)?.frames;
        let cut = self.transaction(|| {
            let next = self
                .db
                .query_row(
                    "SELECT source_id, generation_id, edits_json, loop_start, loop_end
                     FROM asset_version WHERE asset_id = ?1 AND revision = ?2",
                    params![id, revision],
                    |r| {
                        Ok(Content {
                            source: r.get(0)?,
                            generation: r.get(1)?,
                            edits: r.get(2)?,
                            loop_points: (r.get(3)?, r.get(4)?),
                        })
                    },
                )
                .optional()
                .map_err(database_error)?
                .ok_or_else(|| {
                    AppError::new(ErrorCode::InvalidInput, "That version is no longer there.")
                })?;
            self.replace(id, &next, before)
        })?;
        Ok(SoundUpdate {
            asset: self.asset(id)?,
            cut,
            trim_cleared: false,
        })
    }
}
