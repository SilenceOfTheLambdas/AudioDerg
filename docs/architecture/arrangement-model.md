# Music arrangement data model

Status: proposed.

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

Proposed. Patterns are stored in musical steps, not frames, so they follow the tempo.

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

A clip then refers to either an asset or a pattern. Pattern audio is rendered from the project tempo, cached, and rendered again when the pattern or tempo changes. Release tails wrap to the start so loops are seamless.

## Rules

- Ranges are half-open: `[start, start + length)`.
- `length > 0`; `source_in + length ≤ asset length`; fades together `≤ length`.
- Clips reference assets and never copy audio. Duplicating a clip is cheap.
- If an asset edit shortens it, affected clips are clamped and the user is told; the edit is undoable.
- Deleting an asset used by clips requires confirmation; the clips go with it in one undoable step.

## Mixing

- A track is audible if not muted and either no track is soloed or it is soloed. Mute wins over solo.
- Mono sources use constant-power pan (−3 dB centre); stereo sources use balance.
- Sum in float; master gain; meter; report clipping. No automatic limiter, so the export matches the mix.

## Musical time

`frames_per_beat = sample_rate × 60 / tempo_bpm`. Grid lines are computed from the beat index, not accumulated, to avoid drift.

Clips are stored in frames (decision D6). Changing tempo moves the grid, not the audio; the UI warns and offers to shift clip starts proportionally (audio is not stretched). One tempo per arrangement.

## Editing

Every change is a command with an inverse (`MoveClip`, `TrimClip`, `SplitClip`, `AddTrack`, …). A drag produces one undo step.

## Future room

`schema_version` allows later addition of MIDI clips (a `Clip` kind), tempo maps, automation lanes, and named sections for adaptive music. None is built now.
