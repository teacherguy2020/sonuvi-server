---
title: api-endpoint-catalog
page_type: child
topics:
  - api
  - runtime
  - controller
  - diagnostics
confidence: high
---

# api endpoint catalog

## Purpose

This page is the first source-driven endpoint catalog for the `now-playing` app-host API.

It exists because the API branch already has useful route-family pages, but the wiki did not yet have a single catalog page that lists concrete endpoints found directly in source.

This page is meant to be:
- source-driven
- grouped by family
- honest about proof and limits

It is **not** meant to replace the narrative API branch pages.
Those pages still matter because they explain architectural role and usage context.

## Scope and proof model

This catalog is based on direct route findings in source, primarily from:
- `now-playing/moode-nowplaying-api.mjs`
- `now-playing/src/routes/*.mjs`

That means the route paths listed here are real source-visible endpoints.

What this page does **not** yet guarantee:
- full request/response contract detail for every endpoint
- every middleware nuance
- every dynamic code path or indirect helper behavior
- complete usage tracing for every endpoint caller

So the right interpretation is:
- **endpoint inventory confidence:** high
- **full contract-detail confidence:** mixed by endpoint family

## How to use this page

Use this page when the question is:
- does this endpoint exist?
- what family does it belong to?
- which source file likely owns it?
- what nearby branch page should I read next?

Then use the family pages for explanation:
- `api-service-overview.md`
- `api-config-and-runtime-endpoints.md`
- `api-youtube-radio-and-integration-endpoints.md`
- `api-playback-and-queue-endpoints.md`

Also note:
- `diagnostics.html` has an endpoint-search/request-runner surface backed by `scripts/diagnostics.js`
- that script maintains an endpoint fallback catalog and also fetches a server-side endpoint list from `GET /config/diagnostics/endpoints`
- so `diagnostics.html` is a useful operator-facing companion to this catalog page

## Family: root / now-playing / state surfaces

- `GET /`
  - owner: `moode-nowplaying-api.mjs`
  - likely role: root API/service response
- `GET /now-playing`
  - owner: `moode-nowplaying-api.mjs`
  - likely role: now-playing state payload used by controller/display surfaces
- `GET /next-up`
  - owner: `moode-nowplaying-api.mjs`
  - likely role: next-up state payload
- `GET /track`
  - owner: `src/routes/track.routes.mjs`
  - likely role: track-level data lookup
- `GET /rating`
  - owner: `src/routes/rating.routes.mjs`
  - likely role: ratings lookup
- `POST /rating`
  - owner: `src/routes/rating.routes.mjs`
  - likely role: ratings mutation
- `GET /rating/current`
  - owner: `src/routes/rating.routes.mjs`
  - likely role: current-track rating lookup
- `POST /rating/current`
  - owner: `src/routes/rating.routes.mjs`
  - likely role: current-track rating mutation

For the stronger explanation of why `/now-playing` and `/next-up` are central truth surfaces instead of just inventory entries, see `api-state-truth-endpoints.md`.

## Family: Alexa / current voice-state helpers

- `GET /alexa/was-playing`
- `POST /alexa/was-playing`
- `GET /alexa/now-playing`
- `GET /alexa/next-up`
- `POST /alexa/natural-finish`

The authenticated `POST /config/diagnostics/playback` endpoint also supports
the Alexa lifecycle actions `routealexa` and `stopalexa` (also accepted as
`stop-alexa`). `stopalexa` invokes
the configured Alexa stop webhook and clears remembered Alexa state after a
successful webhook response.

`POST /integrations/alexa/state` is the state-only Homebridge integration. It
accepts `{"state":"on"}` or `{"state":"off"}`, requires the track key, and
is idempotent. It does not invoke webhooks or start, stop, or change the MPD
queue. It does synchronize the local MPD ALSA output: `on` disables output 0
to suppress audible priming, and `off` enables it again. The HTTP Server
output used by Listen on Device remains enabled.

`POST /alexa/natural-finish` is the authenticated Alexa-skill lifecycle relay.
The skill calls it only after `PlaybackNearlyFinished` found no successor and
the matching `PlaybackFinished` event arrived. It invokes the configured
Homebridge `alexa-finished` action; after a successful 2xx response, Now
Playing clears Alexa Mode and remembered Echo state. It does not start, stop,
or change the MPD queue or invoke the Alexa Stop Trigger, but clearing Alexa
Mode re-enables the local ALSA output.

