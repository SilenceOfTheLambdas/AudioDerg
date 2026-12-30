# Proposed repository structure

```text
AudioDerg/
├─ README.md  LICENSE  CONTRIBUTING.md  SECURITY.md  AGENTS.md  CLAUDE.md
├─ Cargo.toml                 # workspace
├─ package.json
├─ crates/
│  ├─ ad-core/                # M1
│  ├─ ad-project/             # M1
│  ├─ ad-dsp/                 # M2
│  ├─ ad-engine/              # M2
│  ├─ ad-media/               # M3
│  └─ ad-providers/           # M4
├─ src-tauri/                 # commands, jobs, wiring, capabilities
├─ src/
│  ├─ app/                    # shell, routing, shortcuts
│  ├─ design-system/          # tokens, components
│  ├─ features/               # sfx, music, editor, library, exports, settings
│  ├─ lib/                    # ipc client, formatting
│  └─ generated/              # types from Rust
├─ presets/                   # factory presets (CC0 proposed)
├─ tests/                     # e2e-web, e2e-native, fixtures, godot
├─ spikes/                    # M0 throwaway code; removed after findings are recorded
├─ docs/
└─ .github/workflows/
```

A crate is created only when its milestone needs it. `AGENTS.md` will hold shared agent instructions and `CLAUDE.md` will point to it, avoiding two diverging copies (ask before changing the existing `CLAUDE.md`).

## CI (from M1)

`cargo fmt --check` · `cargo clippy -D warnings` · `cargo test` · type check · lint · Vitest · Playwright (mocked IPC) · generated-types check · `cargo deny` (licences and advisories) · npm licence audit · Fedora container build.
