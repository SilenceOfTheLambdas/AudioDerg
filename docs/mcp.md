# Use AudioDerg with an MCP client

The client interprets your prompt and calls tools in the running Linux app. AudioDerg renders sound locally with its existing procedural engine. You can audition and edit the result yourself. No model, account, network listener or separate server installation is needed in AudioDerg.

## Connect

Set a client up once:

1. Launch AudioDerg and go to **Settings → Agent access (MCP) → Connect a client**.
2. **Claude Code** or **Codex**: click **Add**. AudioDerg runs the client's own `mcp add` command to store a user-wide server named `audioderg`; **Remove** takes it out again. **Update** replaces an older entry.
3. **Delta or any other client**: open **Set up by hand** and add a local (stdio) server with the command and argument shown (`--mcp`), or paste the JSON into its `mcpServers`. There is no password or environment variable.
4. Restart the client, or its connection, if it does not notice the new server.

Then, each time you want an agent to work:

1. Open a project. Leave the checkbox clear to let the agent inspect and compare. To create and edit sounds, change the arrangement, play and save, select **Allow creating and editing sounds**.
2. Click **Enable MCP**.
3. Ask the agent to call `inspect_session`. Check the project and access mode. The settings panel shows the last tool requested. The yellow **MCP** button in the toolbar revokes access immediately.

Closing or switching projects, or quitting, ends access. **When a project opens** can turn it on by itself, for inspection or with editing; it is off unless you choose it. While access is off, the agent's tools answer that it is off and ask you to enable it.

## Who can connect

While access is on, **any program running under your user account can connect**; there is no password. While it is off there is nothing to connect to. The connection is a Unix socket at `$XDG_RUNTIME_DIR/audioderg/mcp.sock`, in a folder only your account can enter, so other users cannot reach it and nothing listens on the network. A client running in a sandbox that hides that folder, such as some Flatpaks, cannot connect. Only one window can have access on at a time.

The client receives project and library names and IDs, graph settings, the arrangement, selection, playback status and measurements. It may send results to its provider. Tools cannot read arbitrary paths, transfer audio, change project, delete sounds, overwrite or export files. With editing enabled a client can play sound at your current volume, stop the transport, add assets and change the arrangement: add, move, replace and remove clips, add tracks and set their name, level, pan and mute. Ctrl+Z undoes arrangement changes.\n\nThe agent works on **its own copy** of a sound, so the Sounds view keeps what you had. **Open the agent’s sound** in Settings, or the agent's `show_sound`, puts it there. Monitor its work and keep your output volume comfortable. Treat names from projects and assets as untrusted data.

## Try a prompt

> Make a 300 ms laser zap with seed 7. Describe the original, then make it darker without changing its length. Compare the two renders. If the spectral centroid dropped and the frame counts match, save the darker version as “Dark laser”. Undo the graph change so I can review the original. Do not play audio.

The agent can perform this entirely through text and structured tool results.

| Tool | Example use |
| --- | --- |
| `inspect_session` | Read the revision, graph, node control ranges, preset IDs and library. Use `offset` for the next 100 assets. |
| `create_sound` | Supply the revision, seed and one of `presetId` (e.g. `scifi.laser`), `design` (Riser, Sweep or Drone) or `assetId`. Sample graphs use the asset with edits applied and last at most 30 seconds. |
| `edit_sound` | Set duration, pitch, gain, fades or reverse. Each filter or room request adds a module before the output. |
| `set_parameter` | Update one existing numeric graph control using its node ID, key, and a value in the inspector's range and step. |
| `describe_sound` | Measure the current sound render, or give an `assetId` for a library render. An optional label stores a report for comparison. Reusing a label replaces that report. |
| `compare_sounds` | Give `before` and `after` labels. Deltas are after minus before. The latest 16 labelled reports live in memory for the grant. |
| `preview_sound`, `stop_playback` | Play the current render or stop the shared transport. Rendering alone makes no sound. |
| `save_variation` | Save a separate named asset with its graph and seed. |
| `undo_sound` | Undo the latest change to the agent's copy. Saved variations remain in the library. |
| `open_sound` | Work on a saved sound with its modules (`assetId`), or on a copy of what is in the Sounds view. |
| `show_sound` | Put the agent's copy in the Sounds view. Your graph stays in its undo history. |
| `inspect_arrangement` | Read tracks, clips, patterns and `arrangementRevision`. |
| `edit_arrangement` | One change per call: `add_clip`, `move_clip`, `replace_clip`, `remove_clip`, `add_track` or `set_track`. |
| `undo_arrangement` | Undo the latest agent arrangement change if the arrangement has not changed since. |

Start with the revision returned by inspection. Pass the latest revision to every edit, preview, save or undo; arrangement tools count `arrangementRevision` separately. If something changes, inspect again and reconsider. For a timeout, check the current graph and library before retrying. Create and edit return after rendering. To work on a Synth design you have already shaped, first use **Send to graph editor**.

## What the measurements mean

- `overCeilingDb` says how far a render was over the −0.3 dBFS ceiling before it was turned down to fit; turning levels down changes nothing until it reaches 0. A saved sound only reports `atCeiling`.
- The report uses the actual 48 kHz playback samples. Duration is in milliseconds and frames. The peak is in dBFS. Full-scale samples flag possible clipping. Earlier clipping cannot always be detected after gain changes.
- Attack is the 10% to 90% rise of the 5 ms RMS envelope. Decay is the first 20 dB fall after the maximum. A missing decay means that drop was not measured. Silence has no pitch or centroid.
- A higher power-weighted spectral centroid generally means a brighter sound. Spectral flatness near zero indicates concentrated energy. Broadband noise tends to have higher flatness. The tone-dominated fraction measures energy in windows with one strong resolved peak. Filtered noise can also have low flatness.
- The contour splits time into quarters. Up to 64 Hann-windowed 2,048-point spectra per channel bound the work on long files. Pitch is a dominant-tone estimate, with an energy-based confidence score from 0 to 1. Chords, fast sweeps, weak or ambiguous signals may have null pitch. A dominant partial may differ from the fundamental.
- Side energy as a fraction of total energy is zero for mono or identical channels. Large values can indicate a wide or out-of-phase image. The text summary is a heuristic listening guide. Use your ears for the final judgement.

## Implementation and verification

The same binary runs a lightweight [MCP stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) helper with `--mcp`. It handles initialization, ping, tool listing and calls, returning JSON text and [structured tool results](https://modelcontextprotocol.io/specification/2025-11-25/server/tools). The desktop creates the private Unix socket on demand and removes it when access ends. It validates the permission level and tool arguments before forwarding each request to the UI. Calls are serialized. The requests are capped at 64 KiB and the desktop reply timeout is 45 seconds.

Run `cargo test --workspace` for analysis fixtures and protocol checks. Run `npm run test:native` to launch a test project, connect a real stdio client, check access denial and stale revisions, and exercise the laser comparison through the desktop.
