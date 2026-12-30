//! One local grant for one open project. The desktop owns the session and
//! handles one call at a time. The stdio process has no project API of its own.
mod protocol;
pub use protocol::serve;

use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::Path;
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
    _directory: tempfile::TempDir,
    active: Arc<AtomicBool>,
    replies: mpsc::SyncSender<(u64, Value)>,
}

impl Drop for Grant {
    fn drop(&mut self) {
        self.active.store(false, Ordering::Release);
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
) -> Result<Value> {
    session.with_project(|project| {
        if project.info()?.id != project_id {
            return Err(denied());
        }
        let mut grant = session.access.0.lock().unwrap_or_else(|e| e.into_inner());
        let (next, config) = start(edit, channel).map_err(|_| {
            AppError::new(ErrorCode::Io, "Could not create the local MCP connection.")
        })?;
        *grant = Some(next);
        Ok(config)
    })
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
fn start(edit: bool, channel: Channel<Value>) -> io::Result<(Grant, Value)> {
    use std::os::unix::{fs::PermissionsExt, net::UnixListener};
    let dir = tempfile::Builder::new()
        .prefix("audioderg-")
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()?;
    let path = dir.path().join("mcp.sock");
    let listener = UnixListener::bind(&path)?;
    listener.set_nonblocking(true)?;
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| io::Error::other("No randomness"))?;
    let secret = format!("{:032x}", u128::from_ne_bytes(bytes));
    let config = json!({"mcpServers":{"audioderg":{
        "command":std::env::current_exe()?,"args":["--mcp",path],"env":{"AUDIODERG_MCP_TOKEN":secret}
    }}});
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
                    if request["token"] != secret || !live.load(Ordering::Acquire) {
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
    Ok((
        Grant {
            _directory: dir,
            active,
            replies,
        },
        config,
    ))
}

#[cfg(unix)]
fn forward(endpoint: &Path, params: Value) -> io::Result<Value> {
    let token = std::env::var("AUDIODERG_MCP_TOKEN").map_err(io::Error::other)?;
    let mut connection = std::os::unix::net::UnixStream::connect(endpoint)?;
    connection.set_write_timeout(Some(Duration::from_secs(3)))?;
    connection.set_read_timeout(Some(TIMEOUT + Duration::from_secs(4)))?;
    writeln!(connection, "{}", json!({"token":token,"params":params}))?;
    let mut line = Vec::new();
    BufReader::new(connection)
        .take(MAX_REPLY)
        .read_until(b'\n', &mut line)?;
    Ok(serde_json::from_slice(&line)?)
}

#[cfg(not(unix))]
fn start(_: bool, _: Channel<Value>) -> io::Result<(Grant, Value)> {
    Err(io::ErrorKind::Unsupported.into())
}
#[cfg(not(unix))]
fn forward(_: &Path, _: Value) -> io::Result<Value> {
    Err(io::ErrorKind::Unsupported.into())
}
