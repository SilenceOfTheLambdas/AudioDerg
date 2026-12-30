# ADR-0007: Capability-declaring providers, local models out of process

Status: Withdrawn on 2026-12-30. AI generation was dropped (D8) before any of this was built. The text below is kept as a record.

**Decision.** One async Rust trait with declared capabilities. Local models run in a user-installed companion service on loopback, not inside the app.

**Alternatives.** Embedding Python or an inference runtime (bloats the app and ties releases to model stacks). A dynamic plugin system (premature).

**Consequences.** Local AI needs a setup step. The core app has no Python or GPU dependency.
