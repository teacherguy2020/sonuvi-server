import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import {
  GATE_C_SFTP_BOOTSTRAP_ACTIVATOR_SHA256,
  GATE_C_SFTP_BOOTSTRAP_CONTRACT,
  GATE_C_SFTP_FIRST_V2_ADMISSION_ACTIVATOR_SHA256,
  GATE_C_SFTP_UPGRADE_BOOTSTRAP_ACTIVATOR_SHA256,
  GATE_C_SFTP_UPGRADE_BOOTSTRAP_CONTRACT,
  assertGateCSftpBootstrapEntry,
  assertGateCSftpUpgradeBootstrapEntry,
  gateCSftpBootstrapActivationCommand,
  gateCSftpFirstV2AdmissionCommand,
  gateCSftpUpgradeBootstrapActivationCommand,
  normalizeGateCSftpBootstrapTransfer,
  normalizeGateCSftpHomeDirectory,
  normalizeGateCSftpUpgradeBootstrapTransfer,
} from '../src/lib/sonuvi-gate-c-sftp-bootstrap.mjs';

import {
  GATE_C_FIRST_V2_ADMISSION_V1_BASELINE,
  GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE,
} from '../src/lib/sonuvi-gate-c-first-v2-admission-contract.mjs';

const sha256 = 'a'.repeat(64);
const replacementRequest = Object.freeze({
  operation: 'replace_bootstrap_kit',
  operationId: 'bkr_11111111-1111-4111-8111-111111111111',
  targetIdentity: `sonuvi-target-v1-${'b'.repeat(64)}`,
  expectedServerReleaseId: `sonuvi-${'c'.repeat(64)}`,
  expectedPreviousBootstrapKitSHA256: 'd'.repeat(64),
  replacementReleaseId: `sonuvi-${'e'.repeat(64)}`,
  replacementKitSHA256: sha256,
  replacementKitBytes: 238_592,
  envelope: { contract: 'sonuvi.gate-c-release-envelope.v1', keyId: 'fixture-key', payload: {}, signature: 'signature' },
});

function plan() {
  return normalizeGateCSftpBootstrapTransfer({
    contract: GATE_C_SFTP_BOOTSTRAP_CONTRACT,
    homeDirectory: '/home/sonuvi-test',
    bytes: 98_304,
    sha256,
  });
}

function upgradePlan() {
  return normalizeGateCSftpUpgradeBootstrapTransfer({
    contract: GATE_C_SFTP_UPGRADE_BOOTSTRAP_CONTRACT,
    homeDirectory: '/home/sonuvi-test',
    bytes: 131_072,
    sha256,
  });
}

test('Gate C SFTP bootstrap derives only fixed account-relative artifact paths', () => {
  const value = plan();
  assert.equal(value.directory, '/home/sonuvi-test/.local/share/sonuvi-bootstrap-v1');
  assert.equal(value.partialPath, '/home/sonuvi-test/.local/share/sonuvi-bootstrap-v1/sonuvi-bootstrap-kit-v1.tar.partial');
  assert.equal(value.finalPath, '/home/sonuvi-test/.local/share/sonuvi-bootstrap-v1/sonuvi-bootstrap-kit-v1.tar');
  assert.throws(() => normalizeGateCSftpHomeDirectory('/home/sonuvi-test/../root'), /canonical/);
  assert.throws(() => normalizeGateCSftpHomeDirectory('/'), /canonical/);
  assert.throws(() => normalizeGateCSftpBootstrapTransfer({
    contract: value.contract,
    homeDirectory: '/home/test',
    bytes: 16 * 1024 * 1024 + 1,
    sha256: value.sha256,
  }), /byte count/);
});

test('Gate C SFTP bootstrap handles an interrupted partial only as a restart-from-zero candidate', () => {
  const value = plan();
  assert.equal(assertGateCSftpBootstrapEntry({ plan: value, expectedUID: 1000, path: value.partialPath, kind: 'regular', mode: 0o600, uid: 1000, bytes: 512 }).bytes, 512);
  assert.throws(() => assertGateCSftpBootstrapEntry({ plan: value, expectedUID: 1000, path: value.finalPath, kind: 'regular', mode: 0o600, uid: 1000, bytes: 512 }), /final size/);
});

