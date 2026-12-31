# Testing and acceptance strategy

Status: unit, persistence, golden, real-time safety, UI, layout and native tests exist; codec and Godot layers arrive with their features. Criteria and evidence are listed in the [MVP specification](../product/mvp-specification.md#acceptance-criteria).

## Layers

| Layer              | Covers                                                                                            | Tool                                    |
| ------------------ | ------------------------------------------------------------------------------------------------- | --------------------------------------- |
| DSP unit           | frequency, envelope shape, filter response, gain, fades, pan law                                  | cargo test on known signals             |
| Property           | trim/split/clip boundaries, frame conversion, no NaN, bounded output                              | proptest                                |
| Golden             | recipe → sample hash, per engine version                                                          | cargo test                              |
| Real-time safety   | no allocation in the callback                                                                     | allocation-guard test build             |
| Parity             | playback pull equals offline export                                                               | cargo test                              |
| Persistence        | save/reopen, migrations from fixtures of every released schema, interrupted writes, missing files | temp directories                        |
| Codec              | encode → decode: rate, channels, frames, error bounds (exact for PCM/FLAC, tolerance for Vorbis)  | cargo test                              |
| UI                 | components, keyboard, text-input shortcut safety, contrast                                        | Vitest, Playwright with mocked IPC, axe |
| Visual             | 1280 × 720 and 1920 × 1080 screenshots                                                            | Playwright, reviewed by a person        |
| Native E2E         | create → generate → save → export → reopen; compose → arrange → mix down → reopen                                                        | WebdriverIO                             |
| Godot              | import WAV and OGG headless; assert stream type, length, loop                                     | GDScript run by CI                      |

Playwright uses a browser engine, not the system WebKitGTK, so passing web tests do not prove native rendering.

## Manual checks per milestone

Audible playback, device switching, listening for clicks at edits and loop points, preset quality, a Godot scene playing exported sounds. Record date, commit, result and tester.

## Performance

On the development machine, release build, with a recorded baseline of free memory: launch time, RSS of app and webview processes, generation time, underruns over 10 minutes, import/export time for a 5-minute file, longest UI stall. Compare against NR-1 to NR-6.

## Rule

A criterion is marked done only with linked evidence. Anything not run is reported as not run.

## Measured on 2026-12-31

Release build on the development machine (12 threads, 16 GB), Fedora KDE, silent output. Repeat with:

```bash
npm run build && cargo build --release -p audioderg --features e2e
node tests/native/measure.mjs 10
```

| Target | Result |
| --- | --- |
| NR-1 launch < 3 s | about 0.4 s warm; cold not measured |
| NR-2 memory < 500 MB | 230 MB empty; about 370 MB playing 8 tracks with 1000 sounds |
| NR-3 audible within 50 ms | engine reports progress after about 35 ms; 114 ms on the first play, which opens the device. Delay to the speaker not measured |
| NR-4 no dropouts in 10 min | 0 late buffers, 8 tracks, 512-frame buffer |
| NR-5 8 variations of 2 s < 1 s | 55 ms |
| NR-6 no stall > 100 ms | 66 ms opening a 1000-sound library (438 ms before it was drawn in pages); 14 ms during an OGG export |

Also: first mix of 8 tracks 265 ms, mixing again after a level change 110 ms, importing 1000 short files 266 ms.
