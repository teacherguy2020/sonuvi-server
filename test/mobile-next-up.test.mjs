import assert from 'node:assert/strict';
import test from 'node:test';

import { registerMobileRoutes } from '../src/routes/mobile.routes.mjs';

function createApp() {
  const routes = new Map();
  return {
    routes,
    get(path, handler) { routes.set(`GET ${path}`, handler); },
    post(path, handler) { routes.set(`POST ${path}`, handler); },
    delete(path, handler) { routes.set(`DELETE ${path}`, handler); },
  };
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    end() { return this; },
  };
}

function request(overrides = {}) {
  return {
    headers: {},
    query: {},
    params: {},
    body: {},
    protocol: 'https',
    get(name) { return name.toLowerCase() === 'host' ? 'now-playing.tailnet.test' : ''; },
    ...overrides,
  };
}

function fixtureIndex() {
  return {
    builtAt: '2026-09-29T00:00:00.000Z',
    tracks: [
      {
        file: 'USB/SamsungMoode/Test Album/02 - Second.flac',
        artist: 'Test Artist',
        albumArtist: 'Test Artist',
        album: 'Test Album',
        title: 'Second',
        track: '2',
        genre: 'Test',
        durationSec: 234,
        mbTrackId: 'track-two',
        mbAlbumId: 'album-one',
        mbArtistId: 'artist-one',
      },
    ],
  };
}

function registerFixture(fetchInternalJson, overrides = {}) {
  const app = createApp();
  registerMobileRoutes(app, {
    enabled: true,
    apiSecret: 'api-secret-for-test',
    trackIdSecret: 'track-secret-for-test',
    enrollmentCode: 'one-time-code',
    getBrowseIndex: async () => fixtureIndex(),
    fetchInternalJson,
    serveArtworkForTrack: async () => {},
    ...overrides,
  });
  return app;
}

async function sessionHeaders(app) {
  const response = createResponse();
  await app.routes.get('POST /v1/mobile/session')?.(request({
    headers: { 'x-mobile-enrollment-code': 'one-time-code' },
    body: { deviceId: 'iphone-brian' },
  }), response);
  assert.equal(response.statusCode, 200);
  return { authorization: `Bearer ${response.body.accessToken}` };
}

test('mobile Next Up returns the normal MPD successor as a safe canonical item', async () => {
  const app = registerFixture(async (pathname) => {
    if (pathname === '/now-playing') {
      return { ok: true, json: { modeActive: false } };
    }
    if (pathname === '/alexa/was-playing') {
      return { ok: true, json: { wasPlaying: { modeActive: false } } };
    }
    if (pathname === '/alexa/now-playing?maxAgeMs=21600000') {
      return { ok: true, json: { fresh: false, nowPlaying: { modeActive: false } } };
    }
    if (pathname === '/next-up') {
      return {
        ok: true,
        json: {
          ok: true,
          source: 'mpd-next',
          next: {
            title: 'Second',
            artist: 'Test Artist',
            album: 'Test Album',
            file: 'USB/SamsungMoode/Test Album/02 - Second.flac',
            artUrl: 'https://now-playing.tailnet.test/art/second.jpg',
            isStream: false,
          },
        },
      };
    }
    throw new Error(`unexpected internal route ${pathname}`);
  });
  const headers = await sessionHeaders(app);
  const response = createResponse();
  await app.routes.get('GET /v1/mobile/next-up')?.(request({ headers }), response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.body.ok, true);
  assert.equal(response.body.alexaMode, false);
  assert.equal(response.body.source, 'mpd-next');
  assert.equal(response.body.next.title, 'Second');
  assert.match(response.body.next.track.id, /^trk_/);
  assert.match(response.body.next.artworkUrl, /\/v1\/mobile\/artwork\/trk_/);
  assert.doesNotMatch(JSON.stringify(response.body), /SamsungMoode|Second\.flac/);
});

