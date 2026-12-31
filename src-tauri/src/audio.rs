//! Sound generation, waveforms and playback. Generated audio lives in memory
//! until it is saved.

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard};

use ad_core::{
    AppError, Asset, AudioDevice, EditOp, ErrorCode, GenerateRequest, Generation, Peaks,
    PlayTarget, PresetInfo, Result, Scene, Song, SongInfo, SoundUpdate, TransportState,
    VariationInfo,
};
use ad_dsp::{Graph, GraphRecipe, Macros, Preset, Recipe, Rendered, Sampled, Scope};
use ad_engine::{Clip, Engine, Range};
use ad_media::{Audio as Buffer, NoteCache, PartCache, Pyramid, Sounds as SongSounds};
use ad_project::{Generated, sound_ids};
use tauri::State;
use tauri::ipc::Channel;

use crate::commands::Session;

const MAX_VARIATIONS: u32 = 16;
/// Decoded assets kept ready: about 3.5 minutes of stereo.
const CACHE_SAMPLES: usize = 20_000_000;

/// Audio ready to be played and drawn.
struct Prepared {
    clip: Arc<Clip>,
    peaks: Pyramid,
}

impl Prepared {
    fn new(audio: Buffer) -> Arc<Self> {
        let peaks = Pyramid::new(&audio);
        let clip = Arc::new(Clip {
            samples: audio.samples,
            channels: audio.channels,
        });
        Arc::new(Self { clip, peaks })
    }
}

struct Variation {
    prepared: Arc<Prepared>,
    /// Before the output's trimming and fades; the same thing if it has none.
    draft: Arc<Prepared>,
    recipe: serde_json::Value,
    engine_version: u32,
    /// What makes this variation again.
    request: GenerateRequest,
    index: u32,
    /// Decibels the peak guard took off.
    limited_db: f64,
}

/// Asset id, the edits it was rendered with, and the result.
/// What an asset's audio was made from: its saved version and its edits.
type Source = (u32, Vec<EditOp>);
type Cached = (String, Source, Arc<Prepared>);

pub struct Audio {
    pub engine: Engine,
    sounds: Mutex<Sounds>,
    /// Most recently used last.
    cache: Mutex<VecDeque<Cached>>,
    /// Built-in sounds heard so far. There are only a few dozen short ones.
    builtins: Mutex<HashMap<String, Arc<Prepared>>>,
    /// Held while the arrangement renders, so that it is only made once.
    music: Mutex<Music>,
    /// Instrument parts already synthesised.
    parts: PartCache,
    /// Apart from the arrangement, so neither waits for the other.
    scene: Mutex<SceneRender>,
    /// Held while generating, so only one generation runs at a time and what
    /// is already there can still be played.
    generating: Mutex<()>,
}

/// What the arrangement is rendered from, kept between edits.
#[derive(Default)]
struct Music {
    /// Library sounds used by the song, with the edits they were rendered with.
    sounds: HashMap<String, (Source, Arc<Buffer>)>,
    /// The last mix: what it was made from, and the result.
    mix: Option<(String, Arc<Prepared>)>,
}

/// The soundscape's notes and last render.
#[derive(Default)]
struct SceneRender {
    notes: NoteCache,
    last: Option<(String, Arc<Prepared>)>,
}

#[derive(Default)]
struct Sounds {
    next_id: u32,
    generation: u32,
    variations: Vec<Variation>,
    /// The set a live edit replaced, which may still be asked for while the
    /// new one is on its way to the screen.
    before: (u32, Vec<Variation>),
    // One Synth preview, independent of the current Sound FX batch.
    synth: Option<(u32, Variation)>,
    // An agent's working copy, so it never displaces what is on screen.
    agent: Option<(u32, Variation)>,
}

