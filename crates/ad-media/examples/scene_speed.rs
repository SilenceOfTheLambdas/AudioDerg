//! Times and measures soundscapes: `cargo run --release -p ad-media --example scene_speed`.
use std::time::Instant;

use ad_core::{Mood, SceneRequest};
use ad_media::{NoteCache, render_scene, write_scene};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    use Mood::{Calm, Heroic, Melancholy, Mysterious, Tense, Upbeat};
    for mood in [Calm, Tense, Heroic, Mysterious, Upbeat, Melancholy] {
        let mut scene = write_scene(SceneRequest {
            mood,
            key: 2,
            secs: 60.0,
            looped: true,
            seed: 7,
        })?;
        let mut cache = NoteCache::default();
        let timed = |scene: &_, cache: &mut _| {
            let start = Instant::now();
            let audio = render_scene(scene, cache);
            (start.elapsed().as_millis(), audio)
        };
        let (first, audio) = timed(&scene, &mut cache);
        scene.journey[1][1] = 0.9;
        let (journey, _) = timed(&scene, &mut cache);
        scene.layers[1].x += 0.05;
        let (pad, _) = timed(&scene, &mut cache);
        let peak = audio.samples.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
        let power: f64 = audio.samples.iter().map(|s| f64::from(s * s)).sum();
        let level = 10.0 * (power / audio.samples.len() as f64).log10();
        println!(
            "{mood:?}: {:.0} s; first {first} ms, journey {journey} ms, pad {pad} ms; peak {peak:.2}, level {level:.1} dB",
            audio.frames() as f64 / 48_000.0
        );
    }
    Ok(())
}
