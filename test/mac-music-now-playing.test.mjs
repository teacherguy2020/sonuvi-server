import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { createMacMusicNowPlaying, requestedMacMusicCover } from '../src/lib/mac-music-now-playing.mjs';
import { projectMoodePlaybackState } from '../src/lib/moode-playback-state.mjs';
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
  }));

  let now = Date.now();
  const read = createMacMusicNowPlaying(file, { now: () => now });
  const current = read();
  assert.equal(current.payload.isMacMusic, true);
  assert.equal(projectMoodePlaybackState(current.payload).isMacMusic, true);
  assert.equal(current.payload.displayTitle, 'Fixture');
  assert.equal(current.payload.outputSampleRateHz, 192000);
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

  now += 8001;
  assert.equal(read(), null);
  await routes.get('/art/current.jpg')({ query: { v: current.payload.displayArtUrl } }, res);
  assert.equal(res.code, 404);
});
