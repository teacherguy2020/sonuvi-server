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

const baseURL = new URL('https://github.com/teacherguy2020/sonuvi-server/releases/download/server-upgrade-2026.12.08-no-deadline-89ac715c/');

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
    releaseId: 'sonuvi-89ac715cd730145ffe668741ee2063cfcea0e1285beb022d4ec428aeb4c6d8cf',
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
  const publishedMetadata = { bootstrap: { version: 2, sha256: '7676b23a6f2142649c23d8ca0e71c2c437b855a7dc92d3f1663abbe2bb572cd2' } };
  const publishedKitManifest = {
    contract: 'sonuvi.gate-c-bootstrap-kit.v2', version: 2,
    releaseId: 'sonuvi-89ac715cd730145ffe668741ee2063cfcea0e1285beb022d4ec428aeb4c6d8cf',
    keyId: 'sonuvi-lab-gate-c-20261105', target: { os: 'linux', architecture: 'arm64' }, files: [],
  };
  assert.doesNotThrow(() => assertBootstrapFlavor({ name: 'sonuvi-bootstrap-kit-v2.tar', metadata: publishedMetadata, manifest: publishedKitManifest, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' }));
  assert.throws(() => assertBootstrapFlavor({ name: 'sonuvi-bootstrap-kit-v2.tar', metadata: publishedMetadata, manifest: { ...publishedKitManifest, contract: 'sonuvi.gate-c-bootstrap-kit.v1' }, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' }), /Unexpected bootstrap kit flavor/);
  assert.throws(() => assertBootstrapFlavor({ name: 'sonuvi-bootstrap-kit-v1.tar', metadata: { bootstrap: { version: 1 } }, manifest: publishedKitManifest, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' }), /Unexpected bootstrap kit flavor/);
  const source = await fs.readFile(new URL('../scripts/verify-public-upgrade.mjs', import.meta.url), 'utf8');
  for (const pin of [
    'd99a437e3c5cc131e9934a4ac49846ba832abbdb',
    'sonuvi-89ac715cd730145ffe668741ee2063cfcea0e1285beb022d4ec428aeb4c6d8cf',
    'server-upgrade-2026.12.08-no-deadline-89ac715c',
    '32dc0afb9446dca38aca3cb5ee6e35cbb18bcb853999abe12407c59575ffb1b6',
    '54184960',
    '666a81ef5a90bd9774a0c650e05b097d70e513ace060f6565d179d9949816cd0',
    '7676b23a6f2142649c23d8ca0e71c2c437b855a7dc92d3f1663abbe2bb572cd2',
    '293376',
    'a4a3de7a245a3f4e9b7ab3c9c38e7d26991e15087fab4063ee04cfc5dfe4c033',
    'sonuvi.gate-c-bootstrap-kit.v2',
    '53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d',
    '89776',
  ]) assert.ok(source.includes(pin), `missing upgrade pin: ${pin}`);
  assert.match(source, /verified\.assets\.size !== 8/);
  assert.match(source, /metadata\.expiresAt !== null/);
});
