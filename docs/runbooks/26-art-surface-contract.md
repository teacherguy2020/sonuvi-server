# Sonuvi art surface contract

This runbook records the shared artwork rules for every Sonuvi display.
It exists because artwork fixes that were made in one surface previously did
not always reach the other surfaces. The controller was the most reliable
reference implementation; the `NPArt` browser helper now makes its resolution
rules reusable everywhere.

## The contract

The API payload is authoritative. A surface must not independently decide
whether `albumArtUrl`, `altArtUrl`, `stationLogoUrl`, or `displayArtUrl` wins.

`/scripts/now-playing-art.js` exposes `window.NPArt`:

```text
NPArt.source(payload)
  displayArtUrl -> albumArtUrl -> altArtUrl -> stationLogoUrl -> queue-head thumb

NPArt.foreground(payload)
  /art/current.jpg?v=<encoded source>

NPArt.background(payload)
  /art/current_bg_640_blur.jpg?v=<encoded source>
```

Podcasts give a queue-head thumbnail priority when one is present. Empty
source values use the unkeyed current-art route, allowing the backend's
last-good behavior to remain in charge.

The foreground and `bg_blur` paths must use the same logical source. Do not
build a foreground URL from one payload field and a blur URL from another.
This is especially important for radio: when an iTunes/Apple match is absent,
the station logo remains the visible and blurred fallback. For a radio payload
with `radioLookupReason: "no-art"`, `NPArt` ignores malformed artwork fields
(such as a doubled `https://`) and, when `file` is available, uses the
same-origin `/art/radio-logo.jpg?file=...&v=20260924-radio-art2` endpoint for
the foreground and as the blur source. This preserves station-specific cache
identity while leaving verified song art and non-radio sources unchanged.

Current-track display metadata follows the same surface contract: `displayArtist`
is the display-safe, title-cased form of the source artist, while raw `artist`
metadata remains available unchanged for lookups, diagnostics, and
Alexa-specific synchronization. Known stylized acronyms are preserved. Radio
station display names also omit a leading provider prefix such as `iHeart`;
the configured name and stream URL remain unchanged for identity and logo
resolution.

### Alexa exception

Alexa playback is intentionally not synchronized to the MPD queue. During
Alexa Mode, the active Echo track may already be playing while MPD still
reports the queue item that led to the Alexa handoff. Alexa-aware surfaces
must therefore keep using the Alexa-specific payload routes:

- `/alexa/now-playing` for the active Alexa track/art;
- `/alexa/next-up` for Alexa's immediate successor;
- the normal `/now-playing` and MPD queue routes only for ordinary playback
  and fallback state.

The page may then pass the Alexa payload through `NPArt.foreground()` and
`NPArt.background()`, but must not replace it with MPD queue art merely
because MPD is reporting a different current item. `scripts/index-ui.js`,
`scripts/hero-transport.js`, and the controller surfaces already preserve
this separation.

For browser surfaces that render an active Alexa file directly, the
file-backed `/art/track_640.jpg?file=...` URL is an equivalent foreground
fallback. It uses the same Alexa payload source and avoids depending on the
mediated current-art URL while that payload is changing on Safari/iPad.
The tablet surface uses that same file-backed source to request
`/art/current_bg_640_blur.jpg` for its card background; it must not use the
ordinary MPD current-art source during Alexa Mode. Its Safari/iPad backdrop is
a real image layer with CSS blur rather than a pseudo-element, so a working
foreground file cannot be hidden by browser-specific background painting.

## Surface ownership

| Surface | Primary implementation | Shared-art requirement |
| --- | --- | --- |
| `index.html` | `scripts/index.js` + `scripts/index-ui.js` | Use `NPArt.foreground/background` for current art and blur. |
| `player-render.html` / `player.html` | Same index UI stack | Keep current art and blur on the same contract as `index.html`. |
| `app.html` | `scripts/hero-transport.js` plus app inline queue/hero code | Hero, Alexa fallback, and current queue-head fallbacks use `NPArt`. |
| `controller.html` | Inline controller logic | Current art, blur, Apple link, and motion use `NPArt`. |
| `controller-tablet.html` | Inline tablet logic | Same as controller; blur repaint includes the resolved source. |
| `controller-mobile.html` | Inline mobile logic | Current art and Apple link use `NPArt`. |
| `controller-kiosk.html` | Standalone kiosk controller | Current art uses `NPArt`. |
| `controller-now-playing*.html` | Embedded index UI/modal variants | Modal/current art uses `NPArt`; cache-busters must load the current helper. |
| `kiosk.html` | Redirect/wrapper | Verify the routed controller surface, not only the wrapper. |
| `kiosk-now-playing.html` | Redirect/wrapper | Verify the routed now-playing surface. |
| `peppy.html` | Peppy display logic | Current art, station fallback, Apple link, and motion use `NPArt`. |
| `display.html` | Profile-selected routing | Verify the concrete selected target as well as the route. |

