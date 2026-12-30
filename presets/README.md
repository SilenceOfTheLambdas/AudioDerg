# Factory presets

Original presets for AudioDerg, dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

The format is described in `crates/ad-dsp/src/preset.rs` and `recipe.rs`. `cargo test -p ad-dsp` checks every preset.
If a change alters how a preset sounds, raise its `version` and update the golden hashes with `UPDATE_GOLDEN=1 cargo test -p ad-dsp`.
