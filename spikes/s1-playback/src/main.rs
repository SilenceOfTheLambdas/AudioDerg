//! S1: does a Rust callback mixing 8 stereo sources play cleanly through cpal?
//!
//! s1-playback [--host pipewire|pulseaudio|alsa] [--secs N] [--buffer FRAMES]
//!             [--amp A] [--stress THREADS]
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

const RATE: u32 = 48_000;

thread_local!(static IN_CALLBACK: Cell<bool> = const { Cell::new(false) });
static CALLBACK_ALLOCS: AtomicU64 = AtomicU64::new(0);

/// Counts any heap use made while the audio callback is running.
struct Counting;
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        if IN_CALLBACK.get() {
            CALLBACK_ALLOCS.fetch_add(1, Relaxed);
        }
        unsafe { System.alloc(l) }
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        if IN_CALLBACK.get() {
            CALLBACK_ALLOCS.fetch_add(1, Relaxed);
        }
        unsafe { System.dealloc(p, l) }
    }
}
#[global_allocator]
static ALLOCATOR: Counting = Counting;

#[derive(Default)]
struct Stats {
    callbacks: AtomicU64,
    frames: AtomicU64,
    min_block: AtomicU64,
    max_block: AtomicU64,
    late: AtomicU64,
    max_gap_us: AtomicU64,
    max_work_us: AtomicU64,
    xruns: AtomicU64,
    output_latency_us: AtomicU64,
    commands: AtomicU64,
    command_us_sum: AtomicU64,
    command_us_max: AtomicU64,
}

enum Command {
    Play(Instant),
    Stop(Instant),
}

