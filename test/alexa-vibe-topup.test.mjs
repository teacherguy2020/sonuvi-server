import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';

// The Alexa Lambda sources are CommonJS although the server package is ESM.
// Evaluate their exact source with the Lambda's CommonJS wrapper rather than
// changing their deployment module type solely for a regression test.
function loadAlexaCommonJs(relativePath) {
  const filename = fileURLToPath(new URL(relativePath, import.meta.url));
  const source = fs.readFileSync(filename, 'utf8');
  const module = { exports: {} };
  const wrapped = vm.runInThisContext(`(function (require, module, exports, __filename, __dirname) { ${source}\n})`, { filename });
  wrapped(createRequire(filename), module, module.exports, filename, path.dirname(filename));
  return module.exports;
}

const { createApiClient } = loadAlexaCommonJs('../alexa/lib/api.js');
const { createAudioHandlers } = loadAlexaCommonJs('../alexa/handlers/audio.js');

test('Vibe top-up handler leaves play omitted when it stages an append', async () => {
  const calls = [];
  const { AudioPlayerEventHandler } = createAudioHandlers({
    API_BASE: 'http://fixture',
    safeStr: (value) => String(value || ''),
    safeNum: (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback,
    decodeHtmlEntities: (value) => value,
    makeToken: () => 'unused',
    absolutizeMaybe: (value) => value,
    getEventType: () => 'AudioPlayer.PlaybackNearlyFinished',
    getAudioPlayerToken: () => 'vibe-token',
    getAudioOffsetMs: () => 0,
    parseTokenB64: () => ({ vibeMode: true }),
    advanceFromTokenIfNeeded: async () => ({ advanced: false }),
    rememberStop: () => {}, rememberIssuedStream: () => {}, setLastPlayedToken: () => {},
    recentlyEnqueuedToken: () => false, markEnqueuedToken: () => {}, enqueueAlreadyIssuedForPrevToken: () => false,
    ensureNowPlayingForEnqueue: async () => null,
    getStableNowPlayingSnapshot: async () => null,
    buildPlayEnqueue: () => null, buildPlayReplaceAll: () => null,
    apiSetWasPlaying: async () => {}, apiGetWasPlaying: async () => ({}), apiAlexaNaturalFinish: async () => {},
    apiVibeNowPlaying: async () => ({ tracks: [{ file: 'USB/Vibe/top-up.flac' }] }),
    apiQueueWizardApply: async (tracks, options) => { calls.push({ tracks, options }); },
  });
  const responseBuilder = { getResponse: () => ({}) };
  await AudioPlayerEventHandler.handle({ requestEnvelope: {}, responseBuilder });
  assert.deepEqual(calls, [{
    tracks: ['USB/Vibe/top-up.flac'],
    options: { mode: 'append', shuffle: false, keepNowPlaying: true },
  }]);
  assert.equal(Object.hasOwn(calls[0].options, 'play'), false);
});

test('Alexa queue API forwards an omitted play field unchanged', async (t) => {
  let received;
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      received = { method: request.method, path: request.url, body: JSON.parse(body) };
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const api = createApiClient({ API_BASE: `http://127.0.0.1:${port}`, TRACK_KEY: '', HTTP_TIMEOUT_MS: 1000 });
  await api.apiQueueWizardApply(['USB/Vibe/top-up.flac'], { mode: 'append', shuffle: false, keepNowPlaying: true });
  assert.deepEqual(received, {
    method: 'POST', path: '/config/queue-wizard/apply',
    body: { mode: 'append', tracks: ['USB/Vibe/top-up.flac'], shuffle: false, keepNowPlaying: true },
  });
  assert.equal(Object.hasOwn(received.body, 'play'), false);
});
