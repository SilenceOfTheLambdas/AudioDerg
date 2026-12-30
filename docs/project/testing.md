# Testing and acceptance strategy

Status: unit, persistence, golden, real-time safety, UI, layout and native tests exist; codec, provider and Godot layers arrive with their features. Criteria and evidence are listed in the [MVP specification](../product/mvp-specification.md#acceptance-criteria).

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
| Jobs and providers | cancel, timeout, bad payload, auth and quota errors                                               | mock HTTP server                        |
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

A criterion is marked done only with linked evidence. Mock-provider results never satisfy AC-9. Anything not run is reported as not run.
