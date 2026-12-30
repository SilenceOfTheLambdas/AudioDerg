# Contributing

Contributions are accepted under the [MIT licence](LICENSE).

- Set up and run the checks as described in the [README](README.md).
- Keep changes small and tested. Update the documents they affect.
- Significant design choices get a record in `docs/decisions/`.
- New dependencies need an allowed licence ([policy](docs/project/licensing.md)); `cargo deny check` enforces it.
- Only contribute audio and presets you made or that are CC0, and say which.
- Never commit keys or secrets.
- Database migrations are append-only; never edit a released one.
