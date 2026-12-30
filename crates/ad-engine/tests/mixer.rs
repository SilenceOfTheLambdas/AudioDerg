use std::sync::Arc;

use ad_core::TransportStatus;
use ad_engine::{Command, Mixer, Status};
use assert_no_alloc::{AllocDisabler, assert_no_alloc};
use rtrb::{Consumer, Producer, RingBuffer};

// Aborts the test run if anything inside `assert_no_alloc` touches the heap.
#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

struct Rig {
    commands: Producer<Command>,
    retired: Consumer<Arc<[f32]>>,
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

fn flat(len: usize, value: f32) -> Arc<[f32]> {
    vec![value; len].into()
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
    let clip: Arc<[f32]> = (0..2000).map(|i| (i as f32 * 0.01).sin() * 0.5).collect();
    rig.send(Command::Play(clip.clone()));
    let out = rig.run(3000);
    // After the 5 ms fade in, output is the source sample for sample.
    assert_eq!(out[240..2000], clip[240..2000]);
    assert!(out[2000..].iter().all(|&s| s == 0.0));
    assert_eq!(rig.status.get().0, TransportStatus::Stopped);
}

#[test]
fn stop_pause_and_replace_do_not_click() {
    let mut rig = Rig::new();
    rig.send(Command::Play(flat(48_000, 0.8)));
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
    rig.send(Command::Play(flat(48_000, -0.8)));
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
    rig.send(Command::Play(flat(500, 0.5)));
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
    rig.send(Command::Play(flat(4000, 0.8)));
    assert_eq!(rig.run(1000)[999], 0.2);
}

#[test]
fn many_quick_plays_return_every_buffer() {
    let mut rig = Rig::new();
    let clips: Vec<Arc<[f32]>> = (0..50).map(|_| flat(100, 0.1)).collect();
    for clip in &clips {
        rig.send(Command::Play(clip.clone()));
        rig.run(10);
        while rig.retired.pop().is_ok() {}
    }
    rig.send(Command::Stop);
    rig.run(1000);
    while rig.retired.pop().is_ok() {}
    // Only the one still loaded in the mixer keeps a second reference.
    assert_eq!(clips.iter().filter(|c| Arc::strong_count(c) > 1).count(), 1);
}
