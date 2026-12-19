#!/usr/bin/env node
// Anonymous public v2 upgrade-distribution proof. Never connects to an installation target.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifySignedGateCReleaseMetadata } from '../src/lib/sonuvi-gate-c-release.mjs';
import { loadGateCLabDistribution } from '../src/lib/sonuvi-gate-c-lab-distribution.mjs';
import { assertBootstrapFlavor, assertExactPublicAsset, downloadPublicReleaseAsset, readBootstrapKitManifest } from './public-release-verifier.mjs';

const sourceCommit = '36499635e59ecd3e9089b75f277fbf27916ca9a8';
const releaseId = 'sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c';
const tag = 'server-upgrade-2026.12.19-no-deadline-48ce6e37';
const base = new URL(`https://github.com/teacherguy2020/sonuvi-server/releases/download/${tag}/`);
const expected = {
  archive: 'f6937960a65273c31cdae0355bac56a055412b4ad0b33457ba794c06e8bd543a',
  archiveBytes: 54211072,
  bootstrap: '2c29c875943eb436f168c2bb149837d3dbb2b57d7b3be0bda75702d093ac4aae',
  bootstrapBytes: 293888,
  envelope: 'b29caa9edbae22b69cb53af2ecd299f63471b3cf6fb055354f8e5f9069425a3c',
  manifest: '1bbb715218bf3a6b0d2cd8f0bc35cff390e871654a6123407be045abac73e67e',
  issuedAt: '2026-12-19T13:06:19.713Z',
  expiresAt: null,
  keyId: 'sonuvi-lab-gate-c-20261105',
  signer: 'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
  activationCapsule: '53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d',
  activationCapsuleBytes: 89776,
  assets: {
    'CHECKSUMS.sha256': { sha256: '9502698c6eba00883e26072276d36f32279884cae8a6c432ea556314494ea47b', bytes: 708 },
    'LAB-README.md': { sha256: 'e67d4404d27e24c9b748d141d1e7368b2f21174cf71dbd46afe1c1d87e14b63a', bytes: 505 },
    'ios-integration-handoff.json': { sha256: '7690ada4408efdc24cb2a7ce6e5ec774b54e7c03b33405aa5f1ee360aab24d85', bytes: 1944 },
    'release-envelope.json': { sha256: 'b29caa9edbae22b69cb53af2ecd299f63471b3cf6fb055354f8e5f9069425a3c', bytes: 898 },
    'release-trust-anchors.json': { sha256: 'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf', bytes: 155 },
    'sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c-linux-arm64.tar': { sha256: 'f6937960a65273c31cdae0355bac56a055412b4ad0b33457ba794c06e8bd543a', bytes: 54211072 },
    'sonuvi-bootstrap-kit-v2.tar': { sha256: '2c29c875943eb436f168c2bb149837d3dbb2b57d7b3be0bda75702d093ac4aae', bytes: 293888 },
    'sonuvi-lab-gate-c-20261105-public.pem': { sha256: '91d4d2fdfe28131f3360fe76a0f5ef19ab5ae4276abf8c51e8858554ffde610f', bytes: 113 },
  },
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
  if (metadata.issuedAt !== expected.issuedAt || metadata.expiresAt !== expected.expiresAt) {
    throw new Error('Public upgrade envelope timing mismatch');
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
  assertExactPublicAsset({ name: 'sonuvi-sftp-bootstrap-activate-v2.sh', bytes: await fs.readFile(new URL('./sonuvi-sftp-bootstrap-activate-v2.sh', import.meta.url)), expectedBytes: expected.activationCapsuleBytes, expectedSha256: expected.activationCapsule });
  // The exact hash above authenticates this tar before its manifest identifies its v2 contract.
  const bootstrapManifest = await readBootstrapKitManifest({ archivePath: bootstrapPath });
  assertBootstrapFlavor({ name: bootstrap, metadata, manifest: bootstrapManifest, expectedVersion: 2, expectedContract: 'sonuvi.gate-c-bootstrap-kit.v2' });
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
