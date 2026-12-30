# AudioDerg — planning documents

**Status: Milestones 1 to 3 built (2026-12-30).** See the [roadmap](roadmap/roadmap.md).

## Index

| #   | Deliverable                 | Document                                                                       |
| --- | --------------------------- | ------------------------------------------------------------------------------ |
| 1   | Product requirements        | [product/requirements.md](product/requirements.md)                             |
| 2   | MVP specification           | [product/mvp-specification.md](product/mvp-specification.md)                   |
| 3   | Technical architecture      | [architecture/overview.md](architecture/overview.md)                           |
| 4   | Technology evaluation       | [architecture/technology-evaluation.md](architecture/technology-evaluation.md) |
| 5   | UI/UX and wireframes        | [design/ui-ux.md](design/ui-ux.md)                                             |
| 6   | Synthesis and DSP           | [architecture/synthesis-dsp.md](architecture/synthesis-dsp.md)                 |
| 7   | Playback                    | [architecture/playback.md](architecture/playback.md)                           |
| 8   | Arrangement data model      | [architecture/arrangement-model.md](architecture/arrangement-model.md)         |
| 9   | Storage and database schema | [architecture/storage.md](architecture/storage.md)                             |
| 10  | AI provider interface       | [architecture/providers.md](architecture/providers.md)                         |
| 11  | Repository structure        | [architecture/repository-structure.md](architecture/repository-structure.md)   |
| 12  | Licensing strategy          | [project/licensing.md](project/licensing.md)                                   |
| 13  | Roadmap                     | [roadmap/roadmap.md](roadmap/roadmap.md)                                       |
| 14  | Testing and acceptance      | [project/testing.md](project/testing.md)                                       |
| 15  | Risks                       | [project/risks.md](project/risks.md)                                           |
| 16  | Decision records            | [decisions/](decisions/)                                                       |

## Confirmed requirements

Taken from the project brief and `CLAUDE.md`; not reopened by these documents.

- Open-source, local-first desktop app. Fedora KDE first; Windows and macOS later.
- Hybrid generation: offline procedural, plus optional provider-independent AI.
- Sound FX Studio, lightweight multitrack Music Studio, non-destructive editor, asset library, export to WAV, OGG Vorbis and FLAC.
- Godot is the first validation engine.
- Development hardware: AMD RX 6000-series GPU, 16 GB RAM. No CUDA assumption.
- The MVP is not a full DAW: no free-form piano roll, MIDI, plugin hosting or adaptive music. A step-based pattern editor was added on 2026-12-30 (D7).

## Assumptions

| ID  | Assumption                                                                | If wrong                                 |
| --- | ------------------------------------------------------------------------- | ---------------------------------------- |
| A1  | One user, one open project, one app window.                               | Storage locking and state design change. |
| A2  | Project sample rate 48 kHz, 32-bit float internally; mono or stereo only. | Time model and engine change.            |
| A3  | Projects live on a local filesystem, not a network share.                 | SQLite WAL mode is unsuitable.           |
| A4  | SFX are short (≤30 s); music sessions are ≤10 min.                        | Clip streaming becomes MVP work.         |
| A5  | English-only UI for the MVP.                                              | Add localisation in Milestone 1.         |
| A6  | npm is the package manager (installed; pnpm is not).                      | Cosmetic.                                |
| A7  | The user can install system packages on the development machine.          | Milestone 0 is blocked.                  |

## Decisions needed

| ID  | Decision                                                                                              | Recommendation                                                                             | Needed by   |
| --- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------- |
| D6  | Clip positions stored in frames or musical ticks ([ADR-0006](decisions/0006-time-and-edit-model.md)). | Frames.                                                                                    | Milestone 5 |

### Decided on 2026-12-30