Queue-history thumbnails may use their own item art. The rule above applies
to the current track, current hero, current modal, and all current blurred
backgrounds.

## Animated art

Animated art is a separate enhancement layered over the same resolved static
art:

- local tracks use
  `/config/library-health/animated-art/lookup?artist=&album=`; the Pi
  persists the album match and can serve a local H.264 copy from
  `data/animated-art-h264/`;
- UPnP tracks use the same local matcher through the normalized
  `animatedArt` context. Managed Sonuvi UPnP playback and externally observed
  UPnP playback are both eligible when trustworthy artist and album metadata
  are present; no local MPD-library match is required. The source-provided
  mediated static artwork remains the fallback;
- radio tracks use the verified Apple/iTunes URL through the Pi-owned
  `/config/library-health/animated-art/radio-lookup?url=...` route; the Pi
  persists the resolved source in `data/animated-art-cache.json`, asks
  `api.aritra.ovh` only on a cache miss, and transcodes the motion video into
  the Pi's local `data/animated-art-h264/` cache. A remote URL is retained as
  a fallback if transcoding fails;
- podcasts, AirPlay, and other stream-only items do not request local motion
  art. UPnP is the exception because normalized album metadata makes it a
  provider-neutral track source;
- an empty motion result is an explicit clear operation: the shared player
  path must pause/remove the prior video source, hide the video, and reveal the
  resolved static foreground rather than treating the empty result as a no-op;
- motion lookups are coalesced and cached on the Pi and in each browser, with
  a short retry window for transient misses;
- local H.264 motion files share a bounded cache (250 files / 2 GiB by
  default) so radio listening cannot grow the cache without limit;
- the browser preference is `nowplaying.ui.motionArtEnabled`.

If motion art is unavailable, the resolved static foreground and blur must
still render. A motion lookup must never replace the station-logo fallback or
leave the current art blank.

### UPnP normalized context

The Server adds this presentation-only object to the existing Now Playing
payload for managed (`upnp-sonuvi`) and external (`external-upnp`) UPnP:

```json
{
  "version": "now-playing-animated-art.v1",
  "source": "upnp-sonuvi",
  "eligible": true,
  "identity": "sha256:<24 lowercase hex characters>",
  "artist": "…",
  "album": "…",
  "title": "…"
}
```

`identity` is an opaque, per-source-track transition key. It is not a catalog
identity and does not expose a provider URL. The browser passes the normalized
artist/album to the existing matcher asynchronously, keeps the static
`albumArtUrl`/`artworkUrl` mediation in place, and rejects late results when
the source track or session has changed. Missing or ambiguous metadata leaves
static artwork visible.

Native iOS receives the same fields through the existing bearer
`GET /v1/mobile/now-playing` contract and can continue using
`GET /v1/mobile/animated-art`. The current iOS session still needs a separate
client change to allow the existing animated-art lookup path for
`isUpnp == true` (while keeping its source/identity guard); this Server task
does not modify the iOS repository.

## Radio matching and fallback

The backend should only expose a radio Apple/iTunes link and matching art when
the lookup is verified. For an unmatched or non-music radio item:

1. keep the station logo in `stationLogoUrl`/`altArtUrl`;
2. use that logo through `NPArt.source()` for foreground and blur;
3. do not show an Apple Music action without a verified link;
4. allow motion lookup to fail independently without affecting static art.

This keeps radio, local tracks, and display surfaces on the same fallback
policy instead of repairing each page separately.

## Verification checklist

For any artwork change:

1. Inspect `/now-playing?debug=1` and confirm the art fields and stream kind.
   For UPnP, also confirm `isUpnp` and `animatedArt.source`/`eligible`.
2. Request both `/art/current.jpg` and `/art/current_bg_640_blur.jpg`.
3. Check a matched radio track and an unmatched radio track; the latter must
   show station art everywhere.
4. Check a local track with album art and, if available, animated art.
5. Check `index`, player, app, controller, tablet/mobile, kiosk, and Peppy
   surfaces—or the concrete target selected by `display.html`.
6. Switch radio stations while watching for stale art and stale blur.
7. Confirm that a missing motion match leaves static art intact.
8. Run syntax checks for shared scripts and parse inline scripts on changed
   pages before deployment.

Frontend-only changes normally do not require an API restart, but they must
be deployed to the Pi5 target and verified live. Keep the helper cache-buster
and the page-specific script cache-busters synchronized with the deployed
source.
