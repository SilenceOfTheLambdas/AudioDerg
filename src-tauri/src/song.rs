//! The arrangement: reading, saving, generating and exporting it. Playing it is
//! in `audio`.

use ad_core::{ComposeRequest, ExportRecord, ExportSettings, Result, Song};
use ad_dsp::SynthPreset;
use tauri::State;

use crate::commands::Session;

#[tauri::command(async)]
pub fn song(session: State<'_, Session>) -> Result<Song> {
    session.with_project(|p| p.song())
}

#[tauri::command(async)]
pub fn save_song(
    session: State<'_, Session>,
    expected_session: String,
    song: Song,
) -> Result<Song> {
    session.with_session(&expected_session, |p| p.save_song(song.clone()))
}

#[tauri::command(async)]
pub fn instruments() -> Vec<SynthPreset> {
    ad_dsp::synth_presets()
}

/// The song with a generated loop added. The caller saves it, so it can be
/// undone like any other edit.
#[tauri::command(async)]
pub fn compose_loop(song: Song, request: ComposeRequest) -> Result<Song> {
    ad_media::add_loop(&song.validated()?, request)
}

#[tauri::command(async)]
pub fn export_song(
    session: State<'_, Session>,
    expected_session: String,
    settings: ExportSettings,
    what: String,
    wrap: bool,
) -> Result<ExportRecord> {
    session.with_session(&expected_session, |p| p.export_song(&settings, &what, wrap))
}
