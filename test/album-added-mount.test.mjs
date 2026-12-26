import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveAlbumAddedTimestamp } from '../src/routes/config.library-health-read.routes.mjs';

test('mounted album path wins over remote and discovery-order fallbacks', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-album-'));
  t.after(() => fs.rmdir(dir));
  const stat = await fs.stat(dir);
  const folder = 'USB/SamsungMoode/Artist/Album';
  assert.equal(await resolveAlbumAddedTimestamp({
    folder, mpdFileToLocalPath: input => { assert.equal(input, folder); return dir; },
    remoteTimestamp: 100, sequence: 9,
  }), stat.birthtimeMs || stat.mtimeMs);
  assert.equal(await resolveAlbumAddedTimestamp({ folder, mpdFileToLocalPath: () => path.join(dir, 'absent'), remoteTimestamp: 100, sequence: 9 }), 100);
  assert.equal(await resolveAlbumAddedTimestamp({ folder, sequence: 9 }), 9);
});
