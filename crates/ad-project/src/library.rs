//! Assets and their audio. Source files are written once and never changed;
//! everything done to an asset is a row in the database.

use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

use ad_core::{
    AppError, Asset, AssetDetails, AssetKind, Collection, EditOp, ErrorCode, ExportRecord,
    ExportSettings, GenerateRequest, Library, Origin, Result,
};
use ad_media::{Audio, MediaError, RATE};
use rusqlite::{OptionalExtension, Row, params};
use sha2::{Digest, Sha256};

use crate::fsutil::io_error;
use crate::project::{Project, database_error};

const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/// A generated sound about to be saved.
pub struct Generated<'a> {
    pub audio: &'a Audio,
    pub request: &'a GenerateRequest,
    pub variation: u32,
    /// The fully resolved recipe, for reference and reproduction.
    pub recipe: serde_json::Value,
    pub engine_version: u32,
    pub name: &'a str,
    pub category: &'a str,
}

/// How a generated sound was made. Soundscapes have no request or variation.
#[derive(serde::Serialize, serde::Deserialize)]
struct Record {
    #[serde(default)]
    request: Option<GenerateRequest>,
    #[serde(default)]
    variation: Option<u32>,
    recipe: serde_json::Value,
}

/// Anything made here that is about to become an asset.
pub(crate) struct SavedSound<'a> {
    pub audio: &'a Audio,
    pub request: Option<&'a GenerateRequest>,
    pub variation: Option<u32>,
    pub recipe: serde_json::Value,
    pub seed: Option<u32>,
    pub engine_version: u32,
    pub name: &'a str,
    pub kind: AssetKind,
    pub category: &'a str,
}

struct NewSource<'a> {
    id: &'a str,
    path: &'a str,
    format: &'a str,
    audio: &'a Audio,
    origin: Origin,
    original_filename: Option<&'a str>,
}

pub(crate) fn sound_name_template(settings: &ExportSettings) -> &str {
    match settings.name_template.trim() {
        "" => "{project}_{asset}_{variation}",
        chosen => chosen,
    }
}

fn new_id() -> String {
    uuid::Uuid::now_v7().to_string()
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::InvalidInput, message)
}

fn no_asset() -> AppError {
    invalid("That asset is no longer in the project.")
}

pub(crate) fn media_error(error: MediaError) -> AppError {
    match error {
        MediaError::Unsupported(reason) => invalid(reason),
        other => {
            AppError::new(ErrorCode::Io, "The audio file could not be processed.").detail(other)
        }
    }
}

fn hash_file(path: &Path) -> Result<String> {
    let mut file = File::open(path).map_err(|e| io_error("read", path, e))?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 1 << 16];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|e| io_error("read", path, e))?;
        if read == 0 {
            break;
        }
        hash.update(&buffer[..read]);
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Length at 48 kHz once the edits have been applied, without decoding.
fn edited_frames(source_frames: u64, source_rate: u32, edits: &[EditOp]) -> u32 {
    let mut frames = (source_frames * u64::from(RATE)).div_ceil(u64::from(source_rate.max(1)));
    for edit in edits {
        if let EditOp::Trim { start, end } = *edit {
            let end = u64::from(end).min(frames);
            frames = end - u64::from(start).min(end);
        }
    }
    u32::try_from(frames).unwrap_or(u32::MAX)
}

fn text<T: serde::Serialize>(value: T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_default()
}

fn parse<T: serde::de::DeserializeOwned>(column: usize, value: String) -> rusqlite::Result<T> {
    serde_json::from_value(serde_json::Value::String(value)).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(column, rusqlite::types::Type::Text, Box::new(e))
    })
}

const SELECT: &str = "SELECT a.id, a.name, a.type, a.category, a.favourite, a.edits_json,
  a.loop_start, a.loop_end, a.licence, a.attribution, a.licence_url, a.terms_note, a.created_at,
  s.path, s.format, s.sample_rate, s.channels, s.frames, s.origin, s.original_filename,
  g.recipe_json
  FROM asset a JOIN source s ON s.id = a.source_id
  LEFT JOIN generation g ON g.id = a.generation_id
  WHERE a.deleted_at IS NULL";