impl Sounds {
    fn variation(&self, id: u32, index: u32) -> Result<&Variation> {
        for (held, sound) in [&self.synth, &self.agent].into_iter().flatten() {
            if *held == id && index == 0 {
                return Ok(sound);
            }
        }
        let set = if self.generation == id {
            &self.variations
        } else if self.before.0 == id {
            &self.before.1
        } else {
            return Err(gone());
        };
        set.get(index as usize).ok_or_else(gone)
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl Audio {
    pub fn new(engine: Engine) -> Self {
        Self {
            engine,
            sounds: Mutex::default(),
            cache: Mutex::default(),
            builtins: Mutex::default(),
            music: Mutex::default(),
            parts: PartCache::default(),
            scene: Mutex::default(),
            generating: Mutex::default(),
        }
    }

    fn asset(&self, session: &Session, id: &str) -> Result<Arc<Prepared>> {
        let asset = session.with_project(|p| p.asset(id))?;
        let edits = (asset.revision, asset.edits);
        let mut cache = lock(&self.cache);
        if let Some(at) = cache.iter().position(|(i, e, _)| i == id && *e == edits)
            && let Some(entry) = cache.remove(at)
        {
            let prepared = entry.2.clone();
            cache.push_back(entry);
            return Ok(prepared);
        }
        let prepared = Prepared::new(session.with_project(|p| p.render_asset(id))?);
        cache.retain(|(i, ..)| i != id);
        cache.push_back((id.into(), edits, prepared.clone()));
        while cache.len() > 1
            && cache
                .iter()
                .map(|(.., p)| p.clip.samples.len())
                .sum::<usize>()
                > CACHE_SAMPLES
        {
            cache.pop_front();
        }
        Ok(prepared)
    }

    fn builtin(&self, id: &str) -> Result<Arc<Prepared>> {
        if let Some(prepared) = lock(&self.builtins).get(id) {
            return Ok(prepared.clone());
        }
        let (_, variation) = from_preset(&builtin_request(&preset(id)?))?
            .pop()
            .ok_or_else(gone)?;
        lock(&self.builtins).insert(id.into(), variation.prepared.clone());
        Ok(variation.prepared)
    }

    /// The arrangement, or one pass of a pattern, rendered. Only the last
    /// result is kept.
    fn music(&self, session: &Session, target: &PlayTarget) -> Result<Arc<Prepared>> {
        let (song, one) = match target {
            PlayTarget::Song { song } => ((**song).clone(), false),
            PlayTarget::Pattern {
                pattern,
                tempo,
                beats,
            } => (
                Song {
                    tempo: *tempo,
                    beats_per_bar: *beats,
                    patterns: vec![(**pattern).clone()],
                    ..Song::default()
                },
                true,
            ),
            _ => return Err(gone()),
        };
        let song = song.validated()?;
        let mut music = lock(&self.music);
        let ids = sound_ids(&song.patterns, Some(&song));
        music.sounds.retain(|id, _| ids.contains(id.as_str()));
        let mut sounds = SongSounds::new();
        let mut versions = Vec::new();
        for id in ids {
            let asset = session.with_project(|p| p.asset(id))?;
            let edits = (asset.revision, asset.edits);
            let buffer = match music.sounds.get(id) {
                Some((made_with, buffer)) if *made_with == edits => buffer.clone(),
                _ => {
                    let buffer = Arc::new(session.with_project(|p| p.render_asset(id))?);
                    music
                        .sounds
                        .insert(id.into(), (edits.clone(), buffer.clone()));
                    buffer
                }
            };
            versions.push((id, edits));
            sounds.insert(id.into(), buffer);
        }
        let key = serde_json::to_string(&(&song, one, &versions))
            .map_err(|e| invalid("The arrangement could not be read.").detail(e))?;
        if let Some((made_from, prepared)) = &music.mix
            && *made_from == key
        {
            return Ok(prepared.clone());
        }
        let audio = match song.patterns.first() {
            Some(pattern) if one => {
                let (tempo, beats) = (song.tempo, song.beats_per_bar);
                ad_media::render_pattern_with(pattern, tempo, beats, &sounds, &self.parts)
            }
            _ => ad_media::mix_with(&song, &sounds, &self.parts),
        };
        let prepared = Prepared::new(audio);
        music.mix = Some((key, prepared.clone()));
        Ok(prepared)
    }

    /// A soundscape rendered. Only the last one is kept.
    fn scene(&self, scene: &Scene) -> Result<Arc<Prepared>> {
        let scene = scene.clone().validated()?;
        let key = serde_json::to_string(&scene)
            .map_err(|e| invalid("The soundscape could not be read.").detail(e))?;
        let mut last = lock(&self.scene);
        if let Some((made_from, prepared)) = &last.last
            && *made_from == key
        {
            return Ok(prepared.clone());
        }
        let prepared = Prepared::new(ad_media::render_scene(&scene, &mut last.notes));
        last.last = Some((key, prepared.clone()));
        Ok(prepared)
    }

    fn target(&self, session: &Session, target: &PlayTarget) -> Result<Arc<Prepared>> {
        match target {
            PlayTarget::Asset { id } => self.asset(session, id),
            PlayTarget::Preset { id } => self.builtin(id),
            PlayTarget::Song { .. } | PlayTarget::Pattern { .. } => self.music(session, target),
            PlayTarget::Scene { scene } => self.scene(scene),
            PlayTarget::Variation { generation, index }
            | PlayTarget::Draft { generation, index } => {
                let sounds = lock(&self.sounds);
                let v = sounds.variation(*generation, *index)?;
                Ok(match target {
                    PlayTarget::Draft { .. } => v.draft.clone(),
                    _ => v.prepared.clone(),
                })
            }
        }
    }
}

fn invalid(message: &str) -> AppError {
    AppError::new(ErrorCode::InvalidInput, message)
}

fn gone() -> AppError {
    invalid("That sound is no longer in memory.")
}

fn presets() -> Result<Vec<Preset>> {
    ad_dsp::presets().map_err(|e| invalid("The factory presets could not be read.").detail(e))
}

fn preset(id: &str) -> Result<Preset> {
    presets()?
        .into_iter()
        .find(|p| p.id() == id)
        .ok_or_else(|| invalid("That preset does not exist."))
}

fn unusable(error: ad_dsp::PresetError) -> AppError {
    invalid("That preset could not be used.").detail(error)
}

fn category_name(preset: &Preset) -> String {
    serde_json::to_value(preset.category())
        .ok()
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_default()
}

/// A preset as it comes: the same sound every time.
fn builtin_request(preset: &Preset) -> GenerateRequest {
    let macros = preset.default_macros();
    GenerateRequest {
        preset_id: preset.id().into(),
        duration_secs: preset.duration_secs(),
        pitch: 0.0,
        intensity: macros.intensity,
        texture: macros.texture,
        randomness: 0.0,
        seed: 1,
        variations: 1,
        layers: None,
        graph: None,
    }
}

/// Copy a built-in sound into the project, or hand back the copy already there.
#[tauri::command(async)]
pub fn add_builtin(
    session: State<'_, Session>,
    id: String,
    expected_session: String,
) -> Result<Asset> {
    let preset = preset(&id)?;
    let request = builtin_request(&preset);
    let library = session.with_session(&expected_session, |p| p.library())?;
    // One that has since been changed is the user's own sound.
    let copy = library.assets.iter().find(|a| {
        a.request.as_ref() == Some(&request) && a.revision == 1 && a.edits.is_empty() && !a.missing
    });
    if let Some(copy) = copy {
        return Ok(copy.clone());
    }
    let taken = |name: &str| library.assets.iter().any(|a| a.details.name == name);
    let mut name = preset.name().to_string();
    let mut number = 2;
    while taken(&name) {
        name = format!("{} {number}", preset.name());
        number += 1;
    }
    let (_, variation) = from_preset(&request)?.pop().ok_or_else(gone)?;
    store_variation(&session, &variation, &name, None, Some(&expected_session))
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
                category: category_name(p),
                duration_secs: p.duration_secs(),
                intensity: macros.intensity,
                texture: macros.texture,
                randomness: macros.randomness,
            }
        })
        .collect())
}

