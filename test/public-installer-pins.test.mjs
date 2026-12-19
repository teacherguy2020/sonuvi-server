import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

test('public installer verifier pins the ordinary 2026-12-18 v1 package and bounded HTTPS acquisition', async () => {
  const source = await fs.readFile(new URL('../scripts/verify-public-installer.mjs', import.meta.url), 'utf8');
  for (const pin of [
    'bb366f1acc233f62da5ea7f37f7ec5ddc29ce983',
    'sonuvi-b30644b22a396a7d09310bdfa273bb1b678d3f09b79873e4c775d60354d1ca6b',
    'server-installer-2026.12.18-no-deadline-b30644b2',
    '59eeabe35d804a81df3749e183f4d9b04bb3e997620f0aea762efcf024dde12b',
    '54206464',
    '11b816598a9e7a6cb2f28e75de9a76531cc89a01250ed8afcaf5753d6a7a2a0c',
    '4d60311e1d7ebbe4cc4eec1581caadd8db663346b0b50bdb8e69fa7aa54cebfe',
    '200192',
    'd4b643fbde2b04ca83e4ae75ed3955d396d4d9a9d8d2bde0c5283f7e4e96aa44',
    'c00b0e6c473feed03fe7aa99bba3f82e8d5d341c281670c52e423cc451a1219a',
    '8f474b7b8e9f3c41ada01ba29afa4d8a92cb3d4f18eddbb51d37dd269817e94e',
    'dc90a16c71b7f76978518768a67947d8589aaeb3bf27d51294c545cddcc38efa',
    'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf',
    '91d4d2fdfe28131f3360fe76a0f5ef19ab5ae4276abf8c51e8858554ffde610f',
    '708', '406', '1605', '898', '155', '113',
    'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
    '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
    '8516',
    '2026-12-19T00:27:29.083Z',
  ]) assert.ok(source.includes(pin), `missing immutable pin: ${pin}`);
  assert.match(source, /Object\.entries\(expected\.assets\)/);
  assert.match(source, /verified\.assets\.size !== Object\.keys\(expected\.assets\)\.length/);
  assert.match(source, /metadata\.issuedAt !== expected\.issuedAt \|\| metadata\.expiresAt !== expected\.expiresAt/);
  assert.match(source, /envelope\.keyId !== expected\.keyId/);
  assert.match(source, /'2026-12-18T00:00:00Z', '2100-01-01', '2500-01-01'/);
  assert.match(source, /assertBootstrapFlavor\(\{ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 1, expectedContract: 'sonuvi\.gate-c-bootstrap-kit\.v1' \}\)/);
  assert.doesNotMatch(source, /server-installer-2026\.12\.08/);
});
