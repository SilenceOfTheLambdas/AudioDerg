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
npm run tauri build                    # RPM in target/release/bundle/rpm/
```

## Projects and sections

The project name at the top left opens the **Project** menu: new, open, recent projects, save, **Save project as** (Ctrl+Shift+S), show the folder, all sounds, export history and close. Changes are saved as you make them; the word beside the name says whether they have reached the project folder. **Save project as** copies the whole project under a new name and carries on in the copy.

| Tab | For |
| --- | --- |
| Home | Start something new, or reopen recent work |
| Sounds | One-off sound effects: graph, quick variations, risers, sweeps and drones |
| Ambience | Long, layered background soundscapes |
| Music | Arranging sounds and patterns on tracks |
| Audio | Trimming, fading and cleaning up a recording or saved sound |

The **library panel** sits beside Sounds, Music and Audio (**Ctrl+B** shows or hides it). **My sounds** are the project's own; **Built-in** are the factory presets, which play on the spot and are copied into the project when used. Drag a sound onto a track, or below the last one to make a new track. Double-click or press Enter to use it in the open section. Double-clicking a clip on the timeline, or pressing Enter on it, opens what made it: a graph, a pattern or the Audio view, with **Back to timeline** at the top. In a narrow window the panel and the inspector take turns. The full library, with import, tags, collections and export, opens from the panel or the Project menu.

**Right-click** a clip, a track, empty time, a library sound or a module to see what can be done with it, or press **Shift+F10** on the selected one. **About AudioDerg** in the Project menu has the version and the licences of the third-party software, also listed in [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES).

## Design a sound

Open **Sounds → Design** and choose **Riser**, **Sweep** or **Drone**. Adjust the inspector and use **Play sound** to audition the result. **Set A** and **Set B** capture two parents. Use **Breed variations** (Ctrl+Enter) to make four children. Select a child, then use **Set A** or **Set B** to breed another generation.

**Send to graph editor** opens the selected sound in the graph. **Save to library** keeps the rendered audio and editable graph in the open project. Save individual sounds you want to keep before closing the project. The parents and variation list are temporary.

## Save and reopen sounds

Above the graph are the sound's name and whether the library has it: **New, not in library**, **Changed** or **Saved**. **New…** starts from a preset or a blank graph, and **Open…** brings back a library sound. **Save** on an opened sound updates it everywhere it is used; **Save as new** leaves it alone and makes another. A clip that played the whole sound follows its new length, as far as the next clip allows. Edits made in the Audio view still apply, except a trim, which is removed. To go back, select the sound and, in the inspector of the full library, use **Restore** under **Earlier versions**.

## Export a set of sounds

1. Open a project. Generate variations in **Sounds → Quick** or **Graph**, or breed a family in **Sounds → Design**.
2. Check the variations you want to keep. Clicking a variation still auditions or opens it. In Quick or Graph, use **1–9** to audition, **K** to check or uncheck the current variation and **Ctrl+E** to export the checked set.
3. Choose **Save & export**. This saves the checked sounds and their recipes to the library, reuses sounds already saved from this batch and opens export settings. Cancelling the dialog keeps the library copies.
4. Pick **Godot SFX** for mono WAV files. Try `impact_{index}` for `impact_01.wav`, `impact_02.wav` and so on. Check the filenames, then choose **Export**. If a file fails, use **Retry** beside that result.

The checkboxes reset for a new batch. To export again later, check the saved sounds in **Library** and choose **Export selected**. The selection count includes checked sounds hidden by filters. **Select shown** replaces the selection with the available sounds in the current view.

## Connect an agent

On Linux, open a project and go to **Settings → Agent access (MCP)**. Add AudioDerg to Claude Code or Codex with a button, or to another client by hand, once. Then grant inspection or enable editing when you want an agent to work. Agents can create and refine sounds using descriptions and measurements of the rendered audio. See the [connection guide and example prompt](docs/mcp.md).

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