fn recipe(request: &GenerateRequest, variation: u32) -> Result<Recipe> {
    let preset = preset(&request.preset_id)?;
    let macros = Macros {
        pitch: request.pitch,
        intensity: request.intensity,
        texture: request.texture,
        randomness: request.randomness,
    };
    let (seed, secs) = (u64::from(request.seed), request.duration_secs);
    match &request.layers {
        Some(layers) => preset.custom_recipe(seed, variation, secs, macros, layers),
        None => preset.recipe(seed, variation, secs, macros),
    }
    .map_err(unusable)
}

/// One variation of a preset sound as a graph, with its pitch built in. No
/// preset gives a plain tone to start from.
#[tauri::command(async)]
pub fn sound_graph(request: GenerateRequest, variation: u32) -> Result<Graph> {
    if let Some(graph) = request.graph {
        return graph.checked().map_err(|e| invalid(e.0));
    }
    if request.preset_id.is_empty() {
        return Ok(Graph::blank());
    }
    let recipe = recipe(&request, variation)?;
    Ok(Graph::from_layers(
        &recipe.layers,
        &recipe.master,
        request.duration_secs,
    ))
}

/// Do `work` for each item, on as many cores as can be spared for it.
fn side_by_side<T: Sync, R: Send>(items: &[T], work: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get());
    let threads = cores.saturating_sub(2).clamp(1, items.len().max(1));
    let per_thread = items.len().div_ceil(threads).max(1);
    let work = &work;
    std::thread::scope(|scope| {
        let jobs: Vec<_> = items
            .chunks(per_thread)
            .map(|chunk| scope.spawn(move || chunk.iter().map(work).collect::<Vec<_>>()))
            .collect();
        jobs.into_iter()
            .flat_map(|job| job.join().unwrap_or_else(|p| std::panic::resume_unwind(p)))
            .collect()
    })
}

