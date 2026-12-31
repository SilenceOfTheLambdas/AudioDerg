# AudioDerg improvement plan

**Proposal for review at `5320d49`.** The [approved roadmap](roadmap.md) remains unchanged. This revises the first proposal (written at `efe471b`): finished items are listed at the end, unfinished ones are carried over.

The order is: make changes audible quickly, make the timeline pleasant to drag, fix the bugs behind the "odd behaviour", then continue with features.

## What was found

Measured on 2026-12-31 with the saved arrangement of the TEST project (50 BPM, 5 tracks, 20 clips, 78 s), release build, 12 cores. These time the renderer alone, not the whole path from click to speaker.

| Step | Time |
| --- | --- |
| Full mix, as done after **any** arrangement change | 1.16 s |
| Mixing alone, with patterns already rendered (approximate) | 0.08 s |
| Slowest single pattern | 0.9 s |
| Waveform peaks and levels for the mix | 7 ms |
| One sound graph from each factory preset | 0.3–85 ms |

**Slow changes (music).** [`Audio::music`](../../src-tauri/src/audio.rs) keeps only the last finished mix. A volume, pan, mute or clip move therefore synthesises every used pattern again. The [track faders](../../src/features/music/Timeline.tsx) send an edit for every step of a drag, and [`follow`](../../src/features/music/store.ts) queues one replay per edit without merging them, after waiting for the save to disk.

**Slow changes (sound graph).** Graph renders are fast. The delay is in scheduling: [the render loop](../../src/features/sfx/store.ts) throws away a finished render if a newer edit has arrived, so nothing new is heard while a control keeps moving, and a sound that is not looping then waits another 220 ms.

**Dragging.** In [the timeline](../../src/features/music/Timeline.tsx), every clip listens to the whole music store and nothing is memoised. The timeline also follows the playhead, so during playback every clip and its note drawing is redrawn about 30 times a second. Each pointer move builds a whole new song, trimming a sound clip asks for new waveform data each time, and there is no scrolling at the edges, no cancel and no sign of why a drop is refused.

## 0. Green CI

CI on `main` fails two native tests. A fix in `tests/native/app.test.mjs` passes locally and is not committed yet. The wire-drag part is unverified on CI.

## 1. Changes are heard quickly

**Done on 2026-12-31, apart from the items marked open. Not yet committed.**

- Instrument parts are cached, so mixer and arrangement changes only mix and a note edit renders one part. The cache holds up to about 190 MB beyond what is in use.
- Changes made while a replay renders share the next one, and replay no longer waits for the save.
- A fader drag is one step of undo. Faders still send every step, and every version is still saved in order.
- Each finished graph render is shown while a control keeps moving. The pause before replaying is 90 ms instead of 220 ms, and swaps into a looping sound are at least 100 ms apart.
- A graph edit no longer goes silent after joining a render that was asked for silently.
- Generating and rendering soundscapes no longer block playback of sounds already made.

Render times for the same TEST project (`cargo run --release -p ad-media --example song_speed`):

| Change | Before | After |
| --- | --- | --- |
| Track fader | about 1.2 s | 0.13 s |
| First mix | 1.2 s | 1.2 s |

A generated 32-bar loop takes 0.13 s after one note changes. Editing a note in a heavy part still costs that part's synthesis, up to about 0.9 s in this project.

**Open**

- Decoding of library sounds still happens under the project lock.
- Apply track volume, pan, mute and solo live in the audio engine, if 0.13 s still feels slow.
- Split or speed up the synthesis of heavy parts.
- Cache the layers of Synth Studio soundscapes.
- Measure the delay from action to speaker, and memory with a large song.

## 2. Dragging on the timeline

1. **Preview only what moves.** During a drag, move a lightweight ghost. Compute the new song once, on release, and apply it to the *current* song.
2. **Redraw less.** Select single values from the stores, memoise clips and note drawings, and move the playhead as its own element.
3. **Handle the pointer properly.** Capture it, cancel on Escape or lost pointer, and scroll when dragging near an edge.
4. **Show the result before the drop.** Draw the ghost in the target lane with the snapped time, mark an occupied spot, and allow a modifier key to bypass snap.
5. **Trim without flicker.** Fetch a clip's waveform once and crop it while trimming.
6. Apply the same treatment to loop-region dragging, piano-roll notes and graph modules.

**Acceptance:** with 8 tracks and 100 clips during playback, a drag shows no stall over 50 ms; Escape restores the clip; a clip can be dragged past the visible edge; returning a clip to its start leaves it there.

## 3. Odd bugs and reliability

These come from reading the code and have **not** been reproduced yet. Each fix starts with a failing test.

| Likely symptom | Cause | Fix |
| --- | --- | --- |
| A clip dragged away and back again drops in the wrong place | The last preview is kept when the pointer returns within 3 px of the start | Section 2.1 |
| A clip sticks to the pointer after an interrupted drag | No `pointercancel` handling | Section 2.3 |
| A change made during a drag is undone on release | Release saves the song as it was when the drag began | Section 2.1 |
| Sounds removed from the arrangement without warning | [Deleting a sound](../../crates/ad-project/src/library.rs) removes its clips, outside a transaction | Show what uses it, use one transaction, offer Restore from Trash |

Also:

- **Catch what is not noticed.** Write errors, panics and failed renders to a local log file (no telemetry), and add an error boundary so one broken view does not blank the window.
- **Stress test.** Script rapid edit, undo, drag, project switch and playback sequences against the native app, and check that the saved song matches the screen.
- **Project isolation.** Finish and verify: export settings and saved markers belong to one project, and replacing files always starts off.

When you next see an odd bug, note the workspace, the last few actions and whether sound was playing.

## 4. Carried over from the first proposal

- **Start buttons on Overview:** Quick variations, Edit graph, Design a synth sound, Make a loop, Import audio.
- **Transport:** show what is playing; resume only if the target is unchanged; Shift+Space stops in an empty workspace.
- **Sound design drafts:** recover an unsaved graph or Synth variation parents after a restart, and explain Save Project against Save to Library.
- **Agent access:** readable A/B comparison from the MCP measurements, recent tool actions and undo.
- Check the keep-and-export flow by keyboard at 1280 × 720.

## 5. After the above

- **Beat Systems:** per-step velocity, then seeded chance and rolls, with preview, reopen and export giving the same rhythm; then beat maps or live pads.
- **Release readiness:** measure the [targets](../product/requirements.md#non-functional-requirements) on Fedora KDE (launch, memory, transport response, ten minutes of 8-track playback, large library, device changes, scaled displays), build and clean-install the RPM, check the desktop icon, and listen to exports in Godot.

## Done since the first proposal

- Saves are tied to the project session, and Save Project waits for queued writes.
- Waveform edits, undo and redo run in order per sound.
- Several variations can be kept and exported together.
- Opening a project resets export replacement; changed export settings need fresh confirmation.

## Limits of this review

No fresh listening tests, no end-to-end latency, memory or frame-rate measurements, and no reproduction of the bugs above.
