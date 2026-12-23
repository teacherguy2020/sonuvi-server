import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

test('public installer verifier pins the ordinary 2026-12-23 v1 package and bounded HTTPS acquisition', async () => {
  const source = await fs.readFile(new URL('../scripts/verify-public-installer.mjs', import.meta.url), 'utf8');
  for (const pin of [
    '90cc40ebd768a8beef778c562ef1042a26455437',
    'sonuvi-82b098704d664c0a26db633515a1a398cd1189ede6d26f6959c24eaa31a96835',
    'server-installer-2026.12.23-no-deadline-82b09870',
    '7c313eb67f3c3ca03f42c9aa54eee9c4cdc4a9915c0f8cd4668621b0b79b9514',
    '54175744',
    'c63ccc68cd8cc5e2f55bea7a7ed632d3252e4da15f30772800be9aa1eedfae33',
    '862d64f3c5bdc5ba43091f6659a8eb5733deddab334572b51557b256a6e13d09',
    '199680',
    '9f066e666b01ecae7bc0e66c8e0a6f83b2c8304e83f5ac315bc1e408b9bcf3b4',
    '7a5ba277b2da3eb3982dcb5bd151262fa4f96b8e6ce886076b2dc8e1c63dd272',
    'cb9308c7f0a7b325d1729485215d67023b930c15bb8fd6bb1c9e14d7e5186312',
    '3bf1c7c82e56abb048eb40172c790bb15ea6a09c4513ae0f4ad420c02904cdda',
    'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf',
    '91d4d2fdfe28131f3360fe76a0f5ef19ab5ae4276abf8c51e8858554ffde610f',
    '708', '533', '1605', '898', '155', '113',
    'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
    '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
    '8516',
    '2026-12-23T19:07:27.817Z',
  ]) assert.ok(source.includes(pin), `missing immutable pin: ${pin}`);
  assert.match(source, /Object\.entries\(expected\.assets\)/);
  assert.match(source, /verified\.assets\.size !== Object\.keys\(expected\.assets\)\.length/);
  assert.match(source, /expiresAt: null/);
  assert.match(source, /metadata\.issuedAt !== expected\.issuedAt \|\| metadata\.expiresAt !== expected\.expiresAt/);
  assert.match(source, /envelope\.keyId !== expected\.keyId/);
  assert.match(source, /'2026-12-18T00:00:00Z', '2100-01-01', '2500-01-01'/);
  assert.match(source, /assertBootstrapFlavor\(\{ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 1, expectedContract: 'sonuvi\.gate-c-bootstrap-kit\.v1' \}\)/);
  assert.doesNotMatch(source, /server-installer-2026\.12\.(?:08|19)/);
});
