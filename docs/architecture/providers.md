# AI provider interface

Status: proposed contract. Stable Audio 3 is approved for trial (2026-12-30); no integration exists yet.

## Contract

```rust
#[async_trait]
trait AudioProvider: Send + Sync {
    fn descriptor(&self) -> ProviderDescriptor;            // static identity
    async fn probe(&self) -> Result<Availability, ProviderError>;  // no paid calls
    async fn capabilities(&self) -> Result<Vec<ModelCapabilities>, ProviderError>;
    async fn generate(
        &self,
        request: GenerationRequest,
        progress: ProgressSink,
        cancel: CancelToken,
    ) -> Result<Vec<GeneratedAudio>, ProviderError>;
}

struct ModelCapabilities {
    model_id: String,
    kinds: Vec<Kind>,                 // Sfx, Music
    params: Vec<ParamSpec>,           // name, type, range, default
    duration_secs: (f32, f32),
    output_formats: Vec<FormatSpec>,
    seed: SeedSupport,                // None | BestEffort | Exact
    loopable: bool,
    progress: ProgressSupport,        // None | Stages | Percent
    cancel: CancelSupport,            // AbandonOnly | StopsCompute
    location: Location,               // Local | Remote { host }
    cost_hint: Option<String>,
    deprecation: Option<Date>,
    terms_url: String,
}
```

The UI builds controls from `params`; nothing undeclared is shown.

`ProviderError`: `NotConfigured`, `Auth`, `Quota`, `RateLimited{retry_after}`, `InvalidRequest`, `Network`, `Timeout`, `Provider{code,message}`, `InvalidOutput`, `Cancelled`.

## Jobs

`queued → running → validating → succeeded | failed | cancelled`

- Persisted only as results; queued or running jobs do not survive a restart, and the UI warns before quitting.
- With `AbandonOnly`, cancel discards the result and says the request may still run and be billed.
- No automatic retry of requests that may cost money.

## Validation

Enforce a response size limit and timeout; identify format from content; fully decode; check duration, channels, rate and finite samples; store only then, under an app-chosen filename.

## Credentials and privacy

Keys are entered in Settings, stored in the OS secret service, read only by Rust, and never written to projects or logs. If no secret service is available, offer session-only use, never a plaintext file. Before the first request to a remote host, show what will be sent and where.

## Choosing the first provider

Facts from official pages on 2026-12-30 unless marked.

|                   | Stable Audio 3 Small SFX / Music (local)                                                                                | ElevenLabs Sound Effects (cloud)                                             | ACE-Step 1.5 (local)                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------- |
| Covers            | SFX and music (separate models), ≤120 s                                                                                 | SFX (v3 also handles some music), 0.5–30 s                                   | music and songs                                    |
| Cost              | free to run                                                                                                             | $0.12 per minute                                                             | free to run                                        |
| Hardware          | CPU route documented via LiteRT                                                                                         | none                                                                         | under 4 GB VRAM claimed; needs a working GPU stack |
| AMD               | no ROCm statement                                                                                                       | n/a                                                                          | ROCm instructions exist; RX 6600 unverified        |
| Seed              | unverified                                                                                                              | none documented                                                              | unverified                                         |
| Progress / cancel | depends on our wrapper                                                                                                  | neither                                                                      | polled status                                      |
| Licence           | code MIT; weights Stability Community Licence (free under $1M revenue), gated download; includes Gemma-terms components | paid plan needed for commercial use                                          | code MIT; weights licence unverified               |
| Output terms      | see Stability licence (full text not yet reviewed)                                                                      | **no standalone distribution of output and none as part of a sound library** | unverified                                         |
| Engineering       | Python runtime, large download                                                                                          | one HTTPS call                                                               | Python service with REST API                       |

**Decision:** trial Stable Audio 3 Small on CPU first. It fits local-first, costs nothing per use and can serve both studios. Pass criteria: runs on this machine within available RAM and disk; a 5 s effect in under 60 s; usable quality in a blind listen; licence text acceptable to you. The weights are gated: you accept their terms on Hugging Face with your own account. If it fails, use ElevenLabs.

**Integration shape for local models:** the user installs a small companion service following our guide; AudioDerg talks to it over `127.0.0.1` with a random token. The app never bundles weights, silently downloads them, or launches commands from provider metadata. A helper to start the service can come later.

**If ElevenLabs:** default to `eleven_text_to_sound_v3` (v2, the current API default, is removed on 2027-03-01); request WAV or PCM where the plan allows; show its output restriction in Settings and record it in each asset's `terms_note`. Users who publish game repositories containing raw audio files should read that clause carefully.

Automated tests use a mock provider. It is never offered in release builds and is not evidence that an integration works.
