//! Factory presets are data (`presets/*.json`). A preset lists its layers, how
//! the intensity and texture controls move values inside them, and how far the
//! randomness control may scatter them. Targets are JSON pointers into the preset.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::dsp::{Random, derive_seed};
use crate::recipe::{Layer, Master, Recipe};
use crate::{ENGINE_VERSION, MAX_DURATION_SECS, MIN_DURATION_SECS, SAMPLE_RATE};

pub const MAX_LAYERS: usize = 8;

const FILES: [&str; 6] = [
    include_str!("../../../presets/scifi.json"),
    include_str!("../../../presets/mechanical.json"),
    include_str!("../../../presets/impacts.json"),
    include_str!("../../../presets/environment.json"),
    include_str!("../../../presets/interface.json"),
    include_str!("../../../presets/explosions.json"),
];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    Scifi,
    Mechanical,
    Impacts,
    Environment,
    Interface,
    Explosions,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Macros {
    /// Semitones, -24 to 24.
    pub pitch: f64,
    /// 0 to 100.
    pub intensity: f64,
    /// 0 to 100.
    pub texture: f64,
    /// 0 to 100.
    pub randomness: f64,
}

impl Macros {
    pub fn clamped(self) -> Self {
        let fix = |v: f64, lo: f64, hi: f64| if v.is_finite() { v.clamp(lo, hi) } else { 0.0 };
        Self {
            pitch: fix(self.pitch, -24.0, 24.0),
            intensity: fix(self.intensity, 0.0, 100.0),
            texture: fix(self.texture, 0.0, 100.0),
            randomness: fix(self.randomness, 0.0, 100.0),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
struct Defaults {
    intensity: f64,
    texture: f64,
    randomness: f64,
}

/// Value at macro 0 and at macro 100.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Rule {
    p: String,
    at: [f64; 2],
}

/// `scale` multiplies by up to ±that fraction; `add` offsets by up to ±that.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Jitter {
    p: String,
    #[serde(default)]
    scale: f64,
    #[serde(default)]
    add: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Definition {
    id: String,
    name: String,
    category: Category,
    version: u32,
    duration: f64,
    macros: Defaults,
    #[serde(default)]
    intensity: Vec<Rule>,
    #[serde(default)]
    texture: Vec<Rule>,
    #[serde(default)]
    jitter: Vec<Jitter>,
    layers: Vec<Layer>,
    #[serde(default)]
    master: Master,
}

#[derive(Debug)]
pub struct PresetError(pub String);

impl std::fmt::Display for PresetError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "invalid preset: {}", self.0)
    }
}

impl std::error::Error for PresetError {}

#[derive(Debug, Clone)]
pub struct Preset {
    definition: Definition,
    source: Value,
}

/// Every factory preset, in the order the files list them.
pub fn presets() -> Result<Vec<Preset>, PresetError> {
    let mut all = Vec::new();
    for file in FILES {
        let values: Vec<Value> =
            serde_json::from_str(file).map_err(|e| PresetError(e.to_string()))?;
        for source in values {
            let definition = serde_json::from_value(source.clone())
                .map_err(|e| PresetError(format!("{}: {e}", source["id"])))?;
            all.push(Preset { definition, source });
        }
    }
    Ok(all)
}

fn edit(
    value: &mut Value,
    pointer: &str,
    change: impl FnOnce(f64) -> f64,
) -> Result<(), PresetError> {
    let slot = value.pointer_mut(pointer);
    let current = slot.as_ref().and_then(|v| v.as_f64());
    match (slot, current) {
        (Some(slot), Some(current)) => {
            *slot = Value::from(change(current));
            Ok(())
        }
        _ => Err(PresetError(format!("no number at {pointer}"))),
    }
}

impl Preset {
    pub fn id(&self) -> &str {
        &self.definition.id
    }
    pub fn name(&self) -> &str {
        &self.definition.name
    }
    pub fn category(&self) -> Category {
        self.definition.category
    }
    pub fn duration_secs(&self) -> f64 {
        self.definition.duration
    }

