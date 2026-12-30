# Synthesis and DSP architecture

Status: built. There are two sound engines: layers (engine 1, the Quick view and presets) and graphs (engine 2, the graph editor).

## Engine 1: recipe

A sound is fully described by serialisable data:

```rust
struct Recipe {
    engine_version: u32,
    preset: PresetRef,          // id + version, for display only
    seed: u64,
    duration_frames: u32,
    sample_rate: u32,
    macros: Macros,             // pitch, intensity, texture, randomness
    layers: Vec<Layer>,         // at most 8, fully resolved
    master: MasterChain,
}
```

The recipe stores resolved layer values, so editing a preset later never changes saved sounds.

## Signal path

```text
per layer:  source → pitch env / LFO → filter → amp ADSR → drive → gain/pan
master:     sum → distortion → DC blocker → gain → peak guard
```

| Primitive   | Method                                                                            |
| ----------- | --------------------------------------------------------------------------------- |
| Sine        | phase accumulator, `libm` sine                                                    |
| Square, saw | PolyBLEP anti-aliasing                                                            |
| Triangle    | PolyBLAMP or integrated square                                                    |
| Noise       | white, pink, brown from the seeded PRNG                                           |
| Envelopes   | ADSR; multi-point pitch and filter envelopes                                      |
| Filter      | state-variable (low, high, band), stable under modulation                         |
| Distortion  | soft clip (tanh), hard clip, bit/rate reduction; 2× oversampling for the clippers |
| Peak guard  | scale down if peak exceeds −0.3 dBFS, and report it                               |

Parameters are clamped on input. Any non-finite sample fails the render with an error instead of reaching output.

## Macro controls

Each preset declares how the four macros move its underlying parameters (target, range, curve) and how far randomness may jitter each one. This keeps "intensity" meaningful per category without special code.

## Categories

| Category    | Typical construction                                                 |
| ----------- | -------------------------------------------------------------------- |
| Sci-fi      | swept oscillators, FM-style pitch LFO, resonant filter               |
| Mechanical  | pulse trains of filtered noise clicks, metallic partials             |
| Impacts     | noise burst + low sine thump with fast pitch drop                    |
| Environment | long filtered noise with slow random modulation (wind, rain, hum)    |
| Interface   | short tonal blips and clicks                                         |
| Explosions  | brown noise, falling low-pass, distortion, sub layer, delayed debris |

## Determinism

- PRNG: ChaCha8, never an unspecified default generator.
- Seed derivation: a documented hash of `(seed, variation_index, layer_index, stream)`, so adding a layer does not change the others.
- Transcendental functions come from `libm`; no fast-math; each variation renders single-threaded (variations may run in parallel).
- Sample rate is part of the recipe.

**Guarantee:** same recipe and `engine_version` produce identical samples on the same platform. Cross-platform identity is a goal to be tested when other platforms arrive.

`engine_version` increments whenever output changes. Old engines are not retained: the rendered file is stored as the asset, so saved sounds never change, and the UI says when regenerating would differ.

## As built in Milestone 2

- Output is mono unless a layer is panned (added in Milestone 3). Assets saved from the former layer editor still open, as graphs.
- Envelope, delay and length values are fractions of the sound, so a preset keeps its shape at any duration.
- A preset's intensity and texture rules are JSON pointers with a linear range. Pitch shifts every oscillator and filter together.
- Oversampling is a light two-point average, not a filtered 2× stage.
- A non-finite sample is replaced with silence, not reported as an error. Tests check that no factory preset produces one.
- Every render gets 2 ms fades at both ends.

## Engine 2: graph

[ADR-0010](../decisions/0010-graph-engine.md) explains why. A graph has up to 64 modules and 160 wires and exactly one output.

| Module                   | Does                                                                                 | Can be moved       |
| ------------------------ | ------------------------------------------------------------------------------------ | ------------------ |
| Oscillator               | sine, triangle, square, saw or a drawn cycle, morphing into another; 1–7 voices       | pitch, morph       |
| Noise, Sample            | white, pink or brown; a library sound                                                 | sample pitch       |
| Filter                   | low, high or band pass                                                                | cutoff             |
| Drive, Ring, Comb        | soft, hard, crush or fold; multiply by a sine; a tuned, ringing delay                 | amount, pitch, mix |
| Level                    | volume and pan                                                                        | volume             |
| Chorus, Echo, Room       | stereo width; repeats; Freeverb-style reverb                                          | mix                |
| Curve, LFO               | a drawn line over the whole sound; seven repeating or random shapes                   | —                  |
| Output                   | gain, drive, trim, fades, reverse and blending the end into the start                 | —                  |

