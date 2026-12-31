//! Bounded acoustic summaries of the actual playback buffer, including edits.
use rustfft::{FftPlanner, num_complex::Complex32};
use serde_json::{Value, json};

use crate::RATE;

const N: usize = 2048;
const BIN: f32 = RATE as f32 / N as f32;
const WINDOWS: usize = 64;
const STEP: usize = RATE as usize / 200; // 5 ms envelope
const FLOOR: f64 = 1e-10;

fn rounded(n: f64) -> f64 {
    (n * 100.0).round() / 100.0
}

#[derive(Default)]
struct Spectrum {
    power: f64,
    moment: f64,
    flatness: f64,
    pitch: f64,
    pitched: f64,
    squared_pitch: f64,
    confidence: f64,
}

impl Spectrum {
    fn add(&mut self, bins: &[Complex32]) {
        let mut energy = 0.0;
        let mut moment = 0.0;
        let mut logs = 0.0;
        let mut top = 0;
        for (i, bin) in bins.iter().enumerate() {
            let power = f64::from(bin.norm_sqr());
            if power > f64::from(bins[top].norm_sqr()) {
                top = i;
            }
            energy += power;
            moment += power * i as f64;
            logs += (power + 1e-20).ln();
        }
        if energy < FLOOR {
            return;
        }
        self.moment += moment * f64::from(BIN);
        self.power += energy;
        let count = bins.len() as f64;
        self.flatness += (logs / count).exp() * count;
        // Only report a pitch when a single resolved tone dominates. This
        // deliberately abstains on chords, broad noise and rapid sweeps.
        if (2..bins.len() - 1).contains(&top) {
            let [a, b, c] = [top - 1, top, top + 1].map(|i| f64::from(bins[i].norm_sqr()));
            let share = (a + b + c) / energy;
            if share >= 0.72 && top < 200 {
                let [l, m, r] = [a, b, c].map(|v| (v + 1e-20).ln());
                let offset = (0.5 * (l - r) / (l - 2.0 * m + r)).clamp(-0.5, 0.5);
                let hz = (top as f64 + offset) * f64::from(BIN);
                self.pitch += energy * hz;
                self.squared_pitch += energy * hz * hz;
                self.pitched += energy;
                self.confidence += energy * share;
            }
        }
    }
    fn centroid(&self) -> Option<f64> {
        (self.power > FLOOR).then(|| rounded(self.moment / self.power))
    }
    fn flatness(&self) -> Option<f64> {
        (self.power > FLOOR).then(|| rounded(self.flatness / self.power))
    }
    fn pitch(&self) -> Option<f64> {
        if self.pitched <= self.power * 0.65 {
            return None;
        }
        let hz = self.pitch / self.pitched;
        let variance = self.squared_pitch / self.pitched - hz * hz;
        // A mean between unrelated tones would describe a note that never played.
        (variance < (0.08 * hz).powi(2)).then(|| rounded(hz))
    }
}

