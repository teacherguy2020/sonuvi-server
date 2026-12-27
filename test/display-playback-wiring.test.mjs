import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('index and HyperPixel consume the shared display projection without changing legacy now-playing', async () => {
  const [ui, art, hyper, server, dispatch] = await Promise.all([
    read('scripts/index-ui.js'), read('scripts/now-playing-art.js'), read('src/routes/hyperpixel.routes.mjs'), read('moode-nowplaying-api.mjs'), read('src/lib/controller-browser-dispatch.mjs'),
  ]);
  assert.match(ui, /NOW_PLAYING_URL\s*=\s*`\$\{API_BASE\}\/display\/playback`/);
  assert.match(ui, /syncDisplayReadOnly\(data\)/);
  assert.match(ui, /displayReadOnly === true\) return/);
  assert.match(art, /data\?\.suppressArt === true/);
  assert.match(hyper, /getPlayback = null/);
  assert.match(hyper, /data\.suppressArt !== true/);
  assert.match(server, /app\.get\('\/display\/playback'/);
  assert.match(server, /getPlayback: \(\) => displayPlaybackObserver\.sample\(\)/);
  assert.match(server, /app\.get\('\/now-playing'/, 'legacy now-playing remains independently registered');
  assert.match(dispatch, /'\/display\/playback': \[\]/, 'the canonical controller web proxy permits the display feed');
});
