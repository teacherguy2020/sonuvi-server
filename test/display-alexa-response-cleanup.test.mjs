import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../scripts/index-ui.js', import.meta.url), 'utf8');
const start = source.indexOf('async function fetchAlexaPayload()');
const end = source.indexOf('let pendingFavorite =', start);
assert.ok(start >= 0 && end > start);
const helper = source.slice(start, end);
function client(response) {
  const requests = [];
  const run = vm.runInNewContext(helper + '\nfetchAlexaPayload;', {
    ALEXA_WAS_PLAYING_URL: 'https://sonuvi.local/alexa/now-playing',
    API_BASE: 'https://sonuvi.local',
    fetch: async (url, options) => { requests.push({ url, options }); return response; },
  });
  return { run, requests };
}

for (const status of [401, 404, 500]) {
  test(`optional Alexa HTTP ${status} releases each unread response body`, async () => {
    let cancelled = 0;
    const { run, requests } = client({ ok: false, status,
      body: { cancel: async () => { cancelled++; } },
      json: async () => { throw new Error('Error responses must not be parsed'); },
    });
    for (let i = 0; i < 12; i++) assert.equal(await run(), null);
    assert.equal(cancelled, 12);
    assert.equal(requests.length, 12);
    assert.ok(requests.every(r => r.url.startsWith('https://sonuvi.local/alexa/now-playing?')));
  });
}

test('body cancellation finishes before the fallback returns', async () => {
  let release;
  const { run } = client({ ok: false, body: { cancel: () => new Promise(resolve => { release = resolve; }) } });
  let finished = false;
  const pending = run().then(value => { finished = true; return value; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(finished, false);
  assert.equal(typeof release, 'function');
  release();
  assert.equal(await pending, null);
});

test('missing response body remains a harmless optional-endpoint miss', async () => {
  assert.equal(await client({ ok: false, body: null }).run(), null);
});

test('cancellation failure does not break normal playback fallback', async () => {
  const { run } = client({ ok: false, body: { cancel: async () => { throw new Error('Network closed'); } } });
  assert.equal(await run(), null);
});

test('successful active Alexa metadata still parses without cancelling its body', async () => {
  let parsed = 0, cancelled = 0;
  const { run } = client({ ok: true,
    body: { cancel: async () => { cancelled++; } },
    json: async () => { parsed++; return { fresh: true, wasPlaying: {
      modeActive: true, file: 'alexa:test', title: 'Example', artist: 'Artist', album: 'Album',
    } }; },
  });
  const result = await run();
  assert.equal(result.displayTitle, 'Example');
  assert.equal(result.displayArtist, 'Artist');
  assert.equal(result.alexaMode, true);
  assert.equal(parsed, 1);
  assert.equal(cancelled, 0);
});
