# ADR-0001: Tauri 2 with a React frontend

Status: Accepted (2026-12-30), after spikes S2 and S3.

**Context.** A Linux-first, later cross-platform desktop app with a dense custom UI, on 16 GB of RAM, with native audio in Rust.

**Decision.** Tauri 2, React, TypeScript. The webview presents; Rust does the work.

**Alternatives.** Electron (consistent rendering, much higher memory and a second native bridge for Rust). Slint, egui or Iced (no webview, but less suited to this UI and its accessibility needs).

**Consequences.** Rendering depends on the system WebKitGTK and varies across platforms. Keeping logic in Rust limits the cost of changing the shell.
