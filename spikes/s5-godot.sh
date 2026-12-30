#!/usr/bin/env bash
# S5: encode, verify, then import every file into Godot and load it.
# Usage: GODOT=/path/to/godot ./s5-godot.sh
set -euo pipefail
cd "$(dirname "$0")"
godot=${GODOT:?set GODOT to a Godot 4 binary}
cargo run -q --release -p s5-codecs
# A fresh directory per run, so nothing stale is imported and nothing needs
# deleting. XDG variables keep the spike away from the user's editor settings.
work=$(mktemp -d "${TMPDIR:-/tmp}/audioderg-s5.XXXXXX")
mkdir "$work/project"
cp out/*.{wav,flac,ogg} godot-check.gd "$work/project/"
printf 'config_version=5\n\n[application]\nconfig/name="audioderg-codec-spike"\n' > "$work/project/project.godot"
export XDG_DATA_HOME=$work/data XDG_CONFIG_HOME=$work/config XDG_CACHE_HOME=$work/cache
"$godot" --headless --path "$work/project" --import >/dev/null
"$godot" --headless --path "$work/project" -s res://godot-check.gd
echo "Godot project left in $work"
