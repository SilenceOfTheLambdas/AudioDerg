//! Asset library, editing and export commands.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use ad_core::{
    AppError, Asset, AssetDetails, AssetUsage, AssetVersion, EditOp, ErrorCode, ExportRecord,
    ExportSettings, ImportReport, Library, Rejected, Restored, Result, SoundUpdate,
};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::commands::Session;

/// Where the result of files dropped on the window is reported.
#[derive(Default)]
pub struct Drops(Mutex<Option<(String, Channel<ImportReport>)>>);

fn import(session: &Session, expected: &str, paths: &[PathBuf]) -> ImportReport {
    let mut report = ImportReport::default();
    for path in paths {
        // One lock per file, so a long batch does not freeze everything else.
        match session.with_session(expected, |p| p.import(path)) {
            Ok(asset) => report.imported.push(asset.id),
            Err(error) => report.rejected.push(Rejected {
                file: path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                reason: error.message,
            }),
        }
    }
    report
}

/// Called when files are dropped on the window.
pub fn dropped(app: &AppHandle, paths: Vec<PathBuf>) {
    // Capture the destination before spawning, without waiting for the database lock on the UI thread.
    let drops = app.state::<Drops>();
    let Some((expected, channel)) = drops.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    else {
        return;
    };
    let app = app.clone();
    std::thread::spawn(move || {
        let report = import(&app.state::<Session>(), &expected, &paths);
        let _ = channel.send(report);
    });
}

#[tauri::command(async)]
pub fn watch_drops(
    drops: State<'_, Drops>,
    expected_session: String,
    channel: Channel<ImportReport>,
) {
    *drops.0.lock().unwrap_or_else(|e| e.into_inner()) = Some((expected_session, channel));
}

#[tauri::command(async)]
pub fn pick_audio_files(app: AppHandle) -> Vec<String> {
    app.dialog()
        .file()
        .add_filter("Audio", &["wav", "flac", "ogg", "mp3"])
        .blocking_pick_files()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

#[tauri::command(async)]
pub fn import_files(
    session: State<'_, Session>,
    expected_session: String,
    paths: Vec<String>,
) -> ImportReport {
    let paths: Vec<PathBuf> = paths.iter().map(|p| PathBuf::from(p.trim())).collect();
    import(&session, &expected_session, &paths)
}

#[tauri::command(async)]
pub fn library(session: State<'_, Session>) -> Result<Library> {
    session.with_project(|p| p.library())
}

#[tauri::command(async)]
pub fn update_asset(
    session: State<'_, Session>,
    id: String,
    details: AssetDetails,
) -> Result<Asset> {
    session.with_project(|p| p.update_details(&id, &details))
}

#[tauri::command(async)]
pub fn set_edits(
    session: State<'_, Session>,
    expected_session: String,
    id: String,
    edits: Vec<EditOp>,
    loop_points: Option<(u32, u32)>,
) -> Result<Asset> {
    session.with_session(&expected_session, |p| p.set_edits(&id, &edits, loop_points))
}

#[tauri::command(async)]
pub fn asset_versions(session: State<'_, Session>, id: String) -> Result<Vec<AssetVersion>> {
    session.with_project(|p| p.versions(&id))
}

#[tauri::command(async)]
pub fn restore_version(
    session: State<'_, Session>,
    id: String,
    revision: u32,
    expected_session: String,
) -> Result<SoundUpdate> {
    session.with_session(&expected_session, |p| p.restore_version(&id, revision))
}

#[tauri::command(async)]
pub fn split_asset(
    session: State<'_, Session>,
    expected_session: String,
    id: String,
    at: u32,
) -> Result<()> {
    session.with_session(&expected_session, |p| p.split(&id, at).map(drop))
}

#[tauri::command(async)]
pub fn delete_asset(session: State<'_, Session>, id: String) -> Result<()> {
    session.with_project(|p| p.delete_asset(&id))
}

#[tauri::command(async)]
pub fn asset_usage(session: State<'_, Session>, id: String) -> Result<AssetUsage> {
    session.with_project(|p| p.asset_usage(&id))
}

#[tauri::command(async)]
pub fn restore_asset(
    session: State<'_, Session>,
    expected_session: String,
    id: String,
) -> Result<Restored> {
    session.with_session(&expected_session, |p| p.restore_asset(&id))
}

/// Ask for the lost file. `false` if the user cancelled.
#[tauri::command(async)]
pub fn relink_asset(app: AppHandle, session: State<'_, Session>, id: String) -> Result<bool> {
    let picked = app
        .dialog()
        .file()
        .blocking_pick_file()
        .and_then(|f| f.into_path().ok());
    match picked {
        Some(path) => session.with_project(|p| p.relink(&id, &path)).map(|_| true),
        None => Ok(false),
    }
}

#[tauri::command(async)]
pub fn recover_orphans(session: State<'_, Session>) -> Result<u32> {
    session.with_project(|p| p.recover_orphans())
}

#[tauri::command(async)]
pub fn create_collection(session: State<'_, Session>, name: String) -> Result<()> {
    session.with_project(|p| p.create_collection(&name))
}

#[tauri::command(async)]
pub fn delete_collection(session: State<'_, Session>, id: String) -> Result<()> {
    session.with_project(|p| p.delete_collection(&id))
}

#[tauri::command(async)]
pub fn preview_exports(
    session: State<'_, Session>,
    expected_session: String,
    ids: Vec<String>,
    settings: ExportSettings,
) -> Result<Vec<(String, bool)>> {
    session.with_session(&expected_session, |p| p.preview_exports(&ids, &settings))
}

#[tauri::command(async)]
pub fn export_assets(
    session: State<'_, Session>,
    expected_session: String,
    ids: Vec<String>,
    settings: ExportSettings,
) -> Result<Vec<ExportRecord>> {
    if settings.replace && ids.len() > 1 {
        return session.with_session(&expected_session, |p| {
            p.preview_exports(&ids, &settings)?;
            ids.iter()
                .enumerate()
                .map(|(i, id)| p.export_asset(id, &ad_project::Project::numbered(&settings, i)))
                .collect()
        });
    }
    ids.iter()
        .enumerate()
        .map(|(i, id)| {
            session.with_session(&expected_session, |p| {
                p.export_asset(id, &ad_project::Project::numbered(&settings, i))
            })
        })
        .collect()
}

#[tauri::command(async)]
pub fn export_history(session: State<'_, Session>) -> Result<Vec<ExportRecord>> {
    session.with_project(|p| p.exports())
}

/// Open the folder of a past export. Only paths the project recorded.
#[tauri::command(async)]
pub fn reveal_export(session: State<'_, Session>, id: String) -> Result<()> {
    let record = session
        .with_project(|p| p.exports())?
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| AppError::new(ErrorCode::InvalidInput, "That export is not listed."))?;
    let folder = Path::new(&record.path)
        .parent()
        .filter(|f| f.is_dir())
        .ok_or_else(|| AppError::new(ErrorCode::Io, "The export folder no longer exists."))?;
    open_folder(folder)
}

/// Show a folder in the desktop's file manager.
pub fn open_folder(folder: &Path) -> Result<()> {
    std::process::Command::new("xdg-open")
        .arg(folder)
        .spawn()
        .map(|mut child| {
            // Collect the exit status so no zombie is left.
            std::thread::spawn(move || child.wait());
        })
        .map_err(|e| AppError::new(ErrorCode::Io, "Could not open the folder.").detail(e))
}
