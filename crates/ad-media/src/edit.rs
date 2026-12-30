use ad_core::{EditOp, FadeCurve};

use crate::Audio;

fn amplitude(db: f32) -> f32 {
    10.0_f32.powf(db / 20.0)
}

/// Gain of a fade-in at `position` in 0..1.
fn fade(position: f32, curve: FadeCurve) -> f32 {
    match curve {
        FadeCurve::Linear => position,
        FadeCurve::EqualPower => (position * std::f32::consts::FRAC_PI_2).sin(),
    }
}

/// Run the edit list over a copy of the source. Out-of-range values are
/// clamped, so a stored list can never fail to open.
pub fn apply(source: &Audio, edits: &[EditOp]) -> Audio {
    let mut audio = source.clone();
    let channels = usize::from(audio.channels);
    for edit in edits {
        let frames = audio.frames();
        match *edit {
            EditOp::Trim { start, end } => {
                let end = (end as usize).min(frames);
                let start = (start as usize).min(end);
                audio.samples.truncate(end * channels);
                audio.samples.drain(..start * channels);
            }
            EditOp::Gain { db } => {
                let gain = amplitude(db.clamp(-60.0, 24.0));
                audio.samples.iter_mut().for_each(|s| *s *= gain);
            }
            EditOp::FadeIn {
                frames: length,
                curve,
            } => {
                let length = (length as usize).min(frames);
                for (i, frame) in audio
                    .samples
                    .chunks_exact_mut(channels)
                    .take(length)
                    .enumerate()
                {
                    let gain = fade(i as f32 / length as f32, curve);
                    frame.iter_mut().for_each(|s| *s *= gain);
                }
            }
            EditOp::FadeOut {
                frames: length,
                curve,
            } => {
                let length = (length as usize).min(frames);
                let tail = audio.samples.chunks_exact_mut(channels).rev().take(length);
                for (i, frame) in tail.enumerate() {
                    let gain = fade(i as f32 / length as f32, curve);
                    frame.iter_mut().for_each(|s| *s *= gain);
                }
            }
            EditOp::Reverse => {
                audio.samples = audio
                    .samples
                    .chunks_exact(channels)
                    .rev()
                    .flatten()
                    .copied()
                    .collect();
            }
            EditOp::Normalize { peak_db } => {
                let peak = audio.samples.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
                if peak > 0.0 {
                    let gain = amplitude(peak_db.clamp(-60.0, 0.0)) / peak;
                    audio.samples.iter_mut().for_each(|s| *s *= gain);
                }
            }
        }
    }
    audio
}
