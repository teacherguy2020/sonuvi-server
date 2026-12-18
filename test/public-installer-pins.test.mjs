import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

test('public installer verifier pins the ordinary 2026-12-18 v1 package and bounded HTTPS acquisition', async () => {
  const source = await fs.readFile(new URL('../scripts/verify-public-installer.mjs', import.meta.url), 'utf8');
  for (const pin of [
    '1e54338fa647f9b3e9e17ee1dc73a68de89ff169',
    'sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4',
    'server-installer-2026.12.18-no-deadline-62ea3b11',
    'c456bbef7792f75cc39358569b7dd3c2f8aac006b292c727f3447aec9352c979',
    '54205952',
    '12cbb472a33ccb972d9caedc1fa9f4f25e68af402c6feea5b11f8ae8b94fb437',
    '23df1550ca53a441e9b2cfdac07a694f560a00b901446934ffa029719f3aa7b3',
    '200192',
    '5e56f4f91b47947441384e6b9bc5bae047e38837a6f60ec9cd63be28fc6b4d26',
    'e068df11bb7f8e59424c97ca6f5eb4ecafbaae9d628c0dfe8036cacd96c4a1e1',
    '2b48279d14bb8011cc75811b1c2100d556a3e21d5fe11bf3240f22089867a7e9',
    '60f4dfca239296f0ae48f664c35e3d8c82bb91d24cd91756e4abba98d3d5ae79',
    'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf',
    '91d4d2fdfe28131f3360fe76a0f5ef19ab5ae4276abf8c51e8858554ffde610f',
    '708', '360', '1605', '898', '155', '113',
    'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
    '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
    '8516',
  ]) assert.ok(source.includes(pin), `missing immutable pin: ${pin}`);
  assert.match(source, /Object\.entries\(expected\.assets\)/);
  assert.match(source, /verified\.assets\.size !== Object\.keys\(expected\.assets\)\.length/);
  assert.match(source, /metadata\.expiresAt !== null/);
  assert.match(source, /envelope\.keyId !== expected\.keyId/);
  assert.match(source, /'2026-12-19', '2100-01-01', '2500-01-01'/);
  assert.match(source, /assertBootstrapFlavor\(\{ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 1, expectedContract: 'sonuvi\.gate-c-bootstrap-kit\.v1' \}\)/);
  assert.doesNotMatch(source, /server-installer-2026\.12\.08/);
});
