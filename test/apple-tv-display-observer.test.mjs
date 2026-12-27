import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createMobileSessionToken } from '../src/lib/mobile-auth.mjs';
import {
  APPLE_TV_DISPLAY_PATH, createAppleTvDisplayObserver, registerAppleTvDisplayPublisher,
} from '../src/lib/apple-tv-display-observer.mjs';
import { createDisplayPlaybackObserver } from '../src/lib/display-playback-observer.mjs';
import { displayState } from '../src/routes/hyperpixel.routes.mjs';

test('only the pinned, paired Apple TV can publish; playback is read-only, revocable and leased', async t => {
  const secret = 'apple-tv-display-test-secret';
  const deviceId = 'device-tv';
  let now = 0;
  let revoked = false;
  const sessionRegistry = { accepts: claims => !revoked && claims.sid === 'live-session' };
  const observer = createAppleTvDisplayObserver({ deviceId, sessionRegistry, now: () => now });
  const disabled = createAppleTvDisplayObserver({ deviceId: '', sessionRegistry });
  assert.equal(disabled.enabled(), false);
  const app = express();
  app.use(express.json({ limit: '8kb' }));
  registerAppleTvDisplayPublisher(app, { observer, enabled: true, secret, sessionRegistry });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + APPLE_TV_DISPLAY_PATH;
  const token = (deviceId, sessionId = 'live-session') => createMobileSessionToken({ secret, deviceId, sessionId });
  const post = async (body, bearer = token(deviceId)) => (await fetch(url, { method: 'POST', headers: {
    'Content-Type': 'application/json', ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
  }, body: JSON.stringify(body) })).status;
  const active = { itemId: 'song-1', state: 'play', title: ' TV song ', artist: 'Artist', duration: 120, elapsed: 999 };
  assert.equal(await post(active, ''), 401);
  assert.equal(await post(active, token('another-device')), 403);
  assert.equal(await post(active, token(deviceId, 'expired-session')), 401);
  assert.equal(await post({ ...active, artworkUrl: 'http://example.test/cover' }), 400);
  assert.equal(await post({ ...active, title: ' ' }), 400);
  assert.equal(await post(active), 204);
  const denon = { state: 'play', title: 'Denon', displayProvider: 'openhome' };
  const fallback = createDisplayPlaybackObserver({
    readLocal: async () => ({ state: 'pause', title: 'moOde' }),
    readAppleTv: () => observer.sample(),
    openHome: { sample: async () => denon }, now: () => now,
  });
  let projection = await fallback.sample();
  assert.equal(projection.displayProvider, 'apple-tv');
  assert.equal(projection.displayReadOnly, true);
  assert.equal(projection.elapsed, 120);
  assert.equal(displayState(projection).title, 'TV song');
  assert.equal(displayState(projection).art, '');
  now = 11999;
  assert.equal((await fallback.sample()).title, 'TV song');
  now = 12000;
  assert.equal(await fallback.sample(), denon);
  assert.equal(await post({ ...active, title: 'TV next track' }), 204);
  assert.equal((await fallback.sample()).title, 'TV next track');
  assert.equal(await post({ state: 'pause' }), 204);
  assert.equal(await fallback.sample(), denon);
  assert.equal(await post(active), 204);
  revoked = true;
  assert.equal(await fallback.sample(), denon);
});

test('an unconfigured endpoint is unavailable even with a paired credential', async t => {
  const app = express();
  const sessionRegistry = { accepts: () => true };
  registerAppleTvDisplayPublisher(app, {
    enabled: true, sessionRegistry, secret: 'test-secret',
    observer: createAppleTvDisplayObserver({ deviceId: '', sessionRegistry }),
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const token = createMobileSessionToken({ secret: 'test-secret', deviceId: 'device-tv', sessionId: 'live-session' });
  const response = await fetch('http://127.0.0.1:' + server.address().port + APPLE_TV_DISPLAY_PATH, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token },
  });
  assert.equal(response.status, 404);
});
