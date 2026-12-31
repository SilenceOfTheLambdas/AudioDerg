//! Registering the helper with MCP clients, through each client's own command.
//! The entry holds no secret and no session, so it is added once and stays.
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use ad_core::{AppError, ErrorCode, McpClient, McpClientState, McpSetup, Result};

const NAME: &str = "audioderg";
const TIMEOUT: Duration = Duration::from_secs(20);

struct Client {
    id: &'static str,
    name: &'static str,
    program: &'static str,
    /// Arguments that come before the helper's command line.
    add: &'static [&'static str],
    remove: &'static [&'static str],
    get: &'static [&'static str],
}

const CLIENTS: [Client; 2] = [
    Client {
        id: "claude",
        name: "Claude Code",
        program: "claude",
        add: &["mcp", "add", "--scope", "user", NAME, "--"],
        remove: &["mcp", "remove", "--scope", "user", NAME],
        get: &["mcp", "get", NAME],
    },
    Client {
        id: "codex",
        name: "Codex",
        program: "codex",
        add: &["mcp", "add", NAME, "--"],
        remove: &["mcp", "remove", NAME],
        get: &["mcp", "get", NAME],
    },
];

/// This program, as a client should start it.
fn executable() -> Result<String> {
    let path = std::env::current_exe().map_err(|_| failed("AudioDerg could not find itself."))?;
    let path = path.to_string_lossy();
    // What Linux says after the app has been updated while running.
    Ok(path.strip_suffix(" (deleted)").unwrap_or(&path).to_owned())
}

fn failed(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::Io, message)
}

/// The search path, then where installers put these tools. An app started from
/// the desktop often lacks the shell's additions.
fn search_path() -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        for place in [
            ".local/bin",
            ".npm-global/bin",
            ".claude/local",
            ".bun/bin",
            ".volta/bin",
            "bin",
        ] {
            found.push(home.join(place));
        }
        if let Ok(versions) = std::fs::read_dir(home.join(".nvm/versions/node")) {
            found.extend(versions.flatten().map(|v| v.path().join("bin")));
        }
    }
    found.push("/usr/local/bin".into());
    found
}

fn find(program: &str) -> Option<PathBuf> {
    search_path()
        .into_iter()
        .map(|d| d.join(program))
        .find(|p| p.is_file())
}

/// Whether it succeeded, and what it said.
fn run(program: &Path, args: &[&str]) -> std::io::Result<(bool, String)> {
    // Tools installed with npm look for `node` beside themselves.
    let beside = program.parent().map(Path::to_path_buf);
    let path: OsString = std::env::join_paths(beside.into_iter().chain(search_path()))
        .map_err(std::io::Error::other)?;
    let mut command = Command::new(program);
    command
        .args(args)
        .env("PATH", path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Away from any project, so only the user-wide settings are read.
    if let Some(home) = std::env::var_os("HOME") {
        command.current_dir(home);
    }
    let mut child = command.spawn()?;
    let deadline = Instant::now() + TIMEOUT;
    while child.try_wait()?.is_none() {
        if Instant::now() > deadline {
            child.kill()?;
            child.wait()?;
            return Err(std::io::ErrorKind::TimedOut.into());
        }
        std::thread::sleep(Duration::from_millis(30));
    }
    // What these commands print is far smaller than a pipe holds.
    let mut said = String::new();
    if let Some(mut out) = child.stdout.take() {
        out.read_to_string(&mut said)?;
    }
    if let Some(mut errors) = child.stderr.take() {
        errors.read_to_string(&mut said)?;
    }
    Ok((child.wait()?.success(), said))
}

/// Whether the entry a client describes starts this program as it should.
fn points_here(description: &str, executable: &str) -> bool {
    let value = |key: &str| {
        description.lines().find_map(|line| {
            let (name, value) = line.trim().split_once(':')?;
            name.eq_ignore_ascii_case(key).then(|| value.trim())
        })
    };
    value("command") == Some(executable) && value("args") == Some("--mcp")
}

fn state(client: &Client, executable: &str) -> McpClientState {
    let Some(program) = find(client.program) else {
        return McpClientState::Missing;
    };
    match run(&program, client.get) {
        Ok((true, said)) if points_here(&said, executable) => McpClientState::Added,
        Ok((true, _)) => McpClientState::Different,
        _ => McpClientState::Absent,
    }
}

fn setup() -> Result<McpSetup> {
    let executable = executable()?;
    Ok(McpSetup {
        clients: CLIENTS
            .iter()
            .map(|c| McpClient {
                id: c.id.into(),
                name: c.name.into(),
                state: state(c, &executable),
            })
            .collect(),
        command: executable,
        args: vec!["--mcp".into()],
    })
}

fn client(id: &str) -> Result<(&'static Client, PathBuf)> {
    let client = CLIENTS
        .iter()
        .find(|c| c.id == id)
        .ok_or_else(|| AppError::new(ErrorCode::InvalidInput, "Unknown MCP client."))?;
    let program =
        find(client.program).ok_or_else(|| failed(format!("{} was not found.", client.name)))?;
    Ok((client, program))
}

#[tauri::command(async)]
pub fn mcp_setup() -> Result<McpSetup> {
    setup()
}

/// Add the entry, replacing one already there.
#[tauri::command(async)]
pub fn mcp_register(id: String) -> Result<McpSetup> {
    let (client, program) = client(&id)?;
    let executable = executable()?;
    // Fails when there is nothing to remove, which is as good.
    let _ = run(&program, client.remove);
    let args: Vec<&str> = client
        .add
        .iter()
        .copied()
        .chain([executable.as_str(), "--mcp"])
        .collect();
    match run(&program, &args) {
        Ok((true, _)) => setup(),
        other => Err(complaint(client, "set up", other)),
    }
}

#[tauri::command(async)]
pub fn mcp_unregister(id: String) -> Result<McpSetup> {
    let (client, program) = client(&id)?;
    match run(&program, client.remove) {
        Ok((true, _)) => setup(),
        other => Err(complaint(client, "removed from", other)),
    }
}

fn complaint(client: &Client, what: &str, result: std::io::Result<(bool, String)>) -> AppError {
    let mut error = failed(format!("AudioDerg could not be {what} {}.", client.name));
    error.detail = Some(match result {
        Ok((_, said)) => said.trim().chars().take(500).collect(),
        Err(e) => e.to_string(),
    });
    error
}

#[cfg(test)]
mod tests {
    use super::points_here;

    #[test]
    fn reads_each_clients_description() {
        let claude =
            "audioderg:\n  Scope: User config\n  Command: /usr/bin/audioderg\n  Args: --mcp\n";
        let codex = "audioderg\n  enabled: true\n  command: /usr/bin/audioderg\n  args: --mcp\n";
        for said in [claude, codex] {
            assert!(points_here(said, "/usr/bin/audioderg"));
            assert!(!points_here(said, "/opt/audioderg"));
        }
        // An entry pasted by hand before the setup stopped changing.
        let old = "  Command: /usr/bin/audioderg\n  Args: --mcp /tmp/audioderg-x/mcp.sock\n";
        assert!(!points_here(old, "/usr/bin/audioderg"));
    }
}
