# AudioDerg

A local-first desktop workstation for making game audio: procedural sound effects and music, non-destructive editing and game-ready export.

**Status: early development.** Today you can build sound effects in a graph editor or from presets, make layered ambient soundscapes, import audio, edit it non-destructively, organise it in a project library, write music with synth and drum patterns or a seeded loop generator, arrange it on up to 16 tracks and export WAV, OGG or FLAC. There is no AI generation: you make the audio yourself; see the [roadmap](docs/roadmap/roadmap.md).

## Set up (Fedora)

```bash
sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel libxdo-devel \
  alsa-lib-devel pipewire-devel pulseaudio-libs-devel dbus-devel clang gcc-c++
sudo dnf group install c-development
```

Install Rust 1.92 or later ([rustup](https://rustup.rs)) and Node.js 26, then:

```bash
npm ci
npm run tauri dev                      # run with live reload
npm run tauri build -- --no-bundle     # release binary: target/release/audioderg
```

## Design a sound

Open **Synth → Sound design** and choose **Riser**, **Sweep** or **Drone**. Adjust the inspector and use **Play sound** to audition the result. **Set A** and **Set B** capture two parents. Use **Breed variations** (Ctrl+Enter) to make four children. Select a child, then use **Set A** or **Set B** to breed another generation.

**Send to graph editor** opens the selected sound in Sound FX. **Save to library** keeps the rendered audio and editable graph in the open project. Save individual sounds you want to keep before closing the project. The parents and variation list are temporary.

## Connect an agent

On Linux, open a project and go to **Settings → Agent access (MCP)**. Grant inspection or enable editing, then use the temporary stdio configuration with a trusted client. Agents can create and refine sounds using descriptions and measurements of the rendered audio. See the [connection guide and example prompt](docs/mcp.md).

## Check your changes

```bash
npm run lint && npm run typecheck && npm test
npx playwright install chromium && npm run test:web   # layout and screenshots
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace                                # also regenerates src/generated
npm run test:native                                   # builds, then drives the real app
```

The native test opens real windows. It uses a temporary settings directory, not yours. Its playback test uses your sound server with the volume at zero; set `AUDIODERG_NO_AUDIO=1` to skip it where there is none. Set `GODOT` to a Godot 4 binary to also check that exported files import.

## Layout

| Path | Contents |
| --- | --- |
| `crates/ad-core` | Types shared by Rust and the UI |
| `crates/ad-project` | Project folders, database, settings |
| `crates/ad-dsp` | Deterministic synthesis and factory presets |
| `crates/ad-engine` | Audio output and transport |
| `crates/ad-media` | Decoding, edits, waveform peaks, export |
| `presets` | Factory preset data (CC0) |
| `src-tauri` | Desktop app and the commands the UI may call |
| `src` | React UI |
| `docs` | [Plans, design and decisions](docs/README.md) |
| `spikes` | Throwaway experiments from technical discovery |

## Licence

[MIT](LICENSE).