test('mobile Next Up follows the Alexa successor contract while Alexa Mode is active', async () => {
  const app = registerFixture(async (pathname) => {
    if (pathname === '/now-playing') {
      return { ok: true, json: { modeActive: true, alexaMode: true } };
    }
    if (pathname === '/alexa/next-up') {
      return {
        ok: true,
        json: {
          ok: true,
          source: 'alexa-enqueue',
          next: {
            title: 'Alexa successor',
            artist: 'Alexa Artist',
            file: 'https://stream.example.test/alexa-successor',
            artUrl: '/art/current.jpg',
            isStream: true,
          },
        },
      };
    }
    throw new Error(`unexpected internal route ${pathname}`);
  });
  const headers = await sessionHeaders(app);
  const response = createResponse();
  await app.routes.get('GET /v1/mobile/next-up')?.(request({ headers }), response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.alexaMode, true);
  assert.equal(response.body.source, 'alexa-enqueue');
  assert.equal(response.body.next.title, 'Alexa successor');
  assert.equal(response.body.next.isStream, true);
  assert.match(response.body.next.artworkUrl, /\/v1\/mobile\/home\/artwork\//);
  assert.doesNotMatch(JSON.stringify(response.body), /stream\.example\.test/);
});

test('mobile Next Up renders a normal radio successor as station-only metadata', async () => {
  const currentFile = 'https://knkx-live-a.edge.audiocdn.com/6285_256k';
  const nextFile = 'https://absolut-musicxl.live-sm.absolutradio.de/absolut-musicxl/stream/mp3';
  const app = registerFixture(async (pathname) => {
    if (pathname === '/now-playing') {
      return { ok: true, json: { modeActive: false } };
    }
    if (pathname === '/alexa/was-playing') {
      return { ok: true, json: { wasPlaying: { modeActive: false } } };
    }
    if (pathname === '/alexa/now-playing?maxAgeMs=21600000') {
      return { ok: true, json: { fresh: false, nowPlaying: { modeActive: false } } };
    }
    if (pathname === '/next-up') {
      return {
        ok: true,
        json: {
          ok: true,
          source: 'mpd-next',
          next: {
            title: 'James - Laid',
            artist: '',
            album: '',
            file: nextFile,
            artUrl: 'https://now-playing.tailnet.test/art/current.jpg',
            isStream: true,
            isRadio: true,
          },
        },
      };
    }
    if (pathname === '/config/diagnostics/queue') {
      return {
        ok: true,
        json: {
          items: [
            { position: 1, file: currentFile, stationName: 'Jazz24' },
            { position: 2, file: nextFile, stationName: 'Absolut musicXL' },
          ],
        },
      };
    }
    throw new Error(`unexpected internal route ${pathname}`);
  }, {
    mpdQueryRaw: async (command) => {
      if (command === 'playlistinfo') {
        return `OK MPD 0.23.15\nfile: ${currentFile}\nname: Radio\ntitle: Happy Belated\npos: 0\nid: 44\nfile: ${nextFile}\nname: Radio\ntitle: James - Laid\nartist: James\npos: 1\nid: 45\nOK\n`;
      }
      if (command === 'status') {
        return 'state: play\nsong: 0\nsongid: 44\nplaylistlength: 2\nOK\n';
      }
      return 'OK\n';
    },
  });
  const headers = await sessionHeaders(app);
  const response = createResponse();
  await app.routes.get('GET /v1/mobile/next-up')?.(request({ headers }), response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.next.title, 'Absolut musicXL');
  assert.equal(response.body.next.artist, null);
  assert.equal(response.body.next.album, null);
  assert.equal(response.body.next.stationName, 'Absolut musicXL');
  assert.equal(response.body.next.isRadio, true);
  assert.match(response.body.next.artworkUrl, /\/v1\/mobile\/home\/artwork\//);
  assert.equal(response.body.next.stationLogoUrl, response.body.next.artworkUrl);
  assert.doesNotMatch(JSON.stringify(response.body), /James - Laid|absolut-musicxl/);
});

test('mobile Next Up requires the bearer mobile session', async () => {
  const app = registerFixture(async () => ({ ok: true, json: {} }));
  const response = createResponse();
  await app.routes.get('GET /v1/mobile/next-up')?.(request(), response);
  assert.equal(response.statusCode, 401);
});

test('Mac Music now playing bypasses MPD queue and exposes display-only ratings', async () => {
  const calls = [];
  const app = registerFixture(async (pathname) => {
    calls.push(pathname);
    return { ok: true, json: {
      source: 'mac-music', isMacMusic: true, title: 'Music track', state: 'play',
      elapsedSec: 42.25, durationSec: 187, rating: 4, ratingKind: 'user',
      isFavorite: true, outputSampleRateHz: 192000, outputChannels: 2, outputFormat: 'S32_LE',
    } };
  }, {
    mpdQueryRaw: async (command) => { calls.push(command); },
    fetchInternalRequest: async (pathname) => { calls.push(pathname); },
  });
  const headers = await sessionHeaders(app);
  const response = createResponse();
  await app.routes.get('GET /v1/mobile/now-playing')(request({ headers }), response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.source, 'mac-music');
  assert.equal(response.body.elapsedSec, 42.25);
  assert.equal(response.body.durationSec, 187);
  assert.equal(response.body.rating, 4);
  assert.equal(response.body.isFavorite, true);
  assert.equal(response.body.ratingDisabled, true);
  assert.equal(response.body.favoriteDisabled, true);
  assert.deepEqual(response.body.controls.allowed, []);
  assert.equal(response.body.outputFormat, 'S32_LE');

  await app.routes.get('GET /v1/mobile/next-up')(request({ headers }), response);
  assert.deepEqual(response.body, { ok: true, source: 'mac-music', available: false, next: null });
  await app.routes.get('POST /v1/mobile/now-playing/favorite')(request({ headers, body: { favorite: false } }), response);
  assert.equal(response.body.disabled, true);
  assert.deepEqual(calls, ['/now-playing', '/now-playing', '/now-playing']);
});

test('mobile Now Playing reports the active Echo track and its catalog artwork', async () => {
  for (const fresh of [true, false]) {
    const app = registerFixture(async (pathname) => {
      if (pathname === '/alexa/was-playing') {
        return { ok: true, json: { fresh, nowPlaying: {
          playbackTarget: 'echo', active: true, state: 'play', title: 'Second',
          file: fixtureIndex().tracks[0].file,
        } } };
      }
      return { ok: true, json: { state: 'pause', title: 'MPD placeholder' } };
    });
    const response = createResponse();
    await app.routes.get('GET /v1/mobile/now-playing')(request({ headers: await sessionHeaders(app) }), response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.source, fresh ? 'alexa' : 'mpd');
    assert.equal(response.body.title, fresh ? 'Second' : 'MPD placeholder');
    if (fresh) {
      assert.ok(response.body.artworkUrl);
      assert.equal(response.body.artworkUrl, response.body.track.artworkUrl);
    }
  }
});
