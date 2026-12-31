# MVP specification

Status: proposed. Requirements come from the brief; the specific limits and behaviours below are proposals.

## Projects

- A project is a directory ([storage](../architecture/storage.md)). Create asks for name and parent folder.
- Changes persist continuously. **Save project** (Ctrl+S) commits the focused field, waits for pending edits and confirms only after the database checkpoint succeeds.
- If saving an arrangement, soundscape or description fails, the app keeps the draft in memory. Correct the error and use **Save project** to retry. Closing or switching projects waits for pending writes and stops on a failed draft.
- Recent projects: last 10, stored in app config. Missing ones are shown disabled with "Locate…" and "Remove".
- Missing audio files are flagged per asset with "Relink" (matched by content hash) and never deleted automatically.
- A second instance opening the same project is refused with a lock message.

## Sound FX Studio

- Categories: Sci-fi, Mechanical, Impacts, Environment, Interface, Explosions. At least 4 presets each.
- Basic controls: duration (0.05–30 s), pitch (±24 semitones), intensity, texture, randomness (all 0–100), variations (1–16), seed (shown, editable, lockable).
- Graph editor: oscillators, noise, samples, filters, distortion, effects, levels, and curves for volume, pitch and cutoff.
- Variations appear as a list with mini waveforms. Keys 1–9 audition; A/B compares two.
- Results are temporary until saved. Saving stores the rendered audio and the full recipe.
- In Quick and Graph, check any subset independently of auditioning and Pin A. Save & export keeps the checked variations in batch order and opens the exporter with exactly those library IDs. Repeating the action reuses the saved copies for that batch.
- "Edit" opens a saved result in the Audio Editor; "Open in Sounds" reopens its graph so that Save updates it; "Vary again" reloads a preset's settings.

## Music Studio

- Procedural loop: mood (6 options), key and scale, tempo 60–180 BPM, time signature 4/4 or 3/4, length 2–16 bars, seed.
- Output is separate parts (drums, bass, harmony, melody) as editable patterns placed on four tracks.
- Up to 16 tracks (at least 4 required). Rename and colour tracks.
- Clips: move, duplicate, trim both edges, split at playhead, delete; snap to bar/beat or off.
- Clips on one track may not overlap.
- Track gain (−60 to +6 dB), pan, mute, solo; master gain and peak meter with clip indicator.
- Loop region by dragging the ruler; scrubbing by dragging the playhead.
- Export the whole arrangement or the loop region. Loop-region export can wrap the reverb-free release tail to the start for seamless looping.

### Pattern editor

Added on 2026-12-30 (decision D7). Synth parts matter most; the drum machine shares the same grid.

