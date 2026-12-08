import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { GATE_C_BOOTSTRAP_KIT_FILES } from '../src/lib/sonuvi-gate-c-bootstrap-kit.mjs';
import { GATE_C_UPGRADE_BOOTSTRAP_KIT_FILES } from '../src/lib/sonuvi-gate-c-upgrade-bootstrap-kit.mjs';
import { gateCBootstrapAdmissionGuardProgram } from '../src/lib/sonuvi-gate-c-bootstrap-replacement-contract.mjs';

const V1_RELEASE = 'sonuvi-' + '1'.repeat(64);
const V2_RELEASE = 'sonuvi-' + '2'.repeat(64);
const V1_DIGEST = '3'.repeat(64);
const V2_DIGEST = '4'.repeat(64);
const TARGET = 'sonuvi-target-v1-' + '5'.repeat(64);
const OPERATION_ID = 'bfa_11111111-1111-4111-8111-111111111111';
const NOW = '2026-12-05T12:00:00.000Z';
// Receipt SSH identity is the remote, non-root SFTP account; it is unrelated
// to the local guard-file owner. CI deliberately runs Node with primary GID 0.
const REMOTE_SSH_IDENTITY = Object.freeze({ uid: 1000, gid: 1000 });

function digest(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function anchorFingerprint(anchors) {
  const values = Object.keys(anchors).sort().map((keyId) => {
    const key = crypto.createPublicKey(anchors[keyId]);
    return [keyId, key.export({ type: 'spki', format: 'der' }).toString('base64')];
  });
  return digest(Buffer.from(JSON.stringify(values), 'utf8'));
}

async function writeTree(root, { version, files, marker, releaseId, anchors }) {
  await fs.mkdir(root, { mode: 0o700 });
  const inventory = [];
  for (const file of files) {
    const destination = path.join(root, file);
    await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
    const contents = file === 'etc/sonuvi/release-trust-anchors.json'
      ? Buffer.from(JSON.stringify(anchors) + '\n', 'utf8')
      : Buffer.from('fixture:' + version + ':' + file + '\n', 'utf8');
    await fs.writeFile(destination, contents, { mode: 0o600 });
    await fs.chmod(destination, 0o600);
    inventory.push({ path: file, bytes: contents.length, sha256: digest(contents) });
  }
  const manifest = {
    contract: 'sonuvi.gate-c-bootstrap-kit.v' + version,
    version,
    releaseId,
    keyId: 'fixture-ed25519',
    target: { os: 'linux', architecture: 'arm64' },
    files: inventory.sort((left, right) => left.path.localeCompare(right.path)),
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest) + '\n', 'utf8');
  await fs.writeFile(path.join(root, 'bootstrap-kit-manifest.json'), manifestBytes, { mode: 0o600 });
  await fs.writeFile(path.join(root, '.sonuvi-bootstrap-kit-v' + version + '.sha256'), marker + '\n', { mode: 0o600 });
  return { manifest, manifestSHA256: digest(manifestBytes), trustAnchorSHA256: anchorFingerprint(anchors) };
}

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-first-v2-guard-'));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  await fs.chmod(root, 0o700);
  const pair = crypto.generateKeyPairSync('ed25519');
  const anchors = { 'fixture-ed25519': pair.publicKey.export({ type: 'spki', format: 'pem' }) };
  const v1 = await writeTree(path.join(root, 'bootstrap-kit-v1'), {
    version: 1, files: GATE_C_BOOTSTRAP_KIT_FILES, marker: V1_DIGEST, releaseId: V1_RELEASE, anchors,
  });
  const v2 = await writeTree(path.join(root, 'bootstrap-kit-v2'), {
    version: 2, files: GATE_C_UPGRADE_BOOTSTRAP_KIT_FILES, marker: V2_DIGEST, releaseId: V2_RELEASE, anchors,
  });
  const admissions = path.join(root, 'bootstrap-kit-first-v2-admissions');
  const operationRoot = path.join(admissions, OPERATION_ID);
  await fs.mkdir(operationRoot, { recursive: true, mode: 0o700 });
  const intent = {
    contract: 'sonuvi.gate-c-first-v2-bootstrap-admission.v1',
    operationId: OPERATION_ID,
    targetIdentity: TARGET,
    sshUser: 'fixtureuser',
    sshUID: REMOTE_SSH_IDENTITY.uid,
    sshGID: REMOTE_SSH_IDENTITY.gid,
    expectedServerReleaseId: V1_RELEASE,
    installedServerManifestSHA256: 'a'.repeat(64),
    initialV2State: 'absent',
    v1BootstrapReleaseId: V1_RELEASE,
    v1BootstrapKitSHA256: V1_DIGEST,
    v1ManifestSHA256: v1.manifestSHA256,
    v1TrustAnchorSHA256: v1.trustAnchorSHA256,
    signedV1EnvelopeSHA256: '6'.repeat(64),
    replacementReleaseId: V2_RELEASE,
    replacementKitSHA256: V2_DIGEST,
    replacementKitBytes: 293_376,
    replacementManifestSHA256: v2.manifestSHA256,
    signedEnvelopeSHA256: '7'.repeat(64),
    createdAt: NOW,
  };
  const journal = { ...intent, state: 'committed', updatedAt: NOW };
  await fs.writeFile(path.join(operationRoot, 'intent.json'), JSON.stringify(intent) + '\n', { mode: 0o600 });
  await fs.writeFile(path.join(operationRoot, 'journal.json'), JSON.stringify(journal) + '\n', { mode: 0o600 });
  const helper = path.join(root, 'helper.mjs');
  await fs.writeFile(helper, 'process.stdout.write("helper-ran\\n");\n', { mode: 0o600 });
  return { root, operationRoot, helper };
}

