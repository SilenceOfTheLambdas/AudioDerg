//! One local grant for one open project. The desktop owns the session and
//! handles one call at a time. The stdio process has no project API of its own.
//!
//! The socket has one fixed place in a folder only this user can enter, so that
//! a client is set up once. It exists only while access is on.
pub mod clients;
mod protocol;
pub use protocol::serve;

use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

use ad_core::{AppError, ErrorCode, Result};
use serde_json::{Value, json};
use tauri::{State, ipc::Channel};

use crate::commands::Session;

const TIMEOUT: Duration = Duration::from_secs(45);
const MAX_REPLY: u64 = 1_048_576;

#[derive(Default)]
pub struct Access(Mutex<Option<Grant>>);

struct Grant {
    socket: PathBuf,
    active: Arc<AtomicBool>,
    replies: mpsc::SyncSender<(u64, Value)>,
}

impl Drop for Grant {
    fn drop(&mut self) {
        self.active.store(false, Ordering::Release);
        let _ = std::fs::remove_file(&self.socket);
    }
}

impl Access {
    pub fn revoke(&self) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).take();
    }
}

#[tauri::command(async)]
pub fn grant_mcp(
    session: State<'_, Session>,
    project_id: String,
    edit: bool,
    channel: Channel<Value>,
) -> Result<()> {
    session.with_project(|project| {
        if project.info()?.id != project_id {
            return Err(denied());
        }
        let mut grant = session.access.0.lock().unwrap_or_else(|e| e.into_inner());
        // The old one gives up the socket first.
        *grant = None;
        let next = socket_path()
            .and_then(|path| start(path, edit, channel))
            .map_err(|e| {
                let message = if e.kind() == io::ErrorKind::AddrInUse {
                    "Another AudioDerg window has MCP access on. Turn it off there first."
                } else {
                    "Could not create the local MCP connection."
                };
                AppError::new(ErrorCode::Io, message)
            })?;
        *grant = Some(next);
        Ok(())
    })
}

/// Where the app listens and the helper looks. Clients may start the helper with
/// few variables set, so the usual runtime folder is worked out without them.
#[cfg(unix)]
pub fn socket_path() -> io::Result<PathBuf> {
    use std::os::unix::fs::MetadataExt;
    // A test run keeps to itself.
    if let Some(dir) = std::env::var_os("AUDIODERG_CONFIG_DIR") {
        return Ok(PathBuf::from(dir).join("mcp/mcp.sock"));
    }
    let runtime = match std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from) {
        Some(dir) if dir.is_absolute() => dir,
        _ => PathBuf::from(format!(
            "/run/user/{}",
            std::fs::metadata("/proc/self")?.uid()
        )),
    };
    Ok(runtime.join("audioderg/mcp.sock"))
}

#[cfg(not(unix))]
pub fn socket_path() -> io::Result<PathBuf> {
    Err(io::ErrorKind::Unsupported.into())
}

#[tauri::command]
pub fn revoke_mcp(session: State<'_, Session>) {
    session.access.revoke();
}

fn denied() -> AppError {
    AppError::new(ErrorCode::InvalidInput, "The MCP session has ended.")
}

#[tauri::command]
pub fn mcp_reply(session: State<'_, Session>, id: u64, result: Value) -> Result<()> {
    let active = session.access.0.lock().unwrap_or_else(|e| e.into_inner());
    active
        .as_ref()
        .ok_or_else(denied)?
        .replies
        .try_send((id, result))
        .map_err(|_| denied())
}

#[cfg(unix)]
fn listen(path: &Path) -> io::Result<std::os::unix::net::UnixListener> {
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    use std::os::unix::net::{UnixListener, UnixStream};
    let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)?;
    // Refused unless the folder is ours: only its owner may change the mode.
    if !std::fs::symlink_metadata(dir)?.is_dir() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
    if UnixStream::connect(path).is_ok() {
        return Err(io::ErrorKind::AddrInUse.into());
    }
    // Left behind by an app that did not get to tidy up.
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
        _ => {}
    }
    let listener = UnixListener::bind(path)?;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    listener.set_nonblocking(true)?;
    Ok(listener)
}

