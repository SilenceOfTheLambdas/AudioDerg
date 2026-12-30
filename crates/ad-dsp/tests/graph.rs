use std::collections::HashMap;

use ad_dsp::{
    FilterKind, Graph, GraphRecipe, GraphRender, LfoShape, MAX_NODES, Macros, Master, Module, Node,
    NoiseKind, Port, SAMPLE_RATE, Sampled, Shaper, Wave, Wire, oscillator, output, presets, render,
    render_graph,
};

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

/// A chain, each module feeding the next, ending at the output.
fn chain(modules: Vec<Module>) -> Graph {
    let nodes: Vec<Node> = modules
        .into_iter()
        .chain([output(1.0, 0.0)])
        .zip(1..)
        .map(|(module, id)| Node {
            id,
            x: 0.0,
            y: 0.0,
            module,
        })
        .collect();
    let wires = (1..nodes.len() as u32)
        .map(|from| wire(from, from + 1, Port::In, 1.0))
        .collect();
    Graph { nodes, wires }
}

fn wire(from: u32, to: u32, port: Port, amount: f64) -> Wire {
    Wire {
        from,
        to,
        port,
        amount,
    }
}

fn add(graph: &mut Graph, module: Module, to: u32, port: Port, amount: f64) {
    let id = graph.nodes.len() as u32 + 1;
    graph.nodes.push(Node {
        id,
        x: 0.0,
        y: 0.0,
        module,
    });
    graph.wires.push(wire(id, to, port, amount));
}

fn play(graph: Graph, secs: f64) -> std::result::Result<GraphRender, ad_dsp::GraphError> {
    render_graph(
        &GraphRecipe::new(graph, 7, 0, secs, 0.0, 0.0)?,
        &HashMap::new(),
    )
}

fn level(gain: f64, pan: f64) -> Module {
    Module::Level { gain, pan }
}

fn rms(x: &[f32]) -> f32 {
    (x.iter().map(|s| s * s).sum::<f32>() / x.len().max(1) as f32).sqrt()
}

fn crossings(x: &[f32]) -> usize {
    x.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count()
}

fn set_output(graph: &mut Graph, change: impl Fn(&mut Module)) {
    for node in &mut graph.nodes {
        if matches!(node.module, Module::Output { .. }) {
            change(&mut node.module);
        }
    }
}

/// Every module, with everything that can move wired to something that does.
fn everything() -> Graph {
    let mut rich = oscillator(Wave::Saw, 220.0);
    if let Module::Oscillator {
        voices,
        detune,
        width,
        drift,
        table,
        into,
        ..
    } = &mut rich
    {
        (*voices, *detune, *width, *drift) = (5, 12.0, 0.8, 6.0);
        *into = Wave::Drawn;
        *table = (0..64).map(|i| f64::from(i % 16) / 8.0 - 1.0).collect();
    }
    let mut graph = chain(vec![
        rich,
        Module::Filter {
            kind: FilterKind::Low,
            cutoff: 900.0,
            q: 2.0,
        },
        Module::Drive {
            kind: Shaper::Fold,
            amount: 3.0,
            mix: 0.7,
            level: 1.0,
        },
        Module::Ring {
            freq: 90.0,
            mix: 0.3,
        },
        Module::Comb {
            freq: 330.0,
            feedback: 0.8,
            mix: 0.4,
        },
        level(0.6, 0.2),
        Module::Chorus {
            rate: 0.6,
            depth: 0.7,
            mix: 0.5,
        },
        Module::Echo {
            time: 0.12,
            feedback: 0.5,
            tone: 4000.0,
            mix: 0.4,
        },
        Module::Room {
            size: 0.6,
            damp: 0.4,
            mix: 0.3,
        },
    ]);
    let curve = Module::Curve {
        points: vec![[0.0, 0.0], [0.1, 1.0], [1.0, 0.0]],
    };
    let lfo = |shape| Module::Lfo { shape, rate: 5.0 };
    add(&mut graph, curve.clone(), 1, Port::Pitch, 12.0);
    add(&mut graph, lfo(LfoShape::Wander), 1, Port::Amount, 0.8);
    add(&mut graph, curve.clone(), 2, Port::Cutoff, 3.0);
    add(&mut graph, lfo(LfoShape::Steps), 3, Port::Amount, 2.0);
    add(&mut graph, lfo(LfoShape::Triangle), 4, Port::Pitch, 7.0);
    add(&mut graph, lfo(LfoShape::Ramp), 5, Port::Pitch, 5.0);
    add(&mut graph, curve, 6, Port::Level, 1.0);
    add(&mut graph, lfo(LfoShape::Pulse), 6, Port::Level, 0.5);
    add(&mut graph, lfo(LfoShape::Square), 7, Port::Amount, 0.2);
    graph
}