| ID  | Decision                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | Plan approved; Milestone 0 started.                                                                                                              |
| D2  | MIT licence ([ADR-0009](decisions/0009-project-licence.md)).                                                                                     |
| D3  | Try Stable Audio 3 first; ElevenLabs stays the fallback if the trial fails ([providers](architecture/providers.md#choosing-the-first-provider)). |
| D4  | The product is named AudioDerg (the brief called it "AudioForge Studio"). No trademark search has been done on the new name.                     |
| D5  | FLAC export is kept although Godot does not import it; the Godot presets use WAV and OGG (decided during Milestone 3, on the recommendation). |
| D7  | Milestone 5 includes a drum machine and synth [pattern editor](product/mvp-specification.md#pattern-editor). Synths matter most. Sampled instruments are out. |

## Environment findings (this machine, 2026-12-30)

- Fedora 45, KDE, Wayland; PipeWire 1.6.12; Ryzen 5 5600X; Radeon RX 6600-class (Navi 23).
- Present: Node 26.15.1, npm 11.21.3, FFmpeg 9.0.3, Flatpak, Godot 4.8 (in `~/Development`, not on `PATH`), Rust 1.101.0 (installed with rustup for Milestone 0).
- The WebKitGTK, ALSA, PipeWire and other development packages are now installed.
- 102 GB free on `/home` (15 GB at the first check, later the same day). Enough for Rust builds and a model trial.
- **Swap was 7.7 of 8 GB used** with about 3.5 GB of RAM available at inspection time. Performance measurements need a quieter baseline.

## Claims still to verify

Nothing below has been tested. Each has an owner milestone.

| ID  | Claim                                                                                                                                                                                              | Milestone           |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| V1  | cpal 0.18.2 native PipeWire backend gives glitch-free, low-latency playback on this machine, including device changes. **Partly confirmed** (S1): no underruns in 10 min; device switching confirmed by the user; suspend untested. | M0                  |
| V2  | WebKitGTK 2.54 renders the Tauri window and a Canvas 2D timeline smoothly on this GPU under Wayland. **Confirmed** (S2): 60 fps.                                                                   | M0                  |
| V3  | Tauri channels and raw binary responses are fast enough for waveform peaks and playhead updates. No official throughput figures were found. **Confirmed** (S3).                                    | M0                  |
| V4  | Synthesis output is bit-exact across runs and build profiles using `libm` and a fixed PRNG. **Confirmed on this machine** (S4). Other platforms untested.                                          | M0                  |
| V5  | Encoder output decodes correctly; WAV and OGG import into Godot 4.8. **Confirmed after fixes** (S5): own WAV writer and a FLAC header correction.                                                  | M0                  |
| V6  | `keyring` 4.x works with KDE's secret service (KWallet). **Confirmed** for an unlocked wallet (S6).                                                                                                | M0                  |
| V7  | `@wdio/tauri-service` 2.x drives this app on Fedora. **Replaced** (M1): the service needs an extra plugin and permissions; plain `webdriverio` with the embedded server works. | M1                  |
| V8  | TypeScript 7 works with the chosen lint and test tooling; otherwise pin an older major. **Confirmed** (M1): TypeScript 7 type-checks; Biome replaces a type-aware linter. | M1                  |
| V9  | Stable Audio 3 Small runs on CPU on Linux x86 with acceptable speed and memory, and supports seeds.                                                                                                | M4 spike            |
| V10 | RX 6600 (gfx1032) ROCm support. AMD's Windows table marks it unsupported; no Linux answer was confirmed.                                                                                           | M4 spike (optional) |
| V11 | ElevenLabs terms, plan gates and prices. Official pages disagree on minimum duration and formats; v2 is removed on 2027-03-01.                                                                     | M4, before use      |
| V12 | ACE-Step 1.5 weights licence and training data (the code is MIT).                                                                                                                                  | If adopted          |
| V13 | RPM bundle built by Tauri installs and launches on a clean Fedora KDE.                                                                                                                             | M6                  |

## Sources consulted

- Tauri: [Linux graphics](https://v2.tauri.app/develop/debug/linux-graphics/), [prerequisites](https://v2.tauri.app/start/prerequisites/), [WebDriver testing](https://v2.tauri.app/develop/tests/webdriver/), [calling the frontend](https://v2.tauri.app/develop/calling-frontend/), [calling Rust](https://v2.tauri.app/develop/calling-rust/)
- [cpal](https://github.com/RustAudio/cpal) and crates.io / npm registry metadata
- [Godot audio import](https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/importing_audio_samples.html)
- ElevenLabs: [API reference](https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert), [API pricing](https://elevenlabs.io/pricing/api), [terms](https://elevenlabs.io/terms-of-use), [sound effects terms](https://elevenlabs.io/sound-effects-terms)
- Stability AI: [repository](https://github.com/Stability-AI/stable-audio-3), [licence summary](https://stability.ai/license), [Small SFX card](https://huggingface.co/stabilityai/stable-audio-3-small-sfx)
- [ACE-Step 1.5](https://github.com/ACE-Music/ACE-Step-1.5)
