import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

test('public installer verifier retains the immutable 2026-12-07 v1 package and bounded HTTPS acquisition', async () => {
  const source = await fs.readFile(new URL('../scripts/verify-public-installer.mjs', import.meta.url), 'utf8');
  for (const pin of [
    'sonuvi-54bb9c8d0af23ef040351b159e975cb8a5af1421258e408965af9c2075fecc3c',
    'server-installer-2026.12.07-no-deadline-54bb9c8d',
    '0df7f5f82436999bebf3f4a30fa3b1c97270a0642120039bbdcc7c7931e1e3fd',
    '54152192',
    '41fd8526c3ff5494a535aad58c64ffee6168a7bdfd461900b1a89fb18c3f7697',
    'ec489381781c85216b6ec57ad762af65bc21dfd8f3146a1f6504fd79281b4816',
    '199680',
    'ebcb7107dae2db792aac5509ed6149cb7d2ed67a97856f66590f7259fafc7a32',
    'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
    '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
    '8516',
  ]) assert.ok(source.includes(pin), `missing immutable pin: ${pin}`);
  assert.match(source, /verified\.assets\.size !== 8/);
  assert.match(source, /metadata\.expiresAt !== null/);
  assert.match(source, /assertBootstrapFlavor\(\{ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 1, expectedContract: 'sonuvi\.gate-c-bootstrap-kit\.v1' \}\)/);
  assert.doesNotMatch(source, /server-installer-2026\.12\.01/);
});
