# Technology evaluation

Versions and licences were read from crates.io and npm on 2026-12-30. Synthesis, codec and keyring choices have since been tried in [Milestone 0 spikes](../project/spike-findings.md); the rest is untested. Versions get pinned by lockfile when scaffolding.

## Recommended stack

| Need               | Choice                                             | Version                | Licence                | Alternatives and trade-off                                                                                                                                                      |
| ------------------ | -------------------------------------------------- | ---------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shell              | Tauri 2                                            | 2.13.1 (Rust ≥ 1.92)   | MIT/Apache-2.0         | Electron: one consistent Chromium but far heavier on 16 GB. Native Rust UI (Slint, egui, Iced): avoids WebKitGTK, but weaker component and accessibility ecosystem for this UI. |
| UI                 | React + TypeScript + Vite                          | 19.3.1 / 7.1.2 / 8.4.6 | MIT / Apache-2.0 / MIT | Svelte is lighter; React is preferred by the brief and better known to contributors.                                                                                            |
| Styling            | Tailwind + shadcn/ui                               | 4.3.5 / CLI 4.24.1     | MIT                    | shadcn copies source into the repo, so restyling for a dense desktop look is straightforward.                                                                                   |
| UI state           | Zustand                                            | 5.1.1                  | MIT                    | React context would cause broad re-renders around timeline state.                                                                                                               |
| Audio output       | cpal with `pipewire` feature                       | 0.18.2                 | Apache-2.0             | ALSA-only via cpal (works through PipeWire's bridge); PipeWire bindings directly (Linux only); rodio (too high-level); Web Audio (splits engine from export).                   |
| Audio-thread queue | rtrb                                               | 0.4.1                  | MIT/Apache-2.0         | Mutex: unacceptable in the callback.                                                                                                                                            |
| Waveforms          | own Canvas 2D renderer                             | —                      | —                      | WaveSurfer 8.1.7 (BSD-3) suits a single player but decodes in the webview by default and does not cover a multitrack timeline.                                                  |
| PRNG / maths       | rand_chacha, libm                                  | 0.10.1 / 0.2.16        | MIT/Apache-2.0, MIT    | `StdRng` is not stable across versions; platform libm differs.                                                                                                                  |
| Database           | rusqlite (bundled SQLite)                          | 0.44.0                 | MIT                    | sqlx: async adds little for a single local user.                                                                                                                                |
| Migrations         | rusqlite_migration                                 | 2.9.0                  | Apache-2.0             | refinery 0.10.0 (MIT): equally fine, more machinery.                                                                                                                            |
| Decoding           | symphonia                                          | 0.6.1                  | **MPL-2.0**            | FFmpeg: broader formats, much heavier packaging and licence work.                                                                                                               |
| Resampling         | rubato                                             | 5.2.0                  | MIT/Apache-2.0         | libsamplerate bindings.                                                                                                                                                         |
| WAV                | own small writer (decode via symphonia)            | —                      | —                      | hound 3.5.1 writes extensible headers above 16-bit, which Godot rejects.                                                                                                        |
| FLAC               | flacenc + header correction                        | 0.5.1                  | Apache-2.0             | Needs the minimum block size fixed after encoding. flac-bound (libFLAC, last release 2024) as fallback.                                                                         |
| Vorbis             | vorbis_rs                                          | 0.5.6                  | BSD-3-Clause           | No mature pure-Rust encoder is proposed; builds patched libvorbis from C.                                                                                                       |
| Credentials        | keyring                                            | 4.2.0                  | MIT/Apache-2.0         | 4.x API differs from 3.x; check current docs when integrating.                                                                                                                  |
| Type generation    | ts-rs                                              | 12.0.1                 | MIT                    | tauri-specta also generates command wrappers, but its stable crate (1.0.2, 2023) predates Tauri 2; only prereleases target it.                                                  |
| HTTP               | reqwest                                            | 0.13.6                 | MIT/Apache-2.0         | —                                                                                                                                                                               |
| Unit tests         | cargo test, proptest, Vitest                       | Vitest 5.1.2           | MIT                    | —                                                                                                                                                                               |
| UI tests           | Playwright against the Vite server with mocked IPC | 1.66.1                 | Apache-2.0             | —                                                                                                                                                                               |
| Native E2E         | WebdriverIO + `@wdio/tauri-service`                | 2.0.0                  | MIT                    | `tauri-driver`. Tauri's docs do not describe Playwright driving a native Linux app.                                                                                             |
| Icons, fonts       | Lucide; Inter; JetBrains Mono (bundled)            | —                      | ISC; OFL-1.1           | —                                                                                                                                                                               |
| CI                 | GitHub Actions                                     | —                      | —                      | Fedora container job for native build.                                                                                                                                          |

## Changes made in Milestone 1

- `rusqlite` is pinned to 0.43 because `rusqlite_migration` 2.9 does not support 0.44 yet.
- Biome handles linting and formatting; it has no dependency on the TypeScript compiler.
- Native tests use `webdriverio` with `tauri-plugin-wdio-webdriver`, compiled only with the `e2e` feature.
- shadcn/ui is not added yet. The few controls so far use native elements; add it when menus, sliders or tooltips are needed.
- The folder picker uses `tauri-plugin-dialog`, called from Rust only.

## Departures from the proposed stack

1. **No WaveSurfer.** A custom renderer fed by Rust-computed peaks serves editor, library and timeline with one code path.
2. **No FFmpeg.** Native codecs cover the required formats. FFmpeg would add GPL/LGPL build considerations and either a large bundled binary or a system dependency. Revisit for AAC, Opus or video.
3. **Playwright limited to the web layer**; native behaviour is tested with WebdriverIO.

## Linux WebView

Tauri uses WebKitGTK on Linux. Its documentation describes blank windows and crashes mostly on NVIDIA, with environment-variable workarounds that trade away acceleration, and warns that WebGL can silently run on a slow path. Therefore: use Canvas 2D, not WebGL; apply no workaround unless the spike reproduces a problem; and test on this AMD/Wayland machine first.

**Exit condition:** if the spike cannot reach smooth timeline rendering, revisit the shell (ADR-0001) before Milestone 1.

## Build prerequisites (Fedora)

From Tauri and cpal documentation; installed on the development machine on 2026-12-30.

```bash
sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel libxdo-devel \
  alsa-lib-devel pipewire-devel pulseaudio-libs-devel dbus-devel clang gcc-c++
sudo dnf group install c-development
```

Rust 1.92 or later is required; 1.101.0 is installed through rustup. `clang` is included on the expectation that PipeWire bindings need it; confirm in S1.
