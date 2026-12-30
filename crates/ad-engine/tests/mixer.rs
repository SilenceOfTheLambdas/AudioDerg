use std::sync::Arc;

use ad_core::TransportStatus;
use ad_engine::{Clip, Command, Mixer, Range, Status};
use assert_no_alloc::{AllocDisabler, assert_no_alloc};
use rtrb::{Consumer, Producer, RingBuffer};

// Aborts the test run if anything inside `assert_no_alloc` touches the heap.
#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

struct Rig {
    commands: Producer<Command>,
    retired: Consumer<Arc<Clip>>,
    status: Arc<Status>,
    mixer: Mixer,
}

impl Rig {
    fn new() -> Self {
        let (commands, inbox) = RingBuffer::new(64);
        let (outbox, retired) = RingBuffer::new(128);
        let status = Arc::new(Status::default());
        let mixer = Mixer::new(inbox, outbox, status.clone(), 1.0, false);
        Self {
            commands,
            retired,
            status,
            mixer,
        }
    }

    fn send(&mut self, command: Command) {
        assert!(self.commands.push(command).is_ok());
    }

    /// Render a block, aborting if the mixer touches the heap. Returns the left channel.
    fn run(&mut self, frames: usize) -> Vec<f32> {
        let mut out = vec![9.0; frames * 2];
        assert_no_alloc(|| self.mixer.render(&mut out));
        assert!(
            out.as_chunks::<2>().0.iter().all(|f| f[0] == f[1]),
            "mono goes to both sides"
        );
        out.iter().step_by(2).copied().collect()
    }
}

fn mono(samples: Vec<f32>) -> Arc<Clip> {
    Arc::new(Clip {
        samples,
        channels: 1,
    })
}

fn flat(len: usize, value: f32) -> Arc<Clip> {
    mono(vec![value; len])
}

fn play(clip: Arc<Clip>) -> Command {
    Command::Play(clip, Range::all())
}

fn biggest_step(x: &[f32]) -> f32 {
    x.windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0, f32::max)
}

#[test]
fn silent_until_told_to_play() {
    let mut rig = Rig::new();
    assert!(rig.run(64).iter().all(|&s| s == 0.0));
    assert_eq!(rig.status.get().0, TransportStatus::Stopped);
}

#[test]
fn plays_the_buffer_exactly_then_stops() {
    let mut rig = Rig::new();
    let clip = mono((0..2000).map(|i| (i as f32 * 0.01).sin() * 0.5).collect());
    rig.send(play(clip.clone()));
    let out = rig.run(3000);
    // After the 5 ms fade in, output is the source sample for sample.
    assert_eq!(out[240..2000], clip.samples[240..2000]);
    assert!(out[2000..].iter().all(|&s| s == 0.0));
    assert_eq!(rig.status.get().0, TransportStatus::Stopped);
}

#[test]
fn stop_pause_and_replace_do_not_click() {
    let mut rig = Rig::new();
    rig.send(play(flat(48_000, 0.8)));
    let mut out = rig.run(1000);
    rig.send(Command::Pause);
    out.extend(rig.run(1000));
    let paused_at = rig.status.get().1;
    out.extend(rig.run(500));
    assert_eq!(
        rig.status.get(),
        (TransportStatus::Paused, paused_at, 48_000)
    );
    rig.send(Command::Resume);
    out.extend(rig.run(1000));
    rig.send(play(flat(48_000, -0.8)));
    out.extend(rig.run(1000));
    assert!(
        out.last().is_some_and(|&s| s == -0.8),
        "the new buffer took over"
    );
    assert!(
        rig.retired.pop().is_ok(),
        "the old buffer came back to be freed"
    );
    rig.send(Command::Stop);
    out.extend(rig.run(1000));
    assert_eq!(rig.status.get(), (TransportStatus::Stopped, 0, 48_000));
    assert!(biggest_step(&out) < 0.01, "{}", biggest_step(&out));
}

