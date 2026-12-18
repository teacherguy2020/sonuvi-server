import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  assertBootstrapFlavor,
  assertExactPublicAsset,
  assertPublicReleaseUrl,
  downloadPublicReleaseAsset,
  readBootstrapKitManifest,
} from '../scripts/public-release-verifier.mjs';

function response(status, { location, chunks = [] } = {}) {
  return {
    status,
    headers: new Headers(location ? { location } : {}),
    body: Object.assign((async function* () { yield* chunks; })(), { cancel: async () => {} }),
  };
}

const baseURL = new URL('https://github.com/teacherguy2020/sonuvi-server/releases/download/server-upgrade-2026.12.18-no-deadline-62ea3b11/');

test('public release acquisition permits only HTTPS GitHub release CDN redirects, omits credentials, and stays bounded', async () => {
  const calls = [];
  const bytes = await downloadPublicReleaseAsset({
    name: 'sonuvi-bootstrap-kit-v2.tar', baseURL, maxBytes: 3,
    fetchFn: async (url, options) => {
      calls.push({ url: url.href, options });
      return calls.length === 1
        ? response(302, { location: 'https://release-assets.githubusercontent.com/github-production-release-asset/1?sig=ok' })
        : response(200, { chunks: [Buffer.from('abc')] });
    },
  });
  assert.equal(bytes.toString(), 'abc');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.redirect, 'manual');
  assert.equal(calls[0].options.credentials, 'omit');
  assert.throws(() => assertPublicReleaseUrl(new URL('https://M4-Mac-mini.local:9443/v1/gate-c/releases/x'), new URL('https://github.com/a')), /Unexpected download origin/);
  assert.throws(() => assertPublicReleaseUrl(new URL('https://release-assets.githubusercontent.com:8443/github-production-release-asset/1'), new URL('https://github.com/a')), /Unexpected download origin/);
  assert.throws(() => assertPublicReleaseUrl(new URL('https://evil.example/github-production-release-asset/1'), new URL('https://github.com/a')), /Unexpected download origin/);
  await assert.rejects(() => downloadPublicReleaseAsset({ name: 'x', baseURL, maxBytes: 2,
    fetchFn: async () => response(302, { location: 'https://M4-Mac-mini.local:9443/v1/gate-c/releases/x' }) }), /Unexpected download origin/);
  await assert.rejects(() => downloadPublicReleaseAsset({ name: 'x', baseURL, maxBytes: 2,
    fetchFn: async () => response(200, { chunks: [Buffer.from('abc')] }) }), /too large/);
});

test('public release exact pins reject hash and length changes', () => {
  const bytes = Buffer.from('abc');
  const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  assert.doesNotThrow(() => assertExactPublicAsset({ name: 'asset', bytes, expectedBytes: 3, expectedSha256: digest }));
  assert.throws(() => assertExactPublicAsset({ name: 'asset', bytes, expectedBytes: 2, expectedSha256: digest }), /length mismatch/);
  assert.throws(() => assertExactPublicAsset({ name: 'asset', bytes, expectedBytes: 3, expectedSha256: '0'.repeat(64) }), /hash mismatch/);
});

test('bootstrap-kit manifest reader extracts the published manifest path only', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-public-upgrade-test-'));
  const archivePath = path.join(root, 'sonuvi-bootstrap-kit-v2.tar');
  const manifest = {
    contract: 'sonuvi.gate-c-bootstrap-kit.v2', version: 2,
    releaseId: 'sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4',
    keyId: 'sonuvi-lab-gate-c-20261105', target: { os: 'linux', architecture: 'arm64' }, files: [],
  };
  try {
    await fs.writeFile(path.join(root, 'bootstrap-kit-manifest.json'), JSON.stringify(manifest));
    execFileSync('/usr/bin/tar', ['--format=ustar', '--create', '--file', archivePath,
      '--directory', root, 'bootstrap-kit-manifest.json']);
    assert.deepEqual(await readBootstrapKitManifest({ archivePath }), manifest);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('v2 verifier reads flavor contract from the hash-verified bootstrap-kit manifest', async () => {
  // This matches the published envelope schema: bootstrap has only version and sha256.
  const publishedMetadata = { bootstrap: { version: 2, sha256: '3850bdcb436f1160b586b2872167b43bb929e0852366fc581bcce1288bbecfa1' } };
  const publishedKitManifest = {
    contract: 'sonuvi.gate-c-bootstrap-kit.v2', version: 2,
    releaseId: 'sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4',
    keyId: 'sonuvi-lab-gate-c-20261105', target: { os: 'linux', architecture: 'arm64' }, files: [],
  };
  assert.doesNotThrow(() => assertBootstrapFlavor({ name: 'sonuvi-bootstrap-kit-v2.tar', metadata: publishedMetadata, manifest: publishedKitManifest, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' }));
  assert.throws(() => assertBootstrapFlavor({ name: 'sonuvi-bootstrap-kit-v2.tar', metadata: publishedMetadata, manifest: { ...publishedKitManifest, contract: 'sonuvi.gate-c-bootstrap-kit.v1' }, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' }), /Unexpected bootstrap kit flavor/);
  assert.throws(() => assertBootstrapFlavor({ name: 'sonuvi-bootstrap-kit-v1.tar', metadata: { bootstrap: { version: 1 } }, manifest: publishedKitManifest, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' }), /Unexpected bootstrap kit flavor/);
  const source = await fs.readFile(new URL('../scripts/verify-public-upgrade.mjs', import.meta.url), 'utf8');
  for (const pin of [
    '1e54338fa647f9b3e9e17ee1dc73a68de89ff169',
    'sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4',
    'server-upgrade-2026.12.18-no-deadline-62ea3b11',
    'c456bbef7792f75cc39358569b7dd3c2f8aac006b292c727f3447aec9352c979',
    '54205952',
    '12cbb472a33ccb972d9caedc1fa9f4f25e68af402c6feea5b11f8ae8b94fb437',
    '3850bdcb436f1160b586b2872167b43bb929e0852366fc581bcce1288bbecfa1',
    '293888',
    '8d8a6f4b595dc1bf2db4f2f02c60c4d2b668500f4d6cd047aa35bd4959280e64',
    'a4d12800c792045dc59dace5c2fb2f06899db083dacdeadf3a0a9d0b839ee790',
    '8ac730c8191faf707adf00ada8404f6730fe68479ed7e62271eca8b860619156',
    '7665bad53060c3bb88a4f7713fe88410a3bac7fcb950c4f420bde623c94fe1c7',
    'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf',
    '91d4d2fdfe28131f3360fe76a0f5ef19ab5ae4276abf8c51e8858554ffde610f',
    '708', '505', '1944', '898', '155', '113',
    'sonuvi.gate-c-bootstrap-kit.v2',
    '53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d',
    '89776',
  ]) assert.ok(source.includes(pin), `missing upgrade pin: ${pin}`);
  assert.match(source, /Object\.entries\(expected\.assets\)/);
  assert.match(source, /verified\.assets\.size !== Object\.keys\(expected\.assets\)\.length/);
  assert.match(source, /metadata\.expiresAt !== null/);
  assert.match(source, /envelope\.keyId !== expected\.keyId/);
  assert.match(source, /'2026-12-19', '2100-01-01', '2500-01-01'/);
  assert.match(source, /assertExactPublicAsset\(\{ name: 'sonuvi-sftp-bootstrap-activate-v2\.sh'/);
});
