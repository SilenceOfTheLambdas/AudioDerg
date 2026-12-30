# Audio playback architecture

Status: audition built in Milestone 2; arrangement playback is still proposed.

## One render path

Preview, arrangement playback and export call the same mixer in `ad-dsp`. Playback pulls it block by block; export runs it as fast as possible. A test renders both ways and requires identical samples at the project rate.

## Threads

```text
UI ──command──▶ control thread ──SPSC ring──▶ audio callback ──▶ device
UI ◀─channel─── control thread ◀──atomics/ring── position, meters, retired buffers
```

- The control thread prepares an immutable **playback snapshot** (clip buffers, gains, loop region) and hands it to the callback.
- Parameter changes (gain, pan, mute, solo) are small messages, smoothed over about 10 ms to avoid clicks.
- Replaced snapshots go back to the control thread to be dropped. The callback never allocates or frees.
- Underruns are counted and surfaced in diagnostics.

## Device handling

- cpal host order: PipeWire, then PulseAudio, then ALSA.
- Default device follows the system; a specific device can be chosen in Settings.
- Request a 512-frame buffer; offer 256–2048. Accept whatever the device grants.
- If the device rate is not 48 kHz, resample in the control thread when preparing buffers, or use a fixed-ratio output resampler; the spike decides.
- On device loss: stop transport, show a recoverable banner, reopen on the new default, keep the position.
- No audio device: everything except audible playback still works.
- Real-time priority through cpal's `realtime-dbus` feature (rtkit), if the spike shows it helps.

## Transport

`play`, `pause`, `stop`, `seek(frame)`, `set_loop(start, end)`, `audition(asset)`.

- Position is counted in frames by the callback and published atomically; the UI receives about 30 updates a second and interpolates.
- Loop wrap is sample-accurate inside a block, with an optional 2 ms crossfade for non-seamless regions.
- Scrubbing plays short windowed grains at the pointer position.
- Audition and arrangement playback are exclusive.

## Memory

Stereo float at 48 kHz is about 23 MB per minute. MVP decodes clips fully into a shared, size-capped cache (default 512 MB, least recently used). If real sessions exceed it, add disk streaming through per-clip ring buffers; the snapshot interface does not change.

## As built in Milestone 2

- The mixer lives in `ad-engine` and plays one prepared mono or stereo buffer, or a range of it, with an optional loop cycle. It joins the shared mixer in `ad-dsp` when arrangements arrive.
- Play, pause, stop, loop and volume, with 5 ms ramps. No seek, scrub or underrun count.
- The device opens on first play and stays open. cpal picks the host. A chosen device that is missing falls back to the default.
- A lost device stops playback and shows a message; the next play reopens it. The position is not kept.
- Buffers are always 48 kHz; the sound server converts if the device differs.
- The mixer is tested without a device, including a guard that aborts on any heap use.

## Milestone 0 spike

A throwaway Tauri app that must show:

1. 10 minutes of 8 mixed stereo sources with zero underruns at 512 frames, including while the UI is busy and under a CPU load.
2. Play/stop audible within 50 ms (measured by loopback recording).
3. Survival of output device switching, unplugging and suspend/resume.
4. Which cpal backend is actually in use.
5. A playhead update in the webview without visible stutter.

If native PipeWire fails, fall back to the ALSA host through PipeWire's bridge and record it in ADR-0002.
