import assert from 'node:assert/strict';
import test from 'node:test';

import { enrichQueueSourceAudio, registerConfigDiagnosticsRoutes } from '../src/routes/config.diagnostics.routes.mjs';

function createApp() {
  const routes = new Map();
  return {
    routes,
    get(path, handler) { routes.set(`GET ${path}`, handler); },
    post(path, handler) { routes.set(`POST ${path}`, handler); },
  };
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    setHeader() {},
    set() {},
    end() {},
  };
}

test('queue source audio enrichment exposes only verified local source metadata', async () => {
  const localHiRes = 'USB/SamsungMoode/Music/hi-res.flac';
  const localLowRes = 'USB/SamsungMoode/Music/cd-quality.flac';
  const stream = 'https://radio.example.test/live';
  const calls = [];
  const items = [
    { file: localHiRes, isStream: false },
    { file: localLowRes, isStream: false },
    { file: stream, isStream: true },
    { file: 'USB/SamsungMoode/Music/missing.flac', isStream: false },
  ];

  const enriched = await enrichQueueSourceAudio(items, async (file) => {
    calls.push(file);
    if (file === localHiRes) return { sampleRateHz: 48000, bitDepth: 24, channels: 2 };
    if (file === localLowRes) return { sampleRateHz: 96000, bitDepth: 16, channels: 2 };
    return null;
  });

  assert.deepEqual(calls, [localHiRes, localLowRes, 'USB/SamsungMoode/Music/missing.flac']);
  assert.deepEqual(enriched[0].sourceAudio, { sampleRateHz: 48000, bitDepth: 24, channels: 2 });
  assert.deepEqual(enriched[1].sourceAudio, { sampleRateHz: 96000, bitDepth: 16, channels: 2 });
  assert.equal(Object.hasOwn(enriched[2], 'sourceAudio'), false);
  assert.equal(Object.hasOwn(enriched[3], 'sourceAudio'), false);
});

