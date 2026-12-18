import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

test('public installer verifier retains the immutable 2026-12-08 v1 package and bounded HTTPS acquisition', async () => {
  const source = await fs.readFile(new URL('../scripts/verify-public-installer.mjs', import.meta.url), 'utf8');
  for (const pin of [
    'd99a437e3c5cc131e9934a4ac49846ba832abbdb',
    'sonuvi-89ac715cd730145ffe668741ee2063cfcea0e1285beb022d4ec428aeb4c6d8cf',
    'server-installer-2026.12.08-no-deadline-89ac715c',
    '32dc0afb9446dca38aca3cb5ee6e35cbb18bcb853999abe12407c59575ffb1b6',
    '54184960',
    '666a81ef5a90bd9774a0c650e05b097d70e513ace060f6565d179d9949816cd0',
    'c7b1b7416d137ecc31113f6adb674868ba16551fe94991e7245a97bbd4a29353',
    '199680',
    '6f674725eea5fd49064028f105189271498947c63d5a3ee4d146b2fd26c97deb',
    'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
    '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
    '8516',
  ]) assert.ok(source.includes(pin), `missing immutable pin: ${pin}`);
  assert.match(source, /verified\.assets\.size !== 8/);
  assert.match(source, /metadata\.expiresAt !== null/);
  assert.match(source, /assertBootstrapFlavor\(\{ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 1, expectedContract: 'sonuvi\.gate-c-bootstrap-kit\.v1' \}\)/);
  assert.doesNotMatch(source, /server-installer-2026\.12\.01/);
});