/// Interleaved mono or stereo at the project rate. Spectral work is capped
/// even for long imports. Only the level and stereo pass visits every frame.
pub fn describe(samples: &[f32], channels: u16) -> Value {
    let ch = usize::from(channels.max(1));
    let frames = samples.len() / ch;
    let mut peak = 0.0_f32;
    let mut clipped = 0;
    let mut power = 0.0;
    let mut side = 0.0;
    let mut envelope = Vec::new();
    for block in samples.chunks(ch * STEP) {
        let mut sum = 0.0;
        for pair in block.chunks_exact(ch) {
            for &v in pair {
                peak = peak.max(v.abs());
                clipped += usize::from(v.abs() >= 1.0);
                sum += f64::from(v).powi(2);
            }
            if ch == 2 {
                side += 0.5 * (f64::from(pair[0]) - f64::from(pair[1])).powi(2);
            }
        }
        power += sum;
        envelope.push((sum / block.len() as f64).sqrt());
    }
    let loudest = envelope.iter().copied().fold(0.0, f64::max);
    let silent = loudest <= 1e-5;
    let above = |fraction| {
        envelope
            .iter()
            .position(|v| *v >= loudest * fraction)
            .unwrap_or(0)
    };
    let attack = (above(0.9) - above(0.1)) * 5;
    let apex = above(1.0);
    let decay = envelope
        .iter()
        .skip(apex)
        .position(|v| *v <= loudest * 0.1)
        .map(|n| n * 5);

    let mut total = Spectrum::default();
    let mut bands: [Spectrum; 4] = Default::default();
    let fft = FftPlanner::new().plan_fft_forward(N);
    let mut buffer = vec![Complex32::default(); N];
    let window: Vec<_> = (0..N)
        .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos())
        .collect();
    if !silent {
        let count = (frames.div_ceil(N / 2).div_ceil(4) * 4).clamp(4, WINDOWS);
        for i in 0..count {
            // For sparse, long files a fixed midpoint can miss a transient entirely.
            let start = frames * i / count;
            let end = frames * (i + 1) / count;
            let center = if end - start > N {
                let first = start / STEP;
                let last = end.div_ceil(STEP);
                let at = (first..last)
                    .max_by(|&a, &b| envelope[a].total_cmp(&envelope[b]))
                    .unwrap_or(first);
                (at * STEP + STEP / 2).clamp(start, end)
            } else {
                (start + end) / 2
            };
            for channel in 0..ch {
                for (j, bin) in buffer.iter_mut().enumerate() {
                    let value = (center + j)
                        .checked_sub(N / 2)
                        .and_then(|frame| samples.get(frame * ch + channel))
                        .copied()
                        .unwrap_or(0.0);
                    *bin = Complex32::new(value * window[j], 0.0);
                }
                fft.process(&mut buffer);
                total.add(&buffer[..N / 2]);
                bands[4 * i / count].add(&buffer[..N / 2]);
            }
        }
    }
    let ms = |frame: usize| rounded(frame as f64 * 1000.0 / f64::from(RATE));
    let contour: Vec<_> = bands
        .iter()
        .enumerate()
        .map(|(i, s)| {
            json!({
                "startMs":ms(frames*i/4), "endMs":ms(frames*(i+1)/4),
                "centroidHz":s.centroid(), "flatness":s.flatness(), "pitchHz":s.pitch(),
                "pitchConfidence":if s.pitch().is_some() {rounded(s.confidence/s.power)} else {0.0},
            })
        })
        .collect();
    let mut summary = if silent {
        "Silent or below the measurement floor.".to_owned()
    } else {
        let onset = if attack < 25 {
            "sharp"
        } else if attack < 120 {
            "moderate"
        } else {
            "gradual"
        };
        let texture = match total.flatness() {
            Some(x) if x >= 0.25 => "noise-like",
            _ if total.pitch().is_some() => "tonal",
            _ => "mixed or filtered",
        };
        let colour = match total.centroid() {
            Some(x) if x < 800.0 => "dark",
            Some(x) if x > 3500.0 => "bright",
            Some(_) => "midrange",
            None => "spectrally unresolved",
        };
        let mut text = format!(
            "{} ms, {onset} attack, {texture} texture, {colour} overall.",
            ms(frames)
        );
        if let (Some(a), Some(b)) = (bands[0].centroid(), bands[3].centroid()) {
            if b > a * 1.25 {
                text.push_str(" Brightens towards the end.");
            }
            if b < a * 0.8 {
                text.push_str(" Darkens towards the end.");
            }
        }
        if let Some(ms) = decay {
            text.push_str(&format!(" Falls 20 dB in {ms} ms after the peak."));
        }
        if ch == 2 && side / power > 0.25 {
            text.push_str(" Strong stereo differences.");
        }
        match (bands[0].pitch(), bands[3].pitch()) {
            (Some(a), Some(b)) => text.push_str(&format!(
                " Dominant tone starts near {a:.0} Hz and ends near {b:.0} Hz."
            )),
            _ => text.push_str(" No reliable end-to-end pitch estimate."),
        }
        text
    };
    if clipped > 0 {
        summary.push_str(" Full-scale samples detected. Check for clipping.");
    }
    // At the peak guard's ceiling, so it was probably turned down to fit.
    let at_ceiling = peak >= 0.965;
    if at_ceiling && clipped == 0 {
        summary.push_str(" Peak is at the ceiling.");
    }
    json!({
        "atCeiling":at_ceiling,
        "summary":summary,"frames":frames,"sampleRateHz":RATE,"durationMs":ms(frames),"channels":ch,
        "silent":silent,"peakDbFS":(peak>0.0).then(|| rounded(20.0*f64::from(peak).log10())),
        "fullScaleSamples":clipped,"possibleClipping":clipped>0,
        "attackMs":(!silent).then_some(attack),"decay20dBMs":if silent {None} else {decay},
        "sideEnergyFraction":(!silent).then(||rounded(side/power)),
        "toneDominatedEnergyFraction":(total.power>FLOOR).then(||rounded(total.pitched/total.power)),
        "centroidHz":total.centroid(),"flatness":total.flatness(),"contour":contour
    })
}

