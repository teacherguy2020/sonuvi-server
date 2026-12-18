#!/usr/bin/env node
// Read-only cross-repository signing prerequisite. It checks both independently
// client-delivered privileged capsules, all retained v2 helper guards, and the
// typed first-v2 evidence vocabulary. It never generates or edits native code.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  gateCBootstrapAdmissionCommand,
  GATE_C_BOOTSTRAP_REPLACEMENT_CAPSULE_SHA256,
  GATE_C_BOOTSTRAP_REPLACEMENT_FAILURE_CODES,
} from '../src/lib/sonuvi-gate-c-bootstrap-replacement-contract.mjs';
import {
  GATE_C_FIRST_V2_ADMISSION_CAPSULE_SHA256,
  GATE_C_FIRST_V2_ADMISSION_CONTRACT,
  GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES,
  GATE_C_FIRST_V2_ADMISSION_INITIAL_V2_STATE,
  GATE_C_FIRST_V2_ADMISSION_JOURNAL_ROOT,
  GATE_C_FIRST_V2_ADMISSION_OPERATIONS,
  GATE_C_FIRST_V2_ADMISSION_V1_BASELINE,
  GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE,
} from '../src/lib/sonuvi-gate-c-first-v2-admission-contract.mjs';

function embeddedCapsule(source, label) {
  const encoded = source.split('private static let encodedCapsule = [')[1]?.split('].joined()')[0];
  assert.ok(encoded, 'missing embedded ' + label + ' capsule');
  return Buffer.from([...encoded.matchAll(/"([A-Za-z0-9+/=]+)"/g)].map((match) => match[1]).join(''), 'base64');
}

function swiftStringLiterals(source) {
  return new Set([...source.matchAll(/"([^"]+)"/g)].map((match) => match[1]));
}

const ios = process.argv[2];
assert.ok(ios && process.argv.length === 3, 'usage: node scripts/verify-ios-bootstrap-contract.mjs <iOS-worktree>');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const swift = path.join(ios, 'Sources/NowPlayingCarPlayCore');

const replacementCapsule = await fs.readFile(path.join(root, 'scripts/sonuvi-sftp-bootstrap-activate-v2.sh'));
const replacementSwift = await fs.readFile(path.join(swift, 'SonuviGateCExistingInstallUpgradeBootstrapActivation.swift'), 'utf8');
const replacementBytes = embeddedCapsule(replacementSwift, 'replacement');
assert.deepEqual(replacementBytes, replacementCapsule, 'iOS replacement capsule differs from reviewed executable source');
const replacementSHA256 = crypto.createHash('sha256').update(replacementCapsule).digest('hex');
assert.equal(replacementSHA256, GATE_C_BOOTSTRAP_REPLACEMENT_CAPSULE_SHA256);
assert.ok(replacementSwift.includes('static let capsuleSHA256 = "' + replacementSHA256 + '"'));

const firstCapsule = await fs.readFile(path.join(root, 'scripts/sonuvi-sftp-bootstrap-admit-v2.sh'));
const firstSwift = await fs.readFile(path.join(swift, 'SonuviGateCFirstV2BootstrapAdmission.swift'), 'utf8');
const firstBytes = embeddedCapsule(firstSwift, 'first-v2 admission');
assert.deepEqual(firstBytes, firstCapsule, 'iOS first-v2 admission capsule differs from reviewed executable source');
const firstSHA256 = crypto.createHash('sha256').update(firstCapsule).digest('hex');
assert.equal(firstSHA256, GATE_C_FIRST_V2_ADMISSION_CAPSULE_SHA256);
assert.ok(firstSwift.includes('static let capsuleSHA256 = "' + firstSHA256 + '"'));
assert.ok(firstSwift.includes(GATE_C_FIRST_V2_ADMISSION_CONTRACT), 'native first-v2 contract differs');
assert.ok(firstSwift.includes(GATE_C_FIRST_V2_ADMISSION_JOURNAL_ROOT), 'native first-v2 evidence root differs');
for (const operation of Object.values(GATE_C_FIRST_V2_ADMISSION_OPERATIONS)) {
  assert.ok(firstSwift.includes('"' + operation + '"'), 'native first-v2 operation is absent: ' + operation);
}
const firstLiterals = swiftStringLiterals(firstSwift);
for (const code of GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES) {
  assert.ok(firstLiterals.has(code), 'native first-v2 failure vocabulary omits ' + code);
}
for (const field of [
  'expectedServerReleaseId', 'initialV2State', 'installedServerManifestSHA256', 'replacementKitBytes', 'replacementKitSHA256',
  'replacementManifestSHA256', 'replacementReleaseId', 'signedEnvelopeSHA256', 'signedV1EnvelopeSHA256', 'sshGID', 'sshUID', 'sshUser',
  'targetIdentity', 'v1BootstrapKitSHA256', 'v1BootstrapReleaseId', 'v1ManifestSHA256', 'v1TrustAnchorSHA256',
]) {
  assert.ok(firstLiterals.has(field), 'native first-v2 evidence schema omits ' + field);
}
assert.ok(firstSwift.includes('"' + GATE_C_FIRST_V2_ADMISSION_INITIAL_V2_STATE + '"'), 'native first-v2 initial state differs');
for (const pin of [
  GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseId,
  GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.kitSHA256,
  GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.kitManifestSHA256,
  GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseManifestSHA256,
  GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.releaseId,
  GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitSHA256,
  GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitManifestSHA256,
  GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.releaseManifestSHA256,
]) {
  assert.ok(firstSwift.includes(pin), 'native first-v2 immutable package pin is absent: ' + pin);
}

const contract = await fs.readFile(path.join(swift, 'SonuviGateCBootstrapReviewedContract.swift'), 'utf8');
for (const operation of ['stageRelease', 'activateExisting', 'recoverExisting']) {
  const literal = contract.split('static let ' + operation + ' = ')[1]?.split('\n')[0];
  assert.equal(JSON.parse(literal), gateCBootstrapAdmissionCommand(operation), operation + ' omits or changes the reviewed guard');
}
const codes = contract.split('static let failureCodes: Set<String> = [')[1]?.split(']')[0];
assert.deepEqual([...codes.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]), GATE_C_BOOTSTRAP_REPLACEMENT_FAILURE_CODES);

console.log(JSON.stringify({
  ok: true,
  replacementCapsuleSHA256: replacementSHA256,
  replacementCapsuleBytes: replacementCapsule.length,
  firstV2AdmissionCapsuleSHA256: firstSHA256,
  firstV2AdmissionCapsuleBytes: firstCapsule.length,
  guardedCommands: 3,
  replacementFailureCodes: GATE_C_BOOTSTRAP_REPLACEMENT_FAILURE_CODES.length,
  firstV2AdmissionFailureCodes: GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES.length,
}));
