# ADR-0010: A second sound engine built on a graph

Status: Accepted (2026-12-30).

**Context.** Engine 1 renders up to eight fixed layers. A layer's order of effects cannot change, and there is no echo, reverb, chorus or movement between layers. Sounds should be built by joining modules and drawing curves.

**Decision.** Engine 2 (`ad-dsp/src/graph.rs`, `graph_render.rs`) renders a graph of modules joined by wires. It is offline and deterministic like engine 1 ([ADR-0005](0005-deterministic-synthesis.md)) and has its own version number. Presets stay layer recipes and are turned into graphs when opened in the editor.

- Loops in the graph are refused. Echo, room and comb have their feedback inside.
- A wire carries sound, or moves one of four kinds of port (pitch, cutoff, level, amount) by a depth.
- Curve times are fractions of the sound, as in engine 1.
- A variation stores its own graph and seed, so opening it gives the same samples as hearing it.

**Consequences.** Engine 1 stays for the Quick view and its output is unchanged (golden test). A preset opened as a graph sounds nearly the same but not identical: noise uses other random streams and release tails become short straight lines. Two engines must be maintained until the Quick view moves to graphs.

**Alternatives.** Extending the layer recipe: simpler, but the fixed order of effects remains. Rendering the graph in the audio callback: immediate response, but every module would have to be real-time safe, and a full render already takes well under 0.1 s for the factory presets.