fn json_column<T: serde::de::DeserializeOwned>(column: usize, value: &str) -> rusqlite::Result<T> {
    serde_json::from_str(value).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(column, rusqlite::types::Type::Text, Box::new(e))
    })
}

impl Project {
    fn row(&self, row: &Row<'_>) -> rusqlite::Result<Asset> {
        let edits: Vec<EditOp> = json_column(5, &row.get::<_, String>(5)?)?;
        let rate: u32 = row.get(15)?;
        let record = row
            .get::<_, Option<String>>(20)?
            .map(|j| json_column::<Record>(20, &j))
            .transpose()?;
        Ok(Asset {
            id: row.get(0)?,
            details: AssetDetails {
                name: row.get(1)?,
                kind: parse(2, row.get(2)?)?,
                category: row.get(3)?,
                favourite: row.get(4)?,
                tags: Vec::new(),
                collections: Vec::new(),
                licence: row.get(8)?,
                attribution: row.get(9)?,
                licence_url: row.get(10)?,
                terms_note: row.get(11)?,
            },
            origin: parse(18, row.get(18)?)?,
            format: row.get(14)?,
            sample_rate: rate,
            channels: row.get(16)?,
            frames: edited_frames(row.get::<_, u32>(17)?.into(), rate, &edits),
            edits,
            loop_start: row.get(6)?,
            loop_end: row.get(7)?,
            original_filename: row.get(19)?,
            variation: record.as_ref().and_then(|r| r.variation),
            request: record.and_then(|r| r.request),
            created_at: row.get(12)?,
            missing: !self.dir.join(row.get::<_, String>(13)?).is_file(),
        })
    }

    fn strings(&self, sql: &str, id: &str) -> Result<Vec<String>> {
        let mut statement = self.db.prepare_cached(sql).map_err(database_error)?;
        statement
            .query_map([id], |r| r.get(0))
            .and_then(Iterator::collect)
            .map_err(database_error)
    }

    fn labelled(&self, mut asset: Asset) -> Result<Asset> {
        asset.details.tags = self.strings(
            "SELECT t.name FROM tag t JOIN asset_tag a ON a.tag_id = t.id
             WHERE a.asset_id = ?1 ORDER BY t.name",
            &asset.id,
        )?;
        asset.details.collections = self.strings(
            "SELECT collection_id FROM collection_asset WHERE asset_id = ?1",
            &asset.id,
        )?;
        Ok(asset)
    }

    pub fn asset(&self, id: &str) -> Result<Asset> {
        let sql = format!("{SELECT} AND a.id = ?1");
        let asset = self
            .db
            .query_row(&sql, [id], |r| self.row(r))
            .optional()
            .map_err(database_error)?
            .ok_or_else(no_asset)?;
        self.labelled(asset)
    }

    /// Every asset, newest first.
    pub fn library(&self) -> Result<Library> {
        let sql = format!("{SELECT} ORDER BY a.created_at DESC, a.id DESC");
        let mut statement = self.db.prepare(&sql).map_err(database_error)?;
        let rows: Vec<Asset> = statement
            .query_map([], |r| self.row(r))
            .and_then(Iterator::collect)
            .map_err(database_error)?;
        let assets = rows
            .into_iter()
            .map(|a| self.labelled(a))
            .collect::<Result<_>>()?;
        let mut statement = self
            .db
            .prepare("SELECT id, name FROM collection ORDER BY name COLLATE NOCASE")
            .map_err(database_error)?;
        let collections = statement
            .query_map([], |r| {
                Ok(Collection {
                    id: r.get(0)?,
                    name: r.get(1)?,
                })
            })
            .and_then(Iterator::collect)
            .map_err(database_error)?;
        Ok(Library {
            assets,
            collections,
            orphans: self.orphans()?.len() as u32,
        })
    }