/// Average level in each tenth of the sound.
fn shape(samples: &[f32], channels: u16) -> Vec<f32> {
    let window = samples.len() / 10 / usize::from(channels) * usize::from(channels);
    samples.chunks(window.max(1)).take(10).map(rms).collect()
}

#[test]
fn presets_become_graphs_that_sound_the_same() -> Result {
    for p in presets()? {
        let macros = Macros {
            randomness: 0.0,
            ..p.default_macros()
        };
        let secs = p.duration_secs();
        let recipe = p.recipe(5, 0, secs, macros)?;
        let old = render(&recipe);
        let graph = Graph::from_layers(&recipe.layers, &recipe.master, secs);
        let new = render_graph(
            &GraphRecipe::new(graph, 5, 0, secs, 0.0, 0.0)?,
            &HashMap::new(),
        )?
        .finished;
        assert_eq!(new.samples.len(), old.samples.len(), "{}", p.id());
        let (a, b) = (
            shape(&old.samples, old.channels),
            shape(&new.samples, new.channels),
        );
        for (part, (a, b)) in a.iter().zip(&b).enumerate() {
            let apart = 20.0 * ((b + 0.003) / (a + 0.003)).log10();
            assert!(apart.abs() < 2.5, "{} part {part}: {a} became {b}", p.id());
        }
        // Brightness, roughly: how often the wave crosses zero.
        let (a, b) = (crossings(&old.samples), crossings(&new.samples));
        assert!(
            (b as f64 / a as f64 - 1.0).abs() < 0.15,
            "{}: {a} crossings became {b}",
            p.id()
        );
    }
    Ok(())
}

#[test]
fn every_module_together_is_safe_and_repeatable() -> Result {
    let recipe = GraphRecipe::new(everything(), 3, 0, 1.0, 0.0, 0.0)?;
    let one = render_graph(&recipe, &HashMap::new())?;
    assert_eq!(one, render_graph(&recipe, &HashMap::new())?);
    let stored: GraphRecipe = serde_json::from_str(&serde_json::to_string(&recipe)?)?;
    assert_eq!(one, render_graph(&stored, &HashMap::new())?);
    assert_eq!(one.finished.channels, 2);
    assert_eq!(one.finished.samples.len(), 2 * SAMPLE_RATE as usize);
    assert!(
        one.finished
            .samples
            .iter()
            .all(|s| s.is_finite() && s.abs() <= 0.967)
    );
    assert!(rms(&one.finished.samples) > 0.01);
    assert_eq!(one.scopes.len(), recipe.graph.nodes.len());
    Ok(())
}

#[test]
fn extreme_values_are_brought_into_range() -> Result {
    let mut graph = everything();
    for node in &mut graph.nodes {
        let mut value = serde_json::to_value(&node.module)?;
        for (key, v) in value.as_object_mut().into_iter().flatten() {
            if key != "voices" && v.is_number() {
                *v = serde_json::json!(1e12);
            }
        }
        node.module = serde_json::from_value(value)?;
    }
    let out = play(graph, 0.3)?.finished;
    assert!(
        out.samples
            .iter()
            .all(|s| s.is_finite() && s.abs() <= 0.967)
    );
    Ok(())
}

#[test]
fn impossible_graphs_are_refused() {
    let tone = || oscillator(Wave::Sine, 440.0);
    let mut looped = chain(vec![tone(), level(1.0, 0.0), level(1.0, 0.0)]);
    looped.wires.push(wire(3, 2, Port::In, 1.0));
    let mut silent = chain(vec![tone()]);
    silent.nodes.pop();
    silent.wires.clear();
    let mut twice = chain(vec![tone()]);
    twice.nodes[0].id = 2;
    let mut astray = chain(vec![tone()]);
    astray.wires.push(wire(9, 2, Port::In, 1.0));
    let mut wrong = chain(vec![tone()]);
    wrong.wires.push(wire(1, 2, Port::Cutoff, 1.0));
    let mut heard = chain(vec![tone()]);
    add(
        &mut heard,
        Module::Curve { points: vec![] },
        2,
        Port::In,
        1.0,
    );
    let crowded = chain(vec![level(1.0, 0.0); MAX_NODES]);
    for graph in [looped, silent, twice, astray, wrong, heard, crowded] {
        assert!(graph.checked().is_err());
    }
}