test('Gate C SFTP bootstrap rejects malformed, oversized, and unauthorized staging records', () => {
  const value = plan();
  assert.equal(assertGateCSftpBootstrapEntry({ plan: value, expectedUID: 1000, path: value.directory, kind: 'directory', mode: 0o700, uid: 1000 }).kind, 'directory');
  assert.equal(assertGateCSftpBootstrapEntry({ plan: value, expectedUID: 1000, path: value.finalPath, kind: 'regular', mode: 0o600, uid: 1000, bytes: 98_304 }).bytes, 98_304);
  assert.throws(() => assertGateCSftpBootstrapEntry({ plan: value, expectedUID: 1000, path: value.finalPath, kind: 'symlink', mode: 0o777, uid: 1000, bytes: 98_304 }), /symlinks/);
  assert.throws(() => assertGateCSftpBootstrapEntry({ plan: value, expectedUID: 1000, path: value.finalPath, kind: 'regular', mode: 0o644, uid: 1000, bytes: 98_304 }), /file is invalid/);
  assert.throws(() => assertGateCSftpBootstrapEntry({ plan: value, expectedUID: 1000, path: value.finalPath, kind: 'regular', mode: 0o600, uid: 1001, bytes: 98_304 }), /owner does not match/);
  assert.throws(() => assertGateCSftpBootstrapEntry({ plan: value, expectedUID: 1000, path: '/tmp/not-allowed', kind: 'regular', mode: 0o600, uid: 1000, bytes: 1 }), /allowlisted/);
  assert.throws(() => normalizeGateCSftpBootstrapTransfer({ contract: GATE_C_SFTP_BOOTSTRAP_CONTRACT, homeDirectory: '/home/sonuvi-test', bytes: 16 * 1024 * 1024 + 1, sha256 }), /byte count/);
});

test('Gate C SFTP bootstrap activation command has no caller-controlled remote path or shell', () => {
  assert.equal(
    gateCSftpBootstrapActivationCommand({ sha256, bytes: 98_304 }),
    `/usr/bin/sudo -n /bin/sh -s -- ${sha256} 98304`,
  );
  assert.equal(
    gateCSftpBootstrapActivationCommand({ sha256, bytes: 98_304 }, { requiresPassword: true }),
    `/usr/bin/sudo -S -k -p '' /bin/sh -s -- ${sha256} 98304`,
  );
  assert.throws(() => gateCSftpBootstrapActivationCommand({ sha256: 'x;rm -rf /', bytes: 1 }), /digest/);
});

test('Gate C SFTP bootstrap activation capsule has a pinned source identity', async () => {
  const source = await fs.readFile(path.resolve('scripts/sonuvi-sftp-bootstrap-activate-v1.sh'));
  assert.equal(crypto.createHash('sha256').update(source).digest('hex'), GATE_C_SFTP_BOOTSTRAP_ACTIVATOR_SHA256);
});

test('Gate C upgrade SFTP contract uses only its disjoint fixed v2 staging paths', () => {
  const value = upgradePlan();
  assert.equal(value.directory, '/home/sonuvi-test/.local/share/sonuvi-bootstrap-v2');
  assert.equal(value.partialPath, `/home/sonuvi-test/.local/share/sonuvi-bootstrap-v2/sonuvi-bootstrap-kit-v2-${sha256}.tar.partial`);
  assert.equal(value.finalPath, `/home/sonuvi-test/.local/share/sonuvi-bootstrap-v2/sonuvi-bootstrap-kit-v2-${sha256}.tar`);
  const different = normalizeGateCSftpUpgradeBootstrapTransfer({
    contract: GATE_C_SFTP_UPGRADE_BOOTSTRAP_CONTRACT,
    homeDirectory: value.homeDirectory,
    bytes: value.bytes,
    sha256: 'f'.repeat(64),
  });
  assert.notEqual(different.finalPath, value.finalPath);
  assert.notEqual(different.partialPath, value.partialPath);
  assert.throws(() => assertGateCSftpUpgradeBootstrapEntry({
    plan: value, expectedUID: 1000, path: plan().finalPath, kind: 'regular', mode: 0o600, uid: 1000, bytes: value.bytes,
  }), /allowlisted/);
  assert.throws(() => normalizeGateCSftpUpgradeBootstrapTransfer({
    contract: GATE_C_SFTP_BOOTSTRAP_CONTRACT, homeDirectory: value.homeDirectory, bytes: value.bytes, sha256,
  }), /unsupported/);
});

