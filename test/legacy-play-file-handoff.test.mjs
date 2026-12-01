import assert from 'node:assert/strict';
import test from 'node:test';
import { createLegacyPlayFileHandler } from '../src/routes/legacy-play-file.routes.mjs';
import { createControllerDispatchAuthorizer } from '../src/lib/controller-browser-dispatch.mjs';
import { createMobileSessionToken } from '../src/lib/mobile-auth.mjs';

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}
function request(body, headers = {}) { return { body, headers, method: 'POST', path: '/mpd/play-file', originalUrl: '/mpd/play-file', socket: { remoteAddress: '127.0.0.1' } }; }

// This is the production-extracted route handler, with its production guard
// dependencies mocked at the boundary rather than duplicating route logic.
test('paired Home podcast play-file releases Alexa before moOde play_item', async () => {
  const calls = [];
  const route = createLegacyPlayFileHandler({
    authorizeControllerDispatch: createControllerDispatchAuthorizer({ secret: 'unused', apiSecret: 'controller-fixture-secret' }),
    requireTrackKey: () => { throw new Error('Home dispatch must not consume Track Key fallback'); },
    releaseAlexaForHomePlayback: async () => { calls.push('release'); },
    fetchImpl: async (url) => { calls.push(`fetch:${url}`); return { ok: true }; },
    moodeBaseUrl: 'http://moode.test',
  });
  const res = response();
  const token = createMobileSessionToken({ secret: 'controller-fixture-secret', deviceId: 'controller-fixture' });
  await route(request({ file: 'Podcasts/show/episode.mp3' }, { 'x-sonuvi-controller-dispatch': 'mobile-session', authorization: `Bearer ${token}` }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls, ['release', 'fetch:http://moode.test/command/?cmd=play_item%20Podcasts%2Fshow%2Fepisode.mp3']);
});

test('Home play-file validates first and fails closed without play_item when release fails', async () => {
  let releases = 0;
  let fetched = 0;
  const route = createLegacyPlayFileHandler({
    authorizeControllerDispatch: () => true,
    requireTrackKey: () => true,
    releaseAlexaForHomePlayback: async () => { releases++; throw new Error('Alexa stop webhook failed'); },
    fetchImpl: async () => { fetched++; },
    moodeBaseUrl: 'http://moode.test',
  });
  const invalid = response();
  await route(request({}), invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(releases, 0);
  assert.equal(fetched, 0);
  const failed = response();
  await route(request({ file: 'Podcasts/show/episode.mp3' }), failed);
  assert.equal(failed.statusCode, 500);
  assert.match(failed.body.error, /Alexa stop webhook failed/);
  assert.equal(releases, 1);
  assert.equal(fetched, 0);
});

test('legacy Alexa API payload remains Track-Key compatibility bypass', async () => {
  let releases = 0;
  let fetched = 0;
  const route = createLegacyPlayFileHandler({
    authorizeControllerDispatch: () => false,
    requireTrackKey: req => req.headers['x-track-key'] === 'alexa-track-key',
    releaseAlexaForHomePlayback: async () => { releases++; },
    fetchImpl: async () => { fetched++; return { ok: true }; },
    moodeBaseUrl: 'http://moode.test',
  });
  const res = response();
  // Matches alexa/lib/api.js apiPlayFile: x-track-key plus { file }, with no
  // caller-controlled Home/intent marker.
  await route(request({ file: 'USB/Library/song.flac' }, { 'x-track-key': 'alexa-track-key' }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(releases, 0);
  assert.equal(fetched, 1);
});
