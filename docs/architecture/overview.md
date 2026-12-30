# Technical architecture

Status: proposed; critical assumptions are validated in Milestone 0.

## Shape

The Rust side owns all audio, files, database and network access. The web frontend is a view and command surface: it never decodes, synthesises or plays audio.

```mermaid
flowchart TB
  UI["React UI (webview)"]
  IPC["Tauri commands and channels"]
  APP["Application services"]
  ENG["Playback engine (real-time thread)"]
  RENDER["Render graph: synth, edits, mixer"]
  PROJ["Project store: SQLite and files"]
  EXP["Codecs and export"]
  JOBS["Job manager"]
  PROV["Provider adapters"]
  UI <--> IPC
  IPC <--> APP
  APP --> ENG
  APP --> PROJ
  APP --> JOBS
  JOBS --> RENDER
  JOBS --> EXP
  JOBS --> PROV
  ENG --> RENDER
```

## Modules

| Module           | Owns                                                                                   | Must not depend on       |
| ---------------- | -------------------------------------------------------------------------------------- | ------------------------ |
| `ad-core`        | IDs, time units, buffers, edit ops, arrangement types, errors                          | anything below           |
| `ad-dsp`         | oscillators, filters, envelopes, synth recipes, edit rendering, mixer, music generator | I/O, Tauri               |
| `ad-engine`      | output stream, transport, meters                                                       | database, network, Tauri |
| `ad-media`       | decode, resample, encode, waveform peaks                                               | Tauri                    |
| `ad-project`     | project directory, SQLite, migrations, asset operations                                | Tauri, engine            |
| `ad-providers`   | provider trait and adapters                                                            | UI, project store        |
| `src-tauri`      | commands, events, job manager, wiring, credentials                                     | —                        |
| `src` (frontend) | presentation and UI state                                                              | —                        |

Start with `ad-core`, `ad-dsp` and the app; split the other crates out when their code arrives. See [repository-structure.md](repository-structure.md).

## Contracts

- **Commands** are request/response and return `Result<T, AppError>`.
- `AppError { code, message, detail?, retryable }` with stable string codes such as `project.locked` or `provider.auth`.
- **Channels** carry ordered streams: job progress, playhead, meters. Tauri events are used only for rare broadcasts.
- **Binary** data (peak pyramids) uses raw IPC responses, not JSON.
- **Types** are defined in Rust and generated to TypeScript (`ts-rs` proposed). CI fails if generated files are stale.
- Time crosses the boundary as integer frames plus an explicit sample rate. Seconds are for display only.

## State ownership

| State                        | Owner                                                         |
| ---------------------------- | ------------------------------------------------------------- |
| Project data                 | `ad-project`; UI holds a cache refreshed from command results |
| Transport position           | engine                                                        |
| Undo history                 | Rust application service                                      |
| Selection, panel sizes, zoom | Zustand in the UI                                             |
| Jobs                         | job manager                                                   |
| Credentials                  | OS secret service; never returned to the UI                   |

## Execution domains

1. **Real-time audio callback:** mixes prepared buffers. No allocation, locks, I/O or logging.
2. **Engine control thread:** builds playback snapshots, resamples, frees retired buffers.
3. **Worker pool:** synthesis, import, peaks, export. Bounded to `cores − 2`, cancellable between blocks.
4. **Async runtime:** provider requests; at most 2 concurrent jobs.
5. **UI thread:** rendering only.

## Security

- Minimal Tauri capabilities: the frontend gets no generic filesystem, shell or HTTP permission.
- Strict content security policy; no remote content in the webview.
- Paths are canonicalised and must stay inside the project, except user-picked import and export locations.
- Imported media is size- and duration-limited before decoding; decoder errors never crash the app.
- Provider responses are treated as untrusted input. Prompts and metadata are never executed.
- Logs are local, and redact keys, authorisation headers and prompts.
