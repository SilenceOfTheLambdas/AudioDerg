# ADR-0002: Native Rust audio engine on cpal

Status: Accepted (2026-12-30), after spike S1. Device switching verified; suspend and resume still to be confirmed.

**Context.** Preview must match export, and low-latency playback must be reliable on Linux.

**Decision.** All audio runs in Rust. Output through cpal 0.18 with its PipeWire backend; one mixer shared by playback and export. The webview never plays audio.

**Alternatives.** Web Audio (second DSP implementation, behaviour tied to WebKitGTK). PipeWire API directly (Linux only). rodio (too little transport control).

**Consequences.** We own transport, device recovery and real-time safety. Position and meters cross IPC.
