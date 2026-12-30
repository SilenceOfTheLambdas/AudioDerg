# Milestone 0 findings

Run on 2026-12-30: Fedora 45, KDE, Ryzen 5 5600X, Rust 1.101.0, Godot 4.8 stable. Code is in [`spikes/`](../../spikes/README.md).

| Spike               | Status                                                                       |
| ------------------- | ---------------------------------------------------------------------------- |
| S1 playback | **Passed**, including device switching |
| S2 webview timeline | **Passed**                                                                   |
| S3 IPC throughput   | **Passed**                                                                   |
| S4 determinism      | **Passed** on this machine                                                   |
| S5 codecs and Godot | **Passed after two fixes**                                                   |
| S6 keyring          | **Passed** for the unlocked-wallet case                                      |

## S1 — Playback

cpal 0.18.2, eight looping stereo sources mixed in the callback, a command ring (rtrb), 48 kHz. The machine was busy and swap was nearly full throughout. The stream passed through Easy Effects, which was already running.

| Backend, block  | Underruns | Reported output latency | Command to output, avg / max |
| --------------- | --------- | ----------------------- | ---------------------------- |
| PipeWire, 256   | 0 (10 s)  | 5.3 ms                  | 7.2 / 9.5 ms                 |
| PipeWire, 512   | 0 (12 s)  | 10.7 ms                 | 15.1 / 19.2 ms               |
| PipeWire, 1024  | 0 (10 s)  | 21.3 ms                 | 32.9 / 42.4 ms               |
| PulseAudio, 512 | 0 (10 s)  | 21.4 ms                 | 26.6 / 32.1 ms               |
| ALSA, 512       | 0 (10 s)  | 21.3 ms                 | 27.5 / 31.9 ms               |

**Soak:** 610 s on PipeWire at 512 frames with 12 extra busy threads (load average near 19): no underruns, no late callbacks, longest gap between callbacks 10.85 ms, longest callback 28 µs, no heap use in the callback. The callback thread ran with real-time priority (`SCHED_RR` 10) with the `realtime-dbus` feature on.

Command-to-output figures are computed from stream timestamps. They exclude Easy Effects and the hardware and were **not** confirmed by loopback recording.

Adding and removing a temporary output caused one 53 ms gap between callbacks. A test of the stream's output vanishing was inconclusive: Easy Effects moved the stream back before the output was removed.

**Device changes:** the user reported on 2026-12-30 that audio survives switching output devices. Removing the stream's output (with Easy Effects off) moved playback back to the default device with an 82 ms gap. Suspend and resume has not been reported separately.

## S2 — Webview timeline

Canvas 2D, 16 tracks, 200 clips, a peak pyramid, scrolling and continuous zoom, at 1920×1080 and 1280×720 with scale factor 1.

- 60 fps in every scenario, the webview's cap on a 144 Hz display. Draw calls took 2–3 ms median, 7 ms worst.
- No WebKit environment workaround was needed on this AMD/Wayland system.
- The canvas content was exported and inspected. On-screen appearance was not captured.
- Memory (PSS) for app, network and web processes: about 370 MB at 1920×1080, 343 MB at 1280×720, with no project loaded. NR-2's 500 MB leaves little headroom.
- Gotcha: the webview layer defines a non-configurable global `ipc`; a page-level function of that name stops the whole script, and WebKit reports only "Script error".

Not shown: display scaling other than 1, or pointer interaction.

## S3 — Frontend–backend communication

| Transfer                                | Median / max      |
| --------------------------------------- | ----------------- |
| Raw response, 64 KiB                    | 1 / 2 ms          |
| Raw response, 1 MiB                     | 5 / 7 ms          |
| Raw response, 16 MiB                    | 74 / 85 ms        |
| JSON response, 1 MiB                    | 30 / 42 ms        |
| Channel stream, 16 MiB in 64 KiB chunks | under 80 ms total |

A 30 Hz channel stayed in order while the timeline animated, with gaps of 33 ms median and 38 ms worst. Peak data must use raw responses; JSON is about six times slower.

## S4 — Determinism

A six-layer test synth (not the real engine) produced identical SHA-256 hashes for 8 variations across: repeated runs, sequential and threaded rendering, debug and release builds, and `-C target-cpu=native`.

Timing for 8 × 2 s × 6 layers: 467 ms sequential, 96 ms on 8 threads (release, machine busy with other work). The NR-5 target is under 1 s.

Not shown: identical output on another CPU, OS or compiler version.

## S5 — Codecs and Godot

WAV (16, 24, 32-bit float; mono and stereo; 22.05, 48, 96 kHz), FLAC (16, 24-bit) and OGG Vorbis (mono, stereo) all decode with symphonia at the expected rate, channel count and length. PCM and FLAC match within quantisation; the largest Vorbis sample error was 0.028 at default quality.

Godot imported every WAV and OGG file and produced samples from each. A `smpl` chunk was detected as a forward loop with the written start and end frames. FLAC files are not imported.

Two defects found and fixed in the spike:

1. **hound's WAV headers break Godot above 16-bit.** hound writes the extensible format (tag `0xFFFE`) for 24-bit and float; Godot 4.8 rejects it as "not PCM". The spike now writes plain headers (tag 1 or 3) with its own small writer. → hound is dropped for writing.
2. **flacenc writes a non-conforming FLAC header.** The minimum block size includes the short last block, and symphonia then fails with "unexpected end of file". FFmpeg tolerates it. Setting the minimum equal to the maximum fixes it. → keep the correction, with a test, and report it upstream.

Not shown: audible playback, Godot's default compression quality, or files longer than one second.

## S6 — Keyring

`keyring` 4.2.0 (`v1` API, zbus) stored a dummy secret, read it back in a new process, deleted it and confirmed it was gone. The provider was KDE's `ksecretd`.

Not shown: behaviour with a locked wallet or no secret service.
