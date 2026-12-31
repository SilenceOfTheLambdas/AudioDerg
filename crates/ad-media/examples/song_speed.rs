//! Times what a change to an arrangement costs:
//! `cargo run --release -p ad-media --example song_speed [-- song.json]`.
use std::time::Instant;

use ad_core::{ComposeRequest, Mood, Song};
use ad_media::{PartCache, Sounds, add_loop, mix_with};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut song: Song = match std::env::args().nth(1) {
        Some(path) => serde_json::from_str(&std::fs::read_to_string(path)?)?,
        None => [1, 2, 3, 4]
            .iter()
            .try_fold(Song::default(), |song, &seed| {
                let request = ComposeRequest {
                    mood: Mood::Upbeat,
                    bars: 8,
                    seed,
                };
                add_loop(&song, request)
            })?,
    };
    // Library sounds are not loaded; their clips are silent here.
    let (sounds, cache) = (Sounds::new(), PartCache::default());
    let time = |what: &str, song: &Song| {
        let (start, before) = (Instant::now(), cache.renders());
        mix_with(song, &sounds, &cache);
        println!(
            "{what:16} {:7.1} ms, {:3} parts synthesised",
            start.elapsed().as_secs_f64() * 1e3,
            cache.renders() - before
        );
    };
    time("first mix", &song);
    if let Some(track) = song.tracks.first_mut() {
        track.gain_db -= 3.0;
    }
    time("fader moved", &song);
    let notes = song.patterns.iter_mut().flat_map(|p| &mut p.parts);
    if let Some(note) = notes.flat_map(|part| part.notes.first_mut()).next() {
        note.velocity *= 0.9;
    }
    time("one note changed", &song);
    Ok(())
}
