# Alexa

![Alexa tab](../images/03-alexa.jpg)

Use this page to manage Alexa integration and voice command behavior.

## Current Alexa architecture

The current playback path is hybrid. VoiceMonkey is no longer used, but the
custom Alexa skill remains active: it is the component that routes and plays
audio on the Echo. Homebridge/Matter supplies the local start/stop triggers and
reports Alexa Mode status; it does not replace the skill.

```text
Start on Alexa button
  → Now-Playing routealexa
  → Homebridge /api/v1/actions/alexa-start
  → Matter trigger switch
  → Alexa routine/skill starts Echo playback
  → Homebridge reports Alexa Mode on
  → Now-Playing /integrations/alexa/state
```

Stopping follows the same pattern through Homebridge
`/api/v1/actions/alexa-stop`, while the Alexa skill handles the Echo playback
side. Alexa Mode is a separate Matter status switch and does not itself trigger
either routine. Homebridge reports its status with
the authenticated state-only endpoint:

```http
POST /integrations/alexa/state
x-track-key: YOUR_TRACK_KEY
Content-Type: application/json

{"state":"on"}
```

Use `{"state":"off"}` when Alexa playback stops. These state updates are
idempotent, do not call the start/stop webhooks, and do not start, stop, or
change the MPD queue. They synchronize the local MPD ALSA output: Alexa Mode
`on` disables output 0 to prevent an audible priming blip, and Alexa Mode
`off` enables it again. The HTTP Server output used by Listen on Device
remains enabled.

### Controller reload recovery

The controller surfaces are designed to recover Alexa awareness on page load
without interrupting Echo playback. They read `/alexa/was-playing` and treat
an active payload with `playbackMode: "alexa"` as Alexa playback even if the
in-memory `modeActive` flag was lost during an API restart or a missed
Homebridge state POST. An ordinary local playback payload does not satisfy
that fallback.

For the local controller, use:

```text
http://sonuvi.local:8101/controller-tablet.html
```

The controller loads the shared Alexa button logic with a versioned asset URL
so browser caches do not retain an older state detector. After a frontend
update, reload the controller page; playback on the Echo is not stopped or
restarted.

## What this page is for
- Managing correction maps (artist/album/playlist spellings)
- Reviewing recent Alexa command outcomes
- Clearing recently heard Alexa history

> **Important:** Alexa enable + public domain are configured on the **Config** page (source of truth), not this page.

## What the main controls do
- **Save manual JSON edits**: saves correction map edits.
- **Clear** buttons: clear recent history lists.

## Common tasks
### Fix misheard names
1. Add correction in artist/album/playlist aliases
2. Save manual JSON edits
3. Retry voice command

### Confirm Alexa activity
- Check “Recently Heard” lists for command results
- Verify status labels (`ok`, `attempt`, `not-found`)

## Behavior note
In Alexa mode, queue behavior is different from normal playback. The UI treats queue head as queued-next.

Alexa `ShuffleIntent` follows the same physical-queue model as the web and
mobile controllers. It reorders the upcoming queue, leaves the current and
already-played portion fixed, and turns MPD random mode off so the visible
queue remains the playback order. It does not merely toggle MPD's random
flag. The Alexa skill's intent name and interaction model remain unchanged;
the Lambda API helper delegates to the server's `shufflequeue` action.

### Alexa as a moOde controller

Use a leading destination phrase when Alexa should control moOde instead of
streaming through an Echo:

- In the theater, play Miles Davis
- In the theater, play the album Kind of Blue
- In the theater, play my Dinner playlist
- In the theater, queue jazz
- In the theater, vibe this song

These requests use normal moOde/MPD playback and queue semantics. Displays show
ordinary Now Playing and Next Up rather than Alexa Mode. Alexa remains the
request origin for diagnostics, but moOde is the playback authority.

### Routing and stopping Alexa playback from external controls

The authenticated diagnostics playback endpoint supports two Alexa actions:

```http
POST /config/diagnostics/playback
x-track-key: YOUR_TRACK_KEY
Content-Type: application/json

{"action":"routealexa"}
```

`routealexa` invokes the configured Route webhook. The reverse action is:

```http
{"action":"stopalexa"}
```

The equivalent hyphenated form is also accepted for integrations that use
`{"action":"stop-alexa"}`.

Configure the Route and Stop webhook fields to point to Homebridge’s local
Alexa action endpoints. Homebridge turns the corresponding Matter trigger
switch on briefly; Alexa routines respond to those switches and control Alexa
playback.

### Explicit Home playback handoff (2026-12-01)

An explicit request to play or resume on **Home moOde** releases an active
Echo session before Home playback begins. The Server calls the configured
Alexa Stop webhook, clears authoritative Alexa Mode, enables local ALSA output
0, and verifies the MPD output readback. A webhook or output failure prevents
Home playback and reports an actionable error; concurrent requests share one
release. This remains true after a long Alexa pause or a controller change.

