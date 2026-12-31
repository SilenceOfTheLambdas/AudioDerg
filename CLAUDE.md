# AudioDerg — Claude Code instructions

## 1. Project mission

AudioDerg is an open-source, local-first desktop workstation for creating game-ready audio. It combines procedural sound effects, original procedural music, non-destructive editing, multitrack arrangement, asset management and export.

It is a place to make audio yourself: **it does not generate audio with AI** (decided 2026-12-30).

Build a professional creative tool that is approachable for independent game developers without sacrificing useful sound-design capabilities.

### Confirmed product decisions

- Standalone desktop application; Linux first, specifically Fedora KDE Plasma.
- Cross-platform architecture targeting Windows and macOS in later releases.
- Procedural synthesis and composition only. No AI generation, local or remote.
- Dedicated multitrack Music Studio, not a full DAW in the MVP.
- Local project storage and offline core workflows.
- Open-source distribution under the MIT licence.
- Godot is the first game engine used to validate exported assets.
- Initial hardware: AMD RX 6000-series GPU and 16 GB RAM. Do not assume CUDA or abundant GPU memory.

## 2. Instruction and documentation hierarchy

Follow the user's current instructions and applicable repository instructions. Read root and feature-specific `AGENTS.md` files if present, plus relevant approved requirements, design specifications and architecture decision records (ADRs). Do not silently resolve conflicting requirements: identify the conflict and ask when it materially affects the outcome.

This file records durable guidance. Detailed specifications and implementation plans belong in version-controlled documentation, not duplicated here.

Expected documentation as the repository develops:

- `README.md`: setup, usage and project overview.
- `AGENTS.md`: shared instructions for coding agents, if adopted.
- `docs/product/`: approved requirements, MVP scope and acceptance criteria.
- `docs/architecture/`: module responsibilities, contracts and data models.
- `docs/design/`: UI specifications, tokens, wireframes and interaction patterns.
- `docs/decisions/`: architecture decision records.
- `docs/roadmap/`: milestones and implementation status.
- `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE`: open-source policies.

If these files do not yet exist, do not pretend they do. Propose and create them at the appropriate approved milestone.

## 3. Current phase and approval gates

The starting phase is **planning and technical discovery**. Unless an approved plan already exists or the user explicitly authorises implementation, inspect the repository and develop the plan first. Do not scaffold an entire application or install dependencies merely because a technology is listed here.

The initial plan must establish the MVP, architecture, UI/UX design, data model, audio-engine design, risk assessment, dependency evaluation, testing strategy and milestones.

Seek approval for consequential unresolved decisions, including the final desktop/audio architecture, project licence, major paid or resource-intensive services, and changes to MVP scope. Record the approved decisions in the corresponding documentation. Do not require approval for routine implementation details within an approved task.

## 4. MVP scope

### Sound FX Studio

- Offline procedural synthesis: oscillators, noise, envelopes, basic filters, pitch modulation, layered mixing, gain and distortion.
- Presets for sci-fi, machinery, impacts, ambience, UI and explosions.
- Basic controls with optional advanced controls.
- Seeded generation, configurable duration and variation count.
- Preview, compare, edit and save related sound variations.
- Reproducibility for the same configuration, seed and synthesis engine version.

### Music Studio

- Original procedural music loops, plus imported audio.
- Tempo, key, mood and duration controls only where supported.
- Multitrack arrangement supporting at least four tracks, clip movement, duplication and trimming.
- Track gain, stereo pan, mute and solo, playhead, scrubbing and loop regions.
- Mixed soundtrack export.
- A note editor on the pattern steps is in scope (decided 2026-12-31). No requirement for a full DAW, MIDI, VST hosting or adaptive music engine in the MVP.

### Shared editing, assets and export

- Non-destructive waveform-based trim, split, fades, gain, reverse, peak normalisation and loop selection.
- Undo/redo for supported edits.
- Create, open and save projects; import and organise audio using categories, tags, search and favourites.
- Persist sources, generation settings, seeds, edit operations, provenance and relevant licence metadata.
- Export playable WAV, OGG Vorbis and FLAC with applicable sample-rate, channel and bit-depth options.
- Verify an exported sound imports and plays in Godot.

Advanced DSP, batch automation, stem processing, adaptive music, engine plugins and sophisticated composition tools are future work unless explicitly brought into scope.

## 5. Technical architecture

### Proposed stack — validate before committing

- Desktop shell: Tauri 2.
- Frontend: React and TypeScript; Tailwind CSS and shadcn/ui.
- UI state: Zustand, if justified.
- Native services and DSP: Rust.
- Audio I/O: evaluate CPAL.
- Waveforms: evaluate WaveSurfer.js and Canvas-based rendering.
- Persistence: SQLite with versioned migrations.
- Codecs: native libraries and/or FFmpeg following dependency evaluation.
- Tests: Rust, Vitest and Playwright, with suitable native integration tests.
- CI: GitHub Actions.

Confirm platform support, maintenance, security, licensing and interoperability from reliable primary documentation. Record alternatives and rationale. Do not invent APIs or assume compatibility. Validate audio playback, device handling, Linux WebView behaviour, waveform performance and command/event communication with a small prototype.

### Architectural boundaries

- Keep native audio processing, project persistence independent of UI components.
- Use typed frontend/backend commands, events and consistent error contracts.
- Give each module a clear owner for state and resources.
- Separate real-time playback, offline rendering, background work and visualisation.
- Keep heavy processing off the UI thread.
- In real-time audio callbacks, avoid blocking, unbounded allocation, database calls, network calls and unnecessary locking.
- Bound audio buffer sizes and background job concurrency; release resources promptly.
- Define explicit sample rates, channel layouts, sample formats and time units at interfaces. Use consistent time/frame conversion and test boundary cases.
- Prefer straightforward, testable implementations. Introduce crates or interfaces when real responsibilities justify them, not just to populate a proposed tree.