Owner:
- `moode-nowplaying-api.mjs`

Likely role:
- Alexa-adjacent remembered state and current/next-up helper payloads used by controller surfaces.

## Family: MPD direct action endpoints

Owner:
- `moode-nowplaying-api.mjs`

Endpoints found:
- `POST /mpd/deprime`
- `POST /mpd/prime`
- `POST /mpd/reset-playback-state`
- `POST /mpd/play-artist`
- `POST /mpd/play-album`
- `POST /mpd/play-track`
- `POST /mpd/play-playlist`
- `POST /mpd/shuffle`
- `POST /mpd/play-file`
- `POST /mpd/add-file`
- `POST /mpd/add-album-folder`
- `POST /mpd/play-album-folder`
- `POST /mpd/artist-alias-suggestion`
- `POST /mpd/album-alias-suggestion`
- `POST /mpd/alexa-heard-artist`
- `POST /mpd/alexa-heard-album`
- `POST /mpd/alexa-heard-playlist`
- `POST /mpd/playlist-alias-suggestion`

Likely role:
- direct MPD-backed playback, queueing, and Alexa-adjacent helper actions.

## Family: Seeburg wallbox integration

Owner:
- `src/routes/seeburg.routes.mjs`

Endpoints:
- `POST /integrations/seeburg/selection`
  - key-protected queue mutation
  - request body: `{ "number": 1 }` (or a raw JSON number)
  - accepts selections `1` through `100`
  - resolves the number against `SEEBURG_PLAYLIST_NAME` in saved playlist order
  - defaults to playlist name `Seeburg Playlist`
  - classifies the selected track as `source: "seeburg"` / `priority: "jukebox"`
  - if ordinary music is playing, inserts the selected file immediately after
    the current track and starts it, preserving the ordinary queued tracks
  - if a Seeburg track is already playing, inserts the new selection immediately
    behind the current and pending Seeburg selections, FIFO, without interrupting
    the active jukebox track
  - after the jukebox-priority tracks finish, playback continues into the
    preserved ordinary queue
  - `{ "number": 1, "dryRun": true }` resolves without changing the queue
- `GET /integrations/seeburg/playlist`
  - key-protected read-only commissioning endpoint
  - returns the current playlist count and its number-to-file mapping

The Seeburg wallbox/Pico sends only the selection number. Playlist order on moOde is
the catalog, so adding or reordering tracks does not require changing the API code.

