//! S2 + S3: Canvas timeline smoothness and IPC speed in the Tauri webview.
//! Prints `RESULT` lines and exits. S2_SIZE=1280x720 changes the window size.
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody, Response};
use tauri::{LogicalSize, Manager};

#[tauri::command]
fn peaks_raw(bytes: usize) -> Response {
    Response::new(vec![7_u8; bytes])
}

#[tauri::command]
fn peaks_json(bytes: usize) -> Vec<u8> {
    vec![7_u8; bytes]
}

/// Sends `count` small messages at a fixed rate, like playhead updates.
#[tauri::command]
fn ticks(channel: Channel<u32>, count: u32, interval_ms: u64) {
    std::thread::spawn(move || {
        let start = Instant::now();
        for i in 0..count {
            let due = start + Duration::from_millis(interval_ms * u64::from(i));
            std::thread::sleep(due.saturating_duration_since(Instant::now()));
            if channel.send(i).is_err() {
                break;
            }
        }
    });
}

#[tauri::command]
fn stream(channel: Channel<InvokeResponseBody>, chunks: usize, bytes: usize) {
    std::thread::spawn(move || {
        for _ in 0..chunks {
            if channel
                .send(InvokeResponseBody::Raw(vec![3_u8; bytes]))
                .is_err()
            {
                break;
            }
        }
    });
}

#[tauri::command]
fn report(line: String) {
    println!("RESULT {line}");
}

#[tauri::command]
fn save_png(base64: String) {
    let path = std::env::var("S2_PNG").unwrap_or_else(|_| "s2.b64".into());
    let _ = std::fs::write(path, base64);
}

/// Proportional memory of this process and its WebKit children.
fn memory() -> String {
    let me = std::process::id();
    let mut parts = Vec::new();
    for entry in std::fs::read_dir("/proc").into_iter().flatten().flatten() {
        let Ok(pid) = entry.file_name().to_string_lossy().parse::<u32>() else {
            continue;
        };
        let Ok(stat) = std::fs::read_to_string(format!("/proc/{pid}/stat")) else {
            continue;
        };
        let parent = stat
            .rsplit(") ")
            .next()
            .and_then(|s| s.split(' ').nth(1)?.parse::<u32>().ok());
        if pid != me && parent != Some(me) {
            continue;
        }
        let name = std::fs::read_to_string(format!("/proc/{pid}/comm")).unwrap_or_default();
        let smaps =
            std::fs::read_to_string(format!("/proc/{pid}/smaps_rollup")).unwrap_or_default();
        let kib = |key: &str| {
            smaps
                .lines()
                .find(|l| l.starts_with(key))
                .and_then(|l| l.split_whitespace().nth(1)?.parse::<u64>().ok())
                .unwrap_or(0)
        };
        parts.push(format!(
            "{}: pss {} MB, swapped {} MB",
            name.trim(),
            kib("Pss:") / 1024,
            kib("SwapPss:") / 1024
        ));
    }
    parts.join("; ")
}

#[tauri::command]
fn done(app: tauri::AppHandle) {
    println!("RESULT memory {}", memory());
    app.exit(0);
}

fn main() {
    let started = Instant::now();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            peaks_raw, peaks_json, ticks, stream, report, save_png, done
        ])
        .setup(move |app| {
            if let (Some(window), Ok(size)) =
                (app.get_webview_window("main"), std::env::var("S2_SIZE"))
            {
                if let Some((w, h)) = size.split_once('x') {
                    window.set_size(LogicalSize::new(w.parse::<f64>()?, h.parse::<f64>()?))?;
                }
            }
            println!("RESULT setup after {:?}", started.elapsed());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to run spike");
}