fn arg(name: &str, default: &str) -> String {
    let args: Vec<String> = std::env::args().collect();
    args.iter()
        .position(|a| a == name)
        .and_then(|i| args.get(i + 1))
        .cloned()
        .unwrap_or_else(|| default.into())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let secs: u64 = arg("--secs", "10").parse()?;
    let buffer: u32 = arg("--buffer", "512").parse()?;
    let amp: f32 = arg("--amp", "0.002").parse()?;
    let stress: usize = arg("--stress", "0").parse()?;
    let wanted = arg("--host", "pipewire");
    let id = cpal::available_hosts()
        .into_iter()
        .find(|h| h.name().eq_ignore_ascii_case(&wanted))
        .ok_or_else(|| format!("host {wanted} not available: {:?}", cpal::available_hosts()))?;
    let host = cpal::host_from_id(id)?;
    let device = host.default_output_device().ok_or("no output device")?;
    println!(
        "host={} default={} device={}",
        host.id().name(),
        cpal::default_host().id().name(),
        device.id()?
    );

    // Eight one-second stereo loops, prepared before the stream starts.
    let sources: Vec<Vec<f32>> = (0..8)
        .map(|k| {
            let hz = 110.0 * (k + 2) as f32;
            (0..RATE)
                .flat_map(|i| {
                    let s = (std::f32::consts::TAU * hz * i as f32 / RATE as f32).sin() / 8.0;
                    [s, s]
                })
                .collect()
        })
        .collect();

    let stats = Arc::new(Stats::default());
    stats.min_block.store(u64::MAX, Relaxed);
    let (mut tx, mut rx) = rtrb::RingBuffer::<Command>::new(64);
    let s = stats.clone();
    let (mut position, mut gain, mut target) = (0_usize, 0.0_f32, amp);
    let mut previous: Option<(Instant, usize)> = None;
    let started = Instant::now();
    let on_error = {
        let s = stats.clone();
        move |e: cpal::Error| {
            if e.kind() == cpal::ErrorKind::Xrun {
                s.xruns.fetch_add(1, Relaxed);
            }
            eprintln!(
                "[{:7.2}s] stream event: {:?} {e}",
                started.elapsed().as_secs_f32(),
                e.kind()
            );
        }
    };
    let stream = device.build_output_stream(
        cpal::StreamConfig {
            channels: 2,
            sample_rate: RATE,
            buffer_size: cpal::BufferSize::Fixed(buffer),
        },
        move |out: &mut [f32], info: &cpal::OutputCallbackInfo| {
            IN_CALLBACK.set(true);
            let now = Instant::now();
            let frames = out.len() / 2;
            let latency = info
                .timestamp()
                .playback
                .duration_since(info.timestamp().callback);
            while let Ok(command) = rx.pop() {
                let (sent, value) = match command {
                    Command::Play(t) => (t, amp),
                    Command::Stop(t) => (t, 0.0),
                };
                target = value;
                let us = (now.duration_since(sent) + latency).as_micros() as u64;
                s.commands.fetch_add(1, Relaxed);
                s.command_us_sum.fetch_add(us, Relaxed);
                s.command_us_max.fetch_max(us, Relaxed);
            }
            let step = amp / (0.01 * RATE as f32); // 10 ms ramp, no clicks
            for frame in out.chunks_exact_mut(2) {
                gain += (target - gain).clamp(-step, step);
                let (mut l, mut r) = (0.0, 0.0);
                for src in &sources {
                    l += src[position * 2];
                    r += src[position * 2 + 1];
                }
                frame[0] = l * gain;
                frame[1] = r * gain;
                position = (position + 1) % RATE as usize;
            }
            // Skip the first second while the graph settles.
            if started.elapsed() > Duration::from_secs(1) {
                if let Some((then, before)) = previous {
                    let gap = now.duration_since(then);
                    if gap.as_secs_f64() > 1.5 * before as f64 / f64::from(RATE) {
                        s.late.fetch_add(1, Relaxed);
                    }
                    s.max_gap_us.fetch_max(gap.as_micros() as u64, Relaxed);
                }
                s.max_work_us
                    .fetch_max(now.elapsed().as_micros() as u64, Relaxed);
            }
            previous = Some((now, frames));
            s.callbacks.fetch_add(1, Relaxed);
            s.frames.fetch_add(frames as u64, Relaxed);
            s.min_block.fetch_min(frames as u64, Relaxed);
            s.max_block.fetch_max(frames as u64, Relaxed);
            s.output_latency_us
                .store(latency.as_micros() as u64, Relaxed);
            IN_CALLBACK.set(false);
        },
        on_error,
        None,
    )?;
    stream.play()?;

    let running = Arc::new(AtomicBool::new(true));
    let load: Vec<_> = (0..stress)
        .map(|_| {
            let running = running.clone();
            std::thread::spawn(move || {
                while running.load(Relaxed) {
                    let v: Vec<u64> = (0..200_000).collect();
                    std::hint::black_box(v.iter().sum::<u64>());
                }
            })
        })
        .collect();

    // Toggle stop/play about twice a second to sample command latency.
    let mut playing = true;
    let (mut last_frames, mut stalled) = (0, 0_u64);
    while started.elapsed() < Duration::from_secs(secs) {
        std::thread::sleep(Duration::from_millis(487));
        playing = !playing;
        let _ = tx.push(if playing {
            Command::Play(Instant::now())
        } else {
            Command::Stop(Instant::now())
        });
        let frames = stats.frames.load(Relaxed);
        stalled += u64::from(frames == last_frames);
        last_frames = frames;
    }
    running.store(false, Relaxed);
    for t in load {
        let _ = t.join();
    }
    let elapsed = started.elapsed().as_secs_f64();
    drop(stream);

    let g = |a: &AtomicU64| a.load(Relaxed);
    println!(
        "ran {elapsed:.1}s stress={stress} asked_block={buffer} got_block={}..{} callbacks={}",
        g(&stats.min_block),
        g(&stats.max_block),
        g(&stats.callbacks)
    );
    println!(
        "audio_seconds={:.2} xruns={} late_callbacks={} max_gap_ms={:.2} max_work_us={} stalled_checks={stalled}",
        g(&stats.frames) as f64 / f64::from(RATE),
        g(&stats.xruns),
        g(&stats.late),
        g(&stats.max_gap_us) as f64 / 1000.0,
        g(&stats.max_work_us)
    );
    println!(
        "callback_heap_ops={} reported_output_latency_ms={:.1} command_to_output_ms avg={:.1} max={:.1} (n={})",
        g(&CALLBACK_ALLOCS),
        g(&stats.output_latency_us) as f64 / 1000.0,
        g(&stats.command_us_sum) as f64 / 1000.0 / g(&stats.commands).max(1) as f64,
        g(&stats.command_us_max) as f64 / 1000.0,
        g(&stats.commands)
    );
    Ok(())
}
