#!/usr/bin/env node
// Anonymous public-distribution proof. Never connects to an installation target.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifySignedGateCReleaseMetadata } from '../src/lib/sonuvi-gate-c-release.mjs';
import { loadGateCLabDistribution } from '../src/lib/sonuvi-gate-c-lab-distribution.mjs';
import { assertBootstrapFlavor, assertExactPublicAsset, downloadPublicReleaseAsset, readBootstrapKitManifest } from './public-release-verifier.mjs';

const sourceCommit = '1e54338fa647f9b3e9e17ee1dc73a68de89ff169';
const releaseId = 'sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4';
const tag = 'server-installer-2026.12.18-no-deadline-62ea3b11';
const base = new URL(`https://github.com/teacherguy2020/sonuvi-server/releases/download/${tag}/`);
const expected = {
  archive: 'c456bbef7792f75cc39358569b7dd3c2f8aac006b292c727f3447aec9352c979',
  archiveBytes: 54205952,
  bootstrap: '23df1550ca53a441e9b2cfdac07a694f560a00b901446934ffa029719f3aa7b3',
  bootstrapBytes: 200192,
  envelope: '5e56f4f91b47947441384e6b9bc5bae047e38837a6f60ec9cd63be28fc6b4d26',
  manifest: '12cbb472a33ccb972d9caedc1fa9f4f25e68af402c6feea5b11f8ae8b94fb437',
  keyId: 'sonuvi-lab-gate-c-20261105',
  signer: 'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
  activationCapsule: '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
  activationCapsuleBytes: 8516,
  assets: {
    'CHECKSUMS.sha256': { sha256: 'e068df11bb7f8e59424c97ca6f5eb4ecafbaae9d628c0dfe8036cacd96c4a1e1', bytes: 708 },
    'LAB-README.md': { sha256: '2b48279d14bb8011cc75811b1c2100d556a3e21d5fe11bf3240f22089867a7e9', bytes: 360 },
    'ios-integration-handoff.json': { sha256: '60f4dfca239296f0ae48f664c35e3d8c82bb91d24cd91756e4abba98d3d5ae79', bytes: 1605 },
    'release-envelope.json': { sha256: '5e56f4f91b47947441384e6b9bc5bae047e38837a6f60ec9cd63be28fc6b4d26', bytes: 898 },
    'release-trust-anchors.json': { sha256: 'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf', bytes: 155 },
    'sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4-linux-arm64.tar': { sha256: 'c456bbef7792f75cc39358569b7dd3c2f8aac006b292c727f3447aec9352c979', bytes: 54205952 },
    'sonuvi-bootstrap-kit-v1.tar': { sha256: '23df1550ca53a441e9b2cfdac07a694f560a00b901446934ffa029719f3aa7b3', bytes: 200192 },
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
  if (metadata.expiresAt !== null) throw new Error('Public installer must have no deadline');
  const trustedAnchors = { [envelope.keyId]: publicKey.toString('utf8') };
  if (envelope.keyId !== expected.keyId) throw new Error('Unexpected signer key ID');
  for (const date of ['2026-12-19', '2100-01-01', '2500-01-01']) {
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
