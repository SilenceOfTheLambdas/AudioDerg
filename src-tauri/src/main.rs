mod audio;
mod commands;

use std::sync::Mutex;

use ad_project::AppStore;
use tauri::Manager;

fn main() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    // Never part of a normal build. Even then it listens only when
    // TAURI_WEBDRIVER_PORT is set.
    #[cfg(feature = "e2e")]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());
    builder
        .setup(|app| {
            // The override keeps automated tests away from the user's settings.
            let config = match std::env::var_os("AUDIODERG_CONFIG_DIR") {
                Some(dir) => dir.into(),
                None => app.path().app_config_dir()?,
            };
            let documents = app.path().document_dir().ok();
            let store = AppStore::new(config)?;
            let settings = store.settings();
            app.manage(audio::Audio::new(ad_engine::Engine::new(
                settings.audio_device,
                settings.buffer_size,
                settings.volume,
            )));
            app.manage(commands::Session {
                store,
                project: Mutex::new(None),
                default_folder: documents
                    .map(|d| d.join(ad_core::APP_NAME).to_string_lossy().into_owned())
                    .unwrap_or_default(),
            });
            app.state::<commands::Session>().reopen_last();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_state,
            commands::create_project,
            commands::open_project,
            commands::close_project,
            commands::save_project,
            commands::set_description,
            commands::forget_recent,
            commands::update_settings,
            commands::pick_folder,
            audio::list_presets,
            audio::generate,
            audio::play_variation,
            audio::pause_playback,
            audio::resume_playback,
            audio::stop_playback,
            audio::set_loop,
            audio::watch_transport,
            audio::audio_devices,
            audio::test_tone,
        ])
        .run(tauri::generate_context!())
        .expect("AudioDerg could not start");
}
