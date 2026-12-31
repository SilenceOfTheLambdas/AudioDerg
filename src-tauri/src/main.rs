mod audio;
mod commands;
mod library;
mod mcp;
mod scene;
mod song;
#[cfg(target_os = "linux")]
mod titlebar;

use std::sync::Mutex;

use ad_project::AppStore;
use tauri::Manager;

fn main() {
    let mut args = std::env::args_os().skip(1);
    // Anything after it, such as the socket path older setups gave, is ignored.
    if args.next().as_deref() == Some(std::ffi::OsStr::new("--mcp")) {
        if let Err(e) = mcp::socket_path().and_then(|path| mcp::serve(&path)) {
            eprintln!("MCP: {e}");
        }
        return;
    }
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
            let (log, report) = (store.log_path(), std::panic::take_hook());
            std::panic::set_hook(Box::new(move |panic| {
                ad_project::append_log(&log, &format!("panic: {panic}"));
                report(panic);
            }));
            let settings = store.settings();
            app.manage(audio::Audio::new(ad_engine::Engine::new(
                settings.audio_device,
                settings.buffer_size,
                settings.volume,
            )));
            app.manage(library::Drops::default());
            app.manage(commands::Session {
                store,
                access: mcp::Access::default(),
                project: Mutex::new(None),
                default_folder: documents
                    .map(|d| d.join(ad_core::APP_NAME).to_string_lossy().into_owned())
                    .unwrap_or_default(),
            });
            app.state::<commands::Session>().reopen_last();
            // Install native decorations before the first show.
            let window = app
                .get_webview_window("main")
                .ok_or("missing main window")?;
            #[cfg(target_os = "linux")]
            titlebar::install(&window.gtk_window()?)?;
            window.show()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                library::dropped(window.app_handle(), paths.clone());
            }
        })
        .invoke_handler(tauri::generate_handler![
            mcp::grant_mcp,
            mcp::clients::mcp_setup,
            mcp::clients::mcp_register,
            mcp::clients::mcp_unregister,
            mcp::revoke_mcp,
            mcp::mcp_reply,
            audio::describe_sound,
            commands::app_state,
            commands::log_error,
            commands::draft,
            commands::save_draft,
            commands::create_project,
            commands::open_project,
            commands::close_project,
            commands::save_project,
            commands::save_project_as,
            commands::reveal_project,
            commands::set_description,
            commands::forget_recent,
            commands::update_settings,
            commands::pick_folder,
            audio::list_presets,
            audio::generate,
            audio::play,
            audio::sound_graph,
            audio::save_variation,
            audio::save_design,
            audio::waveform,
            library::watch_drops,
            library::pick_audio_files,
            library::import_files,
            library::library,
            library::update_asset,
            library::set_edits,
            library::split_asset,
            library::asset_versions,
            library::restore_version,
            audio::save_sound,
            audio::add_builtin,
            library::delete_asset,
            library::asset_usage,
            library::restore_asset,
            library::relink_asset,
            library::recover_orphans,
            library::create_collection,
            library::delete_collection,
            library::export_assets,
            library::preview_exports,
            library::export_history,
            library::reveal_export,
            audio::pause_playback,
            audio::resume_playback,
            audio::stop_playback,
            audio::set_loop,
            audio::watch_transport,
            audio::audio_devices,
            audio::test_tone,
            audio::song_info,
            song::song,
            song::save_song,
            song::instruments,
            song::compose_loop,
            song::export_song,
            audio::scene_info,
            audio::keep_scene,
            scene::scene,
            scene::save_scene,
            scene::new_scene,
            scene::new_chords,
            scene::scene_to_song,
        ])
        .run(tauri::generate_context!())
        .expect("AudioDerg could not start");
}
