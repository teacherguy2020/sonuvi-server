# Sonuvi Apple TV display following

This feed observes Sonuvi **playing on the Apple TV itself**, not other tvOS
apps, and not playback in which Sonuvi on Apple TV is controlling moOde or an
external renderer. It is consumed only by `index.html` and HyperPixel.
`player.html`, the transport controllers, and their APIs remain unchanged.
A fresh, playing Apple TV snapshot wins when multiple renderers are playing.
After the TV pauses, stops, or quits reporting, the existing Denon/moOde
selection resumes. The initial contract shows title, artist, album, and
optional observed Next Up; it accepts no artwork URLs and does not use moOde art.

## Publisher contract (v1)

POST `/v1/mobile/display/apple-tv` on the same enrolled, trusted Sonuvi
**native API origin** used by the TV. Use the normal paired `mobile-api`
bearer over HTTPS, not a browser cookie or track key. No query parameters.
The API operator sets `SONUVI_APPLE_TV_DISPLAY_DEVICE_ID` to the exact paired
device ID in the API service only; no approval, session or trust changes are
implied. Unconfigured is 404, missing/expired/revoked bearer is 401, another
device is 403, invalid payload is 400, and accepted is 204 with no body.

Active example:

```json
{
  "state": "play",
  "itemId": "item-21",
  "title": "Track title",
  "artist": "Artist",
  "album": "Album",
  "elapsed": 45,
  "duration": 240,
  "nextTitle": "Upcoming track",
  "nextArtist": "Next artist"
}
```

Only `state`, `itemId` and nonblank `title` are required. `itemId` is an
opaque, non-path identifier (1–160 ASCII letters, digits, periods,
underscores, colons, or dashes), stable for the current item. Text is at most
192 UTF-16 units per field. Times are numeric seconds (0–604800). Pause/stop
messages are exactly `{"state":"pause"}` or `{"state":"stop"}`. Unknown fields
are rejected. No artwork, media URL, credentials in the body, commands, or
history events. State is kept in memory for at most 12 seconds after the last
accepted play snapshot, and is ignored upon detected pairing revocation.

Publish on the first confirmed playing state, on observed item changes, and
about every four seconds while actually playing. Serialize requests and
coalesce queued snapshots so a late play heartbeat cannot supersede pause or
stop. If temporarily buffering between native tracks, let the last snapshot
expire naturally rather than sending stop; don't send false playing
heartbeats while stalled. Send pause/stop on confirmed transitions, and stop
when relinquishing local output ownership or ending the session if possible.
On hard disconnect, let the lease expire. Failures must not interfere with
playback. Use the existing paired-client trust and refresh flow. Turn off
reporting for the session if the endpoint is unconfigured; never fall back to
the historical command relay.

## Standalone tvOS compatibility — required before release

This feature is optional and **off by default**, including on upgrade. Enable
only by explicit user opt-in for one existing paired Server destination.
Evaluate that opt-in and the valid pairing **before** constructing a publisher
or starting a task/timer. Without both, make zero feature-related network
requests and perform no discovery, DNS lookup, setup/pairing prompt, background
work, or default-host fallback. Never gate app launch or playback on Server
availability. Existing Apple Music, local playback and direct-renderer
behavior must work without Sonuvi Server exactly as before.

Send nothing to a new origin after a server switch. Disabling the preference,
unpairing, changing the paired destination, or signing out cancels queued
reports and the timer immediately. Cancel in-flight work when supported; an
already accepted sample is allowed to expire naturally. Do not probe to discover
support. If the first legitimate publication returns 404/403, stop publishing
for that pairing until explicit re-enable or a new opt-in. After ordinary
paired-client token handling, a terminal 401 stops publication without a
feature-driven sign-in prompt. On timeouts/offline/5xx, coalesce or drop reports,
use bounded backoff, and leave the playback UI alone. Do not replay stale metadata.

Codex acceptance evidence: use a transport spy and controllable clock to assert
zero publisher requests and zero scheduled heartbeats at cold launch, upgrade,
foreground, and through playback/track transitions for no Server, no pairing,
and paired-but-off. Verify offline/unreachable and old Server behavior, runtime
opt-out/unpair/server switch, then prove the opted-in current Server path. Run
the actual standalone tvOS smoke check without a Server as well; server tests do
not prove this client guarantee.

## Device acceptance (not implied by server tests)

With the updated paired TV app and staged Server, verify on the same wired
or Wi-Fi network: initial track, following track, pause/stop, network loss
(12-second lease plus display polling), recovery, and simultaneous playback.
Verify title/artist on HyperPixel and the Apple TV label and read-only Next Up
on index. Check that moOde transport pages still show/control only moOde.
Confirm that TV-as-controller and other tvOS apps do not claim the displays.

### Server catalog cover negotiation

Successful publisher POSTs advertise `Sonuvi-Display-Artwork: catalog-id-v1`
on the existing 204 response. On subsequent play reports, the paired tvOS
client may send `Sonuvi-Display-Catalog-Id: trk_…` for exact Server-library
items only. Keep the v1 JSON unchanged; an older Server ignores this header.
Clients clear negotiation state when the pairing or origin changes. Off and
standalone clients require no probes, timers or requests.

The Server looks up the exact ID in the mobile catalog and uses the existing
track cover resolver. Only authorized display consumers see the image, scoped
to the current playback lease and item; pause, stop, expiry and track changes
invalidate earlier cover references. Missing or invalid IDs and missing covers
keep metadata and a placeholder. Apple Music artwork is not covered.
