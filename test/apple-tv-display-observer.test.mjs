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

test('negotiates catalog artwork without changing JSON; cover routes and frames use only the active lease', async t => {
  const { registerHyperPixelRoutes } = await import('../src/routes/hyperpixel.routes.mjs');
  const { validControllerTarget } = await import('../src/lib/controller-browser-dispatch.mjs');
  const sharp = (await import('sharp')).default;
  const cover = await sharp({create: {width: 20, height: 20, channels: 3, background: '#cc2222'}}).jpeg().toBuffer();
  let now = 0;
  const secret = 'test-secret', deviceId = 'device-tv', sessionId = 'live-session';
  const id = 'trk_' + 'a'.repeat(32);
  const unknown = 'trk_' + 'b'.repeat(32);
  const sessionRegistry = { accepts: () => true };
  const resolved = [];
  let delay;
  const observer = createAppleTvDisplayObserver({ deviceId, sessionRegistry, now: () => now, resolveCover: async value => {
    resolved.push(value);
    if (delay) await delay;
    return value === id ? { body: cover, contentType: 'image/jpeg' } : null;
  } });
  const app = express();
  app.use(express.json());
  app.get('/config/runtime', (_req, res) => res.json({}));
  app.get('/art/current.jpg', () => assert.fail('Apple TV cannot use moOde current art'));
  registerAppleTvDisplayPublisher(app, { observer, enabled: true, secret, sessionRegistry });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const {port} = server.address();
  const origin = 'http://127.0.0.1:' + port;
  const browser = {'x-test-display': 'authorized'};
  registerHyperPixelRoutes(app, {port, authorizeControllerDispatch: req => req.get('x-test-display') === 'authorized',
    getPlayback: () => observer.sample(), getAppleTvCover: data => observer.readCover(data)});
  const active = { state: 'play', itemId: 'playing-1', title: 'TV song' };
  const post = (body, catalog, device = deviceId) => fetch(origin + APPLE_TV_DISPLAY_PATH, {method: 'POST', headers: {
    Authorization: 'Bearer ' + createMobileSessionToken({secret, deviceId: device, sessionId}),
    'Content-Type': 'application/json', ...(catalog ? {'Sonuvi-Display-Catalog-Id': catalog} : {}),
  }, body: JSON.stringify(body)});
  const old = await post(active);
  assert.equal(old.status, 204);
  assert.equal(old.headers.get('Sonuvi-Display-Artwork'), 'catalog-id-v1');
  assert.equal(observer.sample().suppressArt, true);
  assert.equal((await post(active, id, 'wrong-device')).headers.has('Sonuvi-Display-Artwork'), false);
  assert.equal((await post(active, 'http://example.invalid/cover')).status, 204);
  assert.equal(observer.sample().suppressArt, true);
  assert.deepEqual(resolved, []);
  assert.equal((await post(active, id)).status, 204);
  const first = observer.sample().displayArtUrl;
  assert.ok(validControllerTarget(first));
  assert.ok(!JSON.stringify(observer.sample()).includes(id));
  assert.equal((await fetch(origin + first)).status, 403);
  assert.equal((await fetch(origin + first + '&url=other', {headers: browser})).status, 404);
  const protectedCover = await fetch(origin + first, {headers: browser});
  assert.equal(protectedCover.status, 200);
  assert.deepEqual(Buffer.from(await protectedCover.arrayBuffer()), cover);
  const png = await fetch(origin + '/display/hyperpixel.png', {headers:browser});
  const pixels = await sharp(Buffer.from(await png.arrayBuffer())).raw().toBuffer();
  assert.ok(pixels[(300 * 720 + 360) * 3] > 175, 'HyperPixel has the red catalog cover');
  await post({...active, elapsed: 5}, id);
  assert.equal(observer.sample().displayArtUrl, first, 'heartbeat keeps version and cache');
  assert.deepEqual(resolved, [id]);
  await post({...active, itemId: 'different'}, unknown);
  const second = observer.sample().displayArtUrl;
  assert.notEqual(second, first);
  assert.equal((await fetch(origin + first, {headers: browser})).status, 404);
  assert.equal((await fetch(origin + second, {headers: browser})).status, 404);
  assert.equal(observer.sample().title, 'TV song');
  let release;
  delay = new Promise(resolve => { release = resolve; });
  await post({...active, itemId: 'late'}, id);
  const late = observer.readCover(observer.sample());
  await Promise.resolve();
  await post({state: 'pause'}, id);
  release();
  assert.equal(await late, null, 'late cover cannot outlive pause');
  await post(active, id);
  const expiry = observer.sample().displayArtUrl;
  now = 12000;
  assert.equal((await fetch(origin + expiry, {headers: browser})).status, 404);
});
