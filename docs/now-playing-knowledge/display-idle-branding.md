# Configured idle display after queue completion

The Display plugin owns `idleBrandLine` and `idleMessageLine`. The public
`/config/runtime` response exposes these under `config.display`.

Player (`player-render.html`), classic (`index.html`), and Peppy (`peppy.html`)
show these strings with the idle clock when transport reports stop/stopped/idle,
even if the completed track retains its metadata. Empty paused playback also
shows idle. A paused track with metadata retains the existing pause/artwork
behavior. Active Mills is always excluded, including before selection metadata
arrives. The index/player pause screensaver must not override the idle message.

Idle state is reevaluated on every playback poll, not only on track changes.
Text changes refresh while idle and are inserted as plain text. Temporary config
read failures retain the last known strings. Defaults match the Display plugin:
Sonuvi / Ready to play. This does not change moOde DPMS blanking or LED behavior,
and it does not repair a stale active Mills session.

MPD transport authority: a valid MPD `status` with an empty `currentsong` is
not an outage. A fresh `stop`/`idle` response clears prior track metadata and
returns a neutral idle payload even if queue entries remain. A fresh `pause`
keeps a valid MPD track's artwork but overrides its state to `pause`; stale
flags are not carried forward. A protocol or connection failure still uses the
normal unavailable/stale path and never manufactures a stop. Retired Qobuz/PiBuZ records cannot establish source precedence. UPnP,
AirPlay, Mills, and Mac Music retain their existing source precedence.

Regression: `test/display-idle-browser.test.mjs` exercises actual page assets
with all network calls intercepted, and
`test/mpd-now-playing-transport.test.mjs` exercises the MPD transport helper
for completion, pause, resume, cold queue, and non-MPD ownership.
`test/now-playing-mpd-transport.routes.test.mjs` starts the actual local
`/now-playing` route against fake MPD and metadata endpoints to cover completion,
pause, resume, and a genuine MPD protocol failure. No live playback is used.
Deployment is separate.
