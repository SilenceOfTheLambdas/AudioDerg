//! A control thread that owns the output stream and talks to the mixer.

use std::str::FromStr;
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

use ad_core::{AppError, AudioDevice, ErrorCode, Result, TransportState, TransportStatus};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use rtrb::{Consumer, Producer, RingBuffer};

use crate::SAMPLE_RATE;
use crate::mixer::{Clip, Command, Mixer, Range, Status};

/// Receives the transport state about 30 times a second while it changes.
pub type Listener = Box<dyn Fn(TransportState) + Send>;

enum Message {
    Play(Arc<Clip>, Range, Sender<Result<()>>),
    Send(Command),
    Configure { device: String, buffer_size: u32 },
    Watch(Listener),
    Failed(String),
}

#[derive(Clone)]
pub struct Engine {
    messages: Sender<Message>,
}

impl Engine {
    /// Starts the control thread. No audio device is touched until something plays.
    pub fn new(device: String, buffer_size: u32, volume: f32) -> Self {
        let (messages, inbox) = mpsc::channel();
        let errors = messages.clone();
        thread::Builder::new()
            .name("audio-control".into())
            .spawn(move || {
                Control {
                    device,
                    buffer_size,
                    volume,
                    looping: false,
                    output: None,
                    listener: None,
                    last: None,
                    error: None,
                    errors,
                }
                .run(inbox);
            })
            .expect("could not start the audio control thread");
        Self { messages }
    }

    /// Play part of a 48 kHz buffer, opening the device if needed.
    pub fn play(&self, clip: Arc<Clip>, range: Range) -> Result<()> {
        let (reply, result) = mpsc::channel();
        let gone = || AppError::new(ErrorCode::Audio, "The audio engine stopped.");
        self.messages
            .send(Message::Play(clip, range, reply))
            .map_err(|_| gone())?;
        result
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| gone())?
    }

    pub fn pause(&self) {
        self.send(Command::Pause);
    }
    pub fn resume(&self) {
        self.send(Command::Resume);
    }
    pub fn stop(&self) {
        self.send(Command::Stop);
    }
    pub fn set_loop(&self, on: bool) {
        self.send(Command::Loop(on));
    }
    pub fn set_volume(&self, volume: f32) {
        self.send(Command::Volume(volume));
    }

    pub fn configure(&self, device: String, buffer_size: u32) {
        let _ = self.messages.send(Message::Configure {
            device,
            buffer_size,
        });
    }

    /// Replaces the previous listener and sends it the current state.
    pub fn watch(&self, listener: Listener) {
        let _ = self.messages.send(Message::Watch(listener));
    }

    fn send(&self, command: Command) {
        let _ = self.messages.send(Message::Send(command));
    }

    pub fn output_devices() -> Result<Vec<AudioDevice>> {
        let devices = cpal::default_host().output_devices().map_err(unavailable)?;
        Ok(devices
            .filter_map(|d| {
                Some(AudioDevice {
                    id: d.id().ok()?.to_string(),
                    name: d.description().ok()?.name().to_string(),
                })
            })
            // PipeWire also lists aliases for the default (offered separately)
            // and unnamed application streams.
            .filter(|d| !d.id.ends_with("_default") && d.name != "unknown")
            .collect())
    }
}

fn unavailable(error: impl ToString) -> AppError {
    AppError::new(ErrorCode::Audio, "No usable audio output was found.").detail(error)
}

struct Output {
    _stream: cpal::Stream,
    commands: Producer<Command>,
    retired: Consumer<Arc<Clip>>,
    status: Arc<Status>,
}

struct Control {
    device: String,
    buffer_size: u32,
    volume: f32,
    looping: bool,
    output: Option<Output>,
    listener: Option<Listener>,
    last: Option<TransportState>,
    error: Option<String>,
    errors: Sender<Message>,
}

