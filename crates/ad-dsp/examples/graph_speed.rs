//! Times each preset as a graph: `cargo run --release -p ad-dsp --example graph_speed`.
use std::collections::HashMap;
use std::time::Instant;

use ad_dsp::{Graph, GraphRecipe, presets, render, render_graph};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    for p in presets()? {
        let secs = p.duration_secs();
        let recipe = p.recipe(1, 0, secs, p.default_macros())?;
        let start = Instant::now();
        render(&recipe);
        let layers = start.elapsed();
        let graph = Graph::from_layers(&recipe.layers, &recipe.master, secs);
        let modules = graph.nodes.len();
        let start = Instant::now();
        render_graph(
            &GraphRecipe::new(graph, 1, 0, secs, 0.0, 0.0)?,
            &HashMap::new(),
        )?;
        println!(
            "{:28} {secs:5.2} s, {modules:2} modules: layers {:6.1} ms, graph {:6.1} ms",
            p.id(),
            layers.as_secs_f64() * 1e3,
            start.elapsed().as_secs_f64() * 1e3
        );
    }
    Ok(())
}