fn prepared(rendered: Rendered) -> Arc<Prepared> {
    Prepared::new(Buffer {
        channels: rendered.channels,
        rate: ad_dsp::SAMPLE_RATE,
        samples: rendered.samples,
    })
}

fn stored<T: serde::Serialize>(recipe: &T) -> Result<serde_json::Value> {
    serde_json::to_value(recipe).map_err(|e| invalid("The recipe could not be stored.").detail(e))
}

fn measured(rendered: &Rendered) -> VariationInfo {
    let frames = rendered.samples.len() / usize::from(rendered.channels);
    VariationInfo {
        duration_secs: frames as f64 / f64::from(ad_dsp::SAMPLE_RATE),
        peak_db: 20.0 * f64::from(rendered.peak.max(1e-6)).log10(),
        limited_db: f64::from(rendered.limited_db),
        seed: 0,
        graph: None,
        scopes: Vec::<Scope>::new(),
    }
}

type Made = (VariationInfo, Variation);

fn from_preset(request: &GenerateRequest) -> Result<Vec<Made>> {
    let recipes = (0..request.variations)
        .map(|v| recipe(request, v))
        .collect::<Result<Vec<_>>>()?;
    let rendered = side_by_side(&recipes, ad_dsp::render);
    (0..)
        .zip(rendered.into_iter().zip(&recipes))
        .map(|(index, (rendered, recipe))| {
            let info = VariationInfo {
                seed: request.seed,
                ..measured(&rendered)
            };
            let audio = prepared(rendered);
            let variation = Variation {
                draft: audio.clone(),
                prepared: audio,
                recipe: stored(recipe)?,
                engine_version: ad_dsp::ENGINE_VERSION,
                request: request.clone(),
                index,
                limited_db: info.limited_db,
            };
            Ok((info, variation))
        })
        .collect()
}

