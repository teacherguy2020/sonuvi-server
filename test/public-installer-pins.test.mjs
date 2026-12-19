import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

test('public installer verifier pins the ordinary 2026-12-19 v1 package and bounded HTTPS acquisition', async () => {
  const source = await fs.readFile(new URL('../scripts/verify-public-installer.mjs', import.meta.url), 'utf8');
  for (const pin of [
    '36499635e59ecd3e9089b75f277fbf27916ca9a8',
    'sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c',
    'server-installer-2026.12.19-no-deadline-48ce6e37',
    'f6937960a65273c31cdae0355bac56a055412b4ad0b33457ba794c06e8bd543a',
    '54211072',
    '1bbb715218bf3a6b0d2cd8f0bc35cff390e871654a6123407be045abac73e67e',
    '36805b43c1213c7b6f2098468ac5bc8a84ff21ae93fab744d2667c53f06bd44d',
    '200192',
    'b6ce6b448b207f6bef046fefed4d6967667effef4338a3bd74832c7a94adfbb0',
    '7361157ade64d595a6b8d8d07425b8f23669ac8f364148c76b7b80be827136df',
    '120e0b652446c6c6204608114dcf76691c5fc78b1581206ee6aa42826076a366',
    '475dba7d5bb0ac1c383ff768c2d05ceb2e55d67cc00dcf398344d9a3a8c76616',
    'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf',
    '91d4d2fdfe28131f3360fe76a0f5ef19ab5ae4276abf8c51e8858554ffde610f',
    '708', '447', '1605', '898', '155', '113',
    'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
    '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
    '8516',
    '2026-12-19T13:06:14.640Z',
  ]) assert.ok(source.includes(pin), `missing immutable pin: ${pin}`);
  assert.match(source, /Object\.entries\(expected\.assets\)/);
  assert.match(source, /verified\.assets\.size !== Object\.keys\(expected\.assets\)\.length/);
  assert.match(source, /expiresAt: null/);
  assert.match(source, /metadata\.issuedAt !== expected\.issuedAt \|\| metadata\.expiresAt !== expected\.expiresAt/);
  assert.match(source, /envelope\.keyId !== expected\.keyId/);
  assert.match(source, /'2026-12-18T00:00:00Z', '2100-01-01', '2500-01-01'/);
  assert.match(source, /assertBootstrapFlavor\(\{ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 1, expectedContract: 'sonuvi\.gate-c-bootstrap-kit\.v1' \}\)/);
  assert.doesNotMatch(source, /server-installer-2026\.12\.08/);
});
