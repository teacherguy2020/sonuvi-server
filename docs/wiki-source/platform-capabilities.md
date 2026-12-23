# Sonuvi platform capability matrix and implementation status

> **Qobuz/PiBuZ retired (2026-12-23).** Server no longer provides Qobuz/PiBuZ setup, discovery/status, playback observation/control, queue, artwork, or account features. Legacy settings and stored records are retained but inert. Any Qobuz/PiBuZ route, identifier, topology, or test mentioned below is historical evidence, not a supported offer. Generic UPnP/OpenHome remains supported independently.


**Reviewed 2026-12-01.** “Implemented” means source exists at the inspected
revision, not every installation has enabled it or passed physical acceptance.
“Partial” means a bounded integration, not the complete product direction.
“Planned” is not a working route. “Production-verified” requires an exact release
and dated acceptance record; no new runtime acceptance was performed for this audit.
Experimental probes are not ordinary product backends.

## Capability ownership

Native columns summarize separately maintained Apple implementation, not code
shipped by Server. “Independent” means that particular native path does not
require Server; it does not promise every library works without it.

| Capability | Server | iOS | tvOS | External component |
| --- | --- | --- | --- | --- |
| Local catalog browsing | Shared index, search, facets, playlists | Server catalog; selected device/provider-local browsing independent | Server catalog; separate MusicKit library/catalog | Storage and optional MediaServers |
| Local audio playback | Serves bytes; does not itself decode all clients' audio | Native AVFoundation, including supported local files independent | Native AVQueuePlayer; Server catalog bytes via Server | MPD or renderer decodes its own path |
| MPD control | Home transport/queue authority adapter | Bearer Home controller | Separate Home controller | MPD executes playback |
| Apple Music | Metadata/token helpers; partial Mac observation, no generic subscription player | Native MusicKit independent | ApplicationMusicPlayer independent | Apple service/OS; Mac Music for external Mac path |
| Qobuz (retired) | Legacy settings/data preserved but inert; no provider API | No supported Server integration | No supported native backend | Historical provider only |
| Qobuz/PiBuZ (retired) | Explicit deprecated compatibility responses only | No Server-backed controller | No Server-backed observation | Historical receiver only |
| DLNA MediaServer | Browse, SSDP identity, original HTTP media and artwork | Consumes/associates MediaServer resources | Catalog playback uses mobile media, not a DLNA requirement | Other MediaServers can supply independent resources |
| UPnP renderer control | Logical session/queue and guarded AVTransport | Server-backed and direct native paths | Not claimed as a native TV capability here | Renderer executes transport |
| OpenHome renderer control | Not implemented as OpenHome renderer/controller in this Server path | Direct discovery, Playlist queue and transport; independent with valid external resources | Not claimed as a native TV capability here | Native OpenHome device or BubbleUPnP proxy owns queue |
| Queue management | MPD, logical UPnP, Wizard/Vibe | Device/MusicKit queues; controls remote-owned queues | TV-local/MusicKit queues; separate Home controls | MPD and OpenHome own their respective queues |
| Remote playback control | Supported Home and UPnP routes; not universal | Home plus direct OpenHome and native renderer controller lanes | Receives supported native renderer controls; Home control separate | Device/protocol permissions apply |
| AudioLaz | Fresh Mac state projection and MPD hold only | Not an iOS Server audio decoder | Not required for native TV MusicKit | Mac capture/sender, Pi receiver, ALSA |
| Jukebox integration | Validated physical requests, priority, Mills hold/display and amplifier transitions | Display/control consumer, not mechanism owner | Display consumer, not physical selection router | Seeburg/Pico, Multiphone/Mabel, Mills mechanism, sensors |
| Audio diagnostics | Source probes, provenance, renderer/ALSA evidence | Native route/MusicKit evidence and Server diagnostics | Local route/MusicKit evidence; no DAC-bit-perfect inference | Actual output observations and capture tooling |
| Guided Setup | Fixed bootstrap/admin/pairing/music contracts and signed artifacts | Native installer/controller workflow | Server enrollment, not the iOS SSH installer | Supported Linux ARM64 target, SSH and OS |

