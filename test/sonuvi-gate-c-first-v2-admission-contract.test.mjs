import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

import {
  GATE_C_FIRST_V2_ADMISSION_CAPSULE_SHA256,
  GATE_C_FIRST_V2_ADMISSION_CONTRACT,
  GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES,
  GATE_C_FIRST_V2_ADMISSION_INITIAL_V2_STATE,
  GATE_C_FIRST_V2_ADMISSION_JOURNAL_ROOT,
  GATE_C_FIRST_V2_ADMISSION_OPERATIONS,
  GATE_C_FIRST_V2_ADMISSION_V1_BASELINE,
  GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE,
  firstV2AdmissionOperationId,
  gateCFirstV2AdmissionCommand,
  normalizeGateCFirstV2AdmissionRequest,
  normalizeGateCFirstV2AdmissionResponse,
} from '../src/lib/sonuvi-gate-c-first-v2-admission-contract.mjs';
import {
  GATE_C_BOOTSTRAP_REPLACEMENT_FAILURE_CODES,
  gateCBootstrapAdmissionCommand,
} from '../src/lib/sonuvi-gate-c-bootstrap-replacement-contract.mjs';

const request = Object.freeze({
  operation: 'admit_first_v2_bootstrap_kit',
  operationId: 'bfa_11111111-1111-4111-8111-111111111111',
  targetIdentity: `sonuvi-target-v1-${'a'.repeat(64)}`,
  sshUser: 'fixtureuser',
  expectedServerReleaseId: GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseId,
  expectedV1BootstrapKitSHA256: GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.kitSHA256,
  expectedV1BootstrapReleaseId: GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseId,
  replacementReleaseId: GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.releaseId,
  replacementKitSHA256: GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitSHA256,
  replacementKitBytes: GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitBytes,
  v1Envelope: { contract: 'sonuvi.gate-c-release-envelope.v1', keyId: 'fixture-key', payload: {}, signature: 'signature' },
  envelope: { contract: 'sonuvi.gate-c-release-envelope.v1', keyId: 'fixture-key', payload: {}, signature: 'signature' },
});

test('a verified v1-only root has a typed, target/release/user-bound first-v2 admission request', () => {
  assert.equal(GATE_C_FIRST_V2_ADMISSION_CONTRACT, 'sonuvi.gate-c-first-v2-bootstrap-admission.v1');
  assert.equal(GATE_C_FIRST_V2_ADMISSION_OPERATIONS.admit, request.operation);
  const normalized = normalizeGateCFirstV2AdmissionRequest(request);
  assert.equal(normalized.expectedV1BootstrapKitSHA256, request.expectedV1BootstrapKitSHA256);
  assert.equal(normalized.sshUser, request.sshUser);
});


test('first-v2 admission command has fixed sudo framing and binds both signed package envelopes', () => {
  const command = gateCFirstV2AdmissionCommand(request);
  const v1 = Buffer.from(JSON.stringify(request.v1Envelope), 'utf8').toString('base64url');
  const v2 = Buffer.from(JSON.stringify(request.envelope), 'utf8').toString('base64url');
  assert.equal(command, "/usr/bin/sudo -S -k -p '' -- /bin/sh -s -- "
    + request.operation + ' ' + request.operationId + ' ' + request.targetIdentity + ' ' + request.sshUser
    + ' ' + request.expectedServerReleaseId + ' ' + request.expectedV1BootstrapReleaseId
    + ' ' + request.expectedV1BootstrapKitSHA256 + ' ' + request.replacementReleaseId
    + ' ' + request.replacementKitSHA256 + ' ' + request.replacementKitBytes + ' ' + v1 + ' ' + v2);
  assert.equal(gateCFirstV2AdmissionCommand(request, { requiresPassword: false }).startsWith('/usr/bin/sudo -n -- /bin/sh -s -- '), true);
  assert.equal(spawnSync('/bin/sh', ['-n', '-c', command], { encoding: 'utf8' }).status, 0);
  assert.match(firstV2AdmissionOperationId(), /^bfa_[0-9a-f-]{36}$/);
  assert.throws(() => gateCFirstV2AdmissionCommand({ ...request, sshUser: 'fixture;id' }), /SSH user/);
  assert.throws(() => gateCFirstV2AdmissionCommand({ ...request, replacementKitBytes: 0 }), /size/);
  assert.throws(() => gateCFirstV2AdmissionCommand({ ...request, expectedV1BootstrapKitSHA256: 'f'.repeat(64) }), /baseline pins/);
  assert.throws(() => gateCFirstV2AdmissionCommand({ ...request, replacementReleaseId: `sonuvi-${'f'.repeat(64)}` }), /candidate pins/);
  assert.throws(() => gateCFirstV2AdmissionCommand({ ...request, extra: true }), /invalid/);
});

