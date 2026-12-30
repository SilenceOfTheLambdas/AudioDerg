# ADR-0007: Capability-declaring providers, local models out of process

Status: Proposed. Separately, Stable Audio 3 was chosen as the first provider to trial (D3, 2026-12-30).

**Decision.** One async Rust trait with declared capabilities. Local models run in a user-installed companion service on loopback, not inside the app.

**Alternatives.** Embedding Python or an inference runtime (bloats the app and ties releases to model stacks). A dynamic plugin system (premature).

**Consequences.** Local AI needs a setup step. The core app has no Python or GPU dependency.
