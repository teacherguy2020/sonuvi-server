import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('index and HyperPixel consume the shared display projection without changing legacy now-playing', async () => {
  const [ui, art, hyper, server, dispatch] = await Promise.all([
    read('scripts/index-ui.js'), read('scripts/now-playing-art.js'), read('src/routes/hyperpixel.routes.mjs'), read('moode-nowplaying-api.mjs'), read('src/lib/controller-browser-dispatch.mjs'),
  ]);
  assert.match(ui, /followActiveQueue \? '\/display\/playback' : '\/now-playing'/);
  assert.match(await read('index.html'), /data-follow-active-queue="true"/);
  for (const page of ['player-render.html', 'controller-now-playing.html', 'controller-now-playing-tablet.html', 'controller-now-playing-grid.html']) {
    assert.doesNotMatch(await read(page), /data-follow-active-queue/, page);
  }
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