impl Control {
    fn open(&self) -> Result<Output> {
        let host = cpal::default_host();
        // A chosen device that has gone away falls back to the default.
        let chosen = cpal::DeviceId::from_str(&self.device)
            .ok()
            .and_then(|id| host.device_by_id(&id));
        let device = chosen
            .or_else(|| host.default_output_device())
            .ok_or_else(|| unavailable("no output device"))?;

        let build = |buffer_size| -> std::result::Result<Output, cpal::Error> {
            let (commands, inbox) = RingBuffer::new(64);
            let (outbox, retired) = RingBuffer::new(128);
            let status = Arc::new(Status::default());
            let mut mixer = Mixer::new(inbox, outbox, status.clone(), self.volume, self.looping);
            let errors = self.errors.clone();
            let stream = device.build_output_stream(
                cpal::StreamConfig {
                    channels: 2,
                    sample_rate: SAMPLE_RATE,
                    buffer_size,
                },
                move |out: &mut [f32], _: &cpal::OutputCallbackInfo| mixer.render(out),
                move |error: cpal::Error| {
                    use cpal::ErrorKind::{DeviceNotAvailable, StreamInvalidated};
                    // Underruns and device moves recover by themselves.
                    if matches!(error.kind(), DeviceNotAvailable | StreamInvalidated) {
                        let _ = errors.send(Message::Failed(error.to_string()));
                    }
                },
                None,
            )?;
            stream.play()?;
            Ok(Output {
                _stream: stream,
                commands,
                retired,
                status,
            })
        };
        // Not every device accepts a fixed buffer size.
        build(cpal::BufferSize::Fixed(self.buffer_size))
            .or_else(|_| build(cpal::BufferSize::Default))
            .map_err(unavailable)
    }

    fn push(&mut self, command: Command) {
        if let Some(output) = &mut self.output {
            // Free what the callback handed back before giving it more.
            while output.retired.pop().is_ok() {}
            let _ = output.commands.push(command);
        }
    }

    fn state(&self) -> TransportState {
        let (status, position, length) = self
            .output
            .as_ref()
            .map_or((TransportStatus::Stopped, 0, 0), |o| o.status.get());
        let seconds = |frames: u64| frames as f64 / f64::from(SAMPLE_RATE);
        TransportState {
            status,
            position_secs: seconds(position),
            duration_secs: seconds(length),
            looping: self.looping,
            error: self.error.clone(),
        }
    }

    fn handle(&mut self, message: Message) {
        match message {
            Message::Play(clip, range, reply) => {
                let result = match self.output {
                    Some(_) => Ok(()),
                    None => self.open().map(|output| self.output = Some(output)),
                };
                match &result {
                    Ok(()) => {
                        self.error = None;
                        self.push(Command::Play(clip, range));
                    }
                    Err(e) => self.error = Some(e.message.clone()),
                }
                let _ = reply.send(result);
            }
            Message::Send(command) => {
                // Remember settings for the next time a stream is opened.
                match command {
                    Command::Loop(on) => self.looping = on,
                    Command::Volume(volume) => self.volume = volume.clamp(0.0, 1.0),
                    _ => {}
                }
                self.push(command);
            }
            Message::Configure {
                device,
                buffer_size,
            } => {
                if (device.as_str(), buffer_size) != (self.device.as_str(), self.buffer_size) {
                    self.device = device;
                    self.buffer_size = buffer_size;
                    self.output = None; // reopened on the next play
                    self.error = None;
                }
            }
            Message::Watch(listener) => {
                self.listener = Some(listener);
                self.last = None;
            }
            Message::Failed(detail) => {
                self.output = None;
                self.error = Some(format!(
                    "Audio output was lost ({detail}). Press play to reconnect."
                ));
            }
        }
    }

    fn run(mut self, inbox: Receiver<Message>) {
        loop {
            match inbox.recv_timeout(Duration::from_millis(33)) {
                Ok(message) => self.handle(message),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            let state = self.state();
            if self.last.as_ref() != Some(&state)
                && let Some(listener) = &self.listener
            {
                listener(state.clone());
                self.last = Some(state);
            }
        }
    }
}
