# Roadmap

Status: M0 complete ([findings](../project/spike-findings.md)). M1 and M2 built and passing locally on 2026-12-30; M3 built and passing locally. CI has not yet run.

```mermaid
flowchart LR
  M0["M0 Discovery"] --> M1["M1 Foundation"]
  M1 --> M2["M2 Synthesis"]
  M2 --> M3["M3 SFX workflow"]
  M3 --> M4["M4 AI generation"]
  M3 --> M5["M5 Music Studio"]
  M4 --> M6["M6 Release"]
  M5 --> M6
```

M4 and M5 are independent after M3 and can be reordered.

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

**Result:** AC-2 passes, automated in `crates/ad-project/tests` and `tests/native`. Both sizes checked in Chromium screenshots; the real webview was checked at 1440×900. Still open: a manual check of the "Browse…" folder dialog, a first CI run, and undo/redo, which has nothing to act on until M3.

## M2 — Synthesis

DSP primitives, recipes, six categories of presets, seeded variations, engine audition.
**Exit:** AC-3, AC-4.

**Result:** 24 presets, seeded variations and audition in a first Sound FX Studio. AC-4 passes on golden hashes, identical in debug and release builds. AC-3 passes: engine and native tests also pass with networking removed (`unshare -rn`). The slowest preset renders 8 × 2 s in 0.27 s on one thread (NR-5 asks under 1 s). Time to audible (NR-3) has not been measured in the app. Listening review: on 2026-12-30 the user reported that all sounds good (build `569b5e2`).

Carried to M3: waveforms, A/B comparison, the advanced layer editor, saving variations. Carried from the playback design: seek and scrub, underrun counts, and resuming by itself after a lost device.

## M3 — Sound FX workflow

Generator UI, waveforms, editor with undo, import, library, export, Godot validation.
**Exit:** AC-5 to AC-8, AC-14 (single assets), AC-15, AC-16 (files). This is the first usable release candidate.

**Result:** built. Automated evidence: AC-6 per-format decode tests; AC-7 source hashes unchanged (`ad-project` and native tests); AC-8 save, reopen and filter tests; AC-14 decode checks for every format, rate, depth and channel count; AC-15 Godot 4.8 imports exported WAV and OGG headless (`GODOT=… npm run test:native`); AC-16 missing-file and orphan tests. Still open: listening checks for AC-5, AC-14 and AC-15, a manual Godot scene, and hand checks of drag and drop, the file pickers, double-click to edit and "Show in folder".

Choices: **Split** makes two new assets and leaves the original. **FLAC** is exported but Godot does not import it (D5). The library is a list, not virtualised. Deleted audio goes to the project `trash` folder, with no restore screen yet. Waveform summaries are computed in memory, not cached on disk.

## M4 — AI generation

Stable Audio 3 trial (V9; V11 only if it fails), contract, jobs, credentials, one adapter, setup guide.
**Exit:** AC-9, AC-16 (provider).

## M5 — Music Studio

Arrangement, clip editing, mixer, loop region, mixdown, [pattern editor](../product/mvp-specification.md#pattern-editor) and loop generator.
Suggested order: synth instruments and note grid; drum tracks and library pads; arrangement and mixer; loop generator writing patterns.
**Exit:** AC-10 to AC-14 and AC-18.

Ideas for later, not planned: piano and other sampled instruments (needs CC0 or licensed recordings), electric piano, organ and plucked strings by synthesis, MIDI controllers, effects, per-step chance, stem export and calm/intense loop variants.

## M6 — Production readiness

Full acceptance run, performance report, RPM packaging, user and contributor docs, security policy, licence audit, name check.
**Exit:** AC-1, AC-17, all others re-verified on the release build.

Each milestone ends with a report: functionality, files, decisions, tests and results, limitations, remaining criteria, next steps.
