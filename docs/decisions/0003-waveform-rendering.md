# ADR-0003: Custom Canvas 2D waveforms from Rust peaks

Status: Accepted (2026-12-30), after spikes S2 and S3.

**Decision.** Rust builds a min/max peak pyramid per source and caches it. The UI draws visible ranges on Canvas 2D, for library, editor and timeline alike.

**Alternatives.** WaveSurfer (single-player focus, browser decoding). WebGL (Tauri documents silent slow paths on Linux).

**Consequences.** More drawing and interaction code to write, including accessibility; bounded memory and one behaviour everywhere.