### Project storage

- Keep original source audio unchanged; store edits as operations or parameters.
- Prefer portable project-relative paths, versioned metadata and stable asset IDs.
- Keep derived previews and caches disposable.
- Use recoverable writes and migrations; do not silently discard existing project data.
- Validate imported files, paths, media metadata and export destinations.
- Never overwrite source audio or existing exports without an explicit safe policy.

## 6. UI and UX rules

AudioDerg should look like a professional desktop creative workstation, not a generic SaaS dashboard. Build an original, coherent design rather than copying a proprietary application.

### Design tokens

The approved look is **Signal** (2026-12-30): neutral graphite, with colour used only for sound. `src/design-system/tokens.css` is the source; [ui-ux.md](docs/design/ui-ux.md) explains it.

| Token | Value |
| --- | --- |
| Background | `#101113` |
| Panel | `#1A1B1F` |
| Elevated surface | `#26282D` |
| Primary text | `#F1F1EF` |
| Sound FX accent | `#5FD4FF` |
| Music accent | `#B6A2FF` |
| Warning | `#FFD84D` |

Use Instrument Sans with tabular figures, and Lucide icons where suitable. Use a 4 px spacing base, pill-shaped buttons and 10–16 px radii on fields and panels. Centralise tokens in the design system; validate accessible contrast and focus states.

### Workspace design

- Top bar: project actions, workspace tabs (Overview, Sound, Synth, Music, Editor, Library, Exports, Settings), undo/redo and export.
- Central workspace: prioritise generation, waveforms or arrangement timeline.
- Contextual right inspector: properties of the selected sound, clip or track.
- Shared transport: play/pause, stop, position, loop and output controls.
- Resizable/collapsible panels where useful.
- Music Studio: track headers, clips, time grid, playhead and mixer.
- Sound FX Studio: preset, relevant controls, preview, variations and save action.

Design for 1280 × 720 minimum and optimise for 1920 × 1080. Test resizing and actual rendered layouts. Keep secondary panels from crowding the main creative workspace.

Use accessible labels, sensible defaults, editable slider values, meaningful empty states, visible selection/focus and recoverable errors. Support keyboard shortcuts without intercepting normal text entry. Every visible action must work or be honestly disabled. Avoid decorative copy, redundant headings, excessive gradients and unnecessary cards.

## 7. Open-source and security rules

- The project is MIT-licensed; do not change the licence without approval.
- Track licences of dependencies, fonts, presets, bundled audio and models.
- Application licensing, model licensing and generated asset usage rights are separate.
- Generate original music and sounds; use appropriately licensed or user-provided source material. Do not reconstruct protected compositions or bundle proprietary assets without permission.
- Do not hard-code credentials, commit secrets or expose them in logs.
- Apply least privilege to desktop permissions, filesystem access and frontend/backend commands.
- Validate untrusted imports. Avoid executing arbitrary commands from external metadata.
- Document security reporting and reproducible contributor setup.

## 8. Development workflow

For each task:

1. Read applicable instructions and approved requirements.
2. Inspect the repository state, existing implementation and relevant tests.
3. Identify the smallest coherent change that satisfies the task.
4. Preserve unrelated user changes and existing conventions.
5. Implement complete, testable behaviour; handle failures and edge cases.
6. Run relevant builds, type checks, lints, formatting checks and tests.
7. Validate rendered UI and audible playback/export when relevant.
8. Update affected documentation, acceptance criteria and ADRs.
9. Report results, limitations and unresolved issues honestly.

Use the repository's documented commands and package manager. If commands are not established, inspect manifests and tool configuration, then document the verified setup. Do not invent validation results.

Do not automatically create commits, push changes, publish releases, rewrite history or discard user changes unless authorised. Do not make unrelated refactors or silently expand scope.

## 9. Validation standards

Tests should cover:

- Deterministic procedural generation and bounded output.
- Audio duration, sample rate, channels, finite sample values and clipping handling.
- Trim boundaries, fades, loop points and non-destructive edit persistence.
- Project save/reopen and schema migration.
- Import and export validity.
- Track mixer and arrangement operations.
- Job cancellation and errors.
- Persistence and resource cleanup.
- UI interactions, accessibility and responsive desktop layout.
- Fedora KDE launch, playback and representative memory/responsiveness checks.
- End-to-end Godot import/playback.

Use generated original or appropriately licensed test fixtures.

Never claim successful tests, audible output, visual inspection or platform compatibility unless actually verified. State what could not be tested and why.

## 10. Milestones

1. **Technical discovery:** validate critical architecture assumptions.
2. **Foundation:** application shell, design system, projects and settings.
3. **Synthesis:** procedural engine, presets and deterministic variations.
4. **Sound FX workflow:** generate, preview, edit, save and export.
5. **Music Studio:** original loops, multitrack arrangement, mixer and export.
6. **Release readiness:** integration tests, performance, Fedora packaging, documentation and licence review.

Keep milestone status in the roadmap. Complete the relevant acceptance criteria before declaring a milestone finished.

## 11. Definition of done

A task is done when its approved requirements work end to end, tests and checks appropriate to the change have been run, relevant documentation is current, and remaining limitations are explicitly reported.

At completion, provide a concise summary of:

- Implemented behaviour and affected areas.
- Important decisions or departures from the plan.
- Validation commands and actual results.
- Outstanding issues, untested behaviour and recommended next steps.

Prefer a useful, dependable application over an impressive-looking but incomplete prototype.
