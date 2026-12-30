//! Sound generation and playback commands. Generated audio lives in memory only.

use std::sync::{Arc, Mutex, MutexGuard};

use ad_core::{
    AppError, AudioDevice, ErrorCode, GenerateRequest, Generation, PresetInfo, Result,
    TransportState, VariationInfo,
};
use ad_dsp::{Macros, Preset, Rendered};
use ad_engine::Engine;
use tauri::State;
use tauri::ipc::Channel;

const MAX_VARIATIONS: u32 = 16;

pub struct Audio {
    pub engine: Engine,
    sounds: Mutex<Sounds>,
}

#[derive(Default)]
struct Sounds {
    generation: u32,
    buffers: Vec<Arc<[f32]>>,
}

impl Audio {
    pub fn new(engine: Engine) -> Self {
        Self {
            engine,
            sounds: Mutex::default(),
        }
    }

    fn sounds(&self) -> MutexGuard<'_, Sounds> {
        self.sounds.lock().unwrap_or_else(|e| e.into_inner())
    }
}

fn invalid(message: &str) -> AppError {
    AppError::new(ErrorCode::InvalidInput, message)
}

fn presets() -> Result<Vec<Preset>> {
    ad_dsp::presets().map_err(|e| invalid("The factory presets could not be read.").detail(e))
}

#[tauri::command(async)]
pub fn list_presets() -> Result<Vec<PresetInfo>> {
    Ok(presets()?
        .iter()
        .map(|p| {
            let macros = p.default_macros();
            PresetInfo {
                id: p.id().into(),
                name: p.name().into(),
                category: serde_json::to_value(p.category())
                    .ok()
                    .and_then(|v| v.as_str().map(String::from))
                    .unwrap_or_default(),
                duration_secs: p.duration_secs(),
                intensity: macros.intensity,
                texture: macros.texture,
                randomness: macros.randomness,
            }
        })
        .collect())
}

/// Render on as many cores as can be spared for it.
fn render_all(recipes: &[ad_dsp::Recipe]) -> Vec<Rendered> {
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get());
    let threads = cores.saturating_sub(2).clamp(1, recipes.len().max(1));
    let per_thread = recipes.len().div_ceil(threads).max(1);
    std::thread::scope(|scope| {
        let jobs: Vec<_> = recipes
            .chunks(per_thread)
            .map(|chunk| scope.spawn(move || chunk.iter().map(ad_dsp::render).collect::<Vec<_>>()))
            .collect();
        jobs.into_iter()
            .flat_map(|job| job.join().unwrap_or_else(|p| std::panic::resume_unwind(p)))
            .collect()
    })
}

#[tauri::command(async)]
pub fn generate(audio: State<'_, Audio>, request: GenerateRequest) -> Result<Generation> {
    if !(1..=MAX_VARIATIONS).contains(&request.variations) {
        return Err(invalid("Choose between 1 and 16 variations."));
    }
    let preset = presets()?
        .into_iter()
        .find(|p| p.id() == request.preset_id)
        .ok_or_else(|| invalid("That preset does not exist."))?;
    let macros = Macros {
        pitch: request.pitch,
        intensity: request.intensity,
        texture: request.texture,
        randomness: request.randomness,
    };
    let recipes = (0..request.variations)
        .map(|v| preset.recipe(u64::from(request.seed), v, request.duration_secs, macros))
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|e| invalid("That preset could not be used.").detail(e))?;

    // Held while rendering, so only one generation runs at a time.
    let mut sounds = audio.sounds();
    let mut variations = Vec::new();
    let mut buffers = Vec::new();
    for rendered in render_all(&recipes) {
        variations.push(VariationInfo {
            duration_secs: rendered.samples.len() as f64 / f64::from(ad_dsp::SAMPLE_RATE),
            peak_db: 20.0 * f64::from(rendered.peak.max(1e-6)).log10(),
            limited_db: f64::from(rendered.limited_db),
        });
        buffers.push(Arc::from(rendered.samples));
    }
    audio.engine.stop();
    sounds.generation += 1;
    sounds.buffers = buffers;
    Ok(Generation {
        id: sounds.generation,
        request,
        variations,
    })
}

#[tauri::command(async)]
pub fn play_variation(audio: State<'_, Audio>, generation: u32, index: usize) -> Result<()> {
    let buffer = {
        let sounds = audio.sounds();
        sounds
            .buffers
            .get(index)
            .filter(|_| sounds.generation == generation)
            .cloned()
    };
    audio
        .engine
        .play(buffer.ok_or_else(|| invalid("That sound is no longer in memory."))?)
}

#[tauri::command(async)]
pub fn pause_playback(audio: State<'_, Audio>) {
    audio.engine.pause();
}

#[tauri::command(async)]
pub fn resume_playback(audio: State<'_, Audio>) {
    audio.engine.resume();
}

#[tauri::command(async)]
pub fn stop_playback(audio: State<'_, Audio>) {
    audio.engine.stop();
}

#[tauri::command(async)]
pub fn set_loop(audio: State<'_, Audio>, looping: bool) {
    audio.engine.set_loop(looping);
}

#[tauri::command(async)]
pub fn watch_transport(audio: State<'_, Audio>, channel: Channel<TransportState>) {
    audio.engine.watch(Box::new(move |state| {
        // Fails only while the window is going away.
        let _ = channel.send(state);
    }));
}

#[tauri::command(async)]
pub fn audio_devices() -> Result<Vec<AudioDevice>> {
    Engine::output_devices()
}

/// Half a second of quiet 440 Hz, to check the chosen output.
#[tauri::command(async)]
pub fn test_tone(audio: State<'_, Audio>) -> Result<()> {
    let rate = ad_engine::SAMPLE_RATE as f32;
    let tone: Vec<f32> = (0..ad_engine::SAMPLE_RATE / 2)
        .map(|i| (i as f32 * 440.0 * std::f32::consts::TAU / rate).sin() * 0.125)
        .collect();
    audio.engine.play(tone.into())
}
