import assert from 'node:assert/strict';
import { execFile as execFileCallback } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);
const integration = path.resolve('test/fixtures/systemd-upgrade/integration.mjs');

test('systemd upgrade fixture synthetic release source satisfies the release build contract', async () => {
  const { stdout } = await execFile(process.execPath, [integration, '--check-synthetic-release-source'], {
    cwd: path.resolve('.'),
    timeout: 30_000,
  });
  assert.match(stdout, /PASS synthetic systemd upgrade source builds a release artifact/);
});