The Pico implementation is maintained separately in the
[`seeburg-nowplaying-pico`](https://github.com/teacherguy2020/seeburg-nowplaying-pico)
repository. It is a client of this API rather than a second playlist or playback
authority.

Commissioning example:

```bash
curl -H 'x-track-key: YOUR_TRACK_KEY' \\
  -H 'Content-Type: application/json' \\
  -d '{"number":36,"dryRun":true}' \\
  http://10.0.0.4:3101/integrations/seeburg/selection
```

The endpoint was deployed to the local Sonuvi Pi at `10.0.0.4` and its
`now-playing.service` was restarted and verified active on 2026-08-28. The live
playlist endpoint reported 36 tracks; selection 36 resolved successfully in dry-run
mode. A real append was also tested and then removed, leaving the queue unchanged.

## Family: queue and queue-shaping endpoints

### Direct queue endpoints
- `POST /queue/advance`
  - owner: `src/routes/queue.routes.mjs`
- `POST /queue/mix`
  - owner: `src/routes/queue.routes.mjs`

### Queue Wizard family
Owners include:
- `src/routes/config.queue-wizard-apply.routes.mjs`
- `src/routes/config.queue-wizard-basic.routes.mjs`
- `src/routes/config.queue-wizard-preview.routes.mjs`
- `src/routes/config.queue-wizard-collage.routes.mjs`
- `src/routes/config.queue-wizard-vibe.routes.mjs`

Endpoints found:
- `POST /config/queue-wizard/apply`
- `POST /config/queue-wizard/add-to-playlist`
- `GET /config/queue-wizard/options`
  - returns the searchable library option sets, including `tracks[]` with `value` (library file), `label` (track title), `artist`, and `album`
- `GET /config/queue-wizard/playlists`
- `POST /config/queue-wizard/load-playlist`
- `POST /config/queue-wizard/delete-playlist`
- `GET /config/queue-wizard/playlist-preview`
- `GET /config/queue-wizard/radio-options`
- `GET /config/queue-wizard/radio-favorites`
- `POST /config/queue-wizard/radio-delete`
- `POST /config/queue-wizard/radio-favorite`
- `POST /config/queue-wizard/radio-preview`
- `GET /config/queue-wizard/radio-presets`
- `POST /config/queue-wizard/radio-presets`
- `POST /config/queue-wizard/collage-preview`
- `POST /config/queue-wizard/preview`
- `POST /config/queue-wizard/vibe-start`
- `GET /config/queue-wizard/vibe-status/:jobId`
- `GET /config/queue-wizard/vibe-debug/:jobId`
- `POST /config/queue-wizard/vibe-cancel/:jobId`
- `GET /config/queue-wizard/vibe-nowplaying`
- `POST /config/queue-wizard/vibe-nowplaying`
- `POST /config/queue-wizard/vibe-seed-start`
- `POST /config/queue-wizard/vibe-seed`

Observed request-shape examples with high confidence:
- `POST /config/queue-wizard/preview`
  - request body seen in `config.queue-wizard-preview.routes.mjs` and diagnostics catalog:
    - `genres: []`
    - `artists: []`
    - `albums: []`
    - `excludeGenres: []`
    - `minRating: 0`
    - `maxTracks: 25` *(diagnostics example; route allows larger upper bound)*
    - optional/related behavior flags include `varietyMode`
  - likely role: generate preview candidates before queue mutation
- `POST /config/queue-wizard/apply`
  - request body seen in `config.queue-wizard-apply.routes.mjs` and diagnostics catalog:
    - `mode: 'append' | 'replace'`
    - `keepNowPlaying: false`
    - `tracks: ['...']`
    - `shuffle: false`
    - related flags in route include `saveOnly`, `forceRandomOff`, `fastStart`, `generateCollage`, `previewCoverBase64`, `previewCoverMimeType`, `crop`
  - likely role: apply a previously planned queue payload into MPD/runtime state
- `POST /config/queue-wizard/add-to-playlist`
  - request body: `playlistName`, `tracks[]`
  - behavior: reads the saved playlist with MPD `listplaylist`, preserves its existing entries in order, and appends the supplied tracks; creates the playlist when it does not exist
  - track-key protected; owner: `src/routes/config.queue-wizard-apply.routes.mjs`
- `POST /config/queue-wizard/vibe-start`
  - diagnostics example body includes:
    - `targetQueue: 50`
    - `minRating: 0`
- `POST /config/queue-wizard/vibe-seed-start`
  - diagnostics example body includes:
    - `seedArtist: 'John Mayer'`
    - `seedTitle: 'Gravity'`
    - `targetQueue: 12`

Related browse endpoints often used nearby:
- `GET /config/browse/artists`
- `GET /config/browse/albums`
- `GET /config/browse/artist-albums`
- `GET /config/browse/album-tracks`
- `GET /config/browse/stats`
- `POST /config/browse/rebuild`

The authenticated `GET /mpd/local-output` and `POST /mpd/local-output`
endpoints provide local-output state/control for Listen on Device and Alexa
Mode. They change the MPD ALSA output only; they do not disable the HTTP
Server output used by the browser stream. While Alexa Mode is active, an
attempt to enable output 0 is rejected so a controller cannot accidentally
undo the Alexa mute. Controllers poll this shared state so their speaker
icons reflect Alexa Mode changes made by another client or by Homebridge.

## Family: diagnostics / debug / browse-index

Owner:
- `src/routes/config.diagnostics.routes.mjs`

Endpoints found:
- `POST /config/browse-index/rebuild`
- `GET /config/diagnostics/endpoints`
- `GET /config/diagnostics/album-tracks`
- `GET /config/diagnostics/artist-albums`
- `POST /config/diagnostics/queue/save-playlist`
- `POST /config/diagnostics/playback`
- `GET /config/diagnostics/queue`
- `GET /art/radio-logo.jpg`

Useful companion fact:
- `scripts/diagnostics.js` fetches `GET /config/diagnostics/endpoints` to populate a server-backed endpoint list for the diagnostics request runner
- the same script also contains an `ENDPOINTS_FALLBACK` list, so the diagnostics UI doubles as an operator-facing endpoint search/catalog surface
- `config.diagnostics.routes.mjs` builds the endpoint response by combining a curated `endpointCatalog` with discovered app routes, adding metadata such as `group`, `body`, `query`, and `name`

Observed request-shape examples with high confidence:
- `GET /config/diagnostics/endpoints`
  - track-key protected
  - likely response includes endpoint metadata records with fields like `group`, `name`, `method`, `path`, and optional `body` / `query` examples
- `POST /config/diagnostics/playback`
  - diagnostics catalog example body:
    - `action: 'play'`
  - browser Listen on Device uses `action: 'play'` after local audio startup
    and may use `action: 'stop'` when the device-local stop preference is
    enabled
- `POST /config/diagnostics/queue/save-playlist`
  - diagnostics catalog example body:
    - `playlistName: 'My Queue'`
    - `generateCollage: true`
- `GET /config/diagnostics/album-tracks`
  - diagnostics catalog query example:
    - `album`
    - `artist`
- `GET /config/diagnostics/artist-albums`
  - diagnostics catalog query example:
    - `artist`
- `GET /config/diagnostics/queue`
  - track-key protected
  - local-file items may include optional verified `sourceAudio` properties:
    - `sampleRateHz`
    - `bitDepth`
    - `channels`
    - `container`, `codec`, and `codecKind`
    - `bitDepthStatus` and `bitDepthKind`
    - `encodedBitrateBps`, `encodedBitrateStatus`, and
      `encodedBitrateProvenance`
  - `sourceAudio` comes from the existing source-file metadata probe; stream,
    missing, and unprobeable items omit it
  - lossy codecs expose encoded bitrate but do not expose decoder precision as
    source `bitDepth`; clients should honor `bitDepthStatus: "not-applicable"`
  - clients must not infer source quality from file format, extension, or
    catalog metadata; Home's lossless badge requires `sampleRateHz >= 48000`
    and `bitDepth >= 24`

Additional debug family from `moode-nowplaying-api.mjs`:
- `GET /debug/radio-metadata-log`
- `POST /debug/radio-metadata-log/clear`

## Family: config runtime / services / moOde control

Primary owner:
- `src/routes/config.runtime-admin.routes.mjs`

Endpoints found:
- `GET /config/runtime`
- `POST /config/runtime`
- `POST /config/runtime/resolve-host`
- `POST /config/runtime/check-env`
- `POST /config/runtime/ensure-podcast-root`
- `POST /config/restart-api`
- `POST /config/restart-services`

Observed request/response-shape examples with high confidence:
- `GET /config/runtime`
  - route returns JSON including:
    - `ok`
    - `configPath`
    - `config` *(with env overrides applied)*
    - `fullConfig`
- `POST /config/runtime/check-env`
  - route body fields seen directly in source:
    - `mpdHost`
    - `mpdPort`
    - `sshHost`
    - `sshUser`
    - `paths`
  - route response includes fields such as:
    - `ok`
    - `sshOk`
    - `mpdOk`
    - `sshError`
    - `mpdError`
    - `pathChecks`
    - `mpdHost`
    - `mpdPort`
    - `sshHost`
    - `sshUser`
- `POST /config/runtime/ensure-podcast-root`
  - route body fields seen directly in source:
    - `sshHost`
    - `sshUser`
    - `podcastRoot`
  - returns fields including:
    - `ok`
    - `podcastRoot`
    - `created`
- `POST /config/runtime/resolve-host`
  - diagnostics catalog example body:
    - `host: ''`

No retired scrobbler-service endpoints are exposed. MPD Last.fm submission is
controlled by Sonuvi's configured mode and protected credentials, not by a
runtime daemon-control route.

Alexa runtime check:
- `POST /config/alexa/check-domain`

Controller profile and shared controller settings:
- `GET /config/controller-profile`
- `POST /config/controller-profile`
- `GET /config/endless-vibe`
- `POST /config/endless-vibe`

Last.fm helper reads:
- `GET /config/lastfm/top-tracks`
- `GET /config/lastfm/recent-tracks`
- `GET /config/lastfm/top-artists`
- `GET /config/lastfm/top-albums`

## Family: moOde display / peppy / browser target control

Primary owner:
- `src/routes/config.runtime-admin.routes.mjs`

Endpoints found:
- `GET /config/moode/display/status`
- `POST /config/moode/display`
- `GET /config/moode/peppymeter/status`
- `POST /config/moode/peppymeter/start`
- `GET /config/moode/peppyalsa/status`
- `POST /config/moode/peppyalsa/ensure`
- `POST /config/moode/native-peppy`
- `POST /config/moode/browser`
- `GET /config/moode/browser-url/status`
- `POST /config/moode/browser-url`
- `GET /config/moode/peppy-vumeter-target/status`
- `POST /config/moode/peppy-vumeter-target`
- `GET /config/moode/peppy-spectrum-target/status`
- `POST /config/moode/peppy-spectrum-target`
- `POST /config/moode/peppyspectrum/ensure`
- `POST /config/moode/library-update`
- `POST /config/moode/reboot`
- `GET /config/moode/audio-info`

Related peppy state endpoints found in `moode-nowplaying-api.mjs` and runtime-admin:
- `GET /peppy/last-profile`
- `POST /peppy/last-profile`
- `GET /peppy/live`
- `PUT /peppy/vumeter`
- `GET /peppy/vumeter`
- `PUT /peppy/spectrum`
- `GET /peppy/spectrum`

Skin deployment family:
- `POST /config/peppy/skins/export`
- `POST /config/peppy/skins/deploy`
- `POST /config/peppy/skins/activate`

## Family: library health / metadata cleanup

Owners include:
- `src/routes/config.library-health-read.routes.mjs`
- `src/routes/config.library-health-art.routes.mjs`
- `src/routes/config.library-health-batch.routes.mjs`
- `src/routes/config.library-health-genre.routes.mjs`
- `src/routes/config.library-health-performers.routes.mjs`
- `src/routes/config.library-health-animated-art.routes.mjs`

Endpoints found:
- `GET /config/library-health`
- `POST /config/library-health/refresh`
- `GET /config/library-health/job`
- `GET /config/library-health/genres`
- `GET /config/library-health/missing-artwork`
- `GET /config/library-health/album-thumb`
- `GET /config/library-health/albums`
- `GET /config/library-health/album-tracks`
- `GET /config/library-health/album-art-search`
- `GET /config/library-health/album-art-fetch`
- `GET /config/library-health/album-art`
- `POST /config/library-health/album-art`
- `GET /config/library-health/genre-folders`
- `POST /config/library-health/genre-batch`
- `POST /config/library-health/rating-batch`
- `GET /config/library-health/album-genre`
- `POST /config/library-health/album-genre`
- `GET /config/library-health/album-performers-suggest`
- `POST /config/library-health/album-artist-cleanup`
- `POST /config/library-health/album-performers-apply`
- `POST /config/library-health/album-tags-overwrite`

Animated-art subfamily:
- `GET /config/library-health/animated-art/media/:name`
- `GET /config/library-health/animated-art/cache`
- `GET /config/library-health/animated-art/discovery`
- `GET /config/library-health/animated-art/job`
- `GET /config/library-health/animated-art/discover-job`
- `GET /config/library-health/animated-art/lookup`
- `POST /config/library-health/animated-art/suppress`
- `POST /config/library-health/animated-art/clear`
- `POST /config/library-health/animated-art/discover`
- `POST /config/library-health/animated-art/build`

## Family: ratings sticker maintenance

Owner:
- `src/routes/config.ratings-sticker.routes.mjs`

Endpoints found:
- `GET /config/ratings/sticker-status`
- `POST /config/ratings/sticker-backup`
- `GET /config/ratings/sticker-backups`
- `POST /config/ratings/sticker-restore`

## Family: podcasts

Owners include:
- `src/routes/podcasts-subscriptions.routes.mjs`
- `src/routes/podcasts-refresh.routes.mjs`
- `src/routes/podcasts-download.routes.mjs`
- `src/routes/podcasts-episodes.routes.mjs`

Endpoints found:
- `GET /podcasts`
- `GET /podcasts/list`
- `POST /podcasts/subscribe`
- `POST /podcasts/subscription/settings`
- `POST /podcasts/unsubscribe`
- `POST /podcasts/refresh`
- `GET /podcasts/refresh`
- `POST /podcasts/refresh-one`
- `GET /podcasts/refresh-one`
- `GET /podcasts/nightly-status`
- `POST /podcasts/nightly-retention`
- `POST /podcasts/cleanup-older-than`
- `POST /podcasts/build-playlist`
- `POST /podcasts/download-one`
- `POST /podcasts/download-latest`
- `POST /podcasts/nightly-run`
- `POST /podcasts/_debug/rebuild-local`
- `GET /podcasts/episodes/status`
- `POST /podcasts/episodes/list`
- `POST /podcasts/episodes/delete`

## Family: YouTube

Owner:
- `moode-nowplaying-api.mjs`

Endpoints found:
- `POST /youtube/resolve`
- `POST /youtube/search`
- `POST /youtube/playlist`
- `GET /youtube/proxy/:id`
- `POST /youtube/queue`

Observed request-shape examples with high confidence:
- `POST /youtube/resolve`
  - route body field:
    - `url`
  - returns `{ ok: true, ...resolvedPayload }` on success and a 400 if `url` is missing
- `POST /youtube/search`
  - route body fields:
    - `query`
    - `limit`
    - `playlistsOnly`
- `POST /youtube/playlist`
  - route body fields include:
    - `url`
    - `limit`
- `POST /youtube/queue`
  - route body fields seen directly in source:
    - `mode` (`append` | `replace` | `crop`)
    - `url`
    - or `urls[]`
  - route behavior clears/crops queue depending on mode before queueing resolved items

## Family: favorites / recents / browse helpers

Favorites are registered by `moode-nowplaying-api.mjs` through the shared
`src/routes/favorites.routes.mjs` handler:
- `POST /favorites/toggle`
- `POST /favorite/current`

The configured MPD stored playlist is the Favorites authority. A serialized
read/modify/write/readback operation in `src/lib/mpd-favorites-playlist.mjs`
uses `listplaylistinfo`, `playlistadd`, and `playlistdelete`; it does not alter
the active playback queue.

Recent/browse helpers in `src/routes/config.browse.routes.mjs`:
- `GET /recent/albums`
- `GET /recent/podcasts`
- `GET /recent/playlists`
- `GET /recent/radio-favorites`

## Family: bearer mobile API (`/v1/mobile`)

The native Sonuvi iPhone/iPad/CarPlay client uses the bearer mobile family,
not the browser Track-Key/admin routes. The route owner is primarily
`src/routes/mobile.routes.mjs`; helper ownership is split into
`src/lib/mobile-auth.mjs`, `src/lib/mobile-home-rows.mjs`,
`src/lib/mobile-track-identity.mjs`, `src/lib/mobile-playlists.mjs`,
`src/lib/listening-history.mjs`, and the mobile pairing helpers.

Core families currently used by the native client:

- pairing/session, catalog/search, artwork, media authorization, and
  ticketed native radio streams;
- `GET /v1/mobile/now-playing`, `GET /v1/mobile/next-up`,
  `GET /v1/mobile/audio-info`, and bearer current-track favorite/rating writes;
- `POST /v1/mobile/now-playing/control` for Home moOde transport and
  `POST /v1/mobile/queue-wizard/vibe` for explicit canonical-ID Home Vibe
  jobs;
- `POST /v1/mobile/vibe/preview` for non-mutating native-device Vibe
  recommendations;
- `GET /v1/mobile/home/rows` and `POST /v1/mobile/home/profile` for the
  twelve ordered Home discovery sources;
- playlists, ordered entries, playlist artwork, and
  `POST /v1/mobile/queue-wizard/add-to-playlist` for scoped native playlist
  writes;
- queue list/item/action/Vibe routes, Endless Vibe, and target-aware Queue
  Wizard options/preview/collage/apply/Vibe;
- Podcasts subscription/episode/download/media/play/queue routes, including
  `play-newest` and `load` used by the Recent Podcasts shelf;
- Radio station/options/preset/favorite/queue routes, native metadata, and
  `play-front` used by the Favorite Radio Stations shelf;
- `POST /v1/mobile/alexa/actions`, `POST /v1/mobile/alexa/queue`, and the
  Alexa queue-item play wrapper; and
- `GET /v1/mobile/local-source/manifest` and
  `POST /v1/mobile/playback/events` for canonical SSD/cache resolution and
  native listening-history observation.

### P0 Home transport and explicit Vibe contracts

`POST /v1/mobile/now-playing/control` requires a `mobile-api` bearer session
and accepts exactly one typed action body:

```json
{"action":"play"}
{"action":"pause"}
{"action":"stop"}
{"action":"next"}
{"action":"previous"}
{"action":"repeat"}
{"action":"repeatMode","mode":"off"}
{"action":"repeatMode","mode":"all"}
{"action":"repeatMode","mode":"one"}
{"action":"seekRelative","seconds":-30}
{"action":"seekPercent","percent":50}
```

Relative seek is a non-zero integer in `-600..600`; percentage seek is a
finite number in `0..100` and is rounded to a whole percentage. The legacy
`repeat` action remains a toggle. `repeatMode` selects exactly `off`, `all`, or
`one` and returns the authoritative `mode`/`repeatMode`, `repeatOn`, and
`singleOn` readback. Its MPD mappings are respectively `single off` +
`repeat off`, `single off` + `repeat on`, and `repeat on` + `single on`.
`repeat-mode` remains an accepted compatibility spelling. Invalid modes return
`400` `MOBILE_REPEAT_MODE_INVALID_REQUEST`; an authoritative readback mismatch
returns `502` `MOBILE_REPEAT_MODE_READBACK_MISMATCH`.

The route calls the existing `/config/diagnostics/playback` authority
internally, so it does not accept a raw MPD path, renderer URL, or `x-track-key`
credential and it does not release or take over Qobuz Connect or Sonuvi UPnP.
An active Qobuz or UPnP owner returns `409`
`HOME_PLAYBACK_OWNERSHIP_CONFLICT` with the source-specific owner; callers
must use the explicit mobile ownership contract before retrying a Home action.
Existing web/controller routes are retained.

`GET /v1/mobile/queue` keeps its full current-item-first response when
`offset` and `limit` are omitted. Supplying either parameter requests a
zero-based ordered window (`limit` defaults to `50`, bounded to `1..100`, and
`offset` is bounded to `0..1000000`). The response adds `offset`, `limit`,
window `count`, authoritative `total`, `headPos`, `currentPosition`, opaque
`revision`/`fingerprint`, and `hasMoreBefore`/`hasMoreAfter`. Paged queue items
are ordered by their one-based queue position; invalid bounds return `400`
`MOBILE_QUEUE_PAGING_INVALID_REQUEST`. The revision changes when queue
contents or order changes, allowing browser clients to invalidate cached pages.

`POST /v1/mobile/queue-wizard/vibe` retains its current-track compatibility
adapter and additionally accepts the explicit canonical form:
```json
{"trackId":"trk_opaque_id","targetQueue":12,"playNow":true,"keepPlaying":true}
```
The Server resolves `trackId` through the canonical mobile catalog, derives
the artist/title seed, and calls the existing Queue Wizard seeded builder.
`targetQueue` is an integer from `1` through `200`; responses are `202` with
only `ok`, `accepted`, `jobId`, `trackId`, and `targetQueue`. Artist/title
text, files, MPD IDs, renderer URLs, and Track Keys are not accepted from the
mobile caller.

`POST /v1/mobile/vibe/preview` is a separate `200` native-device contract:

```json
{"trackId":"trk_opaque_id","targetQueue":12}
```

It resolves the canonical seed, invokes the existing Vibe engine's dry-run
path, and maps returned candidates to canonical catalog tracks by exact
server-side file identity. It returns `kind: "native-device-vibe-preview"`,
`count`, `unresolvedCount`, `catalogBuiltAt`, and safe `tracks` without file
paths or raw engine rows. Each track uses the existing sanitized mobile-track
DTO; `catalogBuiltAt` is the catalog timestamp or `null`. It never creates a
Home Queue Wizard job, mutates MPD/playback, changes
saved queues or physical shuffle state, releases Qobuz, or takes over UPnP.
Unresolved candidates are omitted; if none map to canonical IDs the route
returns `422` `MOBILE_VIBE_PREVIEW_UNRESOLVED`. Invalid requests, unknown or
ineligible seeds, timeouts, and engine failures return respectively
`400 MOBILE_VIBE_PREVIEW_INVALID_REQUEST`, `404 MOBILE_TRACK_NOT_FOUND`,
`400 MOBILE_VIBE_INELIGIBLE_TRACK`, `504 MOBILE_VIBE_PREVIEW_TIMEOUT`, and
sanitized `502 MOBILE_VIBE_PREVIEW_FAILED`.

`POST /v1/mobile/queue/actions` adds the physical `undoshuffle` action beside
`shuffle` and `shufflequeue`. It delegates to the same guarded diagnostics
shuffle snapshot, returns the sanitized refreshed queue plus
`undoAvailable`, and fails closed if the queue changed or Qobuz owns Home
playback.

### Qobuz Connect contract

All Qobuz Connect mobile routes require a `mobile-api` bearer session. The
read-only snapshot is versioned as `qobuz-connect.v1` and reports source,
owner, connection/receiver state, freshness, playback, current-track,
capabilities, and (when requested) queue data. It does not expose PiBuZ URLs,
Qobuz credentials, or local paths.

| Method | Route family | Contract |
| --- | --- | --- |
| GET | `/v1/mobile/qobuz-connect` and `/queue` | Read normalized ownership/snapshot and ordered remote queue; inactive/unavailable does not get represented as a fabricated empty queue |
| POST | `/v1/mobile/qobuz-connect/{play,resume,pause,next,previous}` | Guarded transport; current `qobuzTrackId` is required where the action needs a compare-and-swap cursor |
| POST | `/v1/mobile/qobuz-connect/seek` | `{ "qobuzTrackId": "...", "positionSec": 42 }`; the current track must still match |
| POST | `/v1/mobile/qobuz-connect/queue/jump` | Requires index, target ID, opaque `queueFingerprint`, expected current index/count, and non-shuffled queue |
| POST | `/v1/mobile/qobuz-connect/release` | Explicit handoff; success is returned only after inactive ownership and enhanced receiver readiness are confirmed |

Transport controls are allowed only for a fresh confirmed-active snapshot and
use read-after-write verification. Queue fingerprints are concurrency tokens,
not catalog identities. Saved queue capture/restore is server-owned; capture
requires a stable active cursor and play requires explicit confirmation plus
typed operation-status polling.

### UPnP mobile contract

`src/routes/mobile-upnp.routes.mjs` exposes bearer-safe discovery, media-server
browse/search/artwork, renderer capabilities/transport, preflight, sessions,
and logical queue routes under `/v1/mobile/upnp/*`. Responses sanitize device
URLs and report source, owner, `queueAuthority`, allowlisted controls,
revision, renderer/session generation, and last confirmed renderer state.

Queue mutations use the current queue `revision`; transport is bound to the
selected renderer/session generation. `POST .../takeover` requires explicit
`confirm: true` and the current `sessionGeneration`. Ordinary play does not
silently take over active MPD, Qobuz, or uncertain renderer playback.

### Native history and diagnostics contracts

- `GET /v1/mobile/audio-info` returns safe rows plus optional `audio-info.v1`
  provenance. Configured output, decoded PCM, and measured ALSA hardware
  output remain distinct; internal moOde URLs, paths, Track Keys, and PHP
  session IDs are redacted.
- `GET /v1/mobile/local-source/manifest` maps canonical IDs to relative
  availability. Disconnect or stale entries are cache misses and do not alter
  canonical identity or queue identity.
- `POST /v1/mobile/playback/events` accepts canonical `trackId`, `sessionId`,
  an allowed playback state, and optional progress fields. The Server resolves
  identity and owns local-history/Last.fm qualification.
- `GET /v1/mobile/history/recent` returns the recent Server history projection;
  it is not a client-side scrobble store.

Every route requires a verified `mobile-api` bearer session unless it is a
short-lived media/radio ticket delivery route. Opaque track, album, artist,
playlist, station, podcast, and queue IDs are resolved server-side. Raw MPD
paths, MPD song IDs, filesystem paths, Track Keys, provider credentials, and
Alexa secrets are not mobile response fields.

Feature references:

- `mobile-carplay-phase1.md` — pairing, transport, media, local source, and
  history contracts;
- `mobile-home-rows.md` — row vocabulary, profile persistence, and flip-face
  action semantics;
- `mobile-live-queue.md` — target-owned queue and handoff behavior;
- `mobile-now-playing.md` — current state, Audio Info, ratings, and radio
  metadata; and
- `mobile-feature-surfaces.md` — Genres, Podcasts, Radio, Queue Wizard, and
  Alexa target boundaries; and
- `centralized-playback-history-and-scrobbling.md` — shared MPD, native,
  Listen on Device, and non-MPD history/scrobble qualification.

## Relationships to existing API pages

Use this page together with:
- `api-service-overview.md` for architectural framing
- `api-config-and-runtime-endpoints.md` for config/runtime route meaning
- `api-youtube-radio-and-integration-endpoints.md` for integration-family explanation
- `api-playback-and-queue-endpoints.md` for playback/queue interpretation
- `route-ownership-map.md` when the real question is which file/module likely owns a route family

## Important current limits

This catalog is a strong first pass, but it still has clear limits:
- not every endpoint has a documented request/response contract here
- not every caller relationship is listed
- some family descriptions are still inferred from file names + route placement + current wiki coverage
- some routes may deserve their own future child pages once heavily used

## Current status

At the moment, this page gives the wiki the source-driven API inventory it was missing.

That should make the API branch more useful for onboarding, debugging, and safer agent work because the route families are now backed by direct source-visible endpoint listings rather than only surface-level inference.

## Timestamp

Last updated: 2026-10-22 07:41 America/Chicago