test('diagnostics playback sends moOde toggle_play_pause and rejects hidden command errors', async () => {
  const app = createApp();
  registerConfigDiagnosticsRoutes(app, {
    requireTrackKey: () => true,
    getRatingForFile: async () => null,
    setRatingForFile: async () => {},
    getAlexaWasPlaying: () => null,
    clearAlexaWasPlayingState: async () => {},
    setAlexaModeState: async () => null,
    getYoutubeNowPlayingHint: () => null,
    getYoutubeQueueHint: () => null,
    runMpc: async () => ({ stdout: '[paused]\n' }),
  });

  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response('{"state":"play"}', { status: 200 });
  };

  try {
    const response = createResponse();
    await app.routes.get('POST /config/diagnostics/playback')?.({
      headers: {},
      body: { action: 'toggle' },
      query: {},
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.command, 'toggle_play_pause');
    assert.match(calls[0], /cmd=toggle_play_pause$/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('diagnostics playback rejects MPD controls while Qobuz owns the renderer', async () => {
  const app = createApp();
  registerConfigDiagnosticsRoutes(app, {
    requireTrackKey: () => true,
    getRatingForFile: async () => null,
    setRatingForFile: async () => {},
    getAlexaWasPlaying: () => null,
    clearAlexaWasPlayingState: async () => {},
    setAlexaModeState: async () => null,
    getYoutubeNowPlayingHint: () => null,
    getYoutubeQueueHint: () => null,
    getQobuzNowPlaying: async () => ({ active: true, source: 'qobuz-connect', state: 'play' }),
  });

  const response = createResponse();
  await app.routes.get('POST /config/diagnostics/playback')?.({
    headers: {},
    body: { action: 'repeat-mode', mode: 'all' },
    query: {},
  }, response);

  assert.equal(response.statusCode, 409);
  assert.equal(response.body.ok, false);
  assert.equal(response.body.unavailable, true);
  assert.equal(response.body.source, 'qobuz-connect');
  assert.match(response.body.error, /Qobuz Connect/);
});

test('diagnostics playback selects exact MPD repeat modes and reads them back', async () => {
  const app = createApp();
  const state = { random: 'off', repeat: 'off', single: 'off' };
  const calls = [];
  registerConfigDiagnosticsRoutes(app, {
    requireTrackKey: () => true,
    getRatingForFile: async () => null,
    setRatingForFile: async () => {},
    getAlexaWasPlaying: () => null,
    clearAlexaWasPlayingState: async () => {},
    setAlexaModeState: async () => null,
    getYoutubeNowPlayingHint: () => null,
    getYoutubeQueueHint: () => null,
    runMpc: async (args) => {
      calls.push(args);
      const command = args[2];
      if (command === 'single' || command === 'repeat') state[command] = args[3];
      if (command === 'status') {
        return {
          stdout: `random: ${state.random}\nrepeat: ${state.repeat}\nsingle: ${state.single}\n`,
        };
      }
      return { stdout: '' };
    },
  });
  const route = app.routes.get('POST /config/diagnostics/playback');

  for (const [mode, expectedCommands] of [
    ['off', [['single', 'off'], ['repeat', 'off'], ['status']]],
    ['all', [['single', 'off'], ['repeat', 'on'], ['status']]],
    ['one', [['repeat', 'on'], ['single', 'on'], ['status']]],
  ]) {
    const response = createResponse();
    await route({ headers: {}, body: { action: 'repeat-mode', mode }, query: {} }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, {
      ok: true,
      action: 'repeat-mode',
      mode,
      repeatMode: mode,
      randomOn: false,
      repeatOn: mode !== 'off',
      singleOn: mode === 'one',
      status: `random: off\nrepeat: ${mode === 'off' ? 'off' : 'on'}\nsingle: ${mode === 'one' ? 'on' : 'off'}\n`,
    });
    assert.deepEqual(calls.slice(-3).map((args) => args.slice(2)), expectedCommands);
  }

  const beforeInvalid = calls.length;
  const invalid = createResponse();
  await route({ headers: {}, body: { action: 'repeat-mode', mode: 'toggle' }, query: {} }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.body.code, 'REPEAT_MODE_INVALID');
  assert.equal(calls.length, beforeInvalid);
});

test('immutable Alexa diagnostics uses the protected environment without serializing its webhook', async (t) => {
  const app = createApp();
  const previousStateRoot = process.env.SONUVI_STATE_ROOT;
  const previousWebhook = process.env.ALEXA_ROUTE_WEBHOOK_URL;
  const protectedWebhook = 'https://private.example.invalid/alexa-start';
  process.env.SONUVI_STATE_ROOT = '/synthetic/sonuvi/shared';
  process.env.ALEXA_ROUTE_WEBHOOK_URL = protectedWebhook;
  t.after(() => {
    if (previousStateRoot === undefined) delete process.env.SONUVI_STATE_ROOT;
    else process.env.SONUVI_STATE_ROOT = previousStateRoot;
    if (previousWebhook === undefined) delete process.env.ALEXA_ROUTE_WEBHOOK_URL;
    else process.env.ALEXA_ROUTE_WEBHOOK_URL = previousWebhook;
  });

  registerConfigDiagnosticsRoutes(app, {
    requireTrackKey: () => true,
    getRatingForFile: async () => null,
    setRatingForFile: async () => {},
    getAlexaWasPlaying: () => null,
    clearAlexaWasPlayingState: async () => {},
    setAlexaModeState: async () => null,
    getYoutubeNowPlayingHint: () => null,
    getYoutubeQueueHint: () => null,
  });

  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return new Response('ok', { status: 200 });
  };
  try {
    const response = createResponse();
    await app.routes.get('POST /config/diagnostics/playback')?.({
      headers: {}, body: { action: 'routealexa' }, query: {},
    }, response);
    assert.equal(requestedUrl, protectedWebhook);
    assert.equal(response.body.webhookConfigured, true);
    assert.equal(JSON.stringify(response.body).includes(protectedWebhook), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('diagnostics adapter denies a protected Alexa write in rehearsal before fetch', async (t) => {
  const app = createApp();
  const previousMode = process.env.SONUVI_EXECUTION_MODE;
  const previousStateRoot = process.env.SONUVI_STATE_ROOT;
  const previousWebhook = process.env.ALEXA_ROUTE_WEBHOOK_URL;
  process.env.SONUVI_EXECUTION_MODE = 'rehearsal';
  process.env.SONUVI_STATE_ROOT = '/synthetic/sonuvi/shared';
  process.env.ALEXA_ROUTE_WEBHOOK_URL = 'https://private.example.invalid/alexa-start';
  t.after(() => {
    if (previousMode === undefined) delete process.env.SONUVI_EXECUTION_MODE;
    else process.env.SONUVI_EXECUTION_MODE = previousMode;
    if (previousStateRoot === undefined) delete process.env.SONUVI_STATE_ROOT;
    else process.env.SONUVI_STATE_ROOT = previousStateRoot;
    if (previousWebhook === undefined) delete process.env.ALEXA_ROUTE_WEBHOOK_URL;
    else process.env.ALEXA_ROUTE_WEBHOOK_URL = previousWebhook;
  });

  registerConfigDiagnosticsRoutes(app, {
    requireTrackKey: () => true,
    getRatingForFile: async () => null,
    setRatingForFile: async () => {},
    getAlexaWasPlaying: () => null,
    clearAlexaWasPlayingState: async () => {},
    setAlexaModeState: async () => null,
    getYoutubeNowPlayingHint: () => null,
    getYoutubeQueueHint: () => null,
  });

  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return new Response('unexpected', { status: 200 });
  };
  try {
    const response = createResponse();
    await app.routes.get('POST /config/diagnostics/playback')?.({
      headers: {}, body: { action: 'routealexa' }, query: {},
    }, response);
    assert.equal(response.statusCode, 500);
    assert.equal(fetchCalls, 0);
    assert.equal(response.body.error, 'This operation is disabled in Sonuvi rehearsal mode');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Home play waits for the shared Alexa release before sending moOde playback', async () => {
  const app = createApp();
  const events = [];
  let releaseCalls = 0;
  let resolveRelease;
  let inFlight = null;
  const releaseAlexaForHomePlayback = () => {
    if (inFlight) return inFlight;
    releaseCalls += 1;
    events.push('stop-webhook');
    inFlight = new Promise((resolve) => { resolveRelease = () => { events.push('output-enabled-readback'); resolve({ released: true }); }; });
    return inFlight;
  };
  registerConfigDiagnosticsRoutes(app, {
    requireTrackKey: () => true,
    getRatingForFile: async () => null,
    setRatingForFile: async () => {},
    getAlexaWasPlaying: () => null,
    clearAlexaWasPlayingState: async () => {},
    setAlexaModeState: async () => null,
    releaseAlexaForHomePlayback,
    getYoutubeNowPlayingHint: () => null,
    getYoutubeQueueHint: () => null,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    events.push(`moode:${String(url).includes('cmd=play') ? 'play' : 'other'}`);
    return new Response('ok', { status: 200 });
  };
  try {
    const route = app.routes.get('POST /config/diagnostics/playback');
    const first = createResponse();
    const second = createResponse();
    const one = route({ headers: {}, body: { action: 'play' }, query: {} }, first);
    const two = route({ headers: {}, body: { action: 'play' }, query: {} }, second);
    await Promise.resolve();
    assert.deepEqual(events, ['stop-webhook']);
    assert.equal(releaseCalls, 1);
    resolveRelease();
    await Promise.all([one, two]);
    assert.deepEqual(events, ['stop-webhook', 'output-enabled-readback', 'moode:play', 'moode:play']);
    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Home play stays local when Alexa mode is off and fails closed when release fails', async () => {
  const make = (releaseAlexaForHomePlayback) => {
    const app = createApp();
    registerConfigDiagnosticsRoutes(app, {
      requireTrackKey: () => true,
      getRatingForFile: async () => null,
      setRatingForFile: async () => {},
      getAlexaWasPlaying: () => null,
      clearAlexaWasPlayingState: async () => {},
      setAlexaModeState: async () => null,
      releaseAlexaForHomePlayback,
      getYoutubeNowPlayingHint: () => null,
      getYoutubeQueueHint: () => null,
    });
    return app.routes.get('POST /config/diagnostics/playback');
  };
  const originalFetch = globalThis.fetch;
  let moodeCalls = 0;
  globalThis.fetch = async () => { moodeCalls += 1; return new Response('ok', { status: 200 }); };
  try {
    const off = createResponse();
    await make(async () => ({ released: false }))({ headers: {}, body: { action: 'play' }, query: {} }, off);
    assert.equal(off.statusCode, 200);
    assert.equal(moodeCalls, 1);

    const failed = createResponse();
    await make(async () => { throw new Error('Alexa stop webhook returned HTTP 503; Home playback was not started'); })({ headers: {}, body: { action: 'play' }, query: {} }, failed);
    assert.equal(failed.statusCode, 500);
    assert.match(failed.body.error, /Alexa stop webhook returned HTTP 503/);
    assert.equal(moodeCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function physicalShuffleFixture({ files, headPosition = -1, random = 'off' }) {
  const queue = [...files];
  const commands = [];
  const app = createApp();
  const status = () => [
    headPosition >= 0 ? `fixture track\n[paused]\n#${headPosition + 1}/${queue.length}` : '',
    `random: ${random}`,
    'repeat: off',
  ].filter(Boolean).join('\n');
  registerConfigDiagnosticsRoutes(app, {
    requireTrackKey: () => true,
    getRatingForFile: async () => null,
    setRatingForFile: async () => {},
    getAlexaWasPlaying: () => null,
    clearAlexaWasPlayingState: async () => {},
    setAlexaModeState: async () => null,
    getYoutubeNowPlayingHint: () => null,
    getYoutubeQueueHint: () => null,
    runMpc: async (args) => {
      commands.push([...args]);
      const command = args[2];
      if (command === 'status') return { stdout: status() };
      if (args.includes('playlist')) return { stdout: `${queue.join('\n')}\n` };
      if (command === 'random') {
        random = args[3];
        return { stdout: '' };
      }
      if (command === 'move') {
        // mpc accepts 1-based positions and converts them to MPD's 0-based protocol.
        const source1 = Number(args[3]);
        const target1 = Number(args[4]);
        assert.ok(Number.isInteger(source1) && source1 >= 1, `invalid mpc source ${args[3]}`);
        assert.ok(Number.isInteger(target1) && target1 >= 1, `invalid mpc target ${args[4]}`);
        const [moved] = queue.splice(source1 - 1, 1);
        queue.splice(target1 - 1, 0, moved);
        return { stdout: '' };
      }
      throw new Error(`Unexpected mpc command: ${args.join(' ')}`);
    },
  });
  return { queue, commands, route: app.routes.get('POST /config/diagnostics/playback') };
}

async function invokePlayback(route, action) {
  const response = createResponse();
  await route({ headers: {}, body: { action }, query: {} }, response);
  return response;
}

test('physical shuffle uses 1-based mpc moves when stopped with no current track', async () => {
  const fixture = physicalShuffleFixture({ files: ['A', 'B', 'C'] });
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    const response = await invokePlayback(fixture.route, 'shufflequeue');
    assert.equal(response.statusCode, 200);
    assert.deepEqual(fixture.queue, ['B', 'C', 'A']);
    assert.deepEqual(
      fixture.commands.filter((args) => args[2] === 'move').map((args) => args.slice(2)),
      [['move', '2', '1'], ['move', '3', '2']],
    );
    assert.equal(response.body.randomOn, false);
  } finally {
    Math.random = originalRandom;
  }
});

test('physical shuffle preserves the playing prefix, handles duplicates, and undo restores exact order', async () => {
  const original = ['played', 'current', 'A', 'B', 'A', 'C'];
  const fixture = physicalShuffleFixture({ files: original, headPosition: 1, random: 'on' });
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    const shuffled = await invokePlayback(fixture.route, 'shuffle');
    assert.equal(shuffled.statusCode, 200);
    assert.deepEqual(fixture.queue, ['played', 'current', 'B', 'A', 'C', 'A']);
    assert.deepEqual(fixture.queue.slice(0, 2), original.slice(0, 2));
    assert.equal(shuffled.body.shuffledUpcoming, 4);
    assert.equal(shuffled.body.randomOn, false);
    assert.deepEqual(fixture.commands.filter((args) => args[2] === 'random').map((args) => args.slice(2)), [['random', 'off']]);

    const undone = await invokePlayback(fixture.route, 'undoshuffle');
    assert.equal(undone.statusCode, 200);
    assert.deepEqual(fixture.queue, original);
    assert.equal(undone.body.undoAvailable, false);
    assert.deepEqual(
      fixture.commands.filter((args) => args[2] === 'move').map((args) => args.slice(2)),
      [['move', '4', '3'], ['move', '6', '5'], ['move', '4', '3'], ['move', '6', '5']],
    );
  } finally {
    Math.random = originalRandom;
  }
});

test('physical shuffle rejects an insufficient queue before issuing a move', async () => {
  const fixture = physicalShuffleFixture({ files: ['only'] });
  const response = await invokePlayback(fixture.route, 'shuffle');
  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /Not enough queued tracks/);
  assert.equal(fixture.commands.some((args) => args[2] === 'move'), false);
});
