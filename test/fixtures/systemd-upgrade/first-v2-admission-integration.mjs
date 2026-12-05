/*
 * Disposable Debian/systemd integration only. The launcher verifies and mounts
 * the immutable December 1 v1 and December 5 v2 artifacts read-only. This
 * test never contacts a VM, network endpoint, or production listener.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import {
  gateCBootstrapAdmissionCommand,
  GATE_C_BOOTSTRAP_ADMISSION_OPERATIONS,
} from '../../../src/lib/sonuvi-gate-c-bootstrap-replacement-contract.mjs';
import {
  GATE_C_FIRST_V2_ADMISSION_CONTRACT,
  GATE_C_FIRST_V2_ADMISSION_OPERATIONS,
} from '../../../src/lib/sonuvi-gate-c-first-v2-admission-contract.mjs';

const FRESH = '/artifacts/fresh';
const UPGRADE = '/artifacts/upgrade';
const V1_RELEASE = 'sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee';
const V2_RELEASE = 'sonuvi-7353655ad9f24f03943e6d52add33213ac2bd66941d0bb312487320588ea3354';
const V1_KIT_SHA256 = 'dc78044040f8f5ee6d032b5177d04976c9ad54b721fab24d28eb4301afc5be54';
const V2_KIT_SHA256 = '4a50e64e87ab95a4823316b47b63924e3c91bfb607a5dd1ce92255f065c708f1';
const V1_KIT_BYTES = 199680;
const V2_KIT_BYTES = 293376;
const V1_ARCHIVE = path.join(FRESH, V1_RELEASE + '-linux-arm64.tar');
const V2_ARCHIVE = path.join(UPGRADE, V2_RELEASE + '-linux-arm64.tar');
const V1_KIT = path.join(FRESH, 'sonuvi-bootstrap-kit-v1.tar');
const V2_KIT = path.join(UPGRADE, 'sonuvi-bootstrap-kit-v2.tar');
const V1_ENVELOPE = path.join(FRESH, 'release-envelope.json');
const V2_ENVELOPE = path.join(UPGRADE, 'release-envelope.json');
const BOOTSTRAP_ROOT = '/var/lib/sonuvi-bootstrap';
const V1_ROOT = path.join(BOOTSTRAP_ROOT, 'bootstrap-kit-v1');
const V2_ROOT = path.join(BOOTSTRAP_ROOT, 'bootstrap-kit-v2');
const FIRST_ROOT = path.join(BOOTSTRAP_ROOT, 'bootstrap-kit-first-v2-admissions');
const HOME = '/home/sonuvi-first-v2';
const V1_STAGING = path.join(HOME, '.local/share/sonuvi-bootstrap-v1');
const V2_STAGING = path.join(HOME, '.local/share/sonuvi-bootstrap-v2');
const FIXTURE_MARKER = '/run/sonuvi-first-v2-admission-fixture-owned';
const INTERPOSER_SOURCE = '/sonuvi/test/fixtures/systemd-upgrade/renameat2-first-v2-interrupt.c';
const INTERPOSER = '/tmp/sonuvi-first-v2-noreplace-interrupt.so';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function assertOk(result, label) {
  assert.equal(result.status, 0, label + ': ' + (result.stderr || result.stdout));
  return result;
}

function digest(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function fixtureFile(file, bytes, sha256) {
  const stat = await fs.lstat(file);
  assert.equal(stat.isFile() && !stat.isSymbolicLink(), true, file + ' must be a regular immutable fixture');
  assert.equal(stat.size, bytes, file + ' has unexpected byte length');
  assert.equal(digest(await fs.readFile(file)), sha256, file + ' has unexpected SHA-256');
}

function parseLastJson(result, label) {
  const line = String(result.stdout || '').trim().split(/\r?\n/).at(-1);
  let value;
  try { value = JSON.parse(line); } catch {}
  assert.ok(value, label + ' returned no JSON: ' + result.stderr);
  return value;
}

function ensureUser(name, args) {
  if (run('/usr/bin/id', ['-u', name]).status === 0) return;
  assertOk(run('/usr/sbin/useradd', args), 'create fixture account');
}

ensureUser('sonuvi', ['--system', '--home-dir', '/nonexistent', '--shell', '/usr/sbin/nologin', 'sonuvi']);
ensureUser('sonuvi-first-v2', ['--create-home', '--home-dir', HOME, '--shell', '/bin/sh', 'sonuvi-first-v2']);
const uid = Number(run('/usr/bin/id', ['-u', 'sonuvi-first-v2']).stdout.trim());
const gid = Number(run('/usr/bin/id', ['-g', 'sonuvi-first-v2']).stdout.trim());
const v1Envelope = JSON.parse(await fs.readFile(V1_ENVELOPE, 'utf8'));
const v2Envelope = JSON.parse(await fs.readFile(V2_ENVELOPE, 'utf8'));
const v1Capsule = await fs.readFile('/sonuvi/scripts/sonuvi-sftp-bootstrap-activate-v1.sh');
const firstV2Capsule = await fs.readFile('/sonuvi/scripts/sonuvi-sftp-bootstrap-admit-v2.sh');

function targetIdentity() {
  const machine = String(run('/bin/cat', ['/etc/machine-id']).stdout).trim();
  assert.match(machine, /^[a-f0-9]{32}$/);
  return 'sonuvi-target-v1-' + digest(Buffer.from('sonuvi.gate-c.target.v1:' + machine, 'utf8'));
}

function capsuleEnvironment(overrides = {}) {
  return {
    PATH: '/usr/sbin:/usr/bin:/sbin:/bin',
    SUDO_USER: 'sonuvi-first-v2',
    SUDO_UID: String(uid),
    SUDO_GID: String(gid),
    ...overrides,
  };
}

function firstRequest(operationId, overrides = {}) {
  return {
    operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.admit,
    operationId,
    targetIdentity: targetIdentity(),
    sshUser: 'sonuvi-first-v2',
    expectedServerReleaseId: V1_RELEASE,
    expectedV1BootstrapReleaseId: V1_RELEASE,
    expectedV1BootstrapKitSHA256: V1_KIT_SHA256,
    replacementReleaseId: V2_RELEASE,
    replacementKitSHA256: V2_KIT_SHA256,
    replacementKitBytes: V2_KIT_BYTES,
    v1Envelope,
    envelope: v2Envelope,
    ...overrides,
  };
}

function firstArgs(request) {
  if (request.operation === GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover) {
    return [request.operation, request.operationId, request.targetIdentity, request.sshUser];
  }
  if (request.operation === GATE_C_FIRST_V2_ADMISSION_OPERATIONS.inspect) {
    return [
      request.operation, request.operationId, request.targetIdentity, request.sshUser,
      request.expectedServerReleaseId, request.expectedV1BootstrapReleaseId, request.expectedV1BootstrapKitSHA256,
      Buffer.from(JSON.stringify(request.v1Envelope), 'utf8').toString('base64url'),
    ];
  }
  return [
    request.operation, request.operationId, request.targetIdentity, request.sshUser,
    request.expectedServerReleaseId, request.expectedV1BootstrapReleaseId, request.expectedV1BootstrapKitSHA256,
    request.replacementReleaseId, request.replacementKitSHA256, String(request.replacementKitBytes),
    Buffer.from(JSON.stringify(request.v1Envelope), 'utf8').toString('base64url'),
    Buffer.from(JSON.stringify(request.envelope), 'utf8').toString('base64url'),
  ];
}

function invokeFirst(request, environment = {}) {
  const result = run('/bin/sh', ['-s', '--', ...firstArgs(request)], {
    input: firstV2Capsule,
    env: capsuleEnvironment(environment),
  });
  return { ...result, response: parseLastJson(result, 'first-v2 capsule') };
}

async function makeStaging(directory) {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  for (const candidate of [path.join(HOME, '.local'), path.join(HOME, '.local/share'), directory]) {
    await fs.chown(candidate, uid, gid);
    await fs.chmod(candidate, 0o700);
  }
}

async function stageArchive(source, destination, expectedBytes) {
  await fs.copyFile(source, destination);
  await fs.chown(destination, uid, gid);
  await fs.chmod(destination, 0o600);
  assert.equal((await fs.stat(destination)).size, expectedBytes);
}

async function invokeV1Capsule() {
  await makeStaging(V1_STAGING);
  await stageArchive(V1_KIT, path.join(V1_STAGING, 'sonuvi-bootstrap-kit-v1.tar'), V1_KIT_BYTES);
  const result = run('/bin/sh', ['-s', '--', V1_KIT_SHA256, String(V1_KIT_BYTES)], {
    input: v1Capsule,
    env: capsuleEnvironment(),
  });
  assertOk(result, 'actual December 1 v1 bootstrap capsule');
  assert.equal((await fs.readFile(path.join(V1_ROOT, '.sonuvi-bootstrap-kit-v1.sha256'), 'utf8')).trim(), V1_KIT_SHA256);
  assert.equal(await fs.lstat(V2_ROOT).then(() => true).catch(() => false), false);
}

function framedStage(envelope, attemptId, archive, target) {
  return Buffer.concat([
    Buffer.from(JSON.stringify({ operation: 'stage_release', envelope, attemptId, targetIdentity: target }) + '\n', 'utf8'),
    archive,
  ]);
}

async function establishV1Release() {
  const target = targetIdentity();
  const stage = run('/usr/bin/node', [path.join(V1_ROOT, 'scripts/sonuvi-release-stage.mjs')], {
    input: framedStage(v1Envelope, 'boot_first_v2_fresh_stage_0001', await fs.readFile(V1_ARCHIVE), target),
    env: capsuleEnvironment(),
  });
  const staged = parseLastJson(stage, 'v1 stage');
  assert.equal(stage.status, 0, stage.stderr);
  assert.equal(staged.ok, true);
  const activation = run('/usr/bin/node', [path.join(V1_ROOT, 'scripts/sonuvi-first-install-activate.mjs')], {
    input: JSON.stringify({
      operation: 'activate_first_install',
      envelope: v1Envelope,
      attemptId: 'boot_first_v2_fresh_stage_0001',
      targetIdentity: target,
      serverIdentity: 'fixture-first-v2-identity',
    }) + '\n',
    env: capsuleEnvironment(),
  });
  const activated = parseLastJson(activation, 'v1 activate');
  assert.equal(activation.status, 0, activation.stderr);
  assert.equal(activated.ok, true);
  assert.equal((await fs.realpath('/opt/sonuvi/current')).split(path.sep).at(-1), V1_RELEASE);
}

const PRESERVED = Object.freeze({
  'protected/administrator.json': '{"identity":"fixture-admin","enrolled":true}\n',
  'protected/controller-pairings.json': '{"pairings":["fixture-pairing"]}\n',
  'data/server-identity.json': '{"serverId":"fixture-independent-identity"}\n',
  'data/library-browse-index.json': '{"library":"preserve-me"}\n',
  'data/history.json': '{"history":["preserve-me"]}\n',
  'config/now-playing.config.json': '{"fixture":"preserve-me"}\n',
});

async function seedPreservedState() {
  const values = {};
  for (const [relative, contents] of Object.entries(PRESERVED)) {
    const file = path.join('/var/lib/sonuvi', relative);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(file, contents, { mode: 0o600 });
    await fs.chown(file, 0, 0);
    await fs.chmod(file, 0o600);
    values[relative] = digest(Buffer.from(contents, 'utf8'));
  }
  return values;
}

async function assertPreserved(expected) {
  for (const [relative, expectedDigest] of Object.entries(expected)) {
    assert.equal(digest(await fs.readFile(path.join('/var/lib/sonuvi', relative))), expectedDigest, 'protected state changed: ' + relative);
  }
}

function serviceStates() {
  return Object.fromEntries(['sonuvi-api.service', 'sonuvi-web.service'].map((unit) => {
    const result = run('/usr/bin/systemctl', ['is-active', unit]);
    return [unit, { status: result.status, state: String(result.stdout).trim() }];
  }));
}

async function resetFreshV1() {
  await fs.writeFile(FIXTURE_MARKER, 'owned by first-v2 disposable fixture\n', { mode: 0o600 });
  assert.equal(await fs.readFile(FIXTURE_MARKER, 'utf8'), 'owned by first-v2 disposable fixture\n');
  for (const unit of ['sonuvi-api.service', 'sonuvi-web.service']) {
    run('/usr/bin/systemctl', ['stop', unit]);
  }
  await fs.rm('/var/lib/sonuvi-bootstrap', { recursive: true, force: true });
  await fs.rm('/var/lib/sonuvi', { recursive: true, force: true });
  await fs.rm('/opt/sonuvi', { recursive: true, force: true });
  await fs.rm('/etc/sonuvi', { recursive: true, force: true });
  await fs.rm(path.join(HOME, '.local'), { recursive: true, force: true });
  await invokeV1Capsule();
  await establishV1Release();
  return await seedPreservedState();
}

async function stageV2Kit() {
  await makeStaging(V2_STAGING);
  await stageArchive(V2_KIT, path.join(V2_STAGING, 'sonuvi-bootstrap-kit-v2-' + V2_KIT_SHA256 + '.tar'), V2_KIT_BYTES);
}

function guardedCommand(key) {
  const command = gateCBootstrapAdmissionCommand(key, { requiresPassword: false });
  const prefix = '/usr/bin/sudo -n -- ';
  assert.equal(command.startsWith(prefix), true);
  return command.slice(prefix.length);
}

function invokeGuarded(key, input) {
  const result = run('/bin/sh', ['-c', 'exec ' + guardedCommand(key)], {
    input,
    env: capsuleEnvironment(),
  });
  return { ...result, response: parseLastJson(result, 'guarded ' + key) };
}

async function compileInterposer() {
  assertOk(run('/usr/bin/gcc', ['-shared', '-fPIC', '-O2', '-Wall', '-Wextra', '-o', INTERPOSER, INTERPOSER_SOURCE, '-ldl']), 'compile first-v2 interruption interposer');
}

async function interruptAdmission(request, phase) {
  const marker = '/run/sonuvi-first-v2-' + request.operationId + '-' + phase;
  await fs.rm(marker, { force: true });
  const child = spawn('/usr/bin/setsid', ['/bin/sh', '-s', '--', ...firstArgs(request)], {
    env: capsuleEnvironment({
      LD_PRELOAD: INTERPOSER,
      SONUVI_FIXTURE_NOREPLACE_INTERRUPT: phase,
      SONUVI_FIXTURE_NOREPLACE_MARKER: marker,
    }),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.stdin.end(firstV2Capsule);
  for (let attempt = 0; attempt < 300; attempt += 1) {
    if (await fs.lstat(marker).then(() => true).catch(() => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(await fs.lstat(marker).then(() => true).catch(() => false), true, 'interruption point was not reached');
  process.kill(-child.pid, 'SIGKILL');
  await new Promise((resolve) => child.once('close', resolve));
}

test('actual v1 fresh baseline admits immutable v2, then guarded existing-release upgrade preserves protected state', async () => {
  await fixtureFile(V1_KIT, V1_KIT_BYTES, V1_KIT_SHA256);
  await fixtureFile(V2_KIT, V2_KIT_BYTES, V2_KIT_SHA256);
  const preserved = await resetFreshV1();
  const servicesBeforeAdmission = serviceStates();
  for (const [unit, observed] of Object.entries(servicesBeforeAdmission)) {
    assert.deepEqual(observed, { status: 0, state: 'active' }, unit + ' must be active before first admission');
  }
  const request = firstRequest('bfa_11111111-1111-4111-8111-111111111111');
  // A v1-only inspection must not depend on a mutable candidate upload.
  const inspected = invokeFirst({ ...request,
    operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.inspect,
    operationId: 'bfa_10101010-1010-4010-8010-101010101010',
  });
  assert.equal(inspected.status, 0, inspected.stderr);
  assert.equal(inspected.response.state, 'v1_only_inspected');
  await stageV2Kit();
  const result = invokeFirst(request);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.response.contract, GATE_C_FIRST_V2_ADMISSION_CONTRACT);
  assert.equal(result.response.state, 'admitted');
  assert.equal((await fs.realpath('/opt/sonuvi/current')).split(path.sep).at(-1), V1_RELEASE, 'admission changed Server release');
  assert.deepEqual(serviceStates(), servicesBeforeAdmission, 'admission changed systemd service state');
  await assertPreserved(preserved);

  const repeat = invokeFirst(request);
  assert.equal(repeat.status, 0, repeat.stderr);
  assert.equal(repeat.response.state, 'already_admitted');
  const stale = invokeFirst({ ...request, envelope: { ...v2Envelope, signature: 'A'.repeat(86) } });
  assert.equal(stale.response.code, 'first_admission_operation_conflict');
  // A lost response can be retried after the client has removed its staged
  // archive: recovery is bound to the durable root-owned journal, not SFTP.
  await fs.rm(path.join(V2_STAGING, 'sonuvi-bootstrap-kit-v2-' + V2_KIT_SHA256 + '.tar'));
  const recovered = invokeFirst({ operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover, operationId: request.operationId,
    targetIdentity: request.targetIdentity, sshUser: request.sshUser });
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.equal(recovered.response.state, 'already_admitted');

  const target = request.targetIdentity;
  const staged = invokeGuarded('stageRelease', framedStage(v2Envelope, 'boot_first_v2_existing_stage_0001', await fs.readFile(V2_ARCHIVE), target));
  assert.equal(staged.status, 0, staged.stderr);
  assert.equal(staged.response.ok, true);
  const activated = invokeGuarded('activateExisting', Buffer.from(JSON.stringify({
    operation: 'activate_existing_install',
    attemptId: 'boot_first_v2_existing_stage_0001',
    targetIdentity: target,
    expectedPreviousReleaseId: V1_RELEASE,
    envelope: v2Envelope,
  }), 'utf8'));
  assert.equal(activated.status, 0, activated.stderr);
  assert.equal(activated.response.ok, true);
  const releaseRecovery = invokeGuarded('recoverExisting', Buffer.from(JSON.stringify({
    operation: 'recover_interrupted_upgrade',
    attemptId: 'boot_first_v2_existing_stage_0001',
    targetIdentity: target,
    expectedPreviousReleaseId: V1_RELEASE,
    envelope: v2Envelope,
  }), 'utf8'));
  assert.equal(releaseRecovery.status, 0, releaseRecovery.stderr);
  await assertPreserved(preserved);
});

test('first-admission rejects target, v1 baseline, pending-release, source ownership, and pre-existing v2 states without mutating v1', async () => {
  const preserved = await resetFreshV1();
  await stageV2Kit();
  const base = firstRequest('bfa_22222222-2222-4222-8222-222222222222');

  const wrongTarget = invokeFirst({ ...base, targetIdentity: 'sonuvi-target-v1-' + 'a'.repeat(64) });
  assert.equal(wrongTarget.response.code, 'first_admission_target_mismatch');
  const wrongRelease = invokeFirst({ ...base, expectedServerReleaseId: V2_RELEASE });
  assert.equal(wrongRelease.response.code, 'first_admission_v1_invalid');
  const wrongV1 = invokeFirst({ ...base, expectedV1BootstrapKitSHA256: 'b'.repeat(64) });
  assert.equal(wrongV1.response.code, 'first_admission_v1_invalid');
  const alteredEnvelope = invokeFirst({ ...base, envelope: { ...v2Envelope, signature: 'A'.repeat(86) } });
  assert.equal(alteredEnvelope.response.code, 'first_admission_signature_invalid');
  const wrongLength = invokeFirst({ ...base, replacementKitBytes: V2_KIT_BYTES + 1 });
  assert.equal(wrongLength.response.code, 'first_admission_release_mismatch');
  const wrongHash = invokeFirst({ ...base, replacementKitSHA256: 'c'.repeat(64) });
  assert.equal(wrongHash.response.code, 'first_admission_release_mismatch');

  await fs.mkdir('/var/lib/sonuvi/checkpoints', { recursive: true, mode: 0o700 });
  await fs.writeFile('/var/lib/sonuvi/checkpoints/release-activation.lock', 'pending\n', { mode: 0o600 });
  const pending = invokeFirst(base);
  assert.equal(pending.response.code, 'server_release_recovery_pending');
  await fs.rm('/var/lib/sonuvi/checkpoints/release-activation.lock');

  const staged = path.join(V2_STAGING, 'sonuvi-bootstrap-kit-v2-' + V2_KIT_SHA256 + '.tar');
  await fs.truncate(staged, V2_KIT_BYTES - 1);
  const truncated = invokeFirst(base);
  assert.equal(truncated.response.code, 'first_admission_candidate_size_invalid');
  await stageArchive(V2_KIT, staged, V2_KIT_BYTES);

  await fs.chmod(staged, 0o644);
  const mode = invokeFirst(base);
  assert.equal(mode.response.code, 'staging_mode_invalid');
  await fs.chmod(staged, 0o600);

  await fs.chown(staged, 0, 0);
  const wrongOwner = invokeFirst(base);
  assert.equal(wrongOwner.response.code, 'staging_owner_invalid');
  await fs.chown(staged, uid, gid);

  const hardlink = staged + '.hardlink';
  await fs.link(staged, hardlink);
  const hardlinked = invokeFirst(base);
  assert.equal(hardlinked.response.code, 'staging_source_invalid');
  await fs.rm(hardlink);

  await fs.rm(staged);
  await fs.symlink(V2_KIT, staged);
  const symlinked = invokeFirst(base);
  assert.equal(symlinked.response.code, 'staging_source_invalid');
  await fs.rm(staged);
  await stageArchive(V2_KIT, staged, V2_KIT_BYTES);

  // A same-length source mutation must be caught while copying before its
  // archive contents are considered. Recovery preserves the failed receipt
  // and does not reopen the user-owned source.
  const alteredRequest = firstRequest('bfa_23232323-2323-4232-8232-232323232323');
  const alteredBytes = await fs.readFile(staged);
  alteredBytes[0] ^= 0x01;
  await fs.writeFile(staged, alteredBytes, { mode: 0o600 });
  await fs.chown(staged, uid, gid);
  const alteredDigest = invokeFirst(alteredRequest);
  assert.equal(alteredDigest.response.code, 'first_admission_candidate_digest_invalid');
  await stageArchive(V2_KIT, staged, V2_KIT_BYTES);
  const alteredRecovery = invokeFirst({ operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover,
    operationId: alteredRequest.operationId, targetIdentity: alteredRequest.targetIdentity, sshUser: alteredRequest.sshUser });
  assert.equal(alteredRecovery.status, 0, alteredRecovery.stderr);
  assert.equal(alteredRecovery.response.state, 'aborted_before_promotion');

  // v1 helpers predate the common flock; their visible historical kit path
  // must still make admission require an exclusive maintenance window.
  const historical = spawn('/usr/bin/node', ['--eval', 'setInterval(() => {}, 1000)', path.join(V1_ROOT, 'scripts/sonuvi-release-stage.mjs')], {
    stdio: 'ignore',
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  const concurrentHelper = invokeFirst(base);
  assert.equal(concurrentHelper.response.code, 'exclusive_maintenance_required');
  historical.kill('SIGKILL');
  await new Promise((resolve) => historical.once('close', resolve));

  await fs.mkdir(V2_ROOT, { mode: 0o700 });
  const existing = invokeFirst(base);
  assert.equal(existing.response.code, 'first_admission_state_ambiguous');
  assert.equal(await fs.lstat(FIRST_ROOT).then(() => true).catch(() => false), false,
    'an existing v2 rejection created first-admission evidence');
  await fs.rm(V2_ROOT, { recursive: true, force: true });
  await assertPreserved(preserved);
  assert.equal(await fs.lstat(V1_ROOT).then((stat) => stat.isDirectory()), true);
});

test('first-admission promotion recovery records a bounded absent/present outcome and lock contention stays typed', async () => {
  await compileInterposer();
  for (const phase of ['before', 'after']) {
    await resetFreshV1();
    await stageV2Kit();
    const operationId = phase === 'before'
      ? 'bfa_33333333-3333-4333-8333-333333333333'
      : 'bfa_44444444-4444-4444-8444-444444444444';
    const request = firstRequest(operationId);
    await interruptAdmission(request, phase);
    const recovery = invokeFirst({ operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover, operationId,
      targetIdentity: request.targetIdentity, sshUser: request.sshUser });
    assert.equal(recovery.status, 0, recovery.stderr);
    assert.equal(recovery.response.state, phase === 'before' ? 'aborted_before_promotion' : 'committed_after_interruption');
  }

  await resetFreshV1();
  await stageV2Kit();
  const lock = path.join(BOOTSTRAP_ROOT, 'bootstrap-admission.lock');
  await fs.writeFile(lock, '', { mode: 0o600 });
  const holder = spawn('/usr/bin/flock', ['-n', lock, '/bin/sleep', '30']);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const busy = invokeFirst(firstRequest('bfa_55555555-5555-4555-8555-555555555555'));
  assert.equal(busy.response.code, 'operation_busy');
  holder.kill('SIGKILL');
  await new Promise((resolve) => holder.once('close', resolve));
});

test('the exact first-admission extractor rejects a traversal archive before any candidate promotion', async (t) => {
  const match = firstV2Capsule.toString('utf8').match(/const SAFE_EXTRACT_PY = String\.raw`([\s\S]*?)`;\nasync function extractCandidate/);
  assert.ok(match, 'exact capsule extractor is missing');
  const root = '/tmp/sonuvi-first-v2-traversal-fixture-' + process.pid;
  await fs.rm(root, { recursive: true, force: true });
  await fs.mkdir(root, { mode: 0o700 });
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  const archive = path.join(root, 'traversal.tar');
  const destination = path.join(root, 'candidate');
  assertOk(run('/usr/bin/python3', ['-c', String.raw`
import io, sys, tarfile
with tarfile.open(sys.argv[1], 'w') as archive:
    entry = tarfile.TarInfo('../outside')
    entry.mode = 0o600
    entry.size = 7
    archive.addfile(entry, io.BytesIO(b'blocked'))
`, archive]), 'create traversal archive');
  const result = run('/usr/bin/python3', ['-c', match[1], archive, destination, JSON.stringify(['../outside'])]);
  assert.notEqual(result.status, 0, 'traversal archive unexpectedly extracted');
  assert.equal(await fs.lstat(path.join(root, 'outside')).then(() => true).catch(() => false), false);
});