fn from_graph(
    audio: &Audio,
    session: &Session,
    request: &GenerateRequest,
    graph: &Graph,
) -> Result<Vec<Made>> {
    let recipes = (0..request.variations)
        .map(|v| {
            GraphRecipe::new(
                graph.clone(),
                request.seed,
                v,
                request.duration_secs,
                request.pitch,
                request.randomness,
            )
        })
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|e| invalid(e.0))?;
    let assets = graph
        .sample_ids()
        .map(|id| Ok((id, audio.asset(session, id)?)))
        .collect::<Result<HashMap<_, _>>>()?;
    let samples = assets
        .iter()
        .map(|(id, a)| {
            let sampled = Sampled {
                samples: &a.clip.samples,
                channels: a.clip.channels,
            };
            (*id, sampled)
        })
        .collect();
    let rendered = side_by_side(&recipes, |r| ad_dsp::render_graph(r, &samples));
    rendered
        .into_iter()
        .zip(recipes)
        .map(|(rendered, recipe)| {
            let rendered = rendered.map_err(|e| invalid(e.0))?;
            let recipe_value = stored(&recipe)?;
            let info = VariationInfo {
                seed: recipe.seed,
                graph: Some(recipe.graph.clone()),
                scopes: rendered.scopes,
                ..measured(&rendered.finished)
            };
            let raw =
                (rendered.raw.samples != rendered.finished.samples).then(|| prepared(rendered.raw));
            let audio = prepared(rendered.finished);
            let variation = Variation {
                draft: raw.unwrap_or_else(|| audio.clone()),
                prepared: audio,
                recipe: recipe_value,
                engine_version: ad_dsp::GRAPH_ENGINE_VERSION,
                request: GenerateRequest {
                    seed: recipe.seed,
                    graph: Some(recipe.graph),
                    ..request.clone()
                },
                index: 0,
                limited_db: info.limited_db,
            };
            Ok((info, variation))
        })
        .collect()
}

/// `live` leaves what is playing alone, so that an edit can be swapped in.
#[tauri::command(async)]
pub fn generate(
    audio: State<'_, Audio>,
    session: State<'_, Session>,
    request: GenerateRequest,
    live: Option<bool>,
    synth: Option<bool>,
    agent: Option<bool>,
) -> Result<Generation> {
    let preview = synth.unwrap_or(false);
    let apart = agent.unwrap_or(false);
    if apart && request.variations != 1 {
        return Err(invalid("An agent renders one sound at a time."));
    }
    if preview && (request.variations != 1 || request.graph.is_none()) {
        return Err(invalid("A Synth preview needs one graph."));
    }
    if !(1..=MAX_VARIATIONS).contains(&request.variations) {
        return Err(invalid("Choose between 1 and 16 variations."));
    }
    let _turn = lock(&audio.generating);
    let made = match &request.graph {
        Some(graph) => from_graph(&audio, &session, &request, graph)?,
        None => from_preset(&request)?,
    };
    if !live.unwrap_or(false) && !apart {
        audio.engine.stop();
    }
    let (info, mut variations): (Vec<_>, Vec<_>) = made.into_iter().unzip();
    let mut sounds = lock(&audio.sounds);
    sounds.next_id += 1;
    let id = sounds.next_id;
    if apart {
        sounds.agent = Some((id, variations.pop().ok_or_else(gone)?));
    } else if preview {
        sounds.synth = Some((id, variations.pop().ok_or_else(gone)?));
    } else {
        let replaced = (
            sounds.generation,
            std::mem::replace(&mut sounds.variations, variations),
        );
        sounds.before = if live.unwrap_or(false) {
            replaced
        } else {
            (0, Vec::new())
        };
        sounds.generation = id;
    }
    Ok(Generation {
        id,
        request,
        variations: info,
    })
}

