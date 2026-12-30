//! Soundscapes: writing, saving and handing them to the arrangement. Playing
//! and keeping them is in `audio`.

use ad_core::{Chord, Mood, Result, Scene, SceneRequest, Song};
use tauri::State;

use crate::commands::Session;

#[tauri::command(async)]
pub fn scene(session: State<'_, Session>) -> Result<Option<Scene>> {
    session.with_project(|p| p.scene())
}

#[tauri::command(async)]
pub fn save_scene(
    session: State<'_, Session>,
    expected_session: String,
    scene: Scene,
) -> Result<Scene> {
    session.with_session(&expected_session, |p| p.save_scene(scene.clone()))
}

#[tauri::command(async)]
pub fn new_scene(request: SceneRequest) -> Result<Scene> {
    ad_media::write_scene(request)
}

#[tauri::command(async)]
pub fn new_chords(mood: Mood, seed: u32) -> Vec<Chord> {
    ad_media::new_chords(mood, seed)
}

/// The song with the soundscape added as tracks. The caller saves it, so it
/// can be undone like any other edit.
#[tauri::command(async)]
pub fn scene_to_song(song: Song, scene: Scene) -> Result<Song> {
    ad_media::add_scene(&song.validated()?, &scene.validated()?)
}
