//! The project's soundscape, stored as one JSON document like the arrangement,
//! and keeping a render of it in the library.

use ad_core::{AppError, Asset, AssetKind, ErrorCode, Result, Scene};
use ad_media::Audio;
use rusqlite::OptionalExtension;

use crate::library::SavedSound;
use crate::project::{Project, database_error};

impl Project {
    /// `None` until one has been made.
    pub fn scene(&self) -> Result<Option<Scene>> {
        let json: Option<String> = self
            .db
            .query_row("SELECT json FROM scene WHERE id=1", [], |r| r.get(0))
            .optional()
            .map_err(database_error)?;
        // Never treat an unreadable one as missing, which would replace it.
        json.map(|json| {
            serde_json::from_str(&json).map_err(|e| {
                AppError::new(ErrorCode::Database, "The soundscape could not be read.").detail(e)
            })
        })
        .transpose()
    }

    pub fn save_scene(&mut self, scene: Scene) -> Result<Scene> {
        let scene = scene.validated()?;
        let json = serde_json::to_string(&scene).map_err(database_error)?;
        self.db
            .execute(
                "INSERT INTO scene (id, json) VALUES (1, ?1)
                 ON CONFLICT (id) DO UPDATE SET json = excluded.json",
                [json],
            )
            .map_err(database_error)?;
        Ok(scene)
    }

    /// Keep a soundscape exactly as it sounds, as music in the library. A
    /// looped one gets loop points around all of it.
    pub fn keep_scene(
        &mut self,
        audio: &Audio,
        scene: &Scene,
        engine_version: u32,
        name: &str,
    ) -> Result<Asset> {
        let recipe = serde_json::to_value(scene).map_err(database_error)?;
        let id = self.add_generated(&SavedSound {
            audio,
            request: None,
            variation: None,
            recipe,
            seed: None,
            engine_version,
            name,
            kind: AssetKind::Music,
            category: "Soundscape",
        })?;
        if scene.looped {
            let frames = audio.frames() as u32;
            self.set_edits(&id, &[], Some((0, frames)))
        } else {
            self.asset(&id)
        }
    }
}