/// Keep a generated variation in the project's library.
#[tauri::command(async)]
pub fn save_variation(
    audio: State<'_, Audio>,
    session: State<'_, Session>,
    generation: u32,
    index: u32,
    name: String,
    expected_project: Option<String>,
    expected_session: Option<String>,
) -> Result<Asset> {
    let sounds = lock(&audio.sounds);
    let variation = sounds.variation(generation, index)?;
    store_variation(
        &session,
        variation,
        &name,
        expected_project.as_deref(),
        expected_session.as_deref(),
    )
}

/// Render the sound on the canvas and save it: over the library sound `id`,
/// everywhere that is used, or else as a new one called `name`.
#[tauri::command(async)]
pub fn save_sound(
    audio: State<'_, Audio>,
    session: State<'_, Session>,
    request: GenerateRequest,
    id: Option<String>,
    name: String,
    expected_session: String,
) -> Result<SoundUpdate> {
    let graph = request
        .graph
        .as_ref()
        .ok_or_else(|| invalid("There is no sound to save."))?;
    if request.variations != 1 {
        return Err(invalid("Save one sound at a time."));
    }
    let (_, variation) = from_graph(&audio, &session, &request, graph)?
        .pop()
        .ok_or_else(gone)?;
    let Some(id) = id else {
        let asset = store_variation(&session, &variation, &name, None, Some(&expected_session))?;
        return Ok(SoundUpdate {
            asset,
            cut: 0,
            trim_cleared: false,
        });
    };
    let buffer = buffer_of(&variation);
    session.with_session(&expected_session, |p| {
        p.update_generated(
            &id,
            &Generated {
                audio: &buffer,
                request: &variation.request,
                variation: variation.index,
                recipe: variation.recipe.clone(),
                engine_version: variation.engine_version,
                // The sound keeps its own name and category.
                name: "",
                category: "",
            },
        )
    })
}

/// Render a bred child without displacing the live Synth preview or Sound FX batch.
#[tauri::command(async)]
pub fn save_design(
    audio: State<'_, Audio>,
    session: State<'_, Session>,
    request: GenerateRequest,
    name: String,
    expected_session: String,
) -> Result<Asset> {
    let graph = request
        .graph
        .as_ref()
        .ok_or_else(|| invalid("Missing sound design."))?;
    if request.variations != 1 || graph.sample_ids().next().is_some() {
        return Err(invalid("Expected one synthesized design."));
    }
    let (_, variation) = from_graph(&audio, &session, &request, graph)?
        .pop()
        .ok_or_else(gone)?;
    store_variation(&session, &variation, &name, None, Some(&expected_session))
}

fn buffer_of(variation: &Variation) -> Buffer {
    Buffer {
        channels: variation.prepared.clip.channels,
        rate: ad_dsp::SAMPLE_RATE,
        samples: variation.prepared.clip.samples.clone(),
    }
}

fn store_variation(
    session: &Session,
    variation: &Variation,
    name: &str,
    expected_project: Option<&str>,
    expected_session: Option<&str>,
) -> Result<Asset> {
    let request = &variation.request;
    let category = if request.preset_id.is_empty() {
        String::new()
    } else {
        category_name(&preset(&request.preset_id)?)
    };
    let buffer = buffer_of(variation);
    session.with_project(|p| {
        if expected_session.is_some_and(|expected| expected != p.session_id())
            || (expected_project.is_some() && expected_project != Some(p.info()?.id.as_str()))
        {
            return Err(invalid("The open project changed."));
        }
        p.save_generated(&Generated {
            audio: &buffer,
            request,
            variation: variation.index,
            recipe: variation.recipe.clone(),
            engine_version: variation.engine_version,
            name,
            category: &category,
        })
    })
}

#[tauri::command(async)]
pub fn waveform(
    audio: State<'_, Audio>,
    session: State<'_, Session>,
    target: PlayTarget,
    start: u32,
    end: Option<u32>,
    buckets: u32,
) -> Result<Peaks> {
    let prepared = audio.target(&session, &target)?;
    let end = end.map_or(usize::MAX, |e| e as usize);
    Ok(prepared.peaks.query(
        &prepared.clip.samples,
        start as usize,
        end,
        buckets as usize,
    ))
}