This handoff is deliberately narrow. Alexa Pause remains resumable on the
Echo. Browsing, Now Playing, output selection, reconnecting, append-only
queue actions, and Alexa-targeted shared-queue operations do not release
Alexa.

### Alexa transport controls from the controllers

When Alexa Mode is active, the controller transport buttons route through the
same Homebridge-to-Alexa routine bridge instead of sending MPD commands:

```text
Pause/Play or Resume button
  → /api/v1/actions/alexa-pause or alexa-resume
  → Alexa routine
  → Mood Box AMAZON.PauseIntent or AMAZON.ResumeIntent

Next button
  → /api/v1/actions/alexa-next
  → Alexa routine
  → Mood Box AMAZON.NextIntent
```

Sonuvi exposes these through the authenticated diagnostics relay using
`pausealexa`, `resumealexa`, and `nextalexa`. Their URLs are derived from the
configured `alexa-start` Homebridge URL, so a start URL such as
`http://10.0.0.5:8787/api/v1/actions/alexa-start` automatically maps to the
corresponding sibling actions. These controls do not alter MPD/moOde or Alexa
Mode state. The controller keeps a spinner visible until Alexa playback state
confirms the requested operation.

For the Homebridge Alexa Mode switch, use the state-only integration endpoint
instead of either webhook action:

```http
POST /integrations/alexa/state
x-track-key: YOUR_TRACK_KEY
Content-Type: application/json

{"state":"on"}
```

Send `{"state":"off"}` to clear Alexa mode. This endpoint is idempotent and
does not invoke either webhook. It does not start, stop, or change the MPD
queue, but it synchronizes the local ALSA output as described above.

### Natural end of an Alexa queue

Alexa Mode is not turned off merely because the Live Queue becomes empty: the
track currently playing on the Echo has already been removed from that queue.
The Alexa skill therefore uses the AudioPlayer lifecycle as the authority:

```text
PlaybackNearlyFinished
  → no successor is available
  → persist final-track candidate

PlaybackFinished
  → confirm the same token
  → POST /alexa/natural-finish
  → Homebridge /api/v1/actions/alexa-finished
  → Alexa Mode switch OFF
```

`POST /alexa/natural-finish` requires the track key and relays to the
Homebridge `alexa-finished` action. Sonuvi clears its remembered Alexa
state only after Homebridge returns HTTP 2xx. The Homebridge action is
idempotent, does not invoke the Alexa Stop Trigger, and does not start, stop,
or change the MPD queue. Turning Alexa Mode off also re-enables the local ALSA
output. Explicit Stop remains a separate, immediate path.

The older trailing here forms remain supported for compatibility.

## Mabel VIP relationship

The Multiphone project's Mabel agent reuses the same bounded music capabilities
as Alexa, but the Mac-side bridge owns the conversation and invokes the API on
Mabel's behalf. The iPad handset never receives the permanent track key.

Current VIP music actions include album, artist, playlist, multi-artist mix,
and now-playing lookup. Artist requests are capped by Mabel, mixes use a
physical MPD shuffle rather than leaving Random mode enabled, and VIP playback
requests exclude tracks rated one star. These are Mabel-specific request
options; existing Alexa behavior remains unchanged.

Future lighting and Harmony Hub controls should be implemented as separate,
allow-listed VIP adapters rather than arbitrary Alexa/API endpoint access. See
`docs/compatibility-guides/23-mabel-vip.md`.

## Public domain requirements (critical)
Alexa cloud requests must reach your public domain (example: `moode.YOURDOMAIN.com`) and then be reverse-proxied to local services.

### Required network forwards (router/eero)
Forward these ports to the host running Caddy (current primary: `sonuvi.local`):
- **TCP 80** -> `sonuvi.local:80`
- **TCP 443** -> `sonuvi.local:443`

If these are missing or pointed at an old host, domain checks fail and Alexa cannot connect.

### Required reverse proxy routes (Caddy)
At minimum:
- `/now-playing`, `/alexa/*`, `/config*`, `/v1/mobile*`, `/art/*`, etc. -> `127.0.0.1:3101` (Node API)
- fallback `/` -> `127.0.0.1:8101` (web UI)
- `/coverart.php*` + `/images/*` -> `IPOFYOURMOODEBOX:80` (moOde art)
- `/stream*` -> `IPOFYOURMOODEBOX:8000` (moOde stream)

Use `header_down X-Upstream ...` during setup to verify which backend served each path.

## Caddy bring-up checklist (new host migration)
1. Install Caddy on the new host.
2. Install production Caddyfile.
3. Ensure access-log path permissions are valid for user `caddy`:
   - `/var/log/caddy` owner `caddy:caddy`
   - `/var/log/caddy/moode_access.log` owner `caddy:caddy`
4. Validate + restart:
   - `sudo caddy validate --config /etc/caddy/Caddyfile`
   - `sudo systemctl restart caddy`
5. Verify:
   - `curl -I https://<domain>/now-playing` -> `200`, `x-upstream: node:3101`
   - `curl -I https://<domain>/` -> `200`, `x-upstream: albumart:8101`