- Modules run in dependency order in blocks of 256 frames, in mono until something makes stereo.
- Drawn cycles have 64 points and are played from copies with fewer harmonics as the pitch rises, so they do not alias.
- A render also returns the sound before trimming and fades, which the curves are drawn over, and 48 levels per module for the pictures on the canvas.
- Random values depend on the seed and the module's number, so adding a module does not change the others.
- Variation 0 is the graph itself. The others move values around it; the ends of curves stay put.

## Pattern instruments

The synth voice (`ad-dsp/src/voice.rs`) is one or two oscillators plus a sub sine, a resonant low-pass filter with a falling sweep, an ADSR envelope and soft drive. It can also morph between two waves, stack up to seven drifting voices across the stereo field, sway slowly and glide from the note before. All of that is off in older songs, which render bit for bit as before (tested).

Chorus, echo (dotted eighths) and reverb apply to a whole part. The loop runs through them once beforehand, at least four seconds of it, so what rings on is heard at the start. A pattern becomes stereo when one of its parts is, at the same loudness. Drum voices are fixed layer recipes rendered by the sound-effect engine. Both are deterministic.

## Music generator

Rule-based and seeded, using the same primitives.

1. Mood selects drum patterns and density, melodic activity and instrument patches. Key, scale and tempo are the user's.
2. A chord progression is chosen by weighted transitions over scale degrees.
3. Bass follows chord roots on a rhythmic pattern; drums from generated step patterns; melody by constrained random walk on chord and scale tones with motif repetition.
4. Each part is written as an editable [pattern](arrangement-model.md#patterns), which renders to its own buffer of exactly `bars` length; release tails wrap to the start so the loop is seamless.

No transcriptions of existing works are encoded. Rule-based output can coincidentally resemble existing music; the docs say so and make no uniqueness guarantee.

## Soundscapes

A soundscape (`ad-core/src/scene.rs`, rendered by `ad-media/src/scene.rs`) is a tempo, a key, up to 16 chords, up to five layers (drone, chords, pulse, arpeggio, sparkle) and a journey curve. It is in 4/4 and at most four minutes. A mood and a seed write one; everything in it can then be changed. The same scene always renders the same.

- **Chords:** each is voiced as four notes in the close position that moves least from the one before, also from the last back to the first.
- **Sound pad:** each layer mixes four synth presets by the dot's position. Levels mix linearly, times and frequencies as ratios, and the two most present waves morph. Right also raises the cutoff; up adds drift and movement.
- **Journey:** its height at each moment sets one low-pass filter over the whole mix (450 Hz to about 19 kHz), the amount of reverb, and each layer's level. A layer fades in around its joining height.
- **Rendering:** each distinct note is rendered once and kept until no longer used; layers are built side by side, then share one reverb. A looped piece is warmed up on its own end, so it has no seam. Peaks above 0.65 are rounded off and never pass 0.89, so the journey's loudness is not flattened by normalising.

On 12 cores a one-minute piece takes about 0.5 to 0.8 s in a release build, and about the same after a change. The `libm` crate is optimised in development builds too; without that they were about four times slower.

**Into the arrangement:** each layer becomes a track of patterns up to four bars long, with loudness and brightness set per section. If the arrangement's tempo is about two or four times the soundscape's, the notes are spread out to match; otherwise it plays at the arrangement's speed and the app says so. The continuous filter, the shared reverb and the warm-up have no equivalent there, so it does not sound identical: save to the library for that.

## Synth sound design

The three starters in `src/features/synth/design.ts` build engine 2 graphs. Tone and noise have independent gains. A curve drives pitch in semitones and cutoff in octaves. Risers accelerate towards the end, sweeps use a resonant band-pass, and drones add a fifth and a slow cutoff LFO. A separate gain envelope feeds the room and output fades.

Breeding interpolates the seven numeric controls at 20%, 40%, 60% and 80% towards B. Each child inherits the nearer parent's graph structure. A repeatable random stream seeded by both parents and the breed seed perturbs each control within its range. Mutation is scaled down for duration. Children receive consecutive sound seeds and the next batch advances by four.

The native renderer keeps one Synth preview alongside the Sound FX batch. Both use the same generation ID sequence. Preview, playback, saving and graph transfer use the same graph and sound seed. Saving records the usual engine 2 recipe. The breeding session has no separate project schema.

## Edit rendering

Non-destructive operations apply in list order to the decoded source:

`Trim{start,end}` · `Gain{db}` · `FadeIn{len,curve}` · `FadeOut{len,curve}` · `Reverse` · `NormalizePeak{target_dbfs}`

Loop points are metadata, not an operation. Split creates two assets that share a source with complementary trims. Rendered results are cached by `hash(source, ops, engine_version)` and are disposable.

## Export conversion

Render at 48 kHz float → resample (rubato) → channel convert (mono = mean of L and R) → optional normalise → dither → encode. Resampling uses a fixed configuration so exports are repeatable.
