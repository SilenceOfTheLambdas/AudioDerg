# Agent instructions

The project rules live in [CLAUDE.md](CLAUDE.md) and apply to every coding agent. Commands are in the [README](README.md); plans and decisions are in [docs/](docs/README.md).

- Don't name a page-level function `ipc` in the webview: it clashes with a global and stops the whole script.
- After changing a type in `ad-core`, run `cargo test` to regenerate `src/generated/`.
