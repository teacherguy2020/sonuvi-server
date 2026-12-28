# OpenHome, UPnP AV and Sonuvi DLNA MediaServer

**Status: Server DLNA and UPnP control implemented; direct OpenHome control is
native iOS functionality. Renderer interoperability remains device-dependent.**

## Protocol roles are not interchangeable

Conventional UPnP AV/DLNA separates MediaServer ContentDirectory/HTTP resources
from renderer AVTransport/RenderingControl. A conventional renderer need not own
a persistent multi-track queue: a controller can supply each URI and advance it.
Sonuvi Server's UPnP session owns a logical queue and uses renderer transport;
see [the guarded session contract](upnp-control-point.md).

OpenHome adds services such as Playlist with renderer-owned IDs, order and queue
advancement. The queue can survive a controller disconnect. This does not imply
survival across device reboot or unlimited persistence; that belongs to the
renderer/proxy implementation. Multiple controllers must reconcile authoritative
remote state rather than replay their own saved queue.

Sonuvi Server is a **DLNA MediaServer and UPnP control point**, not an OpenHome
renderer. Its ContentDirectory is not an OpenHome MediaServer implementation.
An OpenHome controller can nevertheless browse its DLNA library and insert its
HTTP resources into an OpenHome Playlist.

## Native OpenHome renderers and BubbleUPnP Server

A native OpenHome renderer implements its own advertised Playlist and optional
transport/time/info/volume services. BubbleUPnP Server is an **external** component
that can expose a conventional renderer as an OpenHome proxy. The proxy owns the
OpenHome queue and downstream transport coordination; the physical renderer still
fetches/decodes the media according to that topology. Server does not manufacture
this proxy or acquire its queue ownership. Proxy and downstream renderer identities
must not be merged merely because their friendly names match.

## Sonuvi iOS direct discovery, transport and reconnection

The inspected native implementation discovers SSDP MediaRenderer and OpenHome
Source/Playlist advertisements, uses normalized UDN identity, refreshes changing
description/service endpoints, and uses advertised SCPDs. Playlist is required;
optional Transport, Info, Time and Volume support is individually checked.

`IdArray` supplies opaque queue IDs/order. Read/ReadList retrieve entries; Insert
uses complete wrapped DIDL-Lite and returned anchors. Queue mutations require fresh
state and readback. Reconnect/attach are read-only: they do not clear/replace the
remote Playlist or silently fall back to AVTransport. Full replacement is explicit.
Conservative Move to Top/End uses verified insert/delete rather than a full rebuild.
A partial move can leave the inserted copy when concurrent change makes deletion unsafe.

For selected-row playback the current implementation uses SeekId alone, because
it starts playback; a subsequent Play can cause duplicate loads on BubbleUPnP.
Generic resume uses Play. A definitive Pause SOAP fault can permit an advertised
Stop fallback; timeout or ambiguous delivery is not proof that Pause failed.
These are tested native policies, not guarantees for every device.

Native evidence at Apple source revision `520d9a365e7486e19a76f57b0edba6d4bf3929f2`:
`Sources/NowPlayingCarPlayCore/OpenHome.swift`, `OpenHomeMutationCoordinator.swift`,
`Tests/NowPlayingCarPlayCoreTests/OpenHomeTests.swift`, and `docs/mobile-openhome.md`.
The Apple repository is separately maintained and private; these references do
not imply that its files ship with Server or are publicly downloadable.

## Server MediaServer discovery and stable library association

[`dlna-media-server.mjs`](../../src/lib/dlna-media-server.mjs) implements
ContentDirectory Browse, device/service descriptions, ConnectionManager, artwork
and range-capable local-file HTTP delivery. [`dlna-ssdp.mjs`](../../src/lib/dlna-ssdp.mjs)
and [`dlna-runtime.mjs`](../../src/lib/dlna-runtime.mjs) manage discovery/runtime.
A persisted random UDN in the Server identity state survives restarts; changing
network address must not create a different library. Preserve that state on update.