test('first-v2 typed responses bind v1, target, SSH user, and candidate identities', () => {
  const inspection = {
    contract: GATE_C_FIRST_V2_ADMISSION_CONTRACT,
    operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.inspect,
    ok: true,
    state: 'v1_only_inspected',
    operationId: request.operationId,
    targetIdentity: request.targetIdentity,
    sshUser: request.sshUser,
    expectedServerReleaseId: request.expectedServerReleaseId,
    installedServerManifestSHA256: GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseManifestSHA256,
    v1BootstrapReleaseId: request.expectedV1BootstrapReleaseId,
    v1BootstrapKitSHA256: request.expectedV1BootstrapKitSHA256,
  };
  const inspectionExpected = {
    operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.inspect,
    operationId: request.operationId,
    targetIdentity: request.targetIdentity,
    sshUser: request.sshUser,
    expectedServerReleaseId: request.expectedServerReleaseId,
    expectedV1BootstrapReleaseId: request.expectedV1BootstrapReleaseId,
    expectedV1BootstrapKitSHA256: request.expectedV1BootstrapKitSHA256,
  };
  assert.deepEqual(normalizeGateCFirstV2AdmissionResponse(inspection, inspectionExpected), inspection);
  assert.equal(Object.hasOwn(inspection, 'replacementKitSHA256'), false);
  const admitted = {
    contract: GATE_C_FIRST_V2_ADMISSION_CONTRACT,
    operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.admit,
    ok: true,
    state: 'admitted',
    operationId: request.operationId,
    targetIdentity: request.targetIdentity,
    sshUser: request.sshUser,
    expectedServerReleaseId: request.expectedServerReleaseId,
    installedServerManifestSHA256: GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseManifestSHA256,
    initialV2State: GATE_C_FIRST_V2_ADMISSION_INITIAL_V2_STATE,
    v1BootstrapReleaseId: request.expectedV1BootstrapReleaseId,
    v1BootstrapKitSHA256: request.expectedV1BootstrapKitSHA256,
    replacementReleaseId: request.replacementReleaseId,
    replacementKitSHA256: request.replacementKitSHA256,
    replacementKitBytes: request.replacementKitBytes,
    replacementManifestSHA256: GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitManifestSHA256,
  };
  assert.deepEqual(normalizeGateCFirstV2AdmissionResponse(admitted, request), admitted);
  assert.throws(() => normalizeGateCFirstV2AdmissionResponse({ ...admitted, initialV2State: 'present' }, request), /initial-v2 binding/);
  assert.throws(() => normalizeGateCFirstV2AdmissionResponse({ ...admitted, v1BootstrapKitSHA256: 'f'.repeat(64) }, request), /baseline pins|v1-kit binding/);
  const failure = {
    contract: GATE_C_FIRST_V2_ADMISSION_CONTRACT,
    operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.admit,
    ok: false,
    code: 'first_admission_v1_invalid',
    operationId: request.operationId,
    targetIdentity: request.targetIdentity,
    sshUser: request.sshUser,
  };
  assert.equal(normalizeGateCFirstV2AdmissionResponse(failure, request).code, failure.code);
  assert.throws(() => normalizeGateCFirstV2AdmissionResponse({ ...failure, code: 'raw_error' }, request), /code/);
  const recover = {
    contract: GATE_C_FIRST_V2_ADMISSION_CONTRACT,
    operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover,
    ok: true,
    state: 'aborted_before_promotion',
    operationId: request.operationId,
    targetIdentity: request.targetIdentity,
    sshUser: request.sshUser,
  };
  assert.deepEqual(normalizeGateCFirstV2AdmissionResponse(recover, {
    operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover,
    operationId: request.operationId,
    targetIdentity: request.targetIdentity,
    sshUser: request.sshUser,
  }), recover);
  assert.equal(GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES.includes('atomic_noreplace_unavailable'), true);
});

