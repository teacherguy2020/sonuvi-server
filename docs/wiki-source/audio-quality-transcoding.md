# Audio quality, provenance and transcoding policy

**Status: diagnostics and delivery policies implemented as described below;
end-to-end bit-perfect output is not inferred from format labels.**

## Evidence layers

1. **Source:** codec/container, encoded bitrate, source sample rate/channels and
   meaningful bit depth from a file probe or provider report. Lossy files do not
   acquire a meaningful original PCM bit depth merely because a decoder emits PCM.
2. **Decoded/configured path:** decoder format and configured output/processing,
   which may differ from the file and from actual hardware.
3. **Observed hardware:** fresh ALSA hw_params rate, channels and sample container.
   S32_LE describes packing; it does not prove 32 significant music bits.
4. **Integrity:** a controlled sample-level comparison, independent of the labels
   above. Missing/stale/unknown evidence stays unknown.

[`source-audio.mjs`](../../src/lib/source-audio.mjs) probes source files;
[`audio-info.mjs`](../../src/lib/audio-info.mjs) separates reported source,
renderer, configured output, hardware and provenance/freshness. Read-only ALSA
observations cannot establish conversion: the diagnostic explicitly retains
“conversion unknown.” Volume/DSP/resampling and external routing must be examined
separately. Source encoded bitrate is not calculated PCM throughput.

## Lossless and Hi-Res Lossless

A verified local lossless codec and source format can qualify a **source/library**
badge through [`browse-index-quality.mjs`](../../src/lib/browse-index-quality.mjs).
The current local badge threshold is a lossless codec with at least 24-bit and
at least 88.2 kHz for `hi-res`; other lossless source records use `lossless`.
This is a local classification, not Apple Music's engine classification.
It is not an end-to-end delivery badge. Native Apple Music active `.lossless` or
`.highResolutionLossless` is Apple's engine report; available `audioVariants`
are only possible catalog versions. Do not promote either into independently
measured hardware output or exact source bit depth/rate when Apple does not expose it.
An ALSA rate matching a source rate is necessary for some no-resampling paths,
not sufficient proof of digital sample identity.

## Intended original-first policy versus current implementation

The intended policy is to avoid unnecessary conversion of local lossless audio:
use original bytes when the destination supports them, and convert only on
explicit request or under a documented compatibility policy.

| Delivery path | Current implementation |
| --- | --- |
| Server DLNA `/dlna/media/:trackId` | Original local file bytes, range support; no transcoder fallback |
| Mobile media authorization `format: original` | Original local file via ticketed Server endpoint |
| Native tvOS local catalog | Explicitly requests original; authenticated resource-loader range delivery |
| Mobile authorization with omitted `format` | **Defaults to MP3**, not original; policy discrepancy |
| Mobile `format: mp3` for non-MP3 file | If enabled, converts once to a cached MP3 and serves cache; otherwise 415 |
| Apple Music native MusicKit | Apple-controlled media/decoder; not this Server transcoder |
| Mac/AudioLaz | External capture/PCM transport; not the mobile MP3 cache |

The MP3 default is visible in
[`mobile.routes.mjs`](../../src/routes/mobile.routes.mjs) and
[`mobile-auth.mjs`](../../src/lib/mobile-auth.mjs). Transcoding is enabled unless
its dependency/configuration disables it. This documentation-only change does not
alter that API behavior. Clients requiring originals must request them explicitly;
no universal client original-first guarantee is made.

The mobile track cache avoids repeating CPU-intensive conversions and supplies
range-capable compatibility media. It is a derived delivery artifact, not a new
catalog identity or a lossless copy. It is distinct from artwork caches, native
downloads and YouTube/radio processing. A cached transcode's presence does not
prove current output quality or universal source-revision invalidation.

## Verification and limits

Use a known reference, document the entire signal path, capture at a stated digital
point, align and compare samples, and report all mismatches and processing.
See [Mac/AudioLaz testing boundaries](mac-music-audiolaz.md#sample-rate-and-precise-verification-boundaries).
Protected services may not expose comparable PCM; renderer codecs, Apple hardware,
AirPlay/HDMI routing, volume and device processing may limit verification. No
transparent fallback to another engine/codec should be described unless that exact
path is implemented.

Tests: [`audio-info.test.mjs`](../../test/audio-info.test.mjs),
[`source-audio.test.mjs`](../../test/source-audio.test.mjs),
[`source-audio-ui.test.mjs`](../../test/source-audio-ui.test.mjs),
[`mobile-api.test.mjs`](../../test/mobile-api.test.mjs),
[`dlna-media-server.test.mjs`](../../test/dlna-media-server.test.mjs).
The [diagnostics reference](diagnostics-interface.md) gives the detailed evidence contract.