Authenticated `GET /v1/mobile/dlna/capabilities` advertises the identity/capabilities;
`GET /v1/mobile/dlna/tracks/:trackId/resource` maps an opaque catalog ID to a
validated media resource. Native clients can associate the discovered MediaServer
UDN with a paired Sonuvi library rather than guessing by hostname/name. This is
library association, not renderer authorization or a global recording ID.

```mermaid
flowchart LR
  IOS[iOS OpenHome controller] -->|browse and validated resource| MS[Sonuvi DLNA MediaServer]
  IOS -->|Playlist SOAP and readback| OH[Native OpenHome renderer or BubbleUPnP proxy]
  OH -->|transport if proxied| R[Downstream renderer]
  MS -->|HTTP original local audio| R
```

For a native OpenHome destination, that destination is also the renderer. iOS
controls the queue but is not an audio relay. Server serves original bytes from
its readable library; neither this DLNA route nor OpenHome queue control requires
MP3 conversion.

## Security and interoperability limitations

DLNA is a trusted-LAN protocol. Renderer-fetchable resources do not use native
bearer sessions; do not expose the DLNA listener to an untrusted network. File
requests must belong to the indexed catalog and remain within the permitted root.
SSDP multicast, network segmentation, codec support, HTTP/range behavior, optional
services, proxy health and stale endpoints can all limit operation. Search and
sort capability declarations are empty; Browse is not a full searchable media
service. There is no universal transcoding fallback here. Failure must preserve
remote queue state, not trigger destructive retries.

Server regression evidence: [`dlna-media-server.test.mjs`](../../test/dlna-media-server.test.mjs),
[`dlna-runtime.test.mjs`](../../test/dlna-runtime.test.mjs),
[`upnp-renderer-transport.test.mjs`](../../test/upnp-renderer-transport.test.mjs).
See [audio policy](audio-quality-transcoding.md) and [capability matrix](platform-capabilities.md).

## Read-only OpenHome display observation

Server displays can optionally observe one configured OpenHome renderer/proxy without
becoming its controller. Set `SONUVI_OPENHOME_DISPLAY_ENDPOINT` to the **literal,
private-LAN HTTP device-description URL** (for example,
`http://192.168.x.x:58050/dev/renderer/description.xml`). The endpoint is
intentionally not discovered solely by multicast, which keeps Docker/host-network
deployments deterministic. Hostnames, credentials, public addresses, query strings,
redirects, and arbitrary browser input are rejected.

The observer fetches that bounded description without redirects and selects Playlist,
Transport, and Time services only when all three advertise the exact configured
OpenHome service types on that same origin. It then invokes only bounded, timed SOAP
reads: Playlist `Id`, `IdArray`, and `Read`, plus Transport `TransportState` and Time
`Time`. `IdArray` is decoded as network-order UInt32 values. The observer confirms
current Playlist ID, queue token, and transport state after metadata reads, dropping
torn/malformed/empty samples; it shares one short sample across display consumers and
never calls a mutating renderer action. Remote artwork is not fetched or proxied;
established Server artwork/fallback behavior is left intact. Disconnect or malformed
data never becomes a current external item.

`index.html` and HyperPixel use the shared `/display/playback` projection, which is
also allowed through the canonical controller web proxy. When exactly one renderer is
playing, that renderer is selected automatically. Existing local Server playback wins
when both are playing unless `SONUVI_OPENHOME_DISPLAY_PREFER=external` is set; a
stopped or empty external renderer cannot hide active local playback. With no
configured endpoint or an unavailable observer, the display remains on fresh local
state (or its normal idle fallback). The external projection is read-only: the display
disables transport, favorite, rating, and playlist mutations. Its observed next title
and artist are shown directly; the browser never fetches local next-up or artwork in
that mode. This is an observation provider interface; it does not expose relay
commands, alter `/now-playing`, queue ownership, listening history, or scrobbling,
and it makes no Apple TV claim.
