# Technical risks

Likelihood and impact: L, M, H. These are judgements, not measurements.

| ID  | Risk                                                                    | L   | I   | Mitigation                                                                        | Trigger to act              |
| --- | ----------------------------------------------------------------------- | --- | --- | --------------------------------------------------------------------------------- | --------------------------- |
| R1  | WebKitGTK renders poorly or blank                                       | M   | H   | S2 early; Canvas 2D; documented env workarounds                                   | S2 fails → revisit ADR-0001 |
| R2  | PipeWire backend in cpal is new (0.18) and misbehaves                   | M   | H   | S1; ALSA host fallback                                                            | underruns or crashes in S1  |
| R3  | Build output and local models fill the disk (102 GB free on 2026-12-30) | L   | M   | shared target dir; clean caches                                                   | < 20 GB free                |
| R4  | Memory pressure on 16 GB with swap nearly full                          | M   | M   | capped caches; bounded workers; unload models                                     | RSS above NR-2              |
| R5  | Local AI too slow or unusable on CPU / AMD                              | M   | M   | spike before building; cloud fallback                                             | spike criteria missed       |
| R6  | Provider terms, prices or models change                                 | H   | M   | provider-neutral contract; record terms per asset; re-check before release        | deprecation notices         |
| R7  | Procedural sounds are not good enough                                   | M   | H   | listening reviews from M2; iterate presets as content work                        | reviewer rejects a category |
| R8  | Procedural music sounds mechanical                                      | H   | M   | modest "loop sketch" goal; separate editable parts; AI and import as alternatives | listening review            |
| R9  | Scope: seven workspaces is large for a small team                       | H   | H   | ship M3 as a usable release; defer anything outside the acceptance criteria       | milestone grows             |
| R10 | Determinism breaks on refactors or new platforms                        | M   | M   | golden tests; `engine_version`; stored renders                                    | golden mismatch             |
| R11 | Project corruption or data loss                                         | L   | H   | immutable sources, transactions, backups, atomic writes                           | any loss report             |
| R12 | Native E2E tooling is immature                                          | M   | M   | keep logic testable below the UI; manual checklist                                | V7 fails                    |
| R13 | Name conflict forces a late rename                                      | L   | M   | trademark search before release; keep the name in one constant                    | objection received          |
| R14 | Fast-moving majors (TypeScript 7, Vite 8, keyring 4) have tooling gaps  | M   | L   | pin versions; use an older major if needed                                        | build or lint failures      |
