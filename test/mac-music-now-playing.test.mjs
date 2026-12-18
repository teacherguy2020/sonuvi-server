import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { createMacMusicNowPlaying, requestedMacMusicCover } from '../src/lib/mac-music-now-playing.mjs';
import { projectMoodePlaybackState } from '../src/lib/moode-playback-state.mjs';
import { registerConfigMoodeAudioInfoRoutes } from '../src/routes/config.moode-audio-info.routes.mjs';
import { registerArtRoutes } from '../src/routes/art.routes.mjs';

test('private Mac Music snapshot projects current art and expires with the receiver', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-mac-music-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'snapshot.json');
  const cover = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'green' } }).jpeg().toBuffer();
  await fs.writeFile(file, JSON.stringify({
    version: 1, ownsCavalli: true, outputSampleRateHz: 192000, outputFormat: 'S32_LE', channels: 2,
    state: 'play', title: 'Fixture', artist: 'Example', persistentId: '0123456789ABCDEF',
    coverBase64: cover.toString('base64'),
    elapsedSec: 32.5, durationSec: 166, rating100: 80, ratingIsUser: true, favorited: true,
    mediaKind: 'Apple Lossless audio file', sourceSampleRateHz: 96000, sourceBitrateKbps: 2050,
    albumArtist: 'Example', composer: 'Composer', genre: 'Jazz', trackNumber: 3,
  }));

  // Filesystem mtimes may round ahead of Date.now() by a millisecond; keep
  // this fixture inside the receiver's allowed freshness window.
  let now = Date.now() + 1_000;
  const read = createMacMusicNowPlaying(file, { now: () => now });
  const current = read();
  assert.equal(current.payload.isMacMusic, true);
  assert.equal(projectMoodePlaybackState(current.payload).isMacMusic, true);
  assert.equal(current.payload.displayTitle, 'Fixture');
  assert.equal(current.payload.outputSampleRateHz, 192000);
  assert.equal(current.payload.sourceSampleRateHz, 96000);
  assert.equal(current.payload.elapsed, current.payload.elapsedSec);
  assert.equal(current.payload.duration, current.payload.durationSec);
  assert.equal(current.payload.rating, 4);
  assert.equal(current.payload.ratingKind, 'user');
  assert.equal(current.payload.ratingDisabled, true);
  assert.equal(current.payload.isFavorite, true);
  assert.equal(current.payload.favoriteDisabled, true);
  assert.equal(current.payload.ratingFile, undefined);
  assert.equal(current.payload.nextUpAvailable, false);
  assert.deepEqual(current.cover, cover);
  assert.equal(requestedMacMusicCover({ v: current.payload.displayArtUrl }), current.coverId);
  assert.doesNotMatch(JSON.stringify(current.payload), /coverBase64|0123456789ABCDEF/);

  const routes = new Map();
  registerArtRoutes({ get: (name, handler) => routes.set(name, handler) }, {
    getMacMusicNowPlaying: read,
  });
  const res = {
    status(value) { this.code = value; return this; },
    set() {},
    send(value) { this.bytes = value; return this; },
    end() {},
  };
  await routes.get('/art/current.jpg')({ query: { v: current.payload.displayArtUrl } }, res);
  assert.equal(res.code, 200);
  assert.deepEqual(res.bytes, cover);

  registerConfigMoodeAudioInfoRoutes({ get: (name, handler) => routes.set(name, handler) }, {
    requireTrackKey: () => true,
    getMacMusicNowPlaying: read,
    readMoodeAudioInfoSnapshot: async () => assert.fail('MPD audio info must be skipped while Music owns the DAC'),
  });
  const audioRes = {
    ...res,
    json(body) { this.body = body; return this; },
  };
  await routes.get('/config/moode/audio-info')({ query: { view: 'both', diagnostics: '1' } }, audioRes);
  assert.equal(audioRes.body.playback.source, 'mac-music');
  assert.equal(audioRes.body.diagnostics.sourceFormat.sampleRateHz, 96000);
  assert.equal(audioRes.body.diagnostics.sourceFormat.measured, false);
  assert.equal(audioRes.body.diagnostics.hardwareOutput.sampleRateHz, 192000);
  assert.equal(audioRes.body.diagnostics.hardwareOutput.bitDepth, undefined);
  assert.match(audioRes.body.rows.find(row => row.key === 'Output format').value, /192 kHz, 2ch \(S32_LE\)/);
  assert.ok(audioRes.body.sections['Input / Output'].length);

  now += 8001;
  assert.equal(read(), null);
  await routes.get('/art/current.jpg')({ query: { v: current.payload.displayArtUrl } }, res);
  assert.equal(res.code, 404);
});

test('Mac Music retains ownership across verified Cavalli PCM rates', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-mac-music-rates-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'snapshot.json');
  const snapshot = {
    version: 1, ownsCavalli: true, outputFormat: 'S32_LE', channels: 2,
    state: 'play', title: 'Fixture', persistentId: '0123456789ABCDEF',
  };
  const now = () => Date.now() + 1_000;
  for (const rate of [44100, 48000, 88200, 96000, 176400, 192000]) {
    await fs.writeFile(file, JSON.stringify({ ...snapshot, outputSampleRateHz: rate }));
    const read = createMacMusicNowPlaying(file, { now });
    assert.equal(read()?.payload?.outputSampleRateHz, rate);
  }
  for (const invalid of [{ outputSampleRateHz: 384000 }, { outputFormat: 'SPECIAL' }, { ownsCavalli: false }]) {
    await fs.writeFile(file, JSON.stringify({ ...snapshot, outputSampleRateHz: 192000, ...invalid }));
    const read = createMacMusicNowPlaying(file, { now });
    assert.equal(read(), null);
  }
});
