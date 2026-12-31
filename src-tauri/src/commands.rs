//! The whole surface the UI can reach. Every command is `async` so that file and
//! database work stays off the UI thread.

use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use ad_core::{AppError, AppSettings, AppState, ErrorCode, Result};
use ad_project::{AppStore, Project};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::audio::Audio;

pub struct Session {
    pub store: AppStore,
    pub access: crate::mcp::Access,
    pub project: Mutex<Option<Project>>,
    pub default_folder: String,
}

impl Session {
    fn project(&self) -> MutexGuard<'_, Option<Project>> {
        // A panic elsewhere must not make the project unusable.
        self.project.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn state(&self) -> Result<AppState> {
        let (project, project_session) = {
            let open = self.project();
            let project = open.as_ref();
            (
                project.map(Project::info).transpose()?,
                project.map(|p| p.session_id().to_owned()),
            )
        };
        let mut settings = self.store.settings();
        if settings.project_folder.is_empty() {
            settings.project_folder.clone_from(&self.default_folder);
        }
        Ok(AppState {
            version: env!("CARGO_PKG_VERSION").into(),
            project,
            project_session,
            recents: self.store.recents(),
            settings,
            error_log: self.store.log_path().to_string_lossy().into_owned(),
        })
    }

    /// Make `project` the open one and put it at the top of the recent list.
    fn adopt(&self, project: Project) -> Result<AppState> {
        let info = project.info()?;
        self.store.remember(&info.name, &info.path)?;
        {
            let mut open = self.project();
            self.access.revoke();
            *open = Some(project);
        }
        self.state()
    }

    /// Best effort at start-up: a project that will not open stays in the
    /// recent list, where opening it shows the reason.
    pub fn reopen_last(&self) {
        if !self.store.settings().reopen_last_project {
            return;
        }
        if let Some(last) = self.store.recents().first().filter(|r| !r.missing)
            && let Ok(project) = Project::open(Path::new(&last.path))
        {
            *self.project() = Some(project);
        }
    }

    /// Check the handle and write under the same lock. A persistent project ID
    /// would also match edits left over from a previous opening of the project.
    pub fn with_session<T>(
        &self,
        expected: &str,
        action: impl FnOnce(&mut Project) -> Result<T>,
    ) -> Result<T> {
        self.with_project(|project| {
            if project.session_id() != expected {
                return Err(AppError::new(
                    ErrorCode::NoProject,
                    "The open project changed.",
                ));
            }
            action(project)
        })
    }

    pub fn with_project<T>(&self, action: impl FnOnce(&mut Project) -> Result<T>) -> Result<T> {
        match self.project().as_mut() {
            Some(project) => action(project),
            None => Err(AppError::new(ErrorCode::NoProject, "No project is open.")),
        }
    }
}

/// Note something that went wrong in the webview.
#[tauri::command(async)]
pub fn log_error(session: State<'_, Session>, message: String) {
    ad_project::append_log(&session.store.log_path(), &message);
}

#[tauri::command(async)]
pub fn draft(session: State<'_, Session>, key: String) -> Result<Option<String>> {
    session.with_project(|p| p.draft(&key))
}

#[tauri::command(async)]
pub fn save_draft(
    session: State<'_, Session>,
    expected_session: String,
    key: String,
    json: String,
) -> Result<()> {
    session.with_session(&expected_session, |p| p.save_draft(&key, &json))
}

#[tauri::command(async)]
pub fn app_state(session: State<'_, Session>) -> Result<AppState> {
    session.state()
}

#[tauri::command(async)]
pub fn create_project(
    session: State<'_, Session>,
    parent: String,
    name: String,
) -> Result<AppState> {
    let project = Project::create(Path::new(parent.trim()), &name)?;
    session.adopt(project)
}

#[tauri::command(async)]
pub fn open_project(session: State<'_, Session>, path: String) -> Result<AppState> {
    let path = Path::new(path.trim());
    // Opening the project that is already open would trip over our own lock.
    if session.project().as_ref().is_some_and(|p| p.path() == path) {
        return session.state();
    }
    let project = Project::open(path)?;
    session.adopt(project)
}

#[tauri::command(async)]
pub fn close_project(session: State<'_, Session>) -> Result<AppState> {
    {
        let mut open = session.project();
        if let Some(project) = open.as_ref() {
            project.checkpoint()?;
            session.access.revoke();
            *open = None;
        }
    }
    session.state()
}

#[tauri::command(async)]
pub fn save_project(session: State<'_, Session>, expected_session: String) -> Result<()> {
    session.with_session(&expected_session, |p| p.checkpoint())
}

#[tauri::command(async)]
pub fn save_project_as(
    session: State<'_, Session>,
    parent: String,
    name: String,
    expected_session: String,
) -> Result<AppState> {
    let copy = session.with_session(&expected_session, |p| {
        p.save_copy(Path::new(parent.trim()), &name)
    })?;
    session.adopt(copy)
}

#[tauri::command(async)]
pub fn reveal_project(session: State<'_, Session>) -> Result<()> {
    let folder = session.with_project(|p| Ok(p.path().to_owned()))?;
    crate::library::open_folder(&folder)
}

#[tauri::command(async)]
pub fn set_description(
    session: State<'_, Session>,
    expected_session: String,
    description: String,
) -> Result<AppState> {
    session.with_session(&expected_session, |p| p.set_description(&description))?;
    session.state()
}

#[tauri::command(async)]
pub fn forget_recent(session: State<'_, Session>, path: String) -> Result<AppState> {
    session.store.forget(&path)?;
    session.state()
}

#[tauri::command(async)]
pub fn update_settings(
    session: State<'_, Session>,
    audio: State<'_, Audio>,
    settings: AppSettings,
) -> Result<AppState> {
    session.store.save_settings(settings)?;
    // Read back, so the engine gets the validated values.
    let saved = session.store.settings();
    audio
        .engine
        .configure(saved.audio_device, saved.buffer_size);
    audio.engine.set_volume(saved.volume);
    session.state()
}

/// The dialog runs here so the UI needs no dialog or filesystem permission.
#[tauri::command(async)]
pub fn pick_folder(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .blocking_pick_folder()
        .and_then(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_song_writes_cannot_follow_a_switch_or_reopen() -> Result<()> {
        let dir = tempfile::tempdir().expect("temporary directory");
        let session = Session {
            store: AppStore::new(dir.path().join("config"))?,
            access: crate::mcp::Access::default(),
            project: Mutex::new(None),
            default_folder: String::new(),
        };
        let a = Project::create(dir.path(), "A")?;
        let path = a.path().to_owned();
        let first = session.adopt(a)?.project_session.expect("open session");
        let save = |tempo| {
            session.with_session(&first, |p| {
                p.save_song(ad_core::Song {
                    tempo,
                    ..Default::default()
                })
            })
        };
        save(110.0)?;
        session.adopt(Project::create(dir.path(), "B")?)?;
        let before = session.with_project(|p| p.song())?;
        assert!(save(120.0).is_err());
        assert_eq!(session.with_project(|p| p.song())?, before);
        let reopened = session.adopt(Project::open(&path)?)?;
        assert_ne!(reopened.project_session.as_ref(), Some(&first));
        assert!(save(130.0).is_err());
        assert_eq!(session.with_project(|p| p.song())?.tempo, 110.0);
        Ok(())
    }
}
