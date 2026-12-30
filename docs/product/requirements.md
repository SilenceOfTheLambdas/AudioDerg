# Product requirements

Status: proposed.

## Problem

Independent game developers need sound effects and music but often lack audio production experience. Their options are sample libraries with varied licences, cloud generators with recurring cost and usage terms, or a DAW with a steep learning curve. AudioDerg offers one local workstation that goes from idea to game-ready file.

## Users

| Persona                       | Needs                                                    | Design consequence                                    |
| ----------------------------- | -------------------------------------------------------- | ----------------------------------------------------- |
| Solo game developer (primary) | Usable SFX in minutes, consistent sets, no audio theory. | Presets, macro controls, variations, one-step export. |
| Small studio                  | Organised, reproducible, licence-traceable assets.       | Project format, provenance, export presets.           |
| Sound designer                | Precise control, layering, non-destructive editing.      | Advanced mode, numeric entry, keyboard control.       |

## Core journeys

1. **Make a sound set:** pick a preset → generate eight variations → audition → keep three → export as WAV to the game.
2. **Fix an import:** drop in a recording → trim, fade, normalise → export.
3. **Make a loop:** choose mood, key and tempo → generate a loop as separate parts → rearrange clips → mix → export OGG.
4. **Reproduce:** reopen a project months later → see the recipe and seed → regenerate or tweak.

## Principles

- Every core workflow works offline with no account.
- Source audio is never modified.
- Simple first; advanced controls on demand.
- A visible control either works or is honestly disabled, with the reason.
- Licence and provenance travel with each asset.

## Functional requirements

| ID   | Area      | Requirement                                                                                            |
| ---- | --------- | ------------------------------------------------------------------------------------------------------ |
| PR-1 | Projects  | Create, open, save, recent list, relative paths, versioned schema, missing-file recovery.              |
| PR-2 | Sound FX  | Procedural and AI modes; six categories; presets; seeded variations; compare, edit, save.              |
| PR-3 | Music     | Procedural loops; synth and drum patterns; multitrack arrangement; clip editing; mix; loop region; export.                      |
| PR-4 | Editor    | Waveform, zoom, selection, trim, split, gain, fades, reverse, peak normalise, loop points, undo/redo.  |
| PR-5 | Library   | Import, preview, categories, collections, tags, search, favourites, rename, history, metadata.         |
| PR-6 | Export    | WAV, OGG Vorbis, FLAC; rate, depth, channels, naming, normalisation, presets.                          |
| PR-7 | Providers | Capability-declaring contract, secure credentials, cancellable jobs, provenance, one real integration. |

## Non-functional requirements

| ID   | Requirement                                     | Proposed target (to be measured)                                     |
| ---- | ----------------------------------------------- | -------------------------------------------------------------------- |
| NR-1 | Launch to usable window                         | < 3 s cold                                                           |
| NR-2 | Memory with a typical project, app plus webview | < 500 MB, excluding local AI model                                   |
| NR-3 | Transport response                              | audible within 50 ms of the key press                                |
| NR-4 | Playback stability                              | zero dropouts in 10 min of 8-track playback                          |
| NR-5 | Generation                                      | 8 variations of 2 s in < 1 s                                         |
| NR-6 | UI responsiveness                               | no main-thread stall > 100 ms during render, import or export        |
| NR-7 | Window sizes                                    | usable at 1280 × 720; optimised for 1920 × 1080                      |
| NR-8 | Accessibility                                   | full keyboard operation; visible focus; WCAG AA text contrast        |
| NR-9 | Privacy                                         | no telemetry; no network traffic without an explicit provider action |

## Success criteria

The MVP acceptance criteria in [mvp-specification.md](mvp-specification.md#acceptance-criteria) all pass with recorded evidence.

## Out of scope for the MVP

Full DAW, free-form piano roll (step patterns are in scope), MIDI, sampled instruments, plugin hosting, adaptive music, engine plugins, recording from a microphone, batch automation, stem separation, time-stretching, effect racks, collaboration, cloud sync, Windows and macOS builds.