test('Gate C upgrade SFTP validates exact owner, type, permissions, and transfer size', () => {
  const value = upgradePlan();
  assert.equal(assertGateCSftpUpgradeBootstrapEntry({
    plan: value, expectedUID: 1000, path: value.directory, kind: 'directory', mode: 0o700, uid: 1000,
  }).kind, 'directory');
  assert.equal(assertGateCSftpUpgradeBootstrapEntry({
    plan: value, expectedUID: 1000, path: value.finalPath, kind: 'regular', mode: 0o600, uid: 1000, bytes: value.bytes,
  }).bytes, value.bytes);
  assert.throws(() => assertGateCSftpUpgradeBootstrapEntry({
    plan: value, expectedUID: 1000, path: value.finalPath, kind: 'symlink', mode: 0o777, uid: 1000, bytes: value.bytes,
  }), /symlinks/);
  assert.throws(() => assertGateCSftpUpgradeBootstrapEntry({
    plan: value, expectedUID: 1000, path: value.finalPath, kind: 'regular', mode: 0o644, uid: 1000, bytes: value.bytes,
  }), /file is invalid/);
  assert.throws(() => assertGateCSftpUpgradeBootstrapEntry({
    plan: value, expectedUID: 1000, path: value.finalPath, kind: 'regular', mode: 0o600, uid: 1001, bytes: value.bytes,
  }), /owner does not match/);
  assert.throws(() => assertGateCSftpUpgradeBootstrapEntry({
    plan: value, expectedUID: 1000, path: value.finalPath, kind: 'regular', mode: 0o600, uid: 1000, bytes: value.bytes - 1,
  }), /final size/);
});

test('Gate C upgrade capsule command binds target, releases, kit digest, signed envelope, and operation identity', async () => {
  assert.equal(
    gateCSftpUpgradeBootstrapActivationCommand(replacementRequest),
    `/usr/bin/sudo -S -k -p '' -- /bin/sh -s -- ${replacementRequest.operation} ${replacementRequest.operationId} ${replacementRequest.targetIdentity} ${replacementRequest.expectedServerReleaseId} ${replacementRequest.expectedPreviousBootstrapKitSHA256} ${replacementRequest.replacementReleaseId} ${sha256} 238592 ${Buffer.from(JSON.stringify(replacementRequest.envelope)).toString('base64url')}`,
  );
  assert.equal(
    gateCSftpUpgradeBootstrapActivationCommand(replacementRequest, { requiresPassword: false }),
    `/usr/bin/sudo -n -- /bin/sh -s -- ${replacementRequest.operation} ${replacementRequest.operationId} ${replacementRequest.targetIdentity} ${replacementRequest.expectedServerReleaseId} ${replacementRequest.expectedPreviousBootstrapKitSHA256} ${replacementRequest.replacementReleaseId} ${sha256} 238592 ${Buffer.from(JSON.stringify(replacementRequest.envelope)).toString('base64url')}`,
  );
  assert.throws(() => gateCSftpUpgradeBootstrapActivationCommand({ ...replacementRequest, replacementKitSHA256: 'x;id' }), /digest/);
  assert.throws(() => gateCSftpUpgradeBootstrapActivationCommand({ ...replacementRequest, targetIdentity: 'bad-target' }), /target identity/);
  assert.throws(() => gateCSftpUpgradeBootstrapActivationCommand({ ...replacementRequest, operationId: 'x;id' }), /operation ID/);
  const source = await fs.readFile(path.resolve('scripts/sonuvi-sftp-bootstrap-activate-v2.sh'));
  assert.equal(crypto.createHash('sha256').update(source).digest('hex'), GATE_C_SFTP_UPGRADE_BOOTSTRAP_ACTIVATOR_SHA256);
});


test('Gate C first-v2 admission has a separate pinned capsule and never aliases v1 to replacement', async () => {
  const firstRequest = {
    operation: 'admit_first_v2_bootstrap_kit',
    operationId: 'bfa_11111111-1111-4111-8111-111111111111',
    targetIdentity: 'sonuvi-target-v1-' + 'b'.repeat(64),
    sshUser: 'sonuvi-test',
    expectedServerReleaseId: GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseId,
    expectedV1BootstrapReleaseId: GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseId,
    expectedV1BootstrapKitSHA256: GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.kitSHA256,
    replacementReleaseId: GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.releaseId,
    replacementKitSHA256: GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitSHA256,
    replacementKitBytes: GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitBytes,
    v1Envelope: replacementRequest.envelope,
    envelope: replacementRequest.envelope,
  };
  const command = gateCSftpFirstV2AdmissionCommand(firstRequest);
  assert.ok(command.startsWith("/usr/bin/sudo -S -k -p '' -- /bin/sh -s -- admit_first_v2_bootstrap_kit "));
  assert.equal(command.includes('replace_bootstrap_kit'), false);
  const source = await fs.readFile(path.resolve('scripts/sonuvi-sftp-bootstrap-admit-v2.sh'));
  assert.equal(crypto.createHash('sha256').update(source).digest('hex'), GATE_C_SFTP_FIRST_V2_ADMISSION_ACTIVATOR_SHA256);
});