/// Play `from..until` (the whole sound by default). `cycle` is what looping
/// repeats, when that is not the whole range. `repeat` loops even with the
/// transport's loop off; `keep` carries the position over from what is playing.
#[tauri::command(async)]
// The two states and the options of one call, flat as the webview sends them.
#[allow(clippy::too_many_arguments)]
pub fn play(
    audio: State<'_, Audio>,
    session: State<'_, Session>,
    target: PlayTarget,
    from: Option<u32>,
    until: Option<u32>,
    cycle: Option<(u32, u32)>,
    repeat: Option<bool>,
    keep: Option<bool>,
) -> Result<()> {
    let prepared = audio.target(&session, &target)?;
    let range = Range {
        from: from.map_or(0, |f| f as usize),
        until: until.map_or(usize::MAX, |u| u as usize),
        cycle: cycle.map(|(a, b)| (a as usize, b as usize)),
        repeat: repeat.unwrap_or(false),
        keep: keep.unwrap_or(false),
    };
    if prepared.clip.samples.is_empty() {
        return Err(invalid("There is nothing to play yet."));
    }
    audio.engine.play(prepared.clip.clone(), range)
}

/// Mix the arrangement and measure it, for the meter and the clip warning.
#[tauri::command(async)]
pub fn song_info(
    audio: State<'_, Audio>,
    session: State<'_, Session>,
    song: Song,
) -> Result<SongInfo> {
    let prepared = audio.music(
        &session,
        &PlayTarget::Song {
            song: Box::new(song),
        },
    )?;
    let (levels, peak) = ad_media::levels(&prepared.clip.samples, prepared.clip.channels);
    Ok(SongInfo {
        frames: prepared.clip.frames() as u32,
        peak_db: 20.0 * f64::from(peak.max(1e-6)).log10(),
        levels,
    })
}

/// Render the soundscape and measure it.
#[tauri::command(async)]
pub fn scene_info(audio: State<'_, Audio>, scene: Scene) -> Result<SongInfo> {
    let prepared = audio.scene(&scene)?;
    let (levels, peak) = ad_media::levels(&prepared.clip.samples, prepared.clip.channels);
    Ok(SongInfo {
        frames: prepared.clip.frames() as u32,
        peak_db: 20.0 * f64::from(peak.max(1e-6)).log10(),
        levels,
    })
}

/// Keep the soundscape, as it sounds now, in the library.
#[tauri::command(async)]
pub fn keep_scene(
    audio: State<'_, Audio>,
    session: State<'_, Session>,
    scene: Scene,
    name: String,
) -> Result<Asset> {
    let prepared = audio.scene(&scene)?;
    let buffer = Buffer {
        channels: prepared.clip.channels,
        rate: ad_dsp::SAMPLE_RATE,
        samples: prepared.clip.samples.clone(),
    };
    session.with_project(|p| p.keep_scene(&buffer, &scene, ad_dsp::GRAPH_ENGINE_VERSION, &name))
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
    let samples = (0..ad_engine::SAMPLE_RATE / 2)
        .map(|i| (i as f32 * 440.0 * std::f32::consts::TAU / rate).sin() * 0.125)
        .collect();
    audio.engine.play(
        Arc::new(Clip {
            samples,
            channels: 1,
        }),
        Range::all(),
    )
}

#[tauri::command(async)]
pub fn describe_sound(
    audio: State<'_, Audio>,
    session: State<'_, Session>,
    target: PlayTarget,
) -> Result<serde_json::Value> {
    let prepared = audio.target(&session, &target)?;
    let mut report = ad_media::describe(&prepared.clip.samples, prepared.clip.channels);
    if let PlayTarget::Variation { generation, index } = target {
        let over = lock(&audio.sounds).variation(generation, index)?.limited_db;
        ad_media::note_overload(&mut report, over);
    }
    Ok(report)
}