    fn insert_source(&self, source: &NewSource<'_>) -> Result<()> {
        let sql = format!(
            "INSERT INTO source (id, path, sha256, format, sample_rate, channels, frames, origin,
             original_filename, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,{NOW})"
        );
        self.db
            .execute(
                &sql,
                params![
                    source.id,
                    source.path,
                    hash_file(&self.dir.join(source.path))?,
                    source.format,
                    source.audio.rate,
                    source.audio.channels,
                    source.audio.frames() as u64 as i64,
                    text(source.origin),
                    source.original_filename,
                ],
            )
            .map_err(database_error)?;
        Ok(())
    }

    fn insert_asset(
        &self,
        source: &str,
        generation: Option<&str>,
        details: &AssetDetails,
        edits: &[EditOp],
    ) -> Result<String> {
        let id = new_id();
        let edits = serde_json::to_string(edits).map_err(|e| invalid(e.to_string()))?;
        let sql = format!(
            "INSERT INTO asset (id, source_id, generation_id, name, type, edits_json, created_at,
             updated_at) VALUES (?1,?2,?3,?4,?5,?6,{NOW},{NOW})"
        );
        self.db
            .execute(
                &sql,
                params![
                    id,
                    source,
                    generation,
                    details.name,
                    text(details.kind),
                    edits
                ],
            )
            .map_err(database_error)?;
        self.write_details(&id, details)?;
        Ok(id)
    }

    fn write_details(&self, id: &str, details: &AssetDetails) -> Result<()> {
        let name = details.name.trim();
        if name.is_empty() || name.chars().count() > 120 {
            return Err(invalid("A name needs 1 to 120 characters."));
        }
        let sql = format!(
            "UPDATE asset SET name=?2, type=?3, category=?4, favourite=?5, licence=?6,
             attribution=?7, licence_url=?8, terms_note=?9, updated_at={NOW}
             WHERE id=?1 AND deleted_at IS NULL"
        );
        let changed = self
            .db
            .execute(
                &sql,
                params![
                    id,
                    name,
                    text(details.kind),
                    details.category.trim(),
                    details.favourite,
                    details.licence.trim(),
                    details.attribution.trim(),
                    details.licence_url.trim(),
                    details.terms_note.trim(),
                ],
            )
            .map_err(database_error)?;
        if changed == 0 {
            return Err(no_asset());
        }
        self.db
            .execute("DELETE FROM asset_tag WHERE asset_id = ?1", [id])
            .map_err(database_error)?;
        for tag in details
            .tags
            .iter()
            .map(|t| t.trim())
            .filter(|t| !t.is_empty())
        {
            self.db
                .execute("INSERT OR IGNORE INTO tag (name) VALUES (?1)", [tag])
                .and_then(|_| {
                    self.db.execute(
                        "INSERT OR IGNORE INTO asset_tag SELECT ?1, id FROM tag WHERE name = ?2",
                        [id, tag],
                    )
                })
                .map_err(database_error)?;
        }
        self.db
            .execute("DELETE FROM collection_asset WHERE asset_id = ?1", [id])
            .map_err(database_error)?;
        for collection in &details.collections {
            self.db
                .execute(
                    "INSERT OR IGNORE INTO collection_asset
                     SELECT id, ?1 FROM collection WHERE id = ?2",
                    [id, collection],
                )
                .map_err(database_error)?;
        }
        Ok(())
    }

    /// Run several statements as one: all of them happen or none.
    fn transaction<T>(&self, work: impl FnOnce() -> Result<T>) -> Result<T> {
        let transaction = self.db.unchecked_transaction().map_err(database_error)?;
        let value = work()?;
        transaction.commit().map_err(database_error)?;
        Ok(value)
    }

    pub fn update_details(&mut self, id: &str, details: &AssetDetails) -> Result<Asset> {
        self.transaction(|| self.write_details(id, details))?;
        self.asset(id)
    }

    pub fn set_edits(
        &mut self,
        id: &str,
        edits: &[EditOp],
        loop_points: Option<(u32, u32)>,
    ) -> Result<Asset> {
        if edits.len() > 1000 {
            return Err(invalid("Too many edits on one asset."));
        }
        let current = self.asset(id)?;
        let (rate, source_frames) = self.source_length(id)?;
        let frames = edited_frames(source_frames, rate, edits);
        if frames == 0 && current.frames > 0 {
            return Err(invalid("That edit would leave no audio."));
        }
        let loop_points = loop_points
            .map(|(start, end)| (start.min(frames), end.min(frames)))
            .filter(|(start, end)| start < end);
        let json = serde_json::to_string(edits).map_err(|e| invalid(e.to_string()))?;
        let sql = format!(
            "UPDATE asset SET edits_json=?2, loop_start=?3, loop_end=?4, updated_at={NOW} WHERE id=?1"
        );
        self.db
            .execute(
                &sql,
                params![id, json, loop_points.map(|p| p.0), loop_points.map(|p| p.1)],
            )
            .map_err(database_error)?;
        self.asset(id)
    }

    fn source_length(&self, id: &str) -> Result<(u32, u64)> {
        self.db
            .query_row(
                "SELECT s.sample_rate, s.frames FROM asset a JOIN source s ON s.id = a.source_id
                 WHERE a.id = ?1",
                [id],
                |r| Ok((r.get(0)?, r.get::<_, i64>(1)?.max(0) as u64)),
            )
            .map_err(database_error)
    }

    fn source_of(&self, id: &str) -> Result<(String, Option<String>, PathBuf, String)> {
        self.db
            .query_row(
                "SELECT a.source_id, a.generation_id, s.path, s.sha256
                 FROM asset a JOIN source s ON s.id = a.source_id
                 WHERE a.id = ?1 AND a.deleted_at IS NULL",
                [id],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        self.dir.join(r.get::<_, String>(2)?),
                        r.get(3)?,
                    ))
                },
            )
            .optional()
            .map_err(database_error)?
            .ok_or_else(no_asset)
    }

    /// Where an asset's source file should be, for decoding off the project lock.
    pub fn source_path(&self, id: &str) -> Result<PathBuf> {
        let path = self.source_of(id)?.2;
        if !path.is_file() {
            return Err(AppError::new(
                ErrorCode::Io,
                "The audio file for this asset is missing. Use Relink to find it.",
            ));
        }
        Ok(path)
    }

    /// The asset as it sounds: source decoded at 48 kHz with its edits applied.
    pub fn render_asset(&self, id: &str) -> Result<Audio> {
        let asset = self.asset(id)?;
        let audio = ad_media::decode(&self.source_path(id)?)
            .and_then(|a| ad_media::resample(&a, RATE))
            .map_err(media_error)?;
        Ok(ad_media::apply(&audio, &asset.edits))
    }

    pub fn save_generated(&mut self, sound: &Generated<'_>) -> Result<Asset> {
        let id = self.add_generated(&SavedSound {
            audio: sound.audio,
            request: Some(sound.request),
            variation: Some(sound.variation),
            recipe: sound.recipe.clone(),
            seed: Some(sound.request.seed),
            engine_version: sound.engine_version,
            name: sound.name,
            kind: AssetKind::Sfx,
            category: sound.category,
        })?;
        self.asset(&id)
    }

    pub(crate) fn add_generated(&mut self, sound: &SavedSound<'_>) -> Result<String> {
        let source = new_id();
        let relative = format!("sources/{source}.wav");
        let temporary = self.dir.join(format!("sources/{source}.part"));
        ad_media::write_wav(&temporary, sound.audio, ad_core::SampleDepth::Float32, None)
            .map_err(media_error)?;
        fs::rename(&temporary, self.dir.join(&relative))
            .map_err(|e| io_error("write", &temporary, e))?;
        let record = serde_json::to_string(&Record {
            request: sound.request.cloned(),
            variation: sound.variation,
            recipe: sound.recipe.clone(),
        })
        .map_err(|e| invalid(e.to_string()))?;
        let details = AssetDetails {
            name: sound.name.into(),
            kind: sound.kind,
            category: sound.category.into(),
            favourite: false,
            tags: Vec::new(),
            collections: Vec::new(),
            licence: String::new(),
            attribution: String::new(),
            licence_url: String::new(),
            terms_note: "Generated on this computer by AudioDerg; no third-party audio.".into(),
        };
        let id = self.transaction(|| {
            self.insert_source(&NewSource {
                id: &source,
                path: &relative,
                format: "wav",
                audio: sound.audio,
                origin: Origin::Procedural,
                original_filename: None,
            })?;
            let generation = new_id();
            let sql = format!(
                "INSERT INTO generation (id, kind, recipe_json, seed, engine_version, created_at)
                 VALUES (?1,'procedural',?2,?3,?4,{NOW})"
            );
            self.db
                .execute(
                    &sql,
                    params![generation, record, sound.seed, sound.engine_version],
                )
                .map_err(database_error)?;
            self.insert_asset(&source, Some(&generation), &details, &[])
        })?;
        Ok(id)
    }

    /// Copy an outside file into the project. The original is only read.
    pub fn import(&mut self, path: &Path) -> Result<Asset> {
        let extension = path
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .filter(|e| ["wav", "flac", "ogg", "mp3"].contains(&e.as_str()))
            .ok_or_else(|| invalid("Only WAV, FLAC, OGG Vorbis and MP3 files can be imported."))?;
        let source = new_id();
        let relative = format!("sources/{source}.{extension}");
        let temporary = self.dir.join(format!("sources/{source}.part"));
        let target = self.dir.join(&relative);
        // Check the copy, so what is stored is what was validated.
        let copied = (|| {
            let size = fs::metadata(path)
                .map_err(|e| io_error("read", path, e))?
                .len();
            if size > ad_media::MAX_BYTES {
                return Err(invalid("Larger than the 500 MB limit."));
            }
            fs::copy(path, &temporary).map_err(|e| io_error("copy", path, e))?;
            let audio = ad_media::decode(&temporary).map_err(media_error)?;
            fs::rename(&temporary, &target).map_err(|e| io_error("write", &target, e))?;
            Ok(audio)
        })();
        let audio = match copied {
            Ok(audio) => audio,
            Err(error) => {
                // Ignored: the import error is the one to report.
                let _ = fs::remove_file(&temporary);
                return Err(error);
            }
        };
        let original = path.file_name().map(|n| n.to_string_lossy().into_owned());
        self.register(&source, &relative, &extension, &audio, original.as_deref())
    }

    fn register(
        &mut self,
        source: &str,
        relative: &str,
        format: &str,
        audio: &Audio,
        original: Option<&str>,
    ) -> Result<Asset> {
        let name: String = original
            .and_then(|f| Path::new(f).file_stem())
            .map(|s| s.to_string_lossy().trim().chars().take(120).collect())
            .filter(|s: &String| !s.is_empty())
            .unwrap_or_else(|| "Imported sound".into());
        let details = AssetDetails {
            name,
            kind: AssetKind::Sfx,
            category: String::new(),
            favourite: false,
            tags: Vec::new(),
            collections: Vec::new(),
            licence: String::new(),
            attribution: String::new(),
            licence_url: String::new(),
            terms_note: String::new(),
        };
        let id = self.transaction(|| {
            self.insert_source(&NewSource {
                id: source,
                path: relative,
                format,
                audio,
                origin: Origin::Import,
                original_filename: original,
            })?;
            self.insert_asset(source, None, &details, &[])
        })?;
        self.asset(&id)
    }

    /// Two new assets sharing the source, one each side of `at`. The original stays.
    pub fn split(&mut self, id: &str, at: u32) -> Result<(Asset, Asset)> {
        let asset = self.asset(id)?;
        if at == 0 || at >= asset.frames {
            return Err(invalid("Split somewhere inside the sound."));
        }
        let (source, generation, ..) = self.source_of(id)?;
        let part = |number: u8, start: u32, end: u32| {
            let mut edits = asset.edits.clone();
            edits.push(EditOp::Trim { start, end });
            let mut details = asset.details.clone();
            details.name = format!(
                "{} {number}",
                details.name.chars().take(117).collect::<String>()
            );
            self.insert_asset(&source, generation.as_deref(), &details, &edits)
        };
        let (first, second) =
            self.transaction(|| Ok((part(1, 0, at)?, part(2, at, asset.frames)?)))?;
        Ok((self.asset(&first)?, self.asset(&second)?))
    }

    /// Remove an asset. Its audio moves to the project's `trash` folder once
    /// nothing else uses it.
    pub fn delete_asset(&mut self, id: &str) -> Result<()> {
        let (source, _, path, _) = self.source_of(id)?;
        let sql = format!("UPDATE asset SET deleted_at={NOW} WHERE id=?1");
        self.db.execute(&sql, [id]).map_err(database_error)?;
        self.remove_from_song(id)?;
        let in_use: u32 = self
            .db
            .query_row(
                "SELECT count(*) FROM asset WHERE source_id=?1 AND deleted_at IS NULL",
                [&source],
                |r| r.get(0),
            )
            .map_err(database_error)?;
        if in_use == 0
            && path.is_file()
            && let Some(name) = path.file_name()
        {
            let target = self.dir.join("trash").join(name);
            fs::rename(&path, &target).map_err(|e| io_error("move", &path, e))?;
        }
        Ok(())
    }

    /// Restore a missing source from a file with exactly the same contents.
    pub fn relink(&mut self, id: &str, found: &Path) -> Result<Asset> {
        let (_, _, path, sha256) = self.source_of(id)?;
        if hash_file(found)? != sha256 {
            return Err(invalid("That is not the same audio file."));
        }
        if !path.is_file() {
            fs::copy(found, &path).map_err(|e| io_error("copy", found, e))?;
        }
        self.asset(id)
    }

    /// Audio in `sources` that no row mentions, for example after a crash
    /// between writing a file and recording it.
    fn orphans(&self) -> Result<Vec<PathBuf>> {
        let folder = self.dir.join("sources");
        let mut known = self
            .db
            .prepare("SELECT 1 FROM source WHERE path = ?1")
            .map_err(database_error)?;
        let mut orphans = Vec::new();
        for entry in fs::read_dir(&folder).map_err(|e| io_error("read", &folder, e))? {
            let path = entry.map_err(|e| io_error("read", &folder, e))?.path();
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !name.ends_with(".part")
                && !known
                    .exists([format!("sources/{name}")])
                    .map_err(database_error)?
            {
                orphans.push(path);
            }
        }
        orphans.sort();
        Ok(orphans)
    }

    /// Turn every readable orphan back into an asset. Unreadable ones are left alone.
    pub fn recover_orphans(&mut self) -> Result<u32> {
        let mut recovered = 0;
        for path in self.orphans()? {
            let Ok(audio) = ad_media::decode(&path) else {
                continue;
            };
            let (Some(name), Some(format)) = (
                path.file_name().and_then(|n| n.to_str()),
                path.extension().and_then(|e| e.to_str()),
            ) else {
                continue;
            };
            self.register(
                &new_id(),
                &format!("sources/{name}"),
                format,
                &audio,
                Some(name),
            )?;
            recovered += 1;
        }
        Ok(recovered)
    }

    pub fn create_collection(&mut self, name: &str) -> Result<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 60 {
            return Err(invalid("A collection name needs 1 to 60 characters."));
        }
        self.db
            .execute(
                "INSERT INTO collection (id, name) VALUES (?1, ?2)",
                [&new_id(), name],
            )
            .map_err(database_error)?;
        Ok(())
    }

    /// The assets in it stay in the library.
    pub fn delete_collection(&mut self, id: &str) -> Result<()> {
        self.db
            .execute("DELETE FROM collection WHERE id = ?1", [id])
            .map_err(database_error)?;
        Ok(())
    }

    pub(crate) fn export_folder(&self, chosen: &str) -> Result<PathBuf> {
        if chosen.trim().is_empty() {
            return Ok(self.dir.join("exports"));
        }
        let folder = PathBuf::from(chosen.trim());
        let climbs = folder
            .components()
            .any(|c| c == std::path::Component::ParentDir);
        if !folder.is_absolute() || climbs {
            return Err(invalid("Choose a full folder path to export to."));
        }
        let resolved = folder.canonicalize().unwrap_or_else(|_| folder.clone());
        let project = self.dir.canonicalize().unwrap_or_else(|_| self.dir.clone());
        // Exports must never land where they could replace project files.
        if resolved.starts_with(&project) && !resolved.starts_with(project.join("exports")) {
            return Err(invalid(
                "Inside the project, export only into its exports folder.",
            ));
        }
        Ok(folder)
    }

    fn export_stem(&self, asset: &Asset, settings: &ExportSettings) -> String {
        let template = sound_name_template(settings);
        let variation = asset
            .variation
            .map(|v| (v + 1).to_string())
            .unwrap_or_default();
        template
            .replace("{project}", self.name())
            .replace("{asset}", &asset.details.name)
            .replace("{variation}", &variation)
    }

    /// Predict filenames using the encoder's own sanitisation and collision rules.
    /// A batch must never replace one of its own earlier files.
    pub fn preview_exports(
        &self,
        ids: &[String],
        settings: &ExportSettings,
    ) -> Result<Vec<(String, bool)>> {
        let folder = self.export_folder(&settings.folder)?;
        let mut reserved = std::collections::HashSet::new();
        let mut names = Vec::new();
        for (i, id) in ids.iter().enumerate() {
            let asset = self.asset(id)?;
            let stem = self.export_stem(&asset, &Self::numbered(settings, i));
            let path = ad_media::export_path(&folder, &stem, settings, &reserved);
            let exists = path.symlink_metadata().is_ok();
            let name = path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            if !reserved.insert(path) {
                return Err(invalid(
                    "Two sounds would replace the same file. Add {index} to the name or turn off Replace.",
                ));
            }
            names.push((name, exists));
        }
        Ok(names)
    }

    /// Resolve the position once so history and retries retain the original number.
    pub fn numbered(settings: &ExportSettings, index: usize) -> ExportSettings {
        let mut numbered = settings.clone();
        numbered.name_template = settings
            .name_template
            .replace("{index}", &format!("{:02}", index + 1));
        numbered
    }

    /// Render and write one asset. A failure is recorded and returned as such.
    pub fn export_asset(&mut self, id: &str, settings: &ExportSettings) -> Result<ExportRecord> {
        let asset = self.asset(id)?;
        let folder = self.export_folder(&settings.folder)?;
        let stem = self.export_stem(&asset, settings);
        let loop_points = asset.loop_start.zip(asset.loop_end);
        let written = self.render_asset(id).and_then(|audio| {
            ad_media::export(&audio, loop_points, settings, &folder, &stem).map_err(media_error)
        });
        self.record_export("asset", id, settings, &folder, written)
    }

    pub(crate) fn record_export(
        &mut self,
        subject_type: &str,
        subject_id: &str,
        settings: &ExportSettings,
        folder: &Path,
        written: Result<PathBuf>,
    ) -> Result<ExportRecord> {
        let (path, error) = match written {
            Ok(path) => (path.to_string_lossy().into_owned(), None),
            Err(e) => (
                folder.to_string_lossy().into_owned(),
                Some(
                    e.detail
                        .map_or(e.message.clone(), |d| format!("{} {d}", e.message)),
                ),
            ),
        };
        let record = new_id();
        let json = serde_json::to_string(settings).map_err(|e| invalid(e.to_string()))?;
        let status = if error.is_none() { "ok" } else { "failed" };
        let sql = format!(
            "INSERT INTO export_record (id, subject_type, subject_id, settings_json, path, status,
             error, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,{NOW})"
        );
        self.db
            .execute(
                &sql,
                params![record, subject_type, subject_id, json, path, status, error],
            )
            .map_err(database_error)?;
        self.exports()?
            .into_iter()
            .find(|e| e.id == record)
            .ok_or_else(no_asset)
    }

    /// Newest first.
    pub fn exports(&self) -> Result<Vec<ExportRecord>> {
        let mut statement = self
            .db
            .prepare(
                "SELECT e.id, e.subject_id, coalesce(a.name, CASE e.subject_id WHEN 'song' THEN 'Mixdown'
                 WHEN 'region' THEN 'Loop region' ELSE 'Pattern' END), e.settings_json, e.path, e.error,
                 e.created_at FROM export_record e LEFT JOIN asset a ON a.id = e.subject_id
                 ORDER BY e.created_at DESC, e.id DESC LIMIT 200",
            )
            .map_err(database_error)?;
        statement
            .query_map([], |r| {
                Ok(ExportRecord {
                    id: r.get(0)?,
                    asset_id: r.get(1)?,
                    asset_name: r.get(2)?,
                    settings: json_column(3, &r.get::<_, String>(3)?)?,
                    path: r.get(4)?,
                    error: r.get(5)?,
                    created_at: r.get(6)?,
                })
            })
            .and_then(Iterator::collect)
            .map_err(database_error)
    }
}
