# Music arrangement data model

Status: implemented in Milestone 5 as `ad_core::Song`, one per project. The listing below is the shape of the design; the code differs in these ways: there is no arrangement id or name, the sample rate is fixed at 48 kHz, key and scale are separate fields, a clip's `source` is an asset or a pattern (a pattern clip repeats to fill its length), and tempo is limited to 40–240.

```rust
struct Arrangement {
    id: ArrangementId,
    name: String,
    sample_rate: u32,                 // 48_000
    tempo_bpm: f64,                   // 20..=300
    time_signature: (u8, u8),
    key: Option<Key>,
    master_gain_db: f32,
    loop_region: Option<FrameRange>,
    tracks: Vec<Track>,               // ordered
}

struct Track {
    id: TrackId,
    name: String,
    color: Rgb,
    gain_db: f32,
    pan: f32,                         // -1.0..=1.0
    mute: bool,
    solo: bool,
    clips: Vec<Clip>,                 // sorted by start, non-overlapping
}

struct Clip {
    id: ClipId,
    asset_id: AssetId,
    start: Frames,                    // position on timeline
    source_in: Frames,                // offset into the asset's edited audio
    length: Frames,
    gain_db: f32,
    fade_in: Frames,
    fade_out: Frames,
}
```

## Patterns

Patterns are stored in musical steps, not frames, so they follow the tempo.

```rust
struct Pattern {
    id: PatternId,
    name: String,
    bars: u8,                         // 1..=4
    swing: f32,
    parts: Vec<Part>,
}

struct Part {
    instrument: Instrument,           // synth recipe, drum voice or asset on a pad
    notes: Vec<Note>,
}

struct Note { step: u16, length: u16, pitch: i8, velocity: f32 }  // drums ignore pitch and length
```

A clip then refers to either an asset or a pattern. Pattern audio is rendered from the project tempo, and rendered again when the arrangement changes. Release tails wrap to the start so loops are seamless.

## Rules

- Ranges are half-open: `[start, start + length)`.
- `length > 0`; fades together `≤ length`; a song is at most 10 minutes. An audio clip that runs past the end of its sound plays silence.
- Clips reference assets and never copy audio. Duplicating a clip is cheap.
- Deleting an asset used by clips or pads requires confirmation; they go with it. Editing and deletion in the library are outside the Music Studio's undo.

## Mixing

- A track is audible if not muted and either no track is soloed or it is soloed. Mute wins over solo.
- Mono sources use constant-power pan (−3 dB centre); stereo sources use balance.
- Sum in float; master gain; meter; report clipping. No automatic limiter, so the export matches the mix.

## Musical time

`frames_per_beat = sample_rate × 60 / tempo_bpm`. Grid lines are computed from the beat index, not accumulated, to avoid drift.

Clips are stored in frames (decision D6). Changing tempo keeps every clip on its beat: starts and the loop region are rescaled, pattern clips keep their length in bars, audio clips are not stretched, and a clip that would then overlap is pushed later. One tempo per arrangement.

## Editing

Undo keeps whole copies of the song, which is small (no audio). A drag or a slider movement is one undo step.

## Future room

Fields with defaults allow later addition of MIDI clips (a `Clip` kind), tempo maps, automation lanes, and named sections for adaptive music. None is built now.
