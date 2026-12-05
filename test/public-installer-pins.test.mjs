import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

test('public installer verifier retains the immutable 2026-12-05 v1 package and bounded HTTPS acquisition', async () => {
  const source = await fs.readFile(new URL('../scripts/verify-public-installer.mjs', import.meta.url), 'utf8');
  for (const pin of [
    'sonuvi-7353655ad9f24f03943e6d52add33213ac2bd66941d0bb312487320588ea3354',
    'server-installer-2026.12.05-no-deadline-7353655a',
    '8682f068a529dd570c8566d351540c04f4c275595b4a069c7218cc6b5ef9eaea',
    '54105088',
    '409e42f2b1314dd6baaa6434961f2e6214fb79d9f5956b4adaa532394260c912',
    '82d7e59a7d188ca0a20e84caf24542b1658672cbf25eab4b19733d5bd8fc8e4d',
    '199680',
    '24756d8c7275f1dcce7847fc265f942bb4b18d5fa71454e75b454207c0154529',
    'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
    '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
    '8516',
  ]) assert.ok(source.includes(pin), `missing immutable pin: ${pin}`);
  assert.match(source, /verified\.assets\.size !== 8/);
  assert.match(source, /metadata\.expiresAt !== null/);
  assert.match(source, /assertBootstrapFlavor\(\{ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 1, expectedContract: 'sonuvi\.gate-c-bootstrap-kit\.v1' \}\)/);
  assert.doesNotMatch(source, /server-installer-2026\.12\.01/);
});
