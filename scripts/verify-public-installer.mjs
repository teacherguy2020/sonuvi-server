#!/usr/bin/env node
// Anonymous public-distribution proof. Never connects to an installation target.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifySignedGateCReleaseMetadata } from '../src/lib/sonuvi-gate-c-release.mjs';
import { loadGateCLabDistribution } from '../src/lib/sonuvi-gate-c-lab-distribution.mjs';
import { assertBootstrapFlavor, assertExactPublicAsset, downloadPublicReleaseAsset, readBootstrapKitManifest } from './public-release-verifier.mjs';

const sourceCommit = '36499635e59ecd3e9089b75f277fbf27916ca9a8';
const releaseId = 'sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c';
const tag = 'server-installer-2026.12.19-no-deadline-48ce6e37';
const base = new URL(`https://github.com/teacherguy2020/sonuvi-server/releases/download/${tag}/`);
const expected = {
  archive: 'f6937960a65273c31cdae0355bac56a055412b4ad0b33457ba794c06e8bd543a',
  archiveBytes: 54211072,
  bootstrap: '36805b43c1213c7b6f2098468ac5bc8a84ff21ae93fab744d2667c53f06bd44d',
  bootstrapBytes: 200192,
  envelope: 'b6ce6b448b207f6bef046fefed4d6967667effef4338a3bd74832c7a94adfbb0',
  manifest: '1bbb715218bf3a6b0d2cd8f0bc35cff390e871654a6123407be045abac73e67e',
  issuedAt: '2026-12-19T13:06:14.640Z',
  expiresAt: null,
  keyId: 'sonuvi-lab-gate-c-20261105',
  signer: 'w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg',
  activationCapsule: '8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98',
  activationCapsuleBytes: 8516,
  assets: {
    'CHECKSUMS.sha256': { sha256: '7361157ade64d595a6b8d8d07425b8f23669ac8f364148c76b7b80be827136df', bytes: 708 },
    'LAB-README.md': { sha256: '120e0b652446c6c6204608114dcf76691c5fc78b1581206ee6aa42826076a366', bytes: 447 },
    'ios-integration-handoff.json': { sha256: '475dba7d5bb0ac1c383ff768c2d05ceb2e55d67cc00dcf398344d9a3a8c76616', bytes: 1605 },
    'release-envelope.json': { sha256: 'b6ce6b448b207f6bef046fefed4d6967667effef4338a3bd74832c7a94adfbb0', bytes: 898 },
    'release-trust-anchors.json': { sha256: 'fc950d27f9165446851712861265a0127e744f46ac5dedcfd5d0f4ed749387cf', bytes: 155 },
    'sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c-linux-arm64.tar': { sha256: 'f6937960a65273c31cdae0355bac56a055412b4ad0b33457ba794c06e8bd543a', bytes: 54211072 },
    'sonuvi-bootstrap-kit-v1.tar': { sha256: '36805b43c1213c7b6f2098468ac5bc8a84ff21ae93fab744d2667c53f06bd44d', bytes: 200192 },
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
