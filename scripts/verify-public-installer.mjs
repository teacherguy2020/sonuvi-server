#!/usr/bin/env node
// Anonymous public-distribution proof. Never connects to an installation target.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifySignedGateCReleaseMetadata } from '../src/lib/sonuvi-gate-c-release.mjs';
import { loadGateCLabDistribution } from '../src/lib/sonuvi-gate-c-lab-distribution.mjs';
import { assertBootstrapFlavor, assertExactPublicAsset, downloadPublicReleaseAsset, readBootstrapKitManifest } from './public-release-verifier.mjs';

const releaseId = 'sonuvi-7353655ad9f24f03943e6d52add33213ac2bd66941d0bb312487320588ea3354';
const tag = 'server-installer-2026.12.05-no-deadline-7353655a';
const base = new URL(`https://github.com/teacherguy2020/sonuvi-server/releases/download/${tag}/`);
const expected = {
  archive: '8682f068a529dd570c8566d351540c04f4c275595b4a069c7218cc6b5ef9eaea',
  archiveBytes: 54105088,
  bootstrap: '82d7e59a7d188ca0a20e84caf24542b1658672cbf25eab4b19733d5bd8fc8e4d',
  bootstrapBytes: 199680,
  envelope: '24756d8c7275f1dcce7847fc265f942bb4b18d5fa71454e75b454207c0154529',
  manifest: '409e42f2b1314dd6baaa6434961f2e6214fb79d9f5956b4adaa532394260c912',
  signer: 'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
  activationCapsule: '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
  activationCapsuleBytes: 8516,
};
const archive = `${releaseId}-linux-arm64.tar`;
const bootstrap = 'sonuvi-bootstrap-kit-v1.tar';
const names = ['CHECKSUMS.sha256', 'LAB-README.md', 'ios-integration-handoff.json',
  'release-envelope.json', 'release-trust-anchors.json', bootstrap, archive,
  'sonuvi-lab-gate-c-20261105-public.pem'];
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-public-installer-'));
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
  if (metadata.expiresAt !== null) throw new Error('Public installer must have no deadline');
  const trustedAnchors = { [envelope.keyId]: publicKey.toString('utf8') };
  for (const date of ['2026-12-16', '2100-01-01', '2500-01-01']) {
    verifySignedGateCReleaseMetadata({ envelope, trustedAnchors, now: Date.parse(date) });
  }
  assertExactPublicAsset({ name: archive, bytes: await fs.readFile(path.join(releaseRoot, archive)), expectedBytes: expected.archiveBytes, expectedSha256: expected.archive });
  const bootstrapPath = path.join(releaseRoot, bootstrap);
  assertExactPublicAsset({ name: bootstrap, bytes: await fs.readFile(bootstrapPath), expectedBytes: expected.bootstrapBytes, expectedSha256: expected.bootstrap });
  assertExactPublicAsset({ name: 'release-envelope.json', bytes: envelopeBytes, expectedBytes: envelopeBytes.length, expectedSha256: expected.envelope });
  assertExactPublicAsset({ name: 'sonuvi-sftp-bootstrap-activate-v1.sh', bytes: await fs.readFile(new URL('./sonuvi-sftp-bootstrap-activate-v1.sh', import.meta.url)), expectedBytes: expected.activationCapsuleBytes, expectedSha256: expected.activationCapsule });
  // The exact hash above authenticates this tar before its manifest identifies its v1 contract.
  const bootstrapManifest = await readBootstrapKitManifest({ archivePath: bootstrapPath });
  assertBootstrapFlavor({ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 1, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v1' });
  if (verified.releaseId !== releaseId || verified.assets.size !== 8 || metadata.manifestSha256 !== expected.manifest
    || verified.assets.get(archive).sha256 !== expected.archive || verified.assets.get(archive).bytes !== expected.archiveBytes
    || verified.assets.get(bootstrap).sha256 !== expected.bootstrap || verified.assets.get(bootstrap).bytes !== expected.bootstrapBytes
    || verified.assets.get('release-envelope.json').sha256 !== expected.envelope) throw new Error('Compiled package identity mismatch');
  console.log(JSON.stringify({ verified: true, authenticated: false, tag, releaseId,
    expiresAt: verified.expiresAt, assets: [...verified.assets.values()].map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })) }, null, 2));
} finally {
  await fs.rm(scratch, { recursive: true, force: true });
}
