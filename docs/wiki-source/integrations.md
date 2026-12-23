# Sonuvi ecosystem integrations

> **Qobuz/PiBuZ retired (2026-12-23).** Server no longer provides Qobuz/PiBuZ setup, discovery/status, playback observation/control, queue, artwork, or account features. Legacy settings and stored records are retained but inert. Any Qobuz/PiBuZ route, identifier, topology, or test mentioned below is historical evidence, not a supported offer. Generic UPnP/OpenHome remains supported independently.


**Reviewed 2026-12-01.** Component ownership is explicit: Server integration does
not imply Server implements the external engine. See [capability matrix](platform-capabilities.md).

## Integration map

| Integration | Sonuvi Server responsibility | Other component authority |
| --- | --- | --- |
| moOde / MPD | Home catalog/control, queue tools, metadata, displays, diagnostics | MPD playback and queue; moOde renderer/runtime services |
| Qobuz Connect | Fresh PiBuZ observation, guarded commands, saved queues and explicit release | Enhanced Sonuvi PiBuZ receiver and Qobuz session |
| Mac Music / AudioLaz | Fresh metadata/artwork projection and MPD hold | Mac player, capture, sender, Pi receiver and ALSA lifecycle |
| iOS / tvOS | Shared catalog, authorized original/compatibility media, pairing and Home contracts | Native local/MusicKit engines and queues |
| UPnP AV | Server logical queue/session and renderer transport control | Network renderer executes playback |
| OpenHome | DLNA library can supply media | iOS directly controls native/proxied OpenHome Playlist |
| Physical systems | Validated selection/activity API, priority/holds, display and amplifier coordination | Firmware, sensors, operator conversation and physical mechanism |
| Alexa | Echo-targeted state/control bridge or locally targeted MPD requests | Alexa service/Echo audio for Echo-targeted playback |

## OpenHome, UPnP and DLNA

Read [OpenHome, UPnP AV and MediaServer](openhome-dlna.md) for persistent remote
queues, native iOS discovery, BubbleUPnP proxies, stable Server UDN/library
association, original file delivery, reconnection safety and interoperability.
These roles are not synonyms and Server does not implement an OpenHome renderer.

## Apple Music, AudioLaz and native Apple TV

- [Mac Music / AudioLaz](mac-music-audiolaz.md): distinct signal/control diagrams,
  state freshness, shared ALSA holds, no Server transport controls and integrity limits.
- [Sonuvi tvOS](sonuvi-tvos.md): Server enrollment/catalog/media versus native
  MusicKit and direct TV control; TV owns its queue, not Home MPD.
- [Audio policy](audio-quality-transcoding.md): source-reported quality is not a
  measurement of DAC output; mobile default MP3 differs from original-first intent.

## Physical jukebox and operator integrations

### Seeburg and Pico controllers

The Pico decodes a physical selection and submits its number to
`POST /integrations/seeburg/selection`. Server validates 1–100 and resolves the
configured saved MPD playlist (`Seeburg Playlist` by default). It accepts dry runs;
`GET /integrations/seeburg/playlist` supports commissioning. Firmware does not
need MPD credentials or knowledge of library paths.

### Shyvers Multiphone and Mabel

`POST /integrations/multiphone/selection` provides the corresponding Server
selection abstraction. Multiphone hardware, telephone interface and Mabel's
conversation/operator intelligence live in the separate
[Shyvers Multiphone/Mabel project](https://github.com/teacherguy2020/shyvers-multiphone-mabel),
not in Server's audio engine. See [Mabel](mabel-integration.md) and
[priority semantics](jukebox-priority-model.md). The
[Seeburg firmware](https://github.com/teacherguy2020/seeburg-nowplaying-pico)
is likewise separate.

### Priority requests and queue preservation

[`seeburg.routes.mjs`](../../src/routes/seeburg.routes.mjs) supplies shared serialized
jukebox mutations, source tags and monotonic FIFO metadata. A request interrupts
ordinary MPD playback while preserving ordinary queue entries; subsequent priority
requests join behind the active/pending priority segment. Completion cleanup and
restart reconciliation use actual MPD IDs, not a replacement authoritative queue.
During physical Mills or valid Mac output holds, a physical request must not
unconditionally seize MPD playback. Implemented deferred handling and checkpoint
rules do not amount to a universal cross-engine priority manager.

### Mills physical audio, detection and Denon

The mechanical jukebox owns its selection order and actual audio. External
Pico/sensor and power/activity integration reports start, settled slot and final
idle. Server accepts slots only during an active Mills session. Start switches
Denon to Phono through Harmony and pauses/checkpoints MPD without adding a default
surrogate. Selection resolves the configured Mills playlist for **display-only**
metadata/artwork; it does not play a digital record or mutate the MPD queue to
simulate the mechanism. Progress is not fabricated from a surrogate playback.

Stop switches back to the configured digital input and conditionally restores
MPD only if the checkpoint's original queue IDs/order, current song, state and
position still match (permitted deferred priority additions are considered).
A user's intervening seek/queue/play change wins; Server must not overwrite it.
Deferred requests can take priority on release according to the existing handoff
rules. Denon input switching is not proof of a globally routed audio session.
Sensor calibration and physical acceptance remain external installation work.

Sources: [`mills.routes.mjs`](../../src/routes/mills.routes.mjs),
[`multiphone.routes.mjs`](../../src/routes/multiphone.routes.mjs),
[`harmony.service.mjs`](../../src/services/harmony.service.mjs),
[`mills-priority-handoff.test.mjs`](../../test/mills-priority-handoff.test.mjs).
Historical [Mills notes](mills-throne-integration.md) retain earlier surrogate
phases; this page describes current display-only behavior.

### Planned active-authority playlist routing

The intended extension maps a physical selection to either an MPD playlist entry
or its corresponding Apple Music playlist entry according to the active playback
device/authority. This is **planned**. Existing physical routes resolve MPD
playlists; they are not a general router to Mac Music, native TV MusicKit or
OpenHome. Do not infer implemented Apple Music routing from the numeric API abstraction.

## Alexa, enrichment and other services

Alexa request origin is separate from playback destination: locally targeted
requests use MPD; Echo-targeted requests use Alexa remembered state. Explicit
Home immediate-play requests perform fail-closed Alexa release/output readback;
pause/browse/reconnect do not release Alexa. See
[authority transitions](playback-authority-by-mode.md) and [Alexa](alexa-interface.md).

Last.fm supports discovery/scrobbling, not playback authority. YouTube, radio and
podcasts have distinct resolution/download/enrichment routes. AirPlay metadata
comes from the receiver's metadata path, not a fabricated local library record.
Detailed references: [YouTube](youtube-interface.md), [radio](radio-metadata-eval-interface.md),
[podcasts](podcasts-interface.md), [Last.fm](config-lastfm-and-scrobbling.md),
[AirPlay](airplay-metadata-hardening.md), and
[Qobuz Connect lifecycle](../runbooks/28-qobuz-connect-now-playing.md).
