# ADR-0008: Native codec libraries, no FFmpeg

Status: Accepted, revised by spike S5 (2026-12-30).

**Decision.** symphonia (decode), our own plain-header WAV writer, flacenc with a STREAMINFO correction (FLAC), vorbis_rs (OGG Vorbis), rubato (resample). See [findings](../project/spike-findings.md#s5--codecs-and-godot).

**Alternatives.** FFmpeg as a library or a subprocess.

**Consequences.** Smaller, simpler packaging and licensing; fewer input formats. Symphonia is MPL-2.0. We maintain the WAV writer and the FLAC correction, both covered by tests. `flacenc` is replaceable with libFLAC.
