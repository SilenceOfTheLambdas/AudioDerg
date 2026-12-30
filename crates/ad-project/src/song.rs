//! The project's arrangement: stored as one JSON document, mixed here so that
//! playback and export share it.

use std::collections::BTreeSet;
use std::sync::Arc;

use ad_core::{
    AppError, ClipSource, ErrorCode, ExportRecord, ExportSettings, Instrument, Pattern, Result,
    Song,
};
use ad_media::Sounds;
use rusqlite::OptionalExtension;

use crate::library::{media_error, sound_name_template};
use crate::project::{Project, database_error};

/// Asset ids used by clips and by the pads of the given patterns.
pub fn sound_ids<'a>(
    patterns: impl IntoIterator<Item = &'a Pattern>,
    clips: Option<&'a Song>,
) -> BTreeSet<&'a str> {
    let pads = patterns
        .into_iter()
        .flat_map(|p| &p.parts)
        .filter_map(|part| match &part.instrument {
            Instrument::Sample { asset_id } => Some(asset_id.as_str()),
            _ => None,
        });
    let direct = clips
        .into_iter()
        .flat_map(|s| &s.tracks)
        .flat_map(|t| &t.clips)
        .filter_map(|c| match &c.source {
            ClipSource::Asset { id } => Some(id.as_str()),
            ClipSource::Pattern { .. } => None,
        });
    pads.chain(direct).collect()
}

impl Project {
    pub fn song(&self) -> Result<Song> {
        let json: Option<String> = self
            .db
            .query_row("SELECT json FROM song WHERE id=1", [], |r| r.get(0))
            .optional()
            .map_err(database_error)?;
        match json {
            None => Ok(Song::default()),
            // Never replace an unreadable arrangement with an empty one.
            Some(json) => serde_json::from_str(&json).map_err(|e| {
                AppError::new(ErrorCode::Database, "The arrangement could not be read.").detail(e)
            }),
        }
    }

    pub fn save_song(&mut self, song: Song) -> Result<Song> {
        let song = song.validated()?;
        let json = serde_json::to_string(&song).map_err(database_error)?;
        self.db
            .execute(
                "INSERT INTO song (id, json) VALUES (1, ?1)
                 ON CONFLICT (id) DO UPDATE SET json = excluded.json",
                [json],
            )
            .map_err(database_error)?;
        Ok(song)
    }

    /// Take a deleted sound out of the arrangement.
    pub(crate) fn remove_from_song(&mut self, asset_id: &str) -> Result<()> {
        let mut song = self.song()?;
        let used = sound_ids(&song.patterns, Some(&song)).contains(asset_id);
        if !used {
            return Ok(());
        }
        for track in &mut song.tracks {
            track
                .clips
                .retain(|c| !matches!(&c.source, ClipSource::Asset { id } if id == asset_id));
        }
        for pattern in &mut song.patterns {
            pattern.parts.retain(
                |p| !matches!(&p.instrument, Instrument::Sample { asset_id: id } if id == asset_id),
            );
        }
        self.save_song(song).map(|_| ())
    }

    fn load_sounds(&self, ids: BTreeSet<&str>) -> Result<Sounds> {
        ids.into_iter()
            .map(|id| Ok((id.to_string(), Arc::new(self.render_asset(id)?))))
            .collect()
    }

    /// Render `what` and save it as a file: `song` (the whole mix), `region`
    /// (the loop region) or `pattern:<id>` (one pass of a pattern). `wrap`
    /// folds sounds ringing past the end of the region back to its start.
    pub fn export_song(
        &mut self,
        settings: &ExportSettings,
        what: &str,
        wrap: bool,
    ) -> Result<ExportRecord> {
        let invalid = |message: &str| AppError::new(ErrorCode::InvalidInput, message);
        let song = self.song()?;
        let pattern = what
            .strip_prefix("pattern:")
            .map(|id| {
                song.patterns
                    .iter()
                    .find(|p| p.id == id)
                    .ok_or_else(|| invalid("That pattern no longer exists."))
            })
            .transpose()?;
        let loop_region = match what {
            "region" => Some(
                song.loop_region
                    .ok_or_else(|| invalid("Set a loop region first."))?,
            ),
            _ => None,
        };
        if pattern.is_none() && what != "song" && what != "region" {
            return Err(invalid("That cannot be exported."));
        }
        if pattern.is_none() && song.frames() == 0 {
            return Err(invalid("There is nothing in the arrangement to export."));
        }
        let label = match (pattern, loop_region) {
            (Some(pattern), _) => pattern.name.as_str(),
            (None, Some(_)) => "loop",
            (None, None) => "mixdown",
        };
        let folder = self.export_folder(&settings.folder)?;
        let stem = sound_name_template(settings)
            .replace("{project}", self.name())
            .replace("{asset}", label)
            .replace("{variation}", "");
        let (audio, looped) = match pattern {
            Some(pattern) => {
                let sounds = self.load_sounds(sound_ids([pattern], None))?;
                let audio =
                    ad_media::render_pattern(pattern, song.tempo, song.beats_per_bar, &sounds);
                (audio, true)
            }
            None => {
                let sounds = self.load_sounds(sound_ids(&song.patterns, Some(&song)))?;
                match loop_region {
                    Some(range) => (ad_media::mix_region(&song, &sounds, range, wrap), true),
                    None => (ad_media::mix(&song, &sounds), false),
                }
            }
        };
        // A loop is marked to repeat from end to end.
        let points = looped.then(|| (0, audio.frames() as u32));
        let written =
            ad_media::export(&audio, points, settings, &folder, &stem).map_err(media_error);
        self.record_export("song", what, settings, &folder, written)
    }
}