## Evidence snapshot and confidence

Server source baseline: `237cee96c20b165f150496e0e309a1c37bc9688a` (main before
this documentation change). Native source inspected read-only:
`520d9a365e7486e19a76f57b0edba6d4bf3929f2`. Native main includes later integrated
features that older October/November status reports do not describe. The Apple
repository is private; native paths below are audit references, not public links.

| Claim family | Source and regression references |
| --- | --- |
| Catalog, identifiers, authorized streaming | [`mobile.routes.mjs`](../../src/routes/mobile.routes.mjs), [`mobile-track-identity.mjs`](../../src/lib/mobile-track-identity.mjs), [`mobile-api.test.mjs`](../../test/mobile-api.test.mjs) |
| Pairing and sessions | [`mobile-pairing.mjs`](../../src/lib/mobile-pairing.mjs), [`mobile-auth.mjs`](../../src/lib/mobile-auth.mjs), [`mobile-pairing.test.mjs`](../../test/mobile-pairing.test.mjs) |
| UPnP and DLNA | [`upnp-control-point.mjs`](../../src/lib/upnp-control-point.mjs), [`dlna-media-server.mjs`](../../src/lib/dlna-media-server.mjs), [`mobile-upnp.routes.test.mjs`](../../test/mobile-upnp.routes.test.mjs) |
| Queue Wizard/Vibe | [`config.queue-wizard-apply.routes.mjs`](../../src/routes/config.queue-wizard-apply.routes.mjs), [`queue-wizard-vibe-rehearsal.test.mjs`](../../test/queue-wizard-vibe-rehearsal.test.mjs) |
| Retired Qobuz/PiBuZ | Historical compatibility evidence only; no active implementation contract |
| Physical priority and holds | [`seeburg.routes.mjs`](../../src/routes/seeburg.routes.mjs), [`mills.routes.mjs`](../../src/routes/mills.routes.mjs), [`mills-priority-handoff.test.mjs`](../../test/mills-priority-handoff.test.mjs) |
| Mac overlay | [`mac-music-now-playing.mjs`](../../src/lib/mac-music-now-playing.mjs), [`mac-music-now-playing.test.mjs`](../../test/mac-music-now-playing.test.mjs) |
| Native OpenHome | `OpenHome.swift`, `OpenHomeMutationCoordinator.swift`, `OpenHomeTests.swift` in the Apple core/test directories |
| Native TV audio and Apple Music | `TVOS/SonuviTVPlaybackModel.swift`, `TVOS/SonuviTVAppleMusic.swift`, `TVOS/TVMusicKitFidelityProbe.swift` |
| Native direct controller | `SonuviDirectRendererController.swift`, `SonuviRendererProtocol.swift`, `SonuviRendererControllerTests.swift` |

## Explicit partial, experimental and planned boundaries

- **Partial:** Mac Music Server integration observes state/artwork and holds MPD;
  it exposes no transport controls. Versioned external capture/receiver and
  reproducible bit-perfect evidence are not published with that adapter.
- **Device-dependent:** OpenHome/proxy optional actions, renderer codec support,
  pause behavior, persistence beyond disconnect and physical output fidelity.
- **Experimental:** native SystemMusicPlayer fidelity probe; it is not the normal
  TV backend or evidence that SystemMusicPlayer has superior output fidelity.
- **Preview:** public iOS-guided ARM64 first install. Download verification is not
  exact-package clean-install/reboot/companion acceptance.
- **Planned:** unified device-aware orchestration, physical-selection routing to
  equivalent Apple Music playlists, universal catalog/provider identity merging,
  general independent Qobuz catalog access, production NAS deployment acceptance.
- **Not established:** arbitrary source-to-renderer combinations, automatic queue
  transfer between all engines, global hardware arbitration, and universal
  lossless/bit-perfect output.

See [architecture](architecture.md), [integrations](integrations.md),
[deployment](deployment-storage.md) and [audio policy](audio-quality-transcoding.md).
