import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

test('public installer verifier retains the immutable 2026-12-01 package and bounded HTTPS acquisition', async () => {
  const source = await fs.readFile(new URL('../scripts/verify-public-installer.mjs', import.meta.url), 'utf8');
  for (const pin of [
    'sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee',
    'server-installer-2026.12.01-no-deadline-db47bc6a',
    '99478404a922ddc6f674b921be9e9c2883f4bfce245ab1328a274cfc03ceb43c',
    '54109184',
    '040d3d9d82ed037541d2c2a37f2fdc1973e5886a3977d58ed9ac2518a24ad97d',
    'dc78044040f8f5ee6d032b5177d04976c9ad54b721fab24d28eb4301afc5be54',
    '199680',
    '18d2a2f8377447322ca797575a7213111484a0126a06b7ea8d6d9cca0ad22b77',
    'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
  ]) assert.ok(source.includes(pin), `missing immutable pin: ${pin}`);
  assert.match(source, /url\.protocol !== 'https:'/);
  assert.match(source, /url\.username \|\| url\.password \|\| url\.hash \|\| url\.port/);
  assert.match(source, /release-assets\.githubusercontent\.com/);
  assert.match(source, /expected\.bootstrapBytes/);
  assert.match(source, /metadata\.expiresAt !== null/);
});
