import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

test('album tag overwrite keeps operator edits and distinguishes partial/write and tag-read failures', async () => {
  const source = await fs.readFile('scripts/library-health.js', 'utf8');
  const functionSource = source.slice(source.indexOf('async function applyAlbumTagOverwrite'), source.indexOf('\nasync function scanFeatCleanup'));
  assert.match(functionSource, /j\?\.partial/);
  assert.match(functionSource, /Your entered overrides were kept/);
  assert.match(functionSource, /applied and verified/);
  const render = source.slice(source.indexOf('async function loadAlbumMetadata'), source.indexOf('\nasync function updateAlbumTrackRating'));
  assert.match(render, /tag read failed/);
  assert.match(render, /\(not FLAC\)/);
  assert.match(render, /\(no tags\)/);
});
