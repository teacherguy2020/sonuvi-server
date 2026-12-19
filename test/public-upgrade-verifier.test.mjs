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

const baseURL = new URL('https://github.com/teacherguy2020/sonuvi-server/releases/download/server-upgrade-2026.12.19-no-deadline-48ce6e37/');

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
    releaseId: 'sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c',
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
  const publishedMetadata = { bootstrap: { version: 2, sha256: '2c29c875943eb436f168c2bb149837d3dbb2b57d7b3be0bda75702d093ac4aae' } };
  const publishedKitManifest = {
    contract: 'sonuvi.gate-c-bootstrap-kit.v2', version: 2,
    releaseId: 'sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c',
    keyId: 'sonuvi-lab-gate-c-20261105', target: { os: 'linux', architecture: 'arm64' }, files: [],
  };
  assert.doesNotThrow(() => assertBootstrapFlavor({ name: 'sonuvi-bootstrap-kit-v2.tar', metadata: publishedMetadata, manifest: publishedKitManifest, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' }));
  assert.throws(() => assertBootstrapFlavor({ name: 'sonuvi-bootstrap-kit-v2.tar', metadata: publishedMetadata, manifest: { ...publishedKitManifest, contract: 'sonuvi.gate-c-bootstrap-kit.v1' }, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' }), /Unexpected bootstrap kit flavor/);
  assert.throws(() => assertBootstrapFlavor({ name: 'sonuvi-bootstrap-kit-v1.tar', metadata: { bootstrap: { version: 1 } }, manifest: publishedKitManifest, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' }), /Unexpected bootstrap kit flavor/);
  const source = await fs.readFile(new URL('../scripts/verify-public-upgrade.mjs', import.meta.url), 'utf8');
  for (const pin of [
    '36499635e59ecd3e9089b75f277fbf27916ca9a8',
    'sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c',
    'server-upgrade-2026.12.19-no-deadline-48ce6e37',
    'f6937960a65273c31cdae0355bac56a055412b4ad0b33457ba794c06e8bd543a',
    '54211072',
    '1bbb715218bf3a6b0d2cd8f0bc35cff390e871654a6123407be045abac73e67e',
    '2c29c875943eb436f168c2bb149837d3dbb2b57d7b3be0bda75702d093ac4aae',
    '293888',
    'b29caa9edbae22b69cb53af2ecd299f63471b3cf6fb055354f8e5f9069425a3c',
    '9502698c6eba00883e26072276d36f32279884cae8a6c432ea556314494ea47b',
    'e67d4404d27e24c9b748d141d1e7368b2f21174cf71dbd46afe1c1d87e14b63a',
    '7690ada4408efdc24cb2a7ce6e5ec774b54e7c03b33405aa5f1ee360aab24d85',
    'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf',
    '91d4d2fdfe28131f3360fe76a0f5ef19ab5ae4276abf8c51e8858554ffde610f',
    '708', '505', '1944', '898', '155', '113',
    'sonuvi.gate-c-bootstrap-kit.v2',
    '53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d',
    '89776',
    '2026-12-19T13:06:19.713Z',
  ]) assert.ok(source.includes(pin), `missing upgrade pin: ${pin}`);
  assert.match(source, /Object\.entries\(expected\.assets\)/);
  assert.match(source, /verified\.assets\.size !== Object\.keys\(expected\.assets\)\.length/);
  assert.match(source, /expiresAt: null/);
  assert.match(source, /metadata\.issuedAt !== expected\.issuedAt \|\| metadata\.expiresAt !== expected\.expiresAt/);
  assert.match(source, /envelope\.keyId !== expected\.keyId/);
  assert.match(source, /'2026-12-18T00:00:00Z', '2100-01-01', '2500-01-01'/);
  assert.match(source, /assertExactPublicAsset\(\{ name: 'sonuvi-sftp-bootstrap-activate-v2\.sh'/);
});
