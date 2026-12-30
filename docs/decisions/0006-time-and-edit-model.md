# ADR-0006: Integer frames and operation-list edits

Status: Proposed (includes decision D6).

**Decision.** Time is integer frames at an explicit rate; projects run at 48 kHz. Asset edits are an ordered operation list; arrangement changes are reversible commands.

**Alternative for clip positions.** Musical ticks would keep clips on the beat when tempo changes, but imported and generated audio does not stretch, and every position would need conversion.

**Consequences.** Sample-accurate and simple. A later MIDI or tempo-map feature needs a schema migration that adds musical positions.
