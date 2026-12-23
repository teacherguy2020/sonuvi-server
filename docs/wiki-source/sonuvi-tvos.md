# Sonuvi tvOS and Sonuvi Server

> **Qobuz/PiBuZ retired (2026-12-23).** Server no longer provides Qobuz/PiBuZ setup, discovery/status, playback observation/control, queue, artwork, or account features. Legacy settings and stored records are retained but inert. Any Qobuz/PiBuZ route, identifier, topology, or test mentioned below is historical evidence, not a supported offer. Generic UPnP/OpenHome remains supported independently.


**Status: native implementation inspected at Apple source revision
`520d9a365e7486e19a76f57b0edba6d4bf3929f2`; not a new physical acceptance claim.**
Native code resides in a separate private Apple repository, not in Sonuvi Server.

## Why Server matters on Apple TV

Server gives the TV a shared local catalog, search/facets, playlists, Queue Wizard,
metadata/artwork, history and controlled access to music files without mounting a
music disk on Apple TV. It also provides Home moOde controls; retired PiBuZ observations are not available.
Those capabilities require a reachable, authorized Server and relevant backend.
Apple Music authorization, native MusicKit playback and supported direct native
controller connections do not require Server to carry Apple Music audio.

## Discovery, pairing and sessions

Server enrollment and TV remote-controller pairing are different trust domains.
The TV supports Server invitation/phone-assisted pairing using the mobile pairing
contract, enrolled HTTPS trust and stored session credentials. The Server offers
short-lived challenges, approval/completion and reverse presentations; bearer
sessions authorize subsequent catalog requests. Discovery or a reachable address
alone does not authenticate a Server or device.

The native direct LAN controller lane advertises `_sonuvi-ctrl._tcp`; this discovers
**the TV**, not a Server catalog. It uses independent peer authorization/certificate
pinning and foreground connections. It does not reuse Server pairing as TV trust.
See native `docs/direct-lan-renderer-controller.md` and the Renderer v1 protocol
sources. A planned/optional Server relay lane must not be confused with a mandatory
Server path or a proven deployment of it.

## Local catalog audio: verified source path

```mermaid
flowchart LR
  Storage[Library storage readable by Server] --> Server[Server media endpoint]
  Server -->|ticketed original bytes and range reads| Loader[TV authenticated resource loader]
  Loader --> Player[AVQueuePlayer on Apple TV]
  Player --> Output[Apple TV OS audio output]
```

`TVOS/SonuviTVPlaybackModel.swift` requests `format: original` from
`POST /v1/mobile/media-authorizations`, checks a bounded range through the active
trusted API session, and supplies a `SonuviMediaResourceLoader` asset to AVFoundation.
Server resolves the catalog file and serves its bytes through
`GET /v1/mobile/media/:trackId`. **This path traverses Server; it is not direct
Apple TV access to the storage mount, MPD audio, or a DLNA fetch.** Direct radio,
podcasts and video have distinct paths and must not be generalized from this one.

The TV owns its local queue and AVQueuePlayer advancement; Home MPD retains its
own queue. Server catalog identity, media authorization or history reporting do
not make Server the owner of the TV queue.

## Apple Music and MusicKit

Current `TVOS/SonuviTVAppleMusic.swift` uses `ApplicationMusicPlayer.shared`,
with native authorization/subscription checks, catalog/library resolution and
an app-managed queue. Apple supplies subscription media directly to its native
engine. This is now implemented, not merely Apple artwork/catalog linking.
`SystemMusicPlayer` controls the Music app's queue and remains an alternative in
the isolated fidelity probe (`TVMusicKitFidelityProbe.swift`), not the normal
Sonuvi TV engine. Old reports saying normal tvOS has no Apple Music backend are
historical relative to this inspected revision.

Active MusicKit quality classification and available catalog variants are separate.
Neither yields an independently measured bit depth/sample rate at the DAC. OS
route/session sample rate does not establish the physical connector or bit-perfect
HDMI output. Apple authorization, subscription, OS/device capabilities and source
availability constrain playback independently of Server.

## Remote control, synchronization and limitations

The native Renderer v1/direct LAN path projects the TV's authoritative state and
queue to iOS. Commands and responses are scoped by identity, epochs and revisions;
reconnect queries state rather than replaying uncertain commands. Upcoming queue
edits obey advertised capabilities and protect current/prior occurrences. Switching
output does not itself transfer queues or stop another engine.

Local AVFoundation, MusicKit, Home MPD, and OpenHome are
separate contexts. TV state is not automatically the Server's global `/now-playing`
authority. Foreground observation is not a promise of background TV execution.
Unified routing of arbitrary physical selections to TV/Apple Music is **planned**.
Exact source-to-output fidelity and broad device interoperability require separate
physical tests; builds and protocol mocks do not establish them.

Native evidence: `TVOS/SonuviTVPlaybackModel.swift`, `SonuviTVAppleMusic.swift`,
`SonuviTVAppleMusicLibrary.swift`, `Sources/NowPlayingCarPlayCore/SonuviTVRendererPolicy.swift`,
`SonuviRendererProtocol.swift`, `SonuviDirectRendererController.swift` and corresponding
renderer protocol/controller tests. Server evidence:
[`mobile.routes.mjs`](../../src/routes/mobile.routes.mjs),
[`mobile-pairing.mjs`](../../src/lib/mobile-pairing.mjs),
[`mobile-api.test.mjs`](../../test/mobile-api.test.mjs),
[`mobile-pairing.test.mjs`](../../test/mobile-pairing.test.mjs).
See [capabilities](platform-capabilities.md) and [audio policy](audio-quality-transcoding.md).
