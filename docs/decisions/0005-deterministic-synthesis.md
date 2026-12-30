# ADR-0005: Deterministic, versioned synthesis

Status: Accepted (2026-12-30). Spike S4 passed on the development machine; other platforms untested.

**Decision.** Fully resolved recipes, ChaCha8 with derived per-layer streams, `libm` maths, an integer `engine_version`, and stored renders.

**Alternatives.** Store recipes only (saves space; any DSP change alters users' sounds). Keep every old engine (growing maintenance).

**Consequences.** Some speed lost to `libm` and single-threaded variations. Exact regeneration is promised only within one engine version and platform.
