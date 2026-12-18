import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runtimeStatePaths } from '../src/lib/runtime-state-paths.mjs';
import { registerPodcastDownloadRoutes } from '../src/routes/podcasts-download.routes.mjs';

test('manual podcast cleanup previews first, preserves retention and limits deletion to episode files', async t => {
  const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-podcast-maintenance-')));
  const previousRoot = process.env.SONUVI_STATE_ROOT;
  process.env.SONUVI_STATE_ROOT = temp;
  t.after(async () => {
    if (previousRoot === undefined) delete process.env.SONUVI_STATE_ROOT;
    else process.env.SONUVI_STATE_ROOT = previousRoot;
    await fs.rm(temp, { recursive: true, force: true });
  });
  const state = runtimeStatePaths().podcastsNightlyStatePath;
  const root = path.join(temp, 'media');
  const dir = path.join(root, 'show');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'fresh.mp3'), '');
  const old = new Date(Date.now() - 45 * 86400000);
  for (const filename of ['old.mp3', '.download.tmp.mp3', 'cover.jpg']) {
    const file = path.join(dir, filename);
    await fs.writeFile(file, '');
    await fs.utimes(file, old, old);
  }
  const outside = path.join(temp, 'outside');
  await fs.mkdir(outside);
  const untouched = path.join(outside, 'untouched.mp3');
  await fs.writeFile(untouched, '');
  await fs.utimes(untouched, old, old);
  const link = path.join(root, 'linked-show');
  await fs.symlink(outside, link);
  const routes = new Map();
  const register = (name, handler) => routes.set(name, handler);
  registerPodcastDownloadRoutes({ get: register, post: register }, {
    readSubs: () => [{ dir }, { dir: link, autoDownload: false }],
    podcastRoot: root,
    requireTrackKey: (req, res) => req.authorized || (res.status(403).json({ ok: false }), false),
  });
  const call = async (name, body, authorized = true) => {
    let status = 200, json;
    const res = { status(code) { status = code; return this; }, json(value) { json = value; } };
    await routes.get('/podcasts/' + name)({ body, authorized }, res);
    return { status, ...json };
  };
  const opts = { days: 30, dryRun: true };
  assert.equal((await call('cleanup-older-than', opts, false)).status, 403);
  assert.equal((await call('cleanup-older-than', { days: 30 })).status, 400);
  const preview = await call('cleanup-older-than', opts);
  assert.deepEqual([preview.scanned, preview.wouldDelete, preview.deleted, preview.failed], [2, 1, 0, 1]);
  await fs.access(path.join(dir, 'old.mp3'));
  await assert.rejects(fs.access(state), { code: 'ENOENT' });
  await call('nightly-retention', { enabled: true, days: 60 });
  const cleanup = await call('cleanup-older-than', { ...opts, dryRun: false });
  assert.equal(cleanup.deleted, 1);
  assert.equal(cleanup.state.retentionDays, 60);
  assert.equal(cleanup.state.retentionEnabled, true);
  assert.equal(cleanup.state.lastRunAt, undefined);
  await assert.rejects(fs.access(path.join(dir, 'old.mp3')), { code: 'ENOENT' });
  for (const file of ['fresh.mp3', '.download.tmp.mp3', 'cover.jpg']) await fs.access(path.join(dir, file));
  await fs.access(untouched);
  const nightly = await call('nightly-run', {});
  assert.equal(nightly.retentionDeleted, 0);
  assert.equal(nightly.state.lastRunType, 'nightly-auto-download');
});
