//! Everything that runs inside the audio callback. No device needed to test it.

use std::sync::Arc;
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering::Relaxed};

use ad_core::TransportStatus;
use rtrb::{Consumer, Producer};

/// Fade length for start, stop and clip changes: 5 ms.
const RAMP_FRAMES: f32 = 240.0;

/// A prepared 48 kHz buffer, mono or interleaved stereo.
pub struct Clip {
    pub samples: Vec<f32>,
    pub channels: u16,
}

impl Clip {
    pub fn frames(&self) -> usize {
        self.samples.len() / usize::from(self.channels.max(1))
    }
}

/// Which part of a clip to play, in frames.
#[derive(Clone, Copy)]
pub struct Range {
    pub from: usize,
    /// One past the last frame.
    pub until: usize,
    /// Where looping jumps back from and to. `None` loops the whole range.
    pub cycle: Option<(usize, usize)>,
    /// Loop this whatever the transport's loop setting says.
    pub repeat: bool,
    /// If something is playing, carry its position over instead of starting at
    /// `from`: the same music, changed, keeps time.
    pub keep: bool,
}

impl Range {
    pub fn all() -> Self {
        Self {
            from: 0,
            until: usize::MAX,
            cycle: None,
            repeat: false,
            keep: false,
        }
    }

    /// Force the positions inside a clip of `frames` frames.
    fn within(self, frames: usize) -> Self {
        let until = self.until.min(frames);
        let from = self.from.min(until);
        let cycle = self
            .cycle
            .map(|(a, b)| (a, b.min(until)))
            .filter(|(a, b)| a < b);
        Self {
            from,
            until,
            cycle,
            ..self
        }
    }
}

pub enum Command {
    Play(Arc<Clip>, Range),
    Pause,
    Resume,
    Stop,
    Loop(bool),
    Volume(f32),
}

/// What the callback publishes for everyone else.
#[derive(Default)]
pub struct Status {
    status: AtomicU8,
    position: AtomicU64,
    length: AtomicU64,
}

impl Status {
    pub fn get(&self) -> (TransportStatus, u64, u64) {
        let status = match self.status.load(Relaxed) {
            1 => TransportStatus::Playing,
            2 => TransportStatus::Paused,
            _ => TransportStatus::Stopped,
        };
        (
            status,
            self.position.load(Relaxed),
            self.length.load(Relaxed),
        )
    }
}

pub struct Mixer {
    commands: Consumer<Command>,
    /// Buffers go back to the control thread to be freed there.
    retired: Producer<Arc<Clip>>,
    status: Arc<Status>,
    clip: Option<Arc<Clip>>,
    range: Range,
    /// Waits for the current clip to fade out.
    next: Option<(Arc<Clip>, Range)>,
    position: usize,
    state: TransportStatus,
    looping: bool,
    /// Fade level, 0 to 1.
    level: f32,
    volume: f32,
    volume_target: f32,
}

impl Mixer {
    pub fn new(
        commands: Consumer<Command>,
        retired: Producer<Arc<Clip>>,
        status: Arc<Status>,
        volume: f32,
        looping: bool,
    ) -> Self {
        Self {
            commands,
            retired,
            status,
            clip: None,
            range: Range::all(),
            next: None,
            position: 0,
            state: TransportStatus::Stopped,
            looping,
            level: 0.0,
            volume,
            volume_target: volume,
        }
    }

    fn retire(&mut self, buffer: Option<Arc<Clip>>) {
        if let Some(buffer) = buffer
            && let Err(rtrb::PushError::Full(buffer)) = self.retired.push(buffer)
        {
            // Cannot happen while the control thread drains before each
            // command. Leaking is still better than freeing on this thread.
            std::mem::forget(buffer);
        }
    }

    fn apply_commands(&mut self) {
        while let Ok(command) = self.commands.pop() {
            match command {
                Command::Play(clip, range) => {
                    let mut range = range.within(clip.frames());
                    range.keep &= self.state == TransportStatus::Playing;
                    let replaced = self.next.replace((clip, range)).map(|(clip, _)| clip);
                    self.retire(replaced);
                    self.state = TransportStatus::Playing;
                }
                Command::Pause if self.state == TransportStatus::Playing => {
                    self.state = TransportStatus::Paused;
                }
                Command::Resume if self.state == TransportStatus::Paused => {
                    self.state = TransportStatus::Playing;
                }
                Command::Pause | Command::Resume => {}
                Command::Stop => {
                    let dropped = self.next.take().map(|(clip, _)| clip);
                    self.retire(dropped);
                    self.state = TransportStatus::Stopped;
                }
                Command::Loop(on) => self.looping = on,
                Command::Volume(volume) => self.volume_target = volume.clamp(0.0, 1.0),
            }
        }
    }

    /// Fill an interleaved stereo block.
    pub fn render(&mut self, out: &mut [f32]) {
        self.apply_commands();
        let step = 1.0 / RAMP_FRAMES;
        for frame in out.as_chunks_mut::<2>().0 {
            // Swap or rewind only once silent, so nothing clicks.
            if self.level == 0.0 {
                if let Some((next, range)) = self.next.take() {
                    let old = self.clip.replace(next);
                    self.retire(old);
                    self.range = range;
                    let length = range.until - range.from;
                    self.position = if range.keep && length > 0 {
                        range.from + self.position.saturating_sub(range.from) % length
                    } else {
                        range.from
                    };
                } else if self.state == TransportStatus::Stopped {
                    self.position = self.range.from;
                }
            }
            let audible = self.state == TransportStatus::Playing && self.next.is_none();
            self.level = if audible {
                (self.level + step).min(1.0)
            } else {
                (self.level - step).max(0.0)
            };
            self.volume += (self.volume_target - self.volume).clamp(-step, step);

            let mut sample = [0.0; 2];
            if let Some(clip) = &self.clip
                && self.level > 0.0
                && self.position < self.range.until
            {
                let gain = self.level * self.volume;
                sample = match clip.channels {
                    2 => [
                        clip.samples[self.position * 2] * gain,
                        clip.samples[self.position * 2 + 1] * gain,
                    ],
                    _ => [clip.samples[self.position] * gain; 2],
                };
                self.position += 1;
                let looping =
                    (self.looping || self.range.repeat) && self.state == TransportStatus::Playing;
                let (back, turn) = self
                    .range
                    .cycle
                    .unwrap_or((self.range.from, self.range.until));
                if looping && self.position == turn {
                    self.position = back;
                } else if self.position == self.range.until {
                    if looping {
                        self.position = back;
                    } else {
                        self.state = TransportStatus::Stopped;
                        self.level = 0.0;
                    }
                }
            } else if self.position >= self.range.until {
                self.level = 0.0;
            }
            *frame = sample;
        }
        self.status.status.store(self.state as u8, Relaxed);
        self.status.position.store(self.position as u64, Relaxed);
        let length = self.clip.as_ref().map_or(0, |c| c.frames());
        self.status.length.store(length as u64, Relaxed);
    }
}