#[test]
fn loops_seamlessly() {
    let mut rig = Rig::new();
    rig.send(Command::Loop(true));
    rig.send(play(flat(500, 0.5)));
    let out = rig.run(5000);
    assert!(out[240..].iter().all(|&s| s == 0.5));
    assert_eq!(rig.status.get().0, TransportStatus::Playing);
    rig.send(Command::Loop(false));
    rig.run(1000);
    assert_eq!(rig.status.get().0, TransportStatus::Stopped);
}

#[test]
fn volume_scales_the_output() {
    let mut rig = Rig::new();
    rig.send(Command::Volume(0.25));
    rig.send(play(flat(4000, 0.8)));
    assert_eq!(rig.run(1000)[999], 0.2);
}

#[test]
fn many_quick_plays_return_every_buffer() {
    let mut rig = Rig::new();
    let clips: Vec<Arc<Clip>> = (0..50).map(|_| flat(100, 0.1)).collect();
    for clip in &clips {
        rig.send(play(clip.clone()));
        rig.run(10);
        while rig.retired.pop().is_ok() {}
    }
    rig.send(Command::Stop);
    rig.run(1000);
    while rig.retired.pop().is_ok() {}
    // Only the one still loaded in the mixer keeps a second reference.
    assert_eq!(clips.iter().filter(|c| Arc::strong_count(c) > 1).count(), 1);
}

#[test]
fn stereo_keeps_its_sides() {
    let mut rig = Rig::new();
    let samples = (0..1000).flat_map(|_| [0.5, -0.25]).collect();
    rig.send(play(Arc::new(Clip {
        samples,
        channels: 2,
    })));
    let mut out = vec![0.0; 1200];
    assert_no_alloc(|| rig.mixer.render(&mut out));
    assert_eq!(&out[1000..1002], &[0.5, -0.25]);
    assert_eq!(rig.status.get().2, 1000);
}

#[test]
fn plays_and_loops_only_the_chosen_range() {
    let mut rig = Rig::new();
    let clip = mono((0..5000).map(|i| i as f32 / 10_000.0).collect());
    rig.send(Command::Play(
        clip.clone(),
        Range {
            from: 1000,
            until: 2000,
            cycle: None,
            repeat: false,
            keep: false,
        },
    ));
    let out = rig.run(1500);
    assert_eq!(out[240..1000], clip.samples[1240..2000]);
    assert!(out[1000..].iter().all(|&s| s == 0.0));

    // With a cycle: the lead-in plays once, then the cycle repeats.
    rig.send(Command::Loop(true));
    rig.send(Command::Play(
        clip.clone(),
        Range {
            from: 0,
            until: 5000,
            cycle: Some((600, 900)),
            repeat: false,
            keep: false,
        },
    ));
    let out = rig.run(1500);
    assert_eq!(out[900..1200], clip.samples[600..900]);
    assert_eq!(out[1200..1500], clip.samples[600..900]);
}

/// A ramp, so a sample says where in the clip it came from.
fn ramp(len: usize) -> Arc<Clip> {
    mono((0..len).map(|i| i as f32 / 10_000.0).collect())
}

#[test]
fn a_repeating_clip_loops_and_keeps_time_when_it_is_replaced() {
    let again = Range {
        repeat: true,
        keep: true,
        ..Range::all()
    };
    let mut rig = Rig::new();
    // Nothing playing yet: `keep` starts at the beginning.
    rig.send(Command::Play(ramp(1000), again));
    rig.run(1300);
    assert_eq!(rig.status.get().0, TransportStatus::Playing, "loop is off");
    assert_eq!(rig.status.get().1, 300);

    // A new version swaps in where the old one had got to, and still loops
    // the whole of itself rather than from there on.
    rig.send(Command::Play(ramp(1000), again));
    rig.run(400);
    let at = rig.status.get().1;
    // One frame short of 700: the last of the fade out is silent.
    assert_eq!(at, 699);
    let after = rig.run(600);
    assert!((after[350] - 0.005).abs() < 1e-3, "{}", after[350]);

    // Shorter than where we were: the position wraps.
    rig.send(Command::Play(ramp(200), again));
    rig.run(600);
    assert!(rig.status.get().1 < 200);

    // Without `keep` it starts over.
    rig.send(Command::Play(ramp(1000), Range::all()));
    rig.run(340);
    assert_eq!(rig.status.get().1, 99);
}