/// Say how much louder than the ceiling a render was before it was turned down.
/// Turning levels down does nothing audible until this reaches zero.
pub fn note_overload(report: &mut Value, over_db: f64) {
    report["overCeilingDb"] = json!(rounded(over_db));
    if over_db >= 0.1 {
        let summary = report["summary"].as_str().unwrap_or_default();
        report["summary"] = json!(format!(
            "{summary} Overloaded: turned down {over_db:.1} dB to fit. Lower levels or drive by that much."
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tone(hz: f32) -> Vec<f32> {
        (0..RATE)
            .map(|i| 0.6 * (std::f32::consts::TAU * hz * i as f32 / RATE as f32).sin())
            .collect()
    }
    #[test]
    fn sparse_transient_is_not_mistaken_for_silence() {
        let mut clip = vec![0.0; RATE as usize * 10];
        clip[100] = 1.0;
        let result = describe(&clip, 1);
        assert_eq!(result["silent"], false);
        assert!(result["centroidHz"].is_number());
        assert_eq!(result["decay20dBMs"], 5);
        assert_eq!(result["attackMs"], 0);
    }
    #[test]
    fn overload_is_reported() {
        let mut report = describe(&tone(440.), 1);
        assert_eq!(report["atCeiling"], false);
        note_overload(&mut report, 0.0);
        assert!(
            !report["summary"]
                .as_str()
                .unwrap_or_default()
                .contains("Overloaded")
        );
        note_overload(&mut report, 6.0);
        assert_eq!(report["overCeilingDb"], 6.0);
        assert!(
            report["summary"]
                .as_str()
                .unwrap_or_default()
                .contains("6.0 dB")
        );
    }
    #[test]
    fn tones_and_width() {
        let t = tone(440.);
        let report = describe(&t, 1);
        assert!((report["centroidHz"].as_f64().unwrap_or_default() - 440.).abs() < 2.);
        assert!((report["contour"][0]["pitchHz"].as_f64().unwrap_or_default() - 440.).abs() < 2.);
        let stereo: Vec<_> = t.iter().flat_map(|&x| [x, -x]).collect();
        assert_eq!(describe(&stereo, 2)["sideEnergyFraction"], 1.0);
    }
    #[test]
    fn silence_noise_clipping_and_ambiguous_pitch() {
        let silent = describe(&[0.; 100], 1);
        assert_eq!(silent["silent"], true);
        assert!(silent["centroidHz"].is_null());
        assert!(silent["peakDbFS"].is_null());
        let mut seed = 42u32;
        let noise: Vec<_> = (0..48000)
            .map(|_| {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                seed as f32 / u32::MAX as f32 - 0.5
            })
            .collect();
        let report = describe(&noise, 1);
        assert!(report["flatness"].as_f64().unwrap_or_default() > 0.4);
        assert!(report["contour"][1]["pitchHz"].is_null());
        let chord: Vec<_> = tone(440.)
            .into_iter()
            .zip(tone(660.))
            .map(|(a, b)| a + b)
            .collect();
        let report = describe(&chord, 1);
        assert_eq!(report["possibleClipping"], true);
        assert!(report["contour"][2]["pitchHz"].is_null());
    }
}