## Example Caddyfile (copy/paste baseline)
```caddy
{
  # ACME notices
  email you@YOURDOMAIN.com
}

moode.YOURDOMAIN.com {
  log {
    output file /var/log/caddy/moode_access.log
    format json
  }

  header {
    X-Site moode.YOURDOMAIN.com
  }

  @moode_art {
    path /coverart.php* /images/*
  }
  handle @moode_art {
    reverse_proxy IPOFYOURMOODEBOX:80 {
      header_down -Set-Cookie
      header_down X-Upstream "moode:80"
    }
  }

  @node_api {
    path /now-playing /next-up /favorites/toggle /queue/advance* /queue/play_item* /queue/mix* /mpd/* /track /track/* /art/* /_debug/* /alexa/* /podcasts* /rating* /config* /v1/mobile*
  }
  handle @node_api {
    reverse_proxy 127.0.0.1:3101 {
      header_down X-Upstream "node:3101"
    }
  }

  @moode_stream {
    path /stream*
  }
  handle @moode_stream {
    reverse_proxy IPOFYOURMOODEBOX:8000 {
      header_down X-Upstream "moode:8000"
    }
  }

  handle {
    reverse_proxy 127.0.0.1:8101 {
      header_down X-Upstream "albumart:8101"
    }
  }
}
```

> Note: Let Caddy manage automatic HTTPS/challenge handling; avoid adding a manual `:80 { redir ... }` block during initial cert bring-up.

## Common failure signatures and fixes
- **`502` on all public URLs**
  - Caddy missing/not running on current host, or forwards still pointed at old host.
- **Caddy start fails with `permission denied` on `/var/log/caddy/moode_access.log`**
  - Fix ownership/permissions for log directory and file.
- **ACME challenge errors (`tls-alpn-01` / `http-01`)**
  - Ensure TCP 80/443 forward to correct host.
  - Ensure DNS resolves to the active WAN endpoint.
  - Avoid conflicting manual `:80` redirect blocks that can interfere with challenge flow; prefer Caddy automatic HTTPS handling.

## Full phrase coverage (from interaction model)
Source: `alexa/interaction-model.v2.json`

### NowPlayingIntent
- what's playing
- what is playing
- what song is this
- what track is this
- what's this
- what song is playing
- what track is playing
- name the song
- name the track
- who is this
- who is singing

### PlayAlbumIntent
- play album {album}
- play the album {album}
- start album {album}
- queue album {album}
- queue the album {album}
- play the album called {album}
- start the album called {album}

### PlayPlaylistIntent
- play playlist {playlist}
- play the playlist {playlist}
- start playlist {playlist}
- start the playlist {playlist}
- queue playlist {playlist}
- queue the playlist {playlist}
- play my playlist {playlist}
- start my playlist {playlist}
- play the playlist called {playlist}
- start the playlist called {playlist}

### PlayMixIntent
- play a mix of {mixQuery}
- play mix of {mixQuery}
- play a mix with {mixQuery}
- play mix with {mixQuery}
- mix {mixQuery}
- create a mix of {mixQuery}
- queue a mix of {mixQuery}
- make a mix of {mixQuery}

### PlayQueueIntent
- play the queue
- play queue
- start the queue
- start queue
- resume the queue
- resume queue

### PlayHereIntent
- play {query} here
- start {query} here
- queue {query} here
- play artist {query} here
- start artist {query} here
- queue artist {query} here
- play album {query} here
- start album {query} here
- queue album {query} here
- play playlist {query} here
- start playlist {query} here
- queue playlist {query} here
- play song {query} here
- play track {query} here
- play music by {query} here

### PlayAnythingIntent
- play {query}
- start {query}
- queue {query}

### VibeThisSongHereIntent
- vibe this song here
- vibe this track here
- make a vibe from this song here
- build a vibe from this song here

### VibeThisSongIntent
- vibe this song
- vibe this track
- make a vibe from this song
- make a vibe from this track
- build a vibe from this song

### PlayArtistIntent
- play artist {artist}
- play music by {artist}
- start artist {artist}
- queue artist {artist}
- play songs by {artist}
- play tracks by {artist}
- play songs from {artist}
- play tracks from {artist}
- to play songs by {artist}
- to play tracks by {artist}
- play songs by artist {artist}
- play tracks by artist {artist}
- play songs from artist {artist}
- play tracks from artist {artist}

### PlayTrackIntent
- play song {track}
- play the song {track}
- play track {track}
- play the track {track}
- queue song {track}
- queue track {track}

### ShuffleIntent
- shuffle {state}
- turn shuffle {state}
- set shuffle {state}
- shuffle mode {state}

### RepeatIntent
- set repeat to {mode}
- repeat {mode}
- repeat mode {mode}
- turn repeat {mode}

### RateTrackIntent
- rate this {rating}
- set rating to {rating}
- rate this track {rating}
- give this {rating}
- thumbs {rating}