#[cfg(unix)]
fn start(path: PathBuf, edit: bool, channel: Channel<Value>) -> io::Result<Grant> {
    let listener = listen(&path)?;
    let (replies, receive) = mpsc::sync_channel(1);
    let active = Arc::new(AtomicBool::new(true));
    let live = active.clone();
    std::thread::Builder::new()
        .name("audioderg-mcp".into())
        .spawn(move || {
            static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
            while live.load(Ordering::Acquire) {
                let mut stream = match listener.accept() {
                    Ok((s, _)) => s,
                    Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(40));
                        continue;
                    }
                    Err(_) => break,
                };
                let call = || -> io::Result<Value> {
                    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
                    stream.set_write_timeout(Some(Duration::from_secs(2)))?;
                    let mut bytes = Vec::new();
                    BufReader::new(&stream)
                        .take(protocol::MAX_REQUEST + 512)
                        .read_until(b'\n', &mut bytes)?;
                    let request: Value = serde_json::from_slice(&bytes)?;
                    if !live.load(Ordering::Acquire) {
                        return Ok(protocol::error("Access denied."));
                    }
                    let params = &request["params"];
                    if let Err(e) = protocol::validate(params, edit) {
                        return Ok(protocol::error(&e));
                    }
                    let id = NEXT.fetch_add(1, Ordering::Relaxed);
                    channel
                        .send(json!({"id":id,"name":params["name"],"args":params["arguments"]}))
                        .map_err(io::Error::other)?;
                    let deadline = std::time::Instant::now() + TIMEOUT;
                    while live.load(Ordering::Acquire) {
                        let remaining =
                            deadline.saturating_duration_since(std::time::Instant::now());
                        let Ok((key, value)) = receive.recv_timeout(remaining) else {
                            break;
                        };
                        if key == id && live.load(Ordering::Acquire) {
                            return Ok(value);
                        }
                    }
                    Ok(protocol::error(
                        "Request expired or access revoked. Inspect before retrying.",
                    ))
                };
                if let Ok(result) = call() {
                    let _ = writeln!(stream, "{result}");
                }
            }
        })?;
    Ok(Grant {
        socket: path,
        active,
        replies,
    })
}

#[cfg(unix)]
fn forward(endpoint: &Path, params: Value) -> io::Result<Value> {
    let mut connection = std::os::unix::net::UnixStream::connect(endpoint)?;
    connection.set_write_timeout(Some(Duration::from_secs(3)))?;
    connection.set_read_timeout(Some(TIMEOUT + Duration::from_secs(4)))?;
    writeln!(connection, "{}", json!({"params":params}))?;
    let mut line = Vec::new();
    BufReader::new(connection)
        .take(MAX_REPLY)
        .read_until(b'\n', &mut line)?;
    Ok(serde_json::from_slice(&line)?)
}

#[cfg(not(unix))]
fn start(_: PathBuf, _: bool, _: Channel<Value>) -> io::Result<Grant> {
    Err(io::ErrorKind::Unsupported.into())
}
#[cfg(not(unix))]
fn forward(_: &Path, _: Value) -> io::Result<Value> {
    Err(io::ErrorKind::Unsupported.into())
}

#[cfg(all(test, unix))]
mod tests {
    use super::listen;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn one_listener_at_a_time_in_a_private_folder() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("audioderg/mcp.sock");
        let first = listen(&path).unwrap();
        let mode = std::fs::metadata(path.parent().unwrap())
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o700);
        assert_eq!(
            listen(&path).unwrap_err().kind(),
            std::io::ErrorKind::AddrInUse
        );
        // A file nobody is listening on is taken over.
        drop(first);
        assert!(path.exists());
        listen(&path).unwrap();
    }
}