test('first-v2 source capsule is independently pinned and executable syntax is fixed', async () => {
  const capsule = await fs.readFile(path.resolve('scripts/sonuvi-sftp-bootstrap-admit-v2.sh'));
  assert.equal(crypto.createHash('sha256').update(capsule).digest('hex'), GATE_C_FIRST_V2_ADMISSION_CAPSULE_SHA256);
  const source = capsule.toString('utf8');
  assert.match(source, /renameat2/);
  assert.match(source, /RENAME_NOREPLACE|, 1\)/);
  assert.equal(source.includes('RENAME_EXCHANGE'), false);
  // The Python extractor needs its backslash checks passed literally, rather
  // than JavaScript interpreting them into a NUL or an invalid Python quote.
  assert.match(source, /const SAFE_EXTRACT_PY = String\.raw`/);
  assert.match(source, /\[22, 38, 95\]\.includes\(error\?\.status\)/);
  assert.equal(source.includes(GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseId), true);
  assert.equal(source.includes(GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.kitSHA256), true);
  assert.equal(source.includes(GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.kitManifestSHA256), true);
  assert.equal(source.includes(GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.releaseId), true);
  assert.equal(source.includes(GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitSHA256), true);
  assert.equal(source.includes(GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitManifestSHA256), true);
  // A committed journal has two fields that an intent deliberately lacks.
  // Keep the validator's exact-schema split regression-tested.
  assert.match(source, /const JOURNAL_KEYS = Object\.freeze\(\[\.\.\.INTENT_KEYS, 'state', 'updatedAt'\]\)/);
  assert.match(source, /initialV2State: 'absent'/);
  assert.match(source, /Do not create a first-admission root before proving the v1-only origin/);
  assert.match(source, /const caller = sudoIdentity\(sshUser\)/);
});


test('capsule recovery binds exact v1 manifest bytes and never replays a published promoted state', async () => {
  const source = await fs.readFile(path.resolve('scripts/sonuvi-sftp-bootstrap-admit-v2.sh'), 'utf8');
  const recovery = source.slice(source.indexOf('async function recover('), source.indexOf('async function main()'));
  assert.match(recovery, /const v1 = await assertKitTree\(V1,/);
  assert.match(recovery, /v1\.manifestSHA256 !== record\.intent\.v1ManifestSHA256/);
  assert.match(recovery, /await publishStagedOperation\(record\)/);
  assert.ok(recovery.indexOf('v1.manifestSHA256 !== record.intent.v1ManifestSHA256')
    < recovery.indexOf('await publishStagedOperation(record)'), 'v1 raw-manifest binding must precede staged publication');
  assert.match(recovery, /if \(record\.journal\.state !== 'promoted'\) record\.journal = await transition\(record, 'promoted'\);/);
  assert.match(recovery, /record\.journal = await transition\(record, 'committed'\);/);
  assert.match(recovery, /await retainCurrentJournal\(record\.directory, record\.journal\);/);
});

test('first-v2 interruption interposer uses portable *at syscall fallbacks', async () => {
  const source = await fs.readFile(path.resolve('test/fixtures/systemd-upgrade/renameat2-first-v2-interrupt.c'), 'utf8');
  assert.match(source, /syscall\(SYS_linkat, AT_FDCWD, oldpath, AT_FDCWD, newpath, 0\)/);
  assert.match(source, /syscall\(SYS_renameat, AT_FDCWD, oldpath, AT_FDCWD, newpath\)/);
  assert.doesNotMatch(source, /\bSYS_link\b/);
  assert.doesNotMatch(source, /\bSYS_rename\b/);
});

test('runbook records the exact changed full guard-command identities', async () => {
  const runbook = await fs.readFile(path.resolve('docs/runbooks/sonuvi-first-v2-bootstrap-admission.md'), 'utf8');
  for (const operation of ['stageRelease', 'activateExisting', 'recoverExisting']) {
    const command = gateCBootstrapAdmissionCommand(operation);
    const bytes = Buffer.byteLength(command);
    const hash = crypto.createHash('sha256').update(command).digest('hex');
    assert.equal(runbook.includes(`${operation}:`.padEnd(20) + `${bytes} bytes, SHA-256 ${hash}`), true);
  }
  assert.equal(runbook.includes(`initialV2State: "${GATE_C_FIRST_V2_ADMISSION_INITIAL_V2_STATE}"`), true);
  for (const code of GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES) assert.equal(runbook.includes(code), true);
});

test('cross-repository verifier requires the first capsule, bindings, and changed guards', async (t) => {
  // Parser regression fixture only: it never substitutes for native build or
  // integration evidence and writes exclusively to a disposable temp root.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-first-v2-ios-contract-'));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  const swift = path.join(root, 'Sources', 'NowPlayingCarPlayCore');
  await fs.mkdir(swift, { recursive: true });
  const [replacement, first] = await Promise.all([
    fs.readFile(path.resolve('scripts/sonuvi-sftp-bootstrap-activate-v2.sh')),
    fs.readFile(path.resolve('scripts/sonuvi-sftp-bootstrap-admit-v2.sh')),
  ]);
  const replacementSHA256 = crypto.createHash('sha256').update(replacement).digest('hex');
  const firstSHA256 = crypto.createHash('sha256').update(first).digest('hex');
  await fs.writeFile(path.join(swift, 'SonuviGateCExistingInstallUpgradeBootstrapActivation.swift'), [
    'private static let encodedCapsule = [',
    `"${replacement.toString('base64')}"`,
    '].joined()',
    `static let capsuleSHA256 = "${replacementSHA256}"`,
  ].join('\n'));
  const firstVocabulary = [
    GATE_C_FIRST_V2_ADMISSION_CONTRACT,
    GATE_C_FIRST_V2_ADMISSION_JOURNAL_ROOT,
    GATE_C_FIRST_V2_ADMISSION_INITIAL_V2_STATE,
    ...Object.values(GATE_C_FIRST_V2_ADMISSION_OPERATIONS),
    ...GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES,
    'expectedServerReleaseId', 'initialV2State', 'installedServerManifestSHA256', 'replacementKitBytes', 'replacementKitSHA256',
    'replacementManifestSHA256', 'replacementReleaseId', 'signedEnvelopeSHA256', 'signedV1EnvelopeSHA256', 'sshGID', 'sshUID', 'sshUser',
    'targetIdentity', 'v1BootstrapKitSHA256', 'v1BootstrapReleaseId', 'v1ManifestSHA256', 'v1TrustAnchorSHA256',
    ...Object.values(GATE_C_FIRST_V2_ADMISSION_V1_BASELINE),
    ...Object.values(GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE),
  ];
  await fs.writeFile(path.join(swift, 'SonuviGateCFirstV2BootstrapAdmission.swift'), [
    'private static let encodedCapsule = [',
    `"${first.toString('base64')}"`,
    '].joined()',
    `static let capsuleSHA256 = "${firstSHA256}"`,
    `let vocabulary = [${firstVocabulary.map((value) => JSON.stringify(value)).join(',')}]`,
  ].join('\n'));
  await fs.writeFile(path.join(swift, 'SonuviGateCBootstrapReviewedContract.swift'), [
    `static let stageRelease = ${JSON.stringify(gateCBootstrapAdmissionCommand('stageRelease'))}`,
    `static let activateExisting = ${JSON.stringify(gateCBootstrapAdmissionCommand('activateExisting'))}`,
    `static let recoverExisting = ${JSON.stringify(gateCBootstrapAdmissionCommand('recoverExisting'))}`,
    `static let failureCodes: Set<String> = [${GATE_C_BOOTSTRAP_REPLACEMENT_FAILURE_CODES.map((code) => JSON.stringify(code)).join(',')}]`,
  ].join('\n'));
  const verified = spawnSync(process.execPath, ['scripts/verify-ios-bootstrap-contract.mjs', root], { encoding: 'utf8' });
  assert.equal(verified.status, 0, verified.stderr || verified.stdout);
  assert.equal(JSON.parse(verified.stdout).firstV2AdmissionFailureCodes, GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES.length);
});

test('first-v2 safe archive extractor rejects traversal before writing outside its candidate root', async (t) => {
  const source = await fs.readFile(path.resolve('scripts/sonuvi-sftp-bootstrap-admit-v2.sh'), 'utf8');
  const extractor = source.match(/const SAFE_EXTRACT_PY = String\.raw`([\s\S]*?)`;\nasync function extractCandidate/);
  assert.ok(extractor, 'safe archive extractor is missing');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-first-v2-traversal-'));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  const archive = path.join(root, 'traversal.tar');
  const destination = path.join(root, 'candidate');
  const create = spawnSync('/usr/bin/python3', ['-c', String.raw`
import io, tarfile, sys
with tarfile.open(sys.argv[1], 'w') as archive:
    member = tarfile.TarInfo('../escape')
    member.mode = 0o600
    member.size = 7
    archive.addfile(member, io.BytesIO(b'blocked'))
`, archive], { encoding: 'utf8' });
  assert.equal(create.status, 0, create.stderr);
  const result = spawnSync('/usr/bin/python3', ['-c', extractor[1], archive, destination, JSON.stringify(['../escape'])], {
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0, 'traversal archive unexpectedly extracted');
  assert.equal(await fs.lstat(path.join(root, 'escape')).then(() => true).catch(() => false), false);
});
