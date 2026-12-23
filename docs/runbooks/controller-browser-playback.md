# Paired browser playback

> **Qobuz/PiBuZ retired (2026-12-23).** Server no longer provides Qobuz/PiBuZ setup, discovery/status, playback observation/control, queue, artwork, or account features. Legacy settings and stored records are retained but inert. Any Qobuz/PiBuZ route, identifier, topology, or test mentioned below is historical evidence, not a supported offer. Generic UPnP/OpenHome remains supported independently.


The paired HTTPS controller dispatches bounded transport commands through the web gateway to the loopback API. Play/pause, next/previous, stop, seek, repeat, and shuffle preserve the existing moOde adapter and Qobuz ownership checks. The browser never needs the Track Key or a direct insecure moOde request. Cookie, exact Origin/Host, CSRF, JSON schema and API-side dispatch checks remain mandatory. Administrative and queue replacement operations are not opened by this change.

The tablet confirms successful transport responses and shows a retry/pairing error on failures. The existing volume widget is specifically for Echo Link in Alexa mode, not a general moOde volume slider. This patch neither enables Echo Link nor changes amplifier or MPD volume.

Verification: `node --test test/controller-playback.test.mjs test/controller-gateway.test.mjs`. Hardware acceptance must separately verify the deployed VM and physical moOde state.
