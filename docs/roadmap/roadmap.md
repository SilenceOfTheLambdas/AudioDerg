# Roadmap

Status: M0 complete ([findings](../project/spike-findings.md)). M1 and M2 built and passing locally on 2026-12-30; M3 and M5 built and passing locally. M4 (AI generation) was dropped. CI passed for the first time on 2026-12-30 (commit `6174556`); it skips the audio playback tests.

```mermaid
flowchart LR
  M0["M0 Discovery"] --> M1["M1 Foundation"]
  M1 --> M2["M2 Synthesis"]
  M2 --> M3["M3 SFX workflow"]
  M3 --> M5["M5 Music Studio"]
  M5 --> M6
```

M4 was AI generation, dropped on 2026-12-30 (D8). The other numbers are unchanged.

## M0 — Technical discovery

Prerequisites: approval; free disk space (20 GB or more suggested); install the [build packages](../architecture/technology-evaluation.md#build-prerequisites-fedora) and Godot.

| Spike | Question                                                                                   | Verifies |
| ----- | ------------------------------------------------------------------------------------------ | -------- |
| S1    | Does the playback design hold? ([criteria](../architecture/playback.md#milestone-0-spike)) | V1       |
| S2    | Does a 16-track, 200-clip Canvas timeline scroll and zoom at 60 fps on this webview?       | V2       |
| S3    | Are channels and binary responses fast enough? (1 MB of peaks in < 50 ms; 30 Hz updates)   | V3       |
| S4    | Is synthesis bit-exact across debug, release and repeated runs?                            | V4       |
| S5    | Do the encoders round-trip and import into Godot?                                          | V5       |
| S6    | Does keyring work with KWallet?                                                            | V6       |

**Exit:** findings recorded, ADR-0001 to 0003 and 0008 marked Accepted or revised.

## M1 — Foundation

Workspace and CI; shell, tokens and navigation; create/open/save/recent projects; migrations; settings; error contract; type generation; test harnesses (V7, V8).
**Exit:** AC-2; renders correctly at both target sizes.

**Result:** AC-2 passes, automated in `crates/ad-project/tests` and `tests/native`. Both sizes checked in Chromium screenshots; the real webview was checked at 1440×900. Still open: a manual check of the "Browse…" folder dialog and undo/redo, which has nothing to act on until M3.

## M2 — Synthesis

DSP primitives, recipes, six categories of presets, seeded variations, engine audition.
**Exit:** AC-3, AC-4.

**Result:** 24 presets, seeded variations and audition in a first Sound FX Studio. AC-4 passes on golden hashes, identical in debug and release builds. AC-3 passes: engine and native tests also pass with networking removed (`unshare -rn`). The slowest preset renders 8 × 2 s in 0.27 s on one thread (NR-5 asks under 1 s). Time to audible (NR-3) has not been measured in the app. Listening review: on 2026-12-30 the user reported that all sounds good (build `569b5e2`).

Carried to M3: waveforms, A/B comparison, the advanced layer editor, saving variations. Carried from the playback design: seek and scrub, underrun counts, and resuming by itself after a lost device.

## M3 — Sound FX workflow

Generator UI, waveforms, editor with undo, import, library, export, Godot validation.
**Exit:** AC-5 to AC-8, AC-14 (single assets), AC-15, AC-16 (files). This is the first usable release candidate.

**Result:** built. Automated evidence: AC-6 per-format decode tests; AC-7 source hashes unchanged (`ad-project` and native tests); AC-8 save, reopen and filter tests; AC-14 decode checks for every format, rate, depth and channel count; AC-15 Godot 4.8 imports exported WAV and OGG headless (`GODOT=… npm run test:native`); AC-16 missing-file and orphan tests. Still open: listening checks for AC-5, AC-14 and AC-15, a manual Godot scene, and hand checks of drag and drop, the file pickers, double-click to edit and "Show in folder".

Choices: **Split** makes two new assets and leaves the original. **FLAC** is exported but Godot does not import it (D5). The library is a list, not virtualised. Deleted audio goes to the project `trash` folder and can be restored from the library. Waveform summaries are computed in memory, not cached on disk.

## M5 — Music Studio

Arrangement, clip editing, mixer, loop region, mixdown, [pattern editor](../product/mvp-specification.md#pattern-editor) and loop generator.
Suggested order: synth instruments and note grid; drum tracks and library pads; arrangement and mixer; loop generator writing patterns.
**Exit:** AC-10 to AC-14 and AC-18.

**Result:** built on 2026-12-30. Automated evidence: AC-10 determinism, in-key and level tests for all six moods (`ad-media/tests/song.rs`); AC-11 moving, duplicating, deleting and looping clips in the browser tests, split and trim in unit tests, and five tracks arranged, saved and reopened in the native test; AC-12 gain, pan, mute, solo and fade tests on mixed samples; AC-13 the loop region and its tail wrap tested on samples, playback on the real audio stack with the output muted; AC-14 mixdown and loop export decoded in Rust, and Godot 4.8 imports the exported OGG mix and looping WAV; AC-18 pattern determinism and timing tests, grid editing by pointer and keyboard in the browser tests. A 16-bar generated loop (32 s) mixes in about 0.3 s in a release build.

**Not yet verified:** nobody has listened to the instruments, drums, generated loops or mixes, so the listening parts of AC-10, AC-13 and AC-18 are open. Dragging clips has only been exercised in Chromium, not in the app's WebKitGTK view.

Choices and limits: the arrangement is mixed ahead of playback and mixed again after each edit; the new mix takes over at the same position. A pattern played from the pattern editor always repeats. It is stored as one JSON document ([storage](../architecture/storage.md)). Scrubbing moves the playhead without sound. Deleting a library sound also removes its clips and pads, and that is not undoable inside the Music Studio. A clip whose sound was shortened by editing plays silence past the new end. Audio clips keep their length when the tempo changes. Each pattern may have any name and there may be up to 64.

Ideas for later, not planned: piano and other sampled instruments (needs CC0 or licensed recordings), electric piano, organ and plucked strings by synthesis, MIDI controllers, effects, per-step chance, stem export and calm/intense loop variants.

## Redesign

Approved on 2026-12-30, before M6. Each stage gives something to try.

1. **Look, logo and icons** — built on 2026-12-30 ([design](../design/ui-ux.md)). Checked in Chromium at 1280 × 720 and 1920 × 1080, at 150% interface scale, and in the real app at 1440 × 900.
2. **Sound engine 2 and graph editor** — a node graph plus volume, pitch and cutoff curves drawn on the waveform; a richer synth voice (unison, wave morphing, drift, glide, chorus, echo, reverb) with six new instruments. Built on 2026-12-30 ([engine](../architecture/synthesis-dsp.md#engine-2-graph), [ADR-0010](../decisions/0010-graph-engine.md)). Checked by unit, layout and real-app tests; how the new instruments and effects sound has not been judged by ear.
3. **Synth generator** — sound pad, layered soundscapes, smooth chords and an intensity curve ([design](../design/ui-ux.md#synth), [engine](../architecture/synthesis-dsp.md#soundscapes)). Built on 2026-12-30. Checked by unit, layout and real-app tests, including Godot 4.8 importing a saved loop; nobody has listened to it. Sound design now includes risers, sweeps, drones, two-parent variation breeding and editable graph transfer. Unit, browser and native tests cover seeded breeding, undo, rendering, muted playback, saving and graph transfer. Listening review remains open.
4. **Beat systems** — even-spacing rhythms per lane, per-step loudness, chance, rolls and timing, a beat map with variations, chord and arpeggio tools, fills and live pads. Per-step loudness, chance, rolls and the beat map were built on 2026-12-31; the rest is open.
5. **Fedora package** — RPM with menu entry; check the icon in the menu, taskbar and window on KDE.

## Local MCP server

Connect an external agent to the running application through the Model Context Protocol (MCP). The agent interprets user prompts and operates AudioDerg’s existing procedural tools. Synthesis, rendering and analysis stay local and work without an embedded model. Implemented for Linux. See the [connection guide](../mcp.md).

- **Control the session.** Read the active project, selection and editable parameters. Create a seeded sound from a preset or graph, edit an existing sound non-destructively, render, preview, stop, undo and save a variation. Show changes in the UI and reject stale edits if the user changed the sound.
- **Describe the rendered audio.** For agents without audio input, return a short listening guide and structured JSON for the same render. Include duration, attack and decay, pitch contour when reliable, brightness over time, tonal versus noisy energy, stereo width, peak level and clipping. Give units, time ranges and confidence for estimates. Mark silence or ambiguous pitch explicitly. Derive descriptions from the samples, even for imported or edited audio.
- **Compare revisions.** Return changes relative to a named render so an agent can refine a sound. An example response might read “A sharp click leads into a low buzz that slides from 180 to 80 Hz. The high end fades in the first 120 ms. The tail lasts 300 ms longer than the previous version.”
- **Keep the user in control.** Default to off. Let the user grant and revoke access to the current project, distinguish inspection from edits and disclose what the connected client receives. Destructive actions and external writes are unavailable through MCP. Keep raw audio and arbitrary filesystem access out of analysis responses.

**Acceptance test.** With audio input disabled, ask an agent to “make a short laser zap, then make it darker without changing its length.” Verify that the agent can inspect both renders, confirm a lower spectral centroid and equal frame count, save a separate variation and undo the edit. Check analysis against known tones, noise, silence and clipped fixtures. Verify that revoking access stops further commands.

**Local evidence.** The stdio client in `tests/native/app.test.mjs` drove the running desktop with a temporary project. At seed 7, a 900 Hz low-pass lowered the measured centroid of the 300 ms laser from 2,143.99 Hz to 937.88 Hz. Both renders had 14,400 frames. The test saved the filtered copy and undid the edit. It also checked imported audio, per-node controls, read-only denial, stale revisions, revocation and project closure. The client issues tool calls directly. An external agent interpreting the prompt remains untested.

## M6 — Production readiness

Full acceptance run, performance report, RPM packaging, user and contributor docs, security policy, licence audit, name check.
**Exit:** AC-1, AC-17, all others re-verified on the release build.

Each milestone ends with a report: functionality, files, decisions, tests and results, limitations, remaining criteria, next steps.
