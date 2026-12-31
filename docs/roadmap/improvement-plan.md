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

**Done on 2026-12-31, apart from the items marked open.**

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

**Done on 2026-12-31.**

- Only the dragged clip is redrawn. The change is applied to the current song on release, and playback no longer redraws the clips.
- A clip can be dragged past the visible edge. Escape or a lost pointer puts it back.
- The clip shows its bar and beat while held, and says when a spot is occupied; dropping there does nothing. Shift ignores snap.
- Sound clips up to about 8000 pixels wide are drawn whole, so trimming only crops them. Longer ones are redrawn after release.
- Loop-region and playhead drags use the same handling. A graph module is stored only when dropped, and Escape cancels.

A headless Chromium run with 100 clips, a moving playhead and a drag held 16.7 ms a frame. The WebKit view the app uses was not timed.

**Open**

- Panning the graph canvas when a module or wire reaches its edge.
- Curve points and Synth Studio's journey chart keep their old dragging.

The piano roll has no dragging (notes are clicked on and off), so it needed no change.

## 3. Odd bugs and reliability

**Done on 2026-12-31.**

- Deleting a sound says which clips and pads go with it, happens in one transaction (a failed delete used to remove the sound anyway), and can be undone from **Deleted sounds** in the library. Restoring never overwrites what was added to the arrangement since.
- Failed commands, interface errors and native panics are written to a local `errors.log`, shown in Settings. A view that crashes says so and can be retried.
- A native test deletes and restores a sound, then runs 80 quick edits, drags, undos and redos during playback and compares the reopened project with the screen. It found no difference.
- A test covers that export settings and saved marks do not follow you into another project.

When you next see an odd bug, note the workspace, the last few actions and whether sound was playing, and attach the error log.

## 4. Carried over from the first proposal

**Done on 2026-12-31.** A browser test walks the start buttons and the keep-and-export flow by keyboard at 1280 × 720 and 1920 × 1080, and a native test brings a design back after a restart. Drafts are kept for the Sound and Synth studios once something has been changed.

- **Start buttons on Overview:** Quick variations, Edit graph, Design a synth sound, Make a loop, Import audio.
- **Transport:** show what is playing; resume only if the target is unchanged; Shift+Space stops in an empty workspace.
- **Sound design drafts:** recover an unsaved graph or Synth variation parents after a restart, and explain Save Project against Save to Library.
- **Agent access:** readable A/B comparison from the MCP measurements, recent tool actions and undo.
- Check the keep-and-export flow by keyboard at 1280 × 720.

## 5. After the above

- **Beat Systems:** per-step velocity, seeded chance and rolls are **done on 2026-12-31**. Each step of a pattern has its own volume (100, 75, 50 or 25 %), chance and 1–4 hits. A pattern's seed decides which notes with a chance sound, so every repeat, reopen and export is the same; **Reroll** picks another seed. **Beat maps** were chosen over live pads and are **done on 2026-12-31**: a pad blends nine original drum grooves (steady to broken, laid back to driving), with a density for kick, snare and hats and a seeded per-bar variation. It writes ordinary steps. The pad's position is kept until the app closes; how the grooves sound has not been judged by ear.
- **Release readiness:** measured on 2026-12-31 with [`measure.mjs`](../../tests/native/measure.mjs), [results](../project/testing.md#measured-on-2026-12-31). The RPM builds with its menu entry, icons and licences.
  Open:
  - Install the RPM on a clean Fedora KDE system; check the icon in the menu, taskbar and window.
  - Device changes and scaled displays on the desktop.
  - Cold launch after a reboot, and delay from key press to speaker.
  - Listen to exports in Godot.
  - Third-party licence notices and an About screen, needed before handing the RPM to anyone ([licensing](../project/licensing.md)).

## Done since the first proposal

- Saves are tied to the project session, and Save Project waits for queued writes.
- Waveform edits, undo and redo run in order per sound.
- Several variations can be kept and exported together.
- Opening a project resets export replacement; changed export settings need fresh confirmation.

## Limits of this review

The findings above were written before the work: no fresh listening tests, no end-to-end latency, memory or frame-rate measurements, and no reproduction of the bugs above.