- A pattern is 1 to 8 bars of steps, four to a beat (128 steps at most in 4/4), with swing. Melodies and drums are edited separately (**Melody** and **Drums**).
- **Synth tracks:** built-in bass, lead, pad and chiptune instruments made with the synthesis engine. Controls: oscillator, envelope, filter and distortion.
- **Note editor** (added 2026-12-31, D9): pitch upwards with a piano keyboard down the side, time across. Click to place a note, drag to move it, drag its end to lengthen it, click it to remove it; the keyboard does the same. Only notes of the song's key are offered unless that is turned off. One click can place a chord, a four-note chord or an octave built from the key. A bar can be copied, pasted and repeated through the pattern. The pattern's other melody instruments show faded behind the one being edited, at their own pitches, and cannot be touched. **Suggest a melody** writes a starting tune by fixed, seeded rules (not AI) that suit a bass, chord or lead instrument, to be changed by hand.
- **Drum tracks:** synthesised kick, snare, hats, toms, clap and cymbals. Each hit is a step with its own volume.
- Any step can also have a chance of sounding (decided by the pattern's seed, so every repeat and export agrees) and be split into 2 to 4 hits.
- **Beat map:** a pad beside the drum grid that blends original drum grooves (steady to off-beat, gentle to energetic), with named starting styles, an amount for each drum and seeded variation between bars. It writes kick, snare and closed hat, and open hat, claps, toms and cymbal when asked. It can play the pattern while it is changed.
- Any library sound can be assigned to a drum pad.
- Patterns A to D. A pattern is placed on the arrangement as a clip and can be exported as a seamless loop.
- Changing tempo re-times patterns; nothing is stretched.
- A pattern being played repeats until stopped, and edits are heard in place without losing the beat.
- Edits can be undone. The grid is keyboard operable.
- The procedural loop generator writes its parts as patterns, so every generated note can be changed.

Not included: note timing finer than a step, MIDI files or controllers, live playing, sampled instruments (piano, strings, brass), effects beyond the synth controls.

## Synth studio

Added on 2026-12-30 with the redesign: layered soundscapes written from a mood, key and length, shaped with a sound pad and a journey curve, then kept as library music or sent to the Music Studio as tracks ([design](../design/ui-ux.md#synth)). Rule-based and seeded; no AI.

In **Sound design**, start with a riser, sweep or drone. Adjust the sound, preview it, save it as a library sound or send its editable modules and curves to Sound FX. Capture two parents and breed four variations at a time. A child can become a parent. The same parent settings, mutation amount and breeding seed must reproduce the same batch. Undo and redo cover edits, parent choices and breeding.

## Audio Editor

- Zoom from whole file to sample level; scroll; select.
- Operations: trim, split (into two assets referencing one source), gain (−60 to +24 dB), fade in/out (linear or equal power), reverse, peak normalise (target dBFS), loop points.
- Operations are listed in the inspector and can be changed or removed.
- Undo/redo covers all edits in the editor and arrangement, for the current session.

## Asset Library

- Import WAV, FLAC, OGG Vorbis, MP3 (file picker or drag and drop). Files are copied into the project.
- Limits: ≤ 2 channels, ≤ 30 min, ≤ 500 MB. Anything else is rejected with the reason.
- Grid or list with waveform preview, audition, type, category, tags, favourite, duration, rate, channels, origin, licence.
- Search by name and tag; filter by category, collection, origin, favourite.
- Delete moves to a project trash folder.

## Export

| Format     | Sample rates            | Depth / quality              | Channels     |
| ---------- | ----------------------- | ---------------------------- | ------------ |
| WAV        | 22.05, 44.1, 48, 96 kHz | 16, 24-bit PCM; 32-bit float | mono, stereo |
| FLAC       | 22.05, 44.1, 48, 96 kHz | 16, 24-bit                   | mono, stereo |
| OGG Vorbis | 22.05, 44.1, 48 kHz     | quality slider               | mono, stereo |

- Naming template: `{project}_{asset}_{variation}`; unsafe characters replaced.
- Existing files are never overwritten silently: default appends a number; "Replace" needs confirmation.
- Optional peak normalisation. TPDF dither when reducing to 16-bit.
- Writes go to a temporary file, are re-opened and checked (format, frames, channels), then renamed.
- Presets: "Godot SFX" (WAV 16-bit 48 kHz mono), "Godot music loop" (OGG stereo), "Archive" (FLAC 24-bit).
- WAV files use plain PCM or float headers, and loop points are written as a `smpl` chunk, which Godot reads. For OGG the export dialog states the loop offset to enter in Godot.

## Acceptance criteria

| ID    | Criterion                                        | Evidence                             | Milestone |
| ----- | ------------------------------------------------ | ------------------------------------ | --------- |
| AC-1  | Installs and launches on Fedora KDE              | RPM on a clean user/VM               | M6        |
| AC-2  | Create, save, reopen a project                   | automated + native E2E               | M1        |
| AC-3  | Generates audio offline                          | test with network disabled           | M2        |
| AC-4  | Seeded results reproduce                         | golden hashes                        | M2        |
| AC-5  | Multiple variations generate and audition        | E2E + listening check                | M3        |
| AC-6  | Imports external audio                           | fixtures per format                  | M3        |
| AC-7  | Non-destructive editing                          | source hash unchanged                | M3        |
| AC-8  | Assets saved and findable                        | integration tests                    | M3        |
| AC-10 | Creates an original procedural loop              | determinism test + listening         | M5        |
| AC-11 | Arranges clips on ≥ 4 tracks                     | E2E                                  | M5        |
| AC-12 | Volume, pan, mute, solo                          | mix tests on rendered output         | M5        |
| AC-13 | Loop regions audition                            | sample-accurate test + listening     | M5        |
| AC-18 | Builds synth and drum patterns, hears and arranges them | determinism test, E2E, listening | M5 |
| AC-14 | Valid, playable WAV, OGG, FLAC                   | decode check + playback              | M3, M5    |
| AC-15 | Plays in Godot (WAV, OGG)                        | headless import script + manual play | M3        |
| AC-16 | Recovers from missing files                      | fault-injection tests                | M3        |
| AC-17 | Memory and responsiveness measured               | report against NR targets            | M6        |
