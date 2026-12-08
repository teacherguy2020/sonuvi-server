#!/usr/bin/env node
// Anonymous public v2 upgrade-distribution proof. Never connects to an installation target.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifySignedGateCReleaseMetadata } from '../src/lib/sonuvi-gate-c-release.mjs';
import { loadGateCLabDistribution } from '../src/lib/sonuvi-gate-c-lab-distribution.mjs';
import { assertBootstrapFlavor, assertExactPublicAsset, downloadPublicReleaseAsset, readBootstrapKitManifest } from './public-release-verifier.mjs';

const sourceCommit = 'd99a437e3c5cc131e9934a4ac49846ba832abbdb';
const releaseId = 'sonuvi-89ac715cd730145ffe668741ee2063cfcea0e1285beb022d4ec428aeb4c6d8cf';
const tag = 'server-upgrade-2026.12.08-no-deadline-89ac715c';
const base = new URL(`https://github.com/teacherguy2020/sonuvi-server/releases/download/${tag}/`);
const expected = {
  archive: '32dc0afb9446dca38aca3cb5ee6e35cbb18bcb853999abe12407c59575ffb1b6',
  archiveBytes: 54184960,
  bootstrap: '7676b23a6f2142649c23d8ca0e71c2c437b855a7dc92d3f1663abbe2bb572cd2',
  bootstrapBytes: 293376,
  envelope: 'a4a3de7a245a3f4e9b7ab3c9c38e7d26991e15087fab4063ee04cfc5dfe4c033',
  manifest: '666a81ef5a90bd9774a0c650e05b097d70e513ace060f6565d179d9949816cd0',
  signer: 'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
  activationCapsule: '53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d',
  activationCapsuleBytes: 89776,
};
const archive = `${releaseId}-linux-arm64.tar`;
const bootstrap = 'sonuvi-bootstrap-kit-v2.tar';
const names = ['CHECKSUMS.sha256', 'LAB-README.md', 'ios-integration-handoff.json',
  'release-envelope.json', 'release-trust-anchors.json', bootstrap, archive,
  'sonuvi-lab-gate-c-20261105-public.pem'];
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-public-upgrade-'));
const releaseRoot = path.join(scratch, releaseId);
await fs.mkdir(releaseRoot);
try {
  for (const name of names) {
    const bytes = await downloadPublicReleaseAsset({ name, baseURL: base,
      maxBytes: name === archive ? expected.archiveBytes : name === bootstrap ? expected.bootstrapBytes : 16 * 1024 * 1024 });
    await fs.writeFile(path.join(releaseRoot, name), bytes, { flag: 'wx', mode: 0o600 });
  }
  const publicKey = await fs.readFile(path.join(releaseRoot, names.at(-1)));
  const signer = crypto.createHash('sha256').update(crypto.createPublicKey(publicKey)
    .export({ type: 'spki', format: 'der' })).digest('base64url');
  if (signer !== expected.signer) throw new Error('Untrusted signer');
  const verified = await loadGateCLabDistribution({ releaseRoot });
  const envelopeBytes = await fs.readFile(path.join(releaseRoot, 'release-envelope.json'));
  const envelope = JSON.parse(envelopeBytes);
  const metadata = envelope.payload;
  if (metadata.expiresAt !== null) throw new Error('Public upgrade must have no deadline');
  const trustedAnchors = { [envelope.keyId]: publicKey.toString('utf8') };
  for (const date of ['2026-12-16', '2100-01-01', '2500-01-01']) {
    verifySignedGateCReleaseMetadata({ envelope, trustedAnchors, now: Date.parse(date) });
  }
  assertExactPublicAsset({ name: archive, bytes: await fs.readFile(path.join(releaseRoot, archive)), expectedBytes: expected.archiveBytes, expectedSha256: expected.archive });
  const bootstrapPath = path.join(releaseRoot, bootstrap);
  assertExactPublicAsset({ name: bootstrap, bytes: await fs.readFile(bootstrapPath), expectedBytes: expected.bootstrapBytes, expectedSha256: expected.bootstrap });
  assertExactPublicAsset({ name: 'release-envelope.json', bytes: envelopeBytes, expectedBytes: envelopeBytes.length, expectedSha256: expected.envelope });
  assertExactPublicAsset({ name: 'sonuvi-sftp-bootstrap-activate-v2.sh', bytes: await fs.readFile(new URL('./sonuvi-sftp-bootstrap-activate-v2.sh', import.meta.url)), expectedBytes: expected.activationCapsuleBytes, expectedSha256: expected.activationCapsule });
  // The exact hash above authenticates this tar before its manifest identifies its v2 contract.
  const bootstrapManifest = await readBootstrapKitManifest({ archivePath: bootstrapPath });
  assertBootstrapFlavor({ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' });
  if (verified.releaseId !== releaseId || verified.assets.size !== 8 || metadata.manifestSha256 !== expected.manifest
    || verified.assets.get(archive).sha256 !== expected.archive || verified.assets.get(archive).bytes !== expected.archiveBytes
    || verified.assets.get(bootstrap).sha256 !== expected.bootstrap || verified.assets.get(bootstrap).bytes !== expected.bootstrapBytes
    || verified.assets.get('release-envelope.json').sha256 !== expected.envelope) throw new Error('Compiled package identity mismatch');
  console.log(JSON.stringify({ verified: true, authenticated: false, tag, sourceCommit, releaseId,
    expiresAt: verified.expiresAt, assets: [...verified.assets.values()].map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })) }, null, 2));
} finally {
  await fs.rm(scratch, { recursive: true, force: true });
}
