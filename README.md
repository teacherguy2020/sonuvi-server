# Sonuvi

**Your music. Your libraries. Your listening experience.**

*Sonuvi chooses the music. You choose the renderer.*

[![DeepWiki Overview](https://img.shields.io/badge/DeepWiki-Overview-4B32C3)](https://deepwiki.com/teacherguy2020/sonuvi-server)

Sonuvi Server is the shared catalog, metadata/artwork, music-delivery and playback-integration service within the Sonuvi ecosystem. It also hosts web controllers and displays, Queue Wizard/Vibe Radio, audio diagnostics, pairing/device management and physical jukebox integrations.

It began as an enhancement layer for [moOde audio](https://moodeaudio.org/) and MPD. moOde remains a core playback engine, but PiBuZ, native Apple players and network renderers have their own playback and queue authorities. Server does not implement every native or external feature shown by Sonuvi clients.

**Start with the [architecture](./docs/wiki-source/architecture.md) and [platform capability matrix](./docs/wiki-source/platform-capabilities.md).** Implemented, partial, experimental and planned capabilities are explicitly distinguished; source support is not a claim that every deployment has passed physical acceptance.

![Sonuvi iOS app](./docs/images/readme-sonuvi-ios.png)
<sub>Sonuvi for iOS</sub>

![Sonuvi dashboard](./docs/images/readme-index.jpg)
<sub>Sonuvi Now-Playing display</sub>

![Sonuvi controller](./docs/images/controller.jpeg)
<sub>Sonuvi web-app controller.</sub>

## What Sonuvi provides

### Music libraries and listening tools

- moOde/MPD library browsing, queue control, playlists, favorites, ratings, and library diagnostics.
- Queue Wizard and Last.fm-assisted Vibe Radio for building listening sessions.
- Listening history, play counts, and scrobbling for supported playback paths.
- Internet radio, podcasts, YouTube audio, and supported webstream playback.
- Device-local playback/import surfaces in the native iOS app, including music on external storage; the approved device-owned canonical catalog and provider-merge model remain future architecture.
- Apple Music integrations and sharing features in the native app.
- Qobuz Connect observation, playback controls, and saved-queue capture and restoration through the Sonuvi Server and an enhanced PiBuZ receiver.

Sources differ in authentication, catalog access, and playback support; not every source can play through every renderer.

### Controllers, displays, and apps

- Responsive web dashboard and phone, tablet, and computer controllers.
- Now Playing, Player, Peppy, Visualizer, and Kiosk display experiences.
- Installable browser-based controller interfaces.
- Native iPhone and iPad application with supported server-connected and standalone workflows.
- Themes, layouts, artwork and metadata views, customization, and diagnostics.

The native iOS application lives in a separate repository. CarPlay integration is a development goal, subject to Apple's entitlements and distribution requirements; it is not presented here as a generally available feature.

## Choose your music. Choose where it plays.

Sonuvi separates **music selection** from **playback destination** wherever the underlying source and transport allow it.

| Playback path | Role |
| --- | --- |
| **moOde / MPD** | Plays the local and network music library; Sonuvi adds controls, displays, and integrations. |
| **Qobuz Connect / PiBuZ** | Plays Qobuz streams on the receiver while Sonuvi observes and controls the active session. |
| **Listen on Device** | Plays supported audio sources directly on a compatible device. |
| **UPnP / OpenHome** | Server UPnP session/control and DLNA media delivery; iOS direct OpenHome control of renderer/proxy-owned queues. Device interoperability varies. |
| **Mac Music / AudioLaz** | External Mac-to-ALSA audio path; Server observes fresh state/artwork and holds MPD, but exposes no Mac transport controls. |
| **Sonuvi tvOS / Apple Music** | Native Apple TV playback and queue ownership; Server supplies local catalog/media, not Apple subscription audio. |

**Sonuvi chooses the music. You choose the renderer.** This is the product direction, not a claim that every source-to-renderer combination already works.

## Qobuz Connect

Sonuvi Server integrates with a Sonuvi-enhanced [PiBuZ receiver](https://github.com/teacherguy2020/sonuvi-pibuz) to provide:

- Live Qobuz Connect status, track metadata, queue, and playback position.
- Play/pause, next/previous, seek, and queue-occurrence navigation.
- Capture, browse, rename, and delete saved Qobuz Connect queues.
- Restore a saved queue with ordered tracks, duplicate occurrences, and a selected start position.
- Restricted Server-to-PiBuZ bridge operations, operation-status readback, and SSE connection-lifecycle improvements.

The saved-queue workflow has been tested end to end on the development receiver, including native iPad playback. Exact receiver and deployment requirements are documented separately.

**Qobuz Connect is not an independently authenticated Qobuz library.** Browsing personal Qobuz favorites, playlists, and catalog search as a native Sonuvi source remains under investigation and depends on appropriate API access and authorization.

## Architecture

Source/library, playback engine, renderer, controller and playback authority are separate roles. The catalog provider need not own the playing queue; the controller need not relay audio. Server normalizes supported remote state and mediates bounded handoffs, not a completed universal source-to-output router.

- [Ecosystem architecture and identity](./docs/wiki-source/architecture.md)
- [Playback authority and orchestration](./docs/wiki-source/playback-authority-by-mode.md)
- [OpenHome, BubbleUPnP and DLNA](./docs/wiki-source/openhome-dlna.md)
- [Mac Music and AudioLaz signal/control paths](./docs/wiki-source/mac-music-audiolaz.md)
- [Native Apple TV and Server media delivery](./docs/wiki-source/sonuvi-tvos.md)
- [Audio quality, evidence and transcoding](./docs/wiki-source/audio-quality-transcoding.md)
- [Deployment, storage and security](./docs/wiki-source/deployment-storage.md)

## Public guided installer preview

Signed Linux ARM64 installation packages are available in [GitHub Releases](https://github.com/teacherguy2020/sonuvi-server/releases).
The updated Sonuvi iOS guided installer downloads them directly from GitHub;
no maintainer LAN access or GitHub login is required. A compatible iOS development
build and a clean supported Debian 13 ARM64 SSH host are required. The app is
not yet publicly distributed, and this is not a standalone terminal or Docker
installer. See [installation steps, verification and limitations](./docs/runbooks/public-ios-installer.md).

## Quick start: Sonuvi Server with moOde

1. Have a working moOde/MPD player reachable on your LAN.
2. Follow [Sonuvi Server operations](./docs/runbooks/sonuvi-server-operations.md) for the current immutable-release layout, service templates, and boot behavior.
3. Use an approved release artifact, not an in-place copy of a checkout. Code lives under `/opt/sonuvi/releases`; writable state and protected credentials live under `/var/lib/sonuvi`.
4. Verify API, controller, authenticated access, and existing data before accepting an installation.

For complete prerequisites, first-run steps, and troubleshooting, see [Getting Started](./docs/wiki-source/getting-started.md).

> The legacy one-line installer and file-push helper are retired: they targeted
> `/opt/now-playing` and the old services. Main now includes the accepted runtime,
> immutable-release builder/verifiers, and current service templates. It is **not**
> a one-command fresh installer. See the [current source baseline and tooling gaps](./docs/runbooks/sonuvi-source-baseline.md).
> Config Save/Restart is maintenance, not installation or migration.

## moOde display integration

For moOde's local display target, current supported configurations use the LAN proxy URL without an explicit `:8101` port:

```text
http://<sonuvi-host>/display.html?kiosk=1
```

The display guides cover Peppy, Player, and Visualizer setup; display URLs; blanking and wake behavior; and upgrade rollback:

- [Displays](./docs/wiki-source/displays.md)
- [Display enhancement flow](./docs/wiki-source/display-enhancement-peppy-player-flow.md)
- [moOde upgrade runbook](./docs/runbooks/22-moode-upgrade-runbook.md)

## Integrations

Sonuvi bridges software playback with smart-home and physical music systems:

- **Alexa / Homebridge / Matter** — voice control and supported automation integrations.
- **Last.fm** — listening-history scrobbling and music-discovery enrichment.
- **Seeburg wallbox** — Pico-based physical selection interface using Sonuvi's integration API.
- **Shyvers Multiphone / Mabel** — telephone-inspired music selection and operator integration maintained in a separate project.
- **Mills Throne of Music** — physical jukebox observation, display, and control integration.

See [Integrations](./docs/wiki-source/integrations.md) for ownership and control boundaries.

## Where Sonuvi is headed

Active development and investigation include:

- First-class library providers for streaming, local, and cloud music.
- Independent Qobuz favorites, playlists, and catalog browsing, subject to Qobuz API authorization.
- Unified music identities with multiple provider-specific source locations.
- Mixed-source shelves and playlists, with source-aware playback resolution.
- Broader renderer interoperability beyond the implemented Server UPnP and iOS direct OpenHome paths.
- Unified active-device orchestration and physical-selection routing to corresponding Apple Music playlists.
- Device-local and cloud-synchronized personal music metadata.
- Expanded native iOS and CarPlay experiences.

These are **development directions**, not claims of general availability.

## Documentation

The editable documentation source is [`docs/wiki-source/`](./docs/wiki-source/README.md). `docs/wiki-site/` and the GitHub Wiki are generated/published outputs and should not be edited directly.

- [Getting Started](./docs/wiki-source/getting-started.md)
- [Using Sonuvi](./docs/wiki-source/using-now-playing.md)
- [Displays](./docs/wiki-source/displays.md)
- [Integrations](./docs/wiki-source/integrations.md)
- [Configuration and Administration](./docs/wiki-source/configuration-and-administration.md)
- [Developer Reference](./docs/wiki-source/developer-reference.md)
- [Troubleshooting and Technical Notes](./docs/wiki-source/troubleshooting-and-technical-notes.md)

## Related projects

- [Sonuvi-enhanced PiBuZ](https://github.com/teacherguy2020/sonuvi-pibuz)
- [Seeburg Now Playing Pico](https://github.com/teacherguy2020/seeburg-nowplaying-pico)
- [Shyvers Multiphone / Mabel](https://github.com/teacherguy2020/shyvers-multiphone-mabel)

The native Sonuvi iOS application is maintained separately.

## Licensing

Sonuvi Server is released under the [Unlicense](./LICENSE), subject to the third-party notices in [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md).

`integrations/moode/aplmeta.py` remains GPL-3.0-or-later under its file header. Other related projects and third-party services retain their respective licenses and terms.

---

*Built for people who love their music and want more control over how they experience it.*