    pub fn default_macros(&self) -> Macros {
        let d = &self.definition.macros;
        Macros {
            pitch: 0.0,
            intensity: d.intensity,
            texture: d.texture,
            randomness: d.randomness,
        }
    }

    /// The layers as the macros set them, before variation and pitch: what a
    /// layer editor starts from.
    pub fn layers(&self, macros: Macros) -> Result<Vec<Layer>, PresetError> {
        let neutral = Macros {
            pitch: 0.0,
            randomness: 0.0,
            ..macros
        };
        Ok(self.recipe(0, 0, self.definition.duration, neutral)?.layers)
    }

    /// Like [`Preset::recipe`], with hand-edited layers in place of the
    /// preset's. Randomness then scatters pitch, level, cutoff and length.
    pub fn custom_recipe(
        &self,
        seed: u64,
        variation: u32,
        duration_secs: f64,
        macros: Macros,
        layers: &[Layer],
    ) -> Result<Recipe, PresetError> {
        if layers.is_empty() || layers.len() > MAX_LAYERS {
            return Err(PresetError(format!("use 1 to {MAX_LAYERS} layers")));
        }
        let mut recipe = self.recipe(seed, variation, duration_secs, macros)?;
        let strength = recipe.macros.randomness / 100.0;
        let ratio = libm::pow(2.0, recipe.macros.pitch / 12.0);
        recipe.layers = layers
            .iter()
            .enumerate()
            .map(|(index, layer)| {
                let mut layer = layer.clone().clamped();
                let mut random =
                    Random::new(derive_seed(&[seed, u64::from(variation), index as u64, 2]));
                let mut scatter = |amount: f64| 1.0 + amount * strength * random.bipolar();
                layer.freq *= scatter(0.15) * ratio;
                layer.gain *= scatter(0.2);
                layer.length *= scatter(0.15);
                if let Some(filter) = &mut layer.filter {
                    filter.cutoff *= scatter(0.25) * ratio;
                }
                layer
            })
            .collect();
        Ok(recipe)
    }

    /// Resolve one variation into a complete recipe.
    pub fn recipe(
        &self,
        seed: u64,
        variation: u32,
        duration_secs: f64,
        macros: Macros,
    ) -> Result<Recipe, PresetError> {
        let macros = macros.clamped();
        let duration = if duration_secs.is_finite() {
            duration_secs.clamp(MIN_DURATION_SECS, MAX_DURATION_SECS)
        } else {
            self.definition.duration
        };
        let mut value = self.source.clone();
        for (rules, amount) in [
            (&self.definition.intensity, macros.intensity),
            (&self.definition.texture, macros.texture),
        ] {
            for rule in rules {
                edit(&mut value, &rule.p, |_| {
                    rule.at[0] + (rule.at[1] - rule.at[0]) * amount / 100.0
                })?;
            }
        }
        let strength = macros.randomness / 100.0;
        for (index, jitter) in self.definition.jitter.iter().enumerate() {
            let mut random =
                Random::new(derive_seed(&[seed, u64::from(variation), index as u64, 2]));
            let (a, b) = (random.bipolar(), random.bipolar());
            edit(&mut value, &jitter.p, |v| {
                v * (1.0 + jitter.scale * strength * a) + jitter.add * strength * b
            })?;
        }
        let changed: Definition =
            serde_json::from_value(value).map_err(|e| PresetError(e.to_string()))?;

        // Pitch moves oscillators and filters together, keeping the character.
        let ratio = libm::pow(2.0, macros.pitch / 12.0);
        let mut layers = changed.layers;
        for layer in &mut layers {
            layer.freq *= ratio;
            if let Some(filter) = &mut layer.filter {
                filter.cutoff *= ratio;
            }
        }
        Ok(Recipe {
            engine_version: ENGINE_VERSION,
            preset_id: self.definition.id.clone(),
            preset_version: self.definition.version,
            seed,
            variation,
            frames: libm::round(duration * f64::from(SAMPLE_RATE)) as u32,
            sample_rate: SAMPLE_RATE,
            macros,
            layers,
            master: changed.master,
        })
    }
}