#[test]
fn curves_move_pitch_and_level() -> Result {
    let mut graph = chain(vec![oscillator(Wave::Sine, 300.0), level(0.5, 0.0)]);
    let up = Module::Curve {
        points: vec![[0.0, 1.0], [1.0, 1.0]],
    };
    add(&mut graph, up, 1, Port::Pitch, 12.0);
    let late = Module::Curve {
        points: vec![[0.0, 0.0], [0.5, 0.0], [0.51, 1.0], [1.0, 1.0]],
    };
    add(&mut graph, late, 2, Port::Level, 1.0);
    let out = play(graph, 1.0)?.finished.samples;
    let (quiet, loud) = out.split_at(out.len() / 2);
    assert!(rms(quiet) < 1e-4 && rms(loud) > 0.3);
    let n = crossings(loud);
    assert!((290..=302).contains(&n), "{n} in half a second");
    Ok(())
}

#[test]
fn unison_is_wide_and_a_single_voice_is_not() -> Result {
    let mut wide = oscillator(Wave::Saw, 220.0);
    if let Module::Oscillator {
        voices,
        detune,
        width,
        ..
    } = &mut wide
    {
        (*voices, *detune, *width) = (7, 15.0, 1.0);
    }
    let one = play(chain(vec![oscillator(Wave::Saw, 220.0)]), 0.5)?.finished;
    let many = play(chain(vec![wide]), 0.5)?.finished;
    assert_eq!((one.channels, many.channels), (1, 2));
    let apart: Vec<f32> = many.samples.chunks(2).map(|f| f[0] - f[1]).collect();
    assert!(rms(&apart) > 0.1);
    Ok(())
}

#[test]
fn a_drawn_sine_matches_a_sine_and_high_notes_stay_clean() -> Result {
    let mut drawn = oscillator(Wave::Drawn, 440.0);
    if let Module::Oscillator { table, .. } = &mut drawn {
        *table = (0..64)
            .map(|i| (f64::from(i) / 64.0 * std::f64::consts::TAU).sin())
            .collect();
    }
    let a = play(chain(vec![drawn]), 0.2)?.finished.samples;
    let b = play(chain(vec![oscillator(Wave::Sine, 440.0)]), 0.2)?
        .finished
        .samples;
    let apart: Vec<f32> = a.iter().zip(&b).map(|(a, b)| a - b).collect();
    assert!(rms(&apart) < 0.002, "{}", rms(&apart));
    Ok(())
}

#[test]
fn echoes_and_rooms_ring_on() -> Result {
    let click = Module::Curve {
        points: vec![[0.0, 0.0], [0.01, 1.0], [0.05, 0.0], [1.0, 0.0]],
    };
    let tail = |effect: Option<Module>| -> std::result::Result<f32, ad_dsp::GraphError> {
        let mut modules = vec![Module::Noise {
            colour: NoiseKind::White,
        }];
        modules.push(level(0.8, 0.0));
        modules.extend(effect);
        let mut graph = chain(modules);
        add(&mut graph, click.clone(), 2, Port::Level, 1.0);
        let out = play(graph, 1.0)?.finished;
        Ok(rms(&out.samples[out.samples.len() / 2..]))
    };
    assert!(tail(None)? < 1e-5);
    let echo = Module::Echo {
        time: 0.2,
        feedback: 0.7,
        tone: 8000.0,
        mix: 0.8,
    };
    let room = Module::Room {
        size: 0.8,
        damp: 0.2,
        mix: 0.8,
    };
    assert!(tail(Some(echo))? > 0.005);
    assert!(tail(Some(room))? > 0.002);
    Ok(())
}

