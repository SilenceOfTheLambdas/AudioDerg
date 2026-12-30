//! S4: is synthesis bit-exact across runs, threads and build profiles?
//! Throwaway spike, not the engine design.
use rand_chacha::ChaCha8Rng;
use rand_core::{Rng, SeedableRng};
use sha2::{Digest, Sha256};
use std::f64::consts::{PI, TAU};
use std::time::Instant;

const SR: f64 = 48_000.0;

#[derive(Clone, Copy)]
enum Wave {
    Sine,
    Saw,
    Square,
    Triangle,
    Noise,
}

fn seed_for(seed: u64, variation: u64, layer: u64) -> u64 {
    // SplitMix64 finaliser over the three inputs.
    let mut z = seed
        .wrapping_add(variation.wrapping_mul(0x9E37_79B9_7F4A_7C15))
        .wrapping_add(layer.wrapping_mul(0xD1B5_4A32_D192_ED03));
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

fn unit(rng: &mut ChaCha8Rng) -> f64 {
    f64::from(rng.next_u32()) / f64::from(u32::MAX)
}

fn blep(t: f64, dt: f64) -> f64 {
    if t < dt {
        let x = t / dt;
        2.0 * x - x * x - 1.0
    } else if t > 1.0 - dt {
        let x = (t - 1.0) / dt;
        x * x + 2.0 * x + 1.0
    } else {
        0.0
    }
}

fn layer(out: &mut [f32], wave: Wave, seed: u64) {
    let mut rng = ChaCha8Rng::seed_from_u64(seed);
    let base = 60.0 + 800.0 * unit(&mut rng);
    let sweep = -24.0 + 48.0 * unit(&mut rng);
    let cutoff = 300.0 + 6000.0 * unit(&mut rng);
    let drive = 1.0 + 4.0 * unit(&mut rng);
    let n = out.len() as f64;
    let (mut phase, mut s1, mut s2) = (0.0_f64, 0.0_f64, 0.0_f64);
    for (i, o) in out.iter_mut().enumerate() {
        let t = i as f64 / n;
        let freq = base * libm::pow(2.0, sweep * t / 12.0);
        let dt = freq / SR;
        let raw = match wave {
            Wave::Sine => libm::sin(TAU * phase),
            Wave::Saw => 2.0 * phase - 1.0 - blep(phase, dt),
            Wave::Square => {
                (if phase < 0.5 { 1.0 } else { -1.0 }) + blep(phase, dt)
                    - blep((phase + 0.5) % 1.0, dt)
            }
            Wave::Triangle => 4.0 * libm::fabs(phase - 0.5) - 1.0,
            Wave::Noise => unit(&mut rng) * 2.0 - 1.0,
        };
        phase = (phase + dt) % 1.0;
        // TPT state-variable low-pass with a moving cutoff.
        let fc = cutoff * libm::exp(-2.0 * t);
        let g = libm::tan(PI * fc / SR);
        let a1 = 1.0 / (1.0 + g * (g + 0.7));
        let v1 = a1 * (s1 + g * (raw - s2));
        let v2 = s2 + g * v1;
        s1 = 2.0 * v1 - s1;
        s2 = 2.0 * v2 - s2;
        let env = if t < 0.02 {
            t / 0.02
        } else {
            libm::exp(-4.0 * (t - 0.02))
        };
        *o += (libm::tanh(v2 * drive) * env / 6.0) as f32;
    }
}

fn render(seed: u64, variation: u64, frames: usize) -> Vec<f32> {
    let mut out = vec![0.0_f32; frames];
    let waves = [
        Wave::Sine,
        Wave::Saw,
        Wave::Square,
        Wave::Triangle,
        Wave::Noise,
        Wave::Sine,
    ];
    for (i, w) in waves.into_iter().enumerate() {
        layer(&mut out, w, seed_for(seed, variation, i as u64));
    }
    out
}

fn hash(samples: &[f32]) -> String {
    let mut h = Sha256::new();
    for s in samples {
        h.update(s.to_bits().to_le_bytes());
    }
    h.finalize()
        .iter()
        .take(16)
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn main() {
    let frames = 96_000; // 2 s
    let start = Instant::now();
    let serial: Vec<Vec<f32>> = (0..8).map(|v| render(48_213_907, v, frames)).collect();
    let serial_time = start.elapsed();
    let start = Instant::now();
    let parallel: Vec<Vec<f32>> = std::thread::scope(|s| {
        let handles: Vec<_> = (0..8)
            .map(|v| s.spawn(move || render(48_213_907, v, frames)))
            .collect();
        handles.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let parallel_time = start.elapsed();
    let mut failed = false;
    for (v, (a, b)) in serial.iter().zip(&parallel).enumerate() {
        let finite = a.iter().all(|s| s.is_finite());
        let peak = a.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
        failed |= hash(a) != hash(b) || !finite || peak > 1.0 || peak == 0.0;
        println!("HASH v{v} {} peak={peak:.3}", hash(a));
    }
    eprintln!("8 x 2 s x 6 layers: serial {serial_time:?}, 8 threads {parallel_time:?}");
    assert!(!failed, "thread mismatch or bad samples");
}
