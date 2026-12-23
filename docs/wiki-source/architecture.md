# Sonuvi Server ecosystem architecture

> **Qobuz/PiBuZ retired (2026-12-23).** Server no longer provides Qobuz/PiBuZ setup, discovery/status, playback observation/control, queue, artwork, or account features. Legacy settings and stored records are retained but inert. Any Qobuz/PiBuZ route, identifier, topology, or test mentioned below is historical evidence, not a supported offer. Generic UPnP/OpenHome remains supported independently.


**Status: implemented unless explicitly marked otherwise. Reviewed 2026-12-01.**
This describes repository source, not universal deployment or physical-device acceptance.
See [capabilities and evidence](platform-capabilities.md) for component ownership and revision boundaries.

## Role within Sonuvi

Sonuvi Server is the ecosystem's current shared local-music catalog provider,
metadata/artwork service, authorized music-delivery service, playback integration
and normalization layer, and web controller/display host. It began around moOde
and MPD; those remain its most developed Home playback path, not its only possible
source of playback truth. Native Apple apps and external receivers own other players.

The Server indexes library observations, supplies album/artist/track/search views,
manages metadata and artwork derivatives, supports ratings/history/scrobbling,
and builds Queue Wizard and Vibe Radio sessions. It coordinates supported queues,
physical selection requests, amplifier transitions, and explicit playback handoffs.
It also provides authentication, pairing, controller/device sessions, diagnostics,
and administrative setup contracts. It does not implement every decoder or source
provider represented in a Sonuvi client.

## Source, engine, renderer, controller and authority

- **Music source:** catalog and/or media provider: a mounted library, MediaServer,
  Apple Music, radio, or attached client storage. Retired Qobuz records are not a music source. Browsing a source does not
  establish that a chosen output can play it.
- **Playback engine:** executes playback, e.g. MPD, AVFoundation, MusicKit,
  or the PiBuZ receiver. A metadata service is not an engine.
- **Renderer:** destination executing network playback or presenting a local engine's
  output. An OpenHome proxy can own a queue while a downstream DLNA device renders audio.
- **Controller:** chooses music and sends supported commands; web, iOS, tvOS and
  physical controls may act as controllers. A controller may also host a local engine.
- **Playback authority:** the owner of a particular playback session and its queue,
  current occurrence, timing and transport truth. It is not necessarily the catalog
  provider, the machine serving audio, or the controller currently in use.

Library/source choice, control path and output are independent concepts. “From
anywhere, through anywhere, to anywhere” is the design direction, not a promise
that all combinations are implemented.

## Component and data paths

```mermaid
flowchart TD
  Library[Mounted local or network library] --> Server[Sonuvi Server catalog and media APIs]
  Server --> Web[Web controllers and displays]
  Server --> Native[Native iOS and tvOS catalog clients]
  Server -->|ticketed original or requested MP3| AV[Native AVFoundation playback]
  Server -->|DLNA HTTP original bytes| Renderer[Network renderer]
  Native -->|direct OpenHome control| OH[OpenHome renderer or proxy]
  OH --> Renderer
  Web -->|Home commands via Server| MPD[moOde and MPD]
  Server -. retired compatibility only .-> Pibuz[historical PiBuZ/Qobuz]
  Apple[Apple Music service] --> MK[Native MusicKit engine]
  Mac[Mac Music and external AudioLaz path] -->|private fresh observation| Server
  Hardware[Physical selection and activity controllers] --> Server
```

Edges describe supported roles, not a global router. Apple Music subscription
audio does not pass through Server's local-file media endpoint.

## Catalog, identifiers and storage

[`browse-index.mjs`](../../src/lib/browse-index.mjs) and
[`fresh-install-browse-index.mjs`](../../src/lib/fresh-install-browse-index.mjs)
provide derived browsing/search state. The current Server catalog is not a
completed universal recording-identity service. MPD file keys remain internal
provider locations; bearer APIs expose opaque `MobileTrack` IDs. These `trk_`
identifiers are keyed HMAC-derived IDs, not raw paths, MusicBrainz IDs or guaranteed
cross-installation IDs: see [`mobile-auth.mjs`](../../src/lib/mobile-auth.mjs)
and [`mobile-track-identity.mjs`](../../src/lib/mobile-track-identity.mjs).
MPD song IDs identify queue occurrences; OpenHome Playlist IDs and native queue
occurrence UUIDs are separate identity domains. Duplicate tracks can have distinct
queue occurrences.

Native album browsing can attach one untagged track to a release when the
other tracks in the same folder share its album artist, title, and release ID
and each position is unique. The original track ID and prior album link
remain valid. When a collection contains a strict subset of a sibling
album, with matching titles and positions and no conflicting release ID,
native album lists and shelves show the full album. Saved playlists still
refer to their original files.

Metadata enrichment and cached/resized artwork are Server functions; native
MusicKit metadata and Apple artwork resolution also exist independently in clients.
Local availability manifests map canonical Server IDs to relative client files;
cache presence does not create a new Server track identity. The device-owned
canonical catalog/provider-merging model is **planned**, not the current Server.

## Runtime and responsibility boundaries

[`moode-nowplaying-api.mjs`](../../moode-nowplaying-api.mjs) composes routes,
services and normalization. [`src/routes/`](../../src/routes/) owns API behavior;
[`src/lib/`](../../src/lib/) owns contracts/state helpers; web HTML/JS owns browser
presentation. `/now-playing` and bearer mobile projections interpret multiple
sources; they are not raw MPD passthrough. Native remote state has its own authority
and is not automatically inserted into Home state.

Server may run separately from the playback hardware. Having an index alone is
not sufficient for streaming: the Server must resolve and read the media bytes.
See [deployment and storage](deployment-storage.md).

## Detailed architecture

- [Playback authority and orchestration](playback-authority-by-mode.md)
- [Integration ownership](integrations.md)
- [OpenHome, UPnP and DLNA](openhome-dlna.md)
- [Mac Music and AudioLaz](mac-music-audiolaz.md)
- [Sonuvi tvOS](sonuvi-tvos.md)
- [Audio quality and conversion policy](audio-quality-transcoding.md)
- [Queue model](queue-and-playback-model.md), [Queue Wizard](queue-wizard-internals.md)
- [API overview](api-service-overview.md), [route ownership](route-ownership-map.md)