#[test]
fn trim_reverse_and_seamless_loops() -> Result {
    let ramp = || {
        let mut graph = chain(vec![oscillator(Wave::Sine, 440.0), level(0.5, 0.0)]);
        let points = vec![[0.0, 0.0], [1.0, 1.0]];
        add(&mut graph, Module::Curve { points }, 2, Port::Level, 1.0);
        graph
    };
    let whole = play(ramp(), 1.0)?;
    let mut graph = ramp();
    set_output(&mut graph, |m| {
        if let Module::Output {
            start,
            end,
            reverse,
            ..
        } = m
        {
            (*start, *end, *reverse) = (0.25, 0.75, true);
        }
    });
    let part = play(graph, 1.0)?;
    assert_eq!(part.raw.samples, whole.raw.samples);
    assert_eq!(part.finished.samples.len(), SAMPLE_RATE as usize / 2);
    let (first, second) = part.finished.samples.split_at(SAMPLE_RATE as usize / 4);
    assert!(rms(first) > rms(second) * 1.3, "reversed, so loud first");

    // A steady hiss: once the ends are blended the join is like any other part.
    let mut hiss = chain(vec![Module::Noise {
        colour: NoiseKind::Brown,
    }]);
    set_output(&mut hiss, |m| {
        if let Module::Output { blend, .. } = m {
            *blend = 0.25;
        }
    });
    let looped = play(hiss, 1.0)?.finished.samples;
    assert_eq!(looped.len(), SAMPLE_RATE as usize * 3 / 4);
    let usual = looped
        .windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0, f32::max);
    let join = (looped[0] - looped[looped.len() - 1]).abs();
    assert!(join <= usual * 1.5, "{join} against {usual}");
    Ok(())
}

#[test]
fn samples_play_at_the_right_speed_and_missing_ones_are_silent() -> Result {
    let tone: Vec<f32> = (0..SAMPLE_RATE)
        .map(|i| (i as f32 * 200.0 * std::f32::consts::TAU / SAMPLE_RATE as f32).sin() * 0.5)
        .collect();
    let graph = chain(vec![Module::Sample {
        asset_id: "a".into(),
        pitch: 12.0,
        start: 0.0,
        looped: true,
    }]);
    assert_eq!(graph.sample_ids().collect::<Vec<_>>(), ["a"]);
    let recipe = GraphRecipe::new(graph, 1, 0, 1.0, 0.0, 0.0)?;
    let sample = Sampled {
        samples: &tone,
        channels: 1,
    };
    let out = render_graph(&recipe, &HashMap::from([("a", sample)]))?.finished;
    let n = crossings(&out.samples);
    assert!((398..=401).contains(&n), "{n}");
    let silent = render_graph(&recipe, &HashMap::new())?.finished;
    assert!(silent.samples.iter().all(|s| *s == 0.0));
    Ok(())
}

#[test]
fn variation_zero_is_the_graph_and_the_rest_differ() -> Result {
    let graph = Graph::blank().checked()?;
    assert_eq!(graph.clone().varied(9, 0, 100.0), graph);
    let one = graph.clone().varied(9, 1, 50.0);
    assert_ne!(one, graph);
    assert_ne!(one, graph.clone().varied(9, 2, 50.0));
    assert_eq!(one, graph.varied(9, 1, 50.0));
    one.checked()?;
    Ok(())
}

#[test]
fn an_empty_recipe_still_gives_a_graph() -> Result {
    Graph::from_layers(&[], &Master::default(), 1.0).checked()?;
    Ok(())
}

#[test]
fn a_variation_opened_by_itself_sounds_the_same() -> Result {
    let mut graph = Graph::blank();
    let level = graph.nodes[1].id;
    for (id, module) in [
        (
            50,
            Module::Noise {
                colour: ad_dsp::NoiseKind::Pink,
            },
        ),
        (
            51,
            Module::Lfo {
                shape: ad_dsp::LfoShape::Steps,
                rate: 9.0,
            },
        ),
    ] {
        graph.nodes.push(ad_dsp::Node {
            id,
            x: 0.0,
            y: 0.0,
            module,
        });
    }
    let wire = |from, port, amount| ad_dsp::Wire {
        from,
        to: level,
        port,
        amount,
    };
    graph.wires.push(wire(50, ad_dsp::Port::In, 1.0));
    graph.wires.push(wire(51, ad_dsp::Port::Level, 0.5));
    let third = GraphRecipe::new(graph, 7, 3, 0.4, 2.0, 60.0)?;
    let opened = GraphRecipe::new(third.graph.clone(), third.seed, 0, 0.4, 2.0, 60.0)?;
    let none = std::collections::HashMap::new();
    assert_eq!(render_graph(&third, &none)?, render_graph(&opened, &none)?);
    Ok(())
}
