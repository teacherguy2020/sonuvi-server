#!/usr/bin/env node
// Anonymous public-distribution proof. Never connects to an installation target.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifySignedGateCReleaseMetadata } from '../src/lib/sonuvi-gate-c-release.mjs';
import { loadGateCLabDistribution } from '../src/lib/sonuvi-gate-c-lab-distribution.mjs';
import { assertBootstrapFlavor, assertExactPublicAsset, downloadPublicReleaseAsset, readBootstrapKitManifest } from './public-release-verifier.mjs';

const sourceCommit = 'bb366f1acc233f62da5ea7f37f7ec5ddc29ce983';
const releaseId = 'sonuvi-b30644b22a396a7d09310bdfa273bb1b678d3f09b79873e4c775d60354d1ca6b';
const tag = 'server-installer-2026.12.18-no-deadline-b30644b2';
const base = new URL(`https://github.com/teacherguy2020/sonuvi-server/releases/download/${tag}/`);
const expected = {
  archive: '59eeabe35d804a81df3749e183f4d9b04bb3e997620f0aea762efcf024dde12b',
  archiveBytes: 54206464,
  bootstrap: '4d60311e1d7ebbe4cc4eec1581caadd8db663346b0b50bdb8e69fa7aa54cebfe',
  bootstrapBytes: 200192,
  envelope: 'd4b643fbde2b04ca83e4ae75ed3955d396d4d9a9d8d2bde0c5283f7e4e96aa44',
  manifest: '11b816598a9e7a6cb2f28e75de9a76531cc89a01250ed8afcaf5753d6a7a2a0c',
  issuedAt: '2026-12-19T00:27:29.083Z',
  expiresAt: null,
  keyId: 'sonuvi-lab-gate-c-20261105',
  signer: 'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
  activationCapsule: '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
  activationCapsuleBytes: 8516,
  assets: {
    'CHECKSUMS.sha256': { sha256: 'c00b0e6c473feed03fe7aa99bba3f82e8d5d341c281670c52e423cc451a1219a', bytes: 708 },
    'LAB-README.md': { sha256: '8f474b7b8e9f3c41ada01ba29afa4d8a92cb3d4f18eddbb51d37dd269817e94e', bytes: 406 },
    'ios-integration-handoff.json': { sha256: 'dc90a16c71b7f76978518768a67947d8589aaeb3bf27d51294c545cddcc38efa', bytes: 1605 },
    'release-envelope.json': { sha256: 'd4b643fbde2b04ca83e4ae75ed3955d396d4d9a9d8d2bde0c5283f7e4e96aa44', bytes: 898 },
    'release-trust-anchors.json': { sha256: 'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf', bytes: 155 },
    'sonuvi-b30644b22a396a7d09310bdfa273bb1b678d3f09b79873e4c775d60354d1ca6b-linux-arm64.tar': { sha256: '59eeabe35d804a81df3749e183f4d9b04bb3e997620f0aea762efcf024dde12b', bytes: 54206464 },
    'sonuvi-bootstrap-kit-v1.tar': { sha256: '4d60311e1d7ebbe4cc4eec1581caadd8db663346b0b50bdb8e69fa7aa54cebfe', bytes: 200192 },
    'sonuvi-lab-gate-c-20261105-public.pem': { sha256: '91d4d2fdfe28131f3360fe76a0f5ef19ab5ae4276abf8c51e8858554ffde610f', bytes: 113 },
  },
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
  if (metadata.issuedAt !== expected.issuedAt || metadata.expiresAt !== expected.expiresAt) {
    throw new Error('Public installer envelope timing mismatch');
  }
  const trustedAnchors = { [envelope.keyId]: publicKey.toString('utf8') };
  if (envelope.keyId !== expected.keyId) throw new Error('Unexpected signer key ID');
  for (const date of ['2026-12-18T00:00:00Z', '2100-01-01', '2500-01-01']) {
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
  for (const [name, pin] of Object.entries(expected.assets)) {
    const asset = verified.assets.get(name);
    if (!asset || asset.sha256 !== pin.sha256 || asset.bytes !== pin.bytes) throw new Error(`Exact public asset mismatch: ${name}`);
  }
  if (verified.releaseId !== releaseId || verified.assets.size !== Object.keys(expected.assets).length
    || metadata.manifestSha256 !== expected.manifest) throw new Error('Compiled package identity mismatch');
  console.log(JSON.stringify({ verified: true, authenticated: false, tag, sourceCommit, releaseId,
    expiresAt: verified.expiresAt, assets: [...verified.assets.values()].map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })) }, null, 2));
} finally {
  await fs.rm(scratch, { recursive: true, force: true });
}
