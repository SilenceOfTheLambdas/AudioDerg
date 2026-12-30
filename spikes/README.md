# Milestone 0 spikes

Throwaway experiments. Findings go in `docs/project/spike-findings.md`; delete this folder once M0 closes.

| Spike | Run from this folder |
| --- | --- |
| S1 playback | `cargo run --release -p s1-playback -- --secs 120 --amp 0.05` (`--host`, `--buffer`, `--stress`) |
| S2, S3 webview and IPC | `cargo run --release -p s2-webview` (`S2_SIZE=1280x720`, `S2_PNG=out/x.b64`) |
| S4 determinism | `cargo run --release -p s4-determinism` (compare `HASH` lines across builds) |
| S5 codecs and Godot | `GODOT=/path/to/godot ./s5-godot.sh` |
| S6 keyring | `cargo run -p s6-keyring -- set`, then `get`, `delete`, `gone` |