function invoke(root, helper) {
  const program = gateCBootstrapAdmissionGuardProgram({
    bootstrapRoot: root,
    expectedUID: process.getuid(),
    expectedGID: process.getgid(),
    nodePath: process.execPath,
    helpers: {
      stage_release: helper,
      activate_existing_install: helper,
      recover_interrupted_upgrade: helper,
    },
  });
  return spawnSync(process.execPath, ['--input-type=module', '--eval', program, 'stage_release'], { encoding: 'utf8' });
}

test('guard admits a complete first-v2 receipt only when v1 and v2 lineage remain exact', async (t) => {
  const value = await fixture(t);
  const intent = JSON.parse(await fs.readFile(path.join(value.operationRoot, 'intent.json'), 'utf8'));
  assert.deepEqual({ uid: intent.sshUID, gid: intent.sshGID }, REMOTE_SSH_IDENTITY);
  const accepted = invoke(value.root, value.helper);
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(accepted.stdout, 'helper-ran\n');

  await fs.writeFile(path.join(value.root, 'bootstrap-kit-v1', '.sonuvi-bootstrap-kit-v1.sha256'), '8'.repeat(64) + '\n', { mode: 0o600 });
  const rejected = invoke(value.root, value.helper);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout, /bootstrap_recovery_required/);
});

test('guard rejects an ambiguous first-v2 receipt before a replaceable helper loads', async (t) => {
  const value = await fixture(t);
  const journalPath = path.join(value.operationRoot, 'journal.json');
  const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  journal.initialV2State = 'present';
  await fs.writeFile(journalPath, JSON.stringify(journal) + '\n', { mode: 0o600 });
  const rejected = invoke(value.root, value.helper);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout, /bootstrap_recovery_required/);
  assert.equal(rejected.stdout.includes('helper-ran'), false);
});

test('guard refuses a pending first-admission journal before a replaceable helper loads', async (t) => {
  const value = await fixture(t);
  const journalPath = path.join(value.operationRoot, 'journal.json');
  const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  journal.state = 'prepared';
  journal.updatedAt = new Date(Date.parse(NOW) + 1).toISOString();
  await fs.writeFile(journalPath, JSON.stringify(journal) + '\n', { mode: 0o600 });
  const rejected = invoke(value.root, value.helper);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout, /bootstrap_recovery_required/);
  assert.equal(rejected.stdout.includes('helper-ran'), false);
});

test('guard accepts only linked, exact retained first-admission receipts and rejects a detached lineage copy', async (t) => {
  const acceptedFixture = await fixture(t);
  const acceptedJournalPath = path.join(acceptedFixture.operationRoot, 'journal.json');
  const acceptedJournal = JSON.parse(await fs.readFile(acceptedJournalPath, 'utf8'));
  acceptedJournal.updatedAt = new Date(Date.parse(NOW) + 3).toISOString();
  await fs.writeFile(acceptedJournalPath, JSON.stringify(acceptedJournal) + '\n', { mode: 0o600 });
  // These are the immutable receipts retained when later state replacements
  // unlink journal.json itself; only the final committed receipt is paired.
  for (const [state, offset] of [['preparing', 0], ['prepared', 1], ['promoted', 2]]) {
    const receipt = { ...acceptedJournal, state, updatedAt: new Date(Date.parse(NOW) + offset).toISOString() };
    await fs.writeFile(path.join(acceptedFixture.operationRoot, '.journal.json-' + state + '-0.tmp'), JSON.stringify(receipt) + '\n', { mode: 0o600 });
  }
  await fs.link(path.join(acceptedFixture.operationRoot, 'intent.json'), path.join(acceptedFixture.operationRoot, '.intent.json-intent.tmp'));
  await fs.link(acceptedJournalPath, path.join(acceptedFixture.operationRoot, '.journal.json-committed-0.tmp'));
  const accepted = invoke(acceptedFixture.root, acceptedFixture.helper);
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(accepted.stdout, 'helper-ran\n');

  const tamperedFixture = await fixture(t);
  const detached = path.join(tamperedFixture.operationRoot, '.journal.json-committed-0.tmp');
  await fs.copyFile(path.join(tamperedFixture.operationRoot, 'journal.json'), detached);
  await fs.chmod(detached, 0o600);
  const rejected = invoke(tamperedFixture.root, tamperedFixture.helper);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout, /bootstrap_recovery_required/);
  assert.equal(rejected.stdout.includes('helper-ran'), false);
});
