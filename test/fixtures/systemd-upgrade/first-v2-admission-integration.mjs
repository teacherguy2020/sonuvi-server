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
import {
  MASTER_FORMAT,
  validateMasterConfiguration,
} from '../../../src/lib/master-configuration.mjs';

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
const FIXTURE_MARKER_CONTENTS = 'owned by first-v2 disposable fixture\n';
const FIXTURE_SYSTEMD_ROOT = '/etc/systemd/system';
const FIXTURE_SYSTEMD_UNITS = Object.freeze(['sonuvi-api.service', 'sonuvi-web.service']);
const CONFIG_RELATIVE = 'config/now-playing.config.json';
const CREDENTIALS_RELATIVE = 'protected/now-playing.env';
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

function resultDiagnostic(result) {
  return JSON.stringify({
    status: result.status,
    signal: result.signal || null,
    error: result.error ? String(result.error.message || result.error) : null,
    stdout: String(result.stdout || '').slice(-16 * 1024),
    stderr: String(result.stderr || '').slice(-16 * 1024),
  });
}

// Fresh-baseline failures otherwise hide the typed helper response behind an
// empty stderr assertion. These responses contain no fixture credentials.
function fullTypedResultDiagnostic(result) {
  return JSON.stringify({
    status: result.status,
    signal: result.signal || null,
    error: result.error ? String(result.error.message || result.error) : null,
    response: lastJson(result),
    stdout: String(result.stdout || ''),
    stderr: String(result.stderr || ''),
  });
}

function assertStatus(result, expected, label) {
  assert.equal(result.status, expected, label + ': ' + resultDiagnostic(result));
  return result;
}

function assertOk(result, label) {
  return assertStatus(result, 0, label);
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

function lastJson(result) {
  const line = String(result.stdout || '').trim().split(/\r?\n/).at(-1);
  try { return JSON.parse(line); } catch { return null; }
}

function parseLastJson(result, label) {
  const value = lastJson(result);
  assert.ok(value, label + ' returned no JSON: ' + resultDiagnostic(result));
  return value;
}

function assertTypedSuccess(result, label) {
  const response = lastJson(result);
  assert.equal(result.status, 0, label + ' failed: ' + fullTypedResultDiagnostic(result));
  assert.ok(response, label + ' returned no JSON: ' + fullTypedResultDiagnostic(result));
  assert.equal(response.ok, true, label + ' returned non-ok JSON: ' + fullTypedResultDiagnostic(result));
  return response;
}

function ensureUser(name, args) {
  if (run('/usr/bin/id', ['-u', name]).status === 0) return;
  assertOk(run('/usr/sbin/useradd', args), 'create fixture account');
}

ensureUser('sonuvi', ['--system', '--home-dir', '/nonexistent', '--shell', '/usr/sbin/nologin', 'sonuvi']);
ensureUser('sonuvi-first-v2', ['--create-home', '--home-dir', HOME, '--shell', '/bin/sh', 'sonuvi-first-v2']);
const uid = Number(run('/usr/bin/id', ['-u', 'sonuvi-first-v2']).stdout.trim());
const gid = Number(run('/usr/bin/id', ['-g', 'sonuvi-first-v2']).stdout.trim());
const serviceUid = Number(run('/usr/bin/id', ['-u', 'sonuvi']).stdout.trim());
const serviceGid = Number(run('/usr/bin/id', ['-g', 'sonuvi']).stdout.trim());
assert.equal(Number.isSafeInteger(serviceUid) && serviceUid >= 0, true, 'fixture service UID is invalid');
assert.equal(Number.isSafeInteger(serviceGid) && serviceGid >= 0, true, 'fixture service GID is invalid');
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
  assertTypedSuccess(stage, 'v1 stage');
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
  assertTypedSuccess(activation, 'v1 activate');
  assert.equal((await fs.realpath('/opt/sonuvi/current')).split(path.sep).at(-1), V1_RELEASE);
}

const LEGACY_CONFIGURATION = Object.freeze({
  fixture: 'preserve-me',
  ports: { api: 3101, ui: 8101 },
  paths: {
    musicLibraryRoot: '/var/lib/sonuvi/empty-library',
    podcastRoot: '/var/lib/sonuvi/empty-library/podcasts',
    subscriptionsJson: './subscriptions.json',
  },
  features: { radio: true, ratings: false, podcasts: false },
  runtime: { artCacheLimit: 251 },
  playback: { favoritesPlaylistName: 'Favorites' },
});

const PRESERVED = Object.freeze({
  'protected/administrator.json': '{"identity":"fixture-admin","enrolled":true}\n',
  'protected/controller-pairings.json': '{"pairings":["fixture-pairing"]}\n',
  'data/server-identity.json': '{"serverId":"fixture-independent-identity"}\n',
  // This is a real persisted browse-index shape, not a made-up marker. The
  // signed v2 release admits v1/v2/v3 catalog schemas; a schema-less object
  // correctly fails its compatibility gate before any services are changed.
  'data/library-browse-index.json': '{"schema":"now-playing.browse-index.v2","builtAt":"2026-12-05T00:00:00.000Z","dbUpdateAt":"","mpdHost":"","counts":{"artists":0,"albums":0,"tracks":0},"artists":[],"albums":[],"tracks":[],"fixture":"preserve-me"}\n',
  'data/history.json': '{"history":["preserve-me"]}\n',
  [CONFIG_RELATIVE]: JSON.stringify(LEGACY_CONFIGURATION) + '\n',
});

async function snapshotPreservedFile(relative) {
  const file = path.join('/var/lib/sonuvi', relative);
  const stat = await fs.lstat(file);
  assert.equal(stat.isFile() && !stat.isSymbolicLink(), true, 'preserved state must be a regular file: ' + relative);
  const bytes = await fs.readFile(file);
  return Object.freeze({
    bytes,
    sha256: digest(bytes),
    mode: stat.mode & 0o7777,
    uid: stat.uid,
    gid: stat.gid,
  });
}

async function assertPreservedFile(relative, expected) {
  const actual = await snapshotPreservedFile(relative);
  assert.equal(actual.sha256, expected.sha256, 'preserved state SHA-256 changed: ' + relative);
  assert.equal(Buffer.compare(actual.bytes, expected.bytes), 0, 'preserved state bytes changed: ' + relative);
  return actual;
}

async function seedPreservedState() {
  const values = {};
  for (const [relative, contents] of Object.entries(PRESERVED)) {
    const file = path.join('/var/lib/sonuvi', relative);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(file, contents, { mode: 0o600 });
    await fs.chown(file, 0, 0);
    await fs.chmod(file, 0o600);
    values[relative] = await snapshotPreservedFile(relative);
  }
  // This is the genuine fresh-install credential file, not a replacement
  // fixture secret. Its bytes must survive the later authorized migration.
  values[CREDENTIALS_RELATIVE] = await snapshotPreservedFile(CREDENTIALS_RELATIVE);
  const credentials = values[CREDENTIALS_RELATIVE].bytes.toString('utf8');
  assert.match(credentials, /^MOBILE_API_SECRET=.+$/m, 'fresh credentials are incomplete');
  assert.match(credentials, /^MOBILE_TRACK_ID_SECRET=.+$/m, 'fresh credentials are incomplete');
  return Object.freeze(values);
}

// This is intentionally used through first-v2 admission, before any Server
// release activation. Admission itself must retain even the legacy config bytes.
async function assertPreserved(expected) {
  for (const [relative, snapshot] of Object.entries(expected)) await assertPreservedFile(relative, snapshot);
}

async function assertProtectedMetadata(expected) {
  for (const [relative, snapshot] of Object.entries(expected)) {
    if (!relative.startsWith('protected/')) continue;
    const actual = await snapshotPreservedFile(relative);
    assert.equal(actual.mode, snapshot.mode, 'protected mode changed: ' + relative);
    assert.equal(actual.uid, snapshot.uid, 'protected owner changed: ' + relative);
    assert.equal(actual.gid, snapshot.gid, 'protected group changed: ' + relative);
    assert.equal(actual.mode, 0o600, 'protected file mode must remain root-only: ' + relative);
    assert.equal(actual.uid, 0, 'protected file must remain root-owned: ' + relative);
    assert.equal(actual.gid, 0, 'protected file group must remain root-owned: ' + relative);
  }
}

async function assertMigrationRollbackBackup(originalConfig, migratedConfigSHA256) {
  const backupRoot = '/var/lib/sonuvi/checkpoints/release-upgrade-backups';
  const transactions = await fs.readdir(backupRoot, { withFileTypes: true });
  const matches = [];
  for (const transaction of transactions.filter((entry) => entry.isDirectory()).sort((left, right) => left.name.localeCompare(right.name))) {
    const transactionRoot = path.join(backupRoot, transaction.name);
    const journalPath = path.join(transactionRoot, 'master-configuration.json');
    const journalStat = await fs.lstat(journalPath).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
    if (!journalStat) continue;
    assert.equal(journalStat.isFile() && !journalStat.isSymbolicLink(), true, 'master migration journal is unsafe');
    const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
    const migrationRoot = path.join(transactionRoot, 'master-migration');
    assert.equal(journal.version, 1, 'master migration journal version');
    assert.equal(journal.state, 'prepared', 'master migration journal state');
    assert.equal(journal.backupRoot, migrationRoot, 'master migration journal backup root');
    const backups = await fs.readdir(migrationRoot, { withFileTypes: true });
    for (const backup of backups.filter((entry) => entry.isDirectory() && entry.name.startsWith('master-')).sort((left, right) => left.name.localeCompare(right.name))) {
      const backupRoot = path.join(migrationRoot, backup.name);
      const manifestPath = path.join(backupRoot, 'manifest.json');
      const manifestStat = await fs.lstat(manifestPath).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
      if (!manifestStat) continue;
      assert.equal(manifestStat.isFile() && !manifestStat.isSymbolicLink(), true, 'master rollback manifest is unsafe');
      const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
      const original = manifest.files?.find((item) => item.file === path.join('/var/lib/sonuvi', CONFIG_RELATIVE));
      if (!original) continue;
      assert.equal(manifest.version, 1, 'master rollback manifest version');
      assert.equal(manifest.state, 'committed', 'master rollback manifest state');
      assert.equal(original.sha256, originalConfig.sha256, 'master rollback manifest lost original config SHA-256');
      assert.match(String(original.backup || ''), /^[0-9]+$/, 'master rollback config backup index is unsafe');
      const backupFile = path.join(backupRoot, original.backup);
      assert.equal(path.dirname(backupFile), backupRoot, 'master rollback config backup escapes migration root');
      const backupStat = await fs.lstat(backupFile);
      assert.equal(backupStat.isFile() && !backupStat.isSymbolicLink(), true, 'master rollback config backup is unsafe');
      const backupBytes = await fs.readFile(backupFile);
      assert.equal(digest(backupBytes), original.sha256, 'master rollback config backup SHA-256 mismatch');
      assert.equal(Buffer.compare(backupBytes, originalConfig.bytes), 0, 'master rollback config bytes differ from the v1 baseline');
      const after = manifest.after?.find((item) => item.file === path.join('/var/lib/sonuvi', CONFIG_RELATIVE));
      assert.ok(after, 'master rollback manifest lacks migrated config fingerprint');
      assert.equal(after.sha256, migratedConfigSHA256, 'master rollback manifest does not bind the migrated config');
      matches.push(backupRoot);
    }
  }
  assert.equal(matches.length, 1, 'expected exactly one committed master rollback backup for the fixture config');
}

// Existing v2 activation is allowed to migrate the legacy configuration, but
// only after admission has already preserved it byte-for-byte.
async function assertMigratedPreserved(expected) {
  for (const [relative, snapshot] of Object.entries(expected)) {
    if (relative !== CONFIG_RELATIVE) await assertPreservedFile(relative, snapshot);
  }
  const migrated = await snapshotPreservedFile(CONFIG_RELATIVE);
  const document = JSON.parse(migrated.bytes.toString('utf8'));
  assert.equal(document.format, MASTER_FORMAT, 'activated config must use the master format');
  assert.equal(document.version, 1, 'activated config must use master format v1');
  assert.deepEqual(validateMasterConfiguration(document), [], 'activated config must satisfy the master schema');
  assert.equal(document.core.fixture, LEGACY_CONFIGURATION.fixture, 'legacy fixture setting was not retained in core');
  assert.equal(document.core.environment, 'fresh-install', 'fresh baseline environment was not retained');
  assert.deepEqual(document.core.ports, LEGACY_CONFIGURATION.ports, 'legacy ports were not retained');
  assert.equal(document.core.paths?.musicLibraryRoot, undefined, 'mapped library path remained in legacy core');
  assert.equal(document.core.features?.radio, undefined, 'mapped radio setting remained in legacy core');
  assert.equal(document.plugins.library.musicLibraryRoot, LEGACY_CONFIGURATION.paths.musicLibraryRoot, 'library root was not migrated');
  assert.equal(document.plugins.podcasts.root, LEGACY_CONFIGURATION.paths.podcastRoot, 'podcast root was not migrated');
  assert.equal(document.plugins.podcasts.subscriptionsJson, LEGACY_CONFIGURATION.paths.subscriptionsJson, 'subscriptions path was not migrated');
  assert.equal(document.plugins.radio.enabled, LEGACY_CONFIGURATION.features.radio, 'radio setting was not migrated');
  assert.equal(document.plugins.ratings.enabled, LEGACY_CONFIGURATION.features.ratings, 'ratings setting was not migrated');
  assert.equal(document.plugins.podcasts.enabled, LEGACY_CONFIGURATION.features.podcasts, 'podcasts setting was not migrated');
  assert.equal(document.plugins.artwork.artCacheLimit, LEGACY_CONFIGURATION.runtime.artCacheLimit, 'artwork cache limit was not migrated');
  assert.equal(document.plugins.playback.favoritesPlaylistName, LEGACY_CONFIGURATION.playback.favoritesPlaylistName, 'playlist setting was not migrated');
  assert.equal(document.plugins.lastfm.enabled, false, 'master plugin defaults were not initialized');
  assert.equal(document.plugins.mpd.enabled, false, 'master plugin defaults were not initialized');
  assert.equal(document.plugins.moode.enabled, false, 'master plugin defaults were not initialized');
  assert.equal(migrated.mode, 0o600, 'migrated config mode');
  assert.equal(migrated.uid, serviceUid, 'migrated config owner');
  assert.equal(migrated.gid, serviceGid, 'migrated config group');
  const configDirectory = await fs.lstat('/var/lib/sonuvi/config');
  assert.equal(configDirectory.isDirectory() && !configDirectory.isSymbolicLink(), true, 'migrated config directory is unsafe');
  assert.equal(configDirectory.mode & 0o7777, 0o1770, 'migrated config directory mode');
  assert.equal(configDirectory.uid, serviceUid, 'migrated config directory owner');
  assert.equal(configDirectory.gid, serviceGid, 'migrated config directory group');
  const protectedDirectory = await fs.lstat('/var/lib/sonuvi/protected');
  assert.equal(protectedDirectory.isDirectory() && !protectedDirectory.isSymbolicLink(), true, 'protected directory is unsafe');
  assert.equal(protectedDirectory.mode & 0o7777, 0o710, 'protected directory mode');
  assert.equal(protectedDirectory.uid, 0, 'protected directory owner');
  assert.equal(protectedDirectory.gid, serviceGid, 'protected directory group');
  await assertProtectedMetadata(expected);
  await assertMigrationRollbackBackup(expected[CONFIG_RELATIVE], migrated.sha256);
}

async function retainedEvidenceSnapshot() {
  const root = await fs.lstat(FIRST_ROOT).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (!root) return null;
  const snapshot = {};
  async function visit(directory, relative = '') {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const file = path.join(directory, entry.name);
      const child = relative ? path.join(relative, entry.name) : entry.name;
      const stat = await fs.lstat(file);
      snapshot[child] = {
        kind: stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other',
        mode: stat.mode & 0o7777,
        uid: stat.uid,
        gid: stat.gid,
        nlink: stat.nlink,
        bytes: stat.size,
        sha256: stat.isFile() ? digest(await fs.readFile(file)) : null,
      };
      if (stat.isDirectory()) await visit(file, child);
    }
  }
  await visit(FIRST_ROOT);
  return snapshot;
}

function serviceStates() {
  return Object.fromEntries(['sonuvi-api.service', 'sonuvi-web.service'].map((unit) => {
    const result = run('/usr/bin/systemctl', ['is-active', unit]);
    return [unit, { status: result.status, state: String(result.stdout).trim() }];
  }));
}

function boundedDiagnostic(value, limit = 16 * 1024) {
  const text = String(value || '');
  return text.length > limit ? text.slice(-limit) : text;
}

function commandDiagnostic(command, args) {
  try {
    const result = run(command, args);
    return {
      status: result.status,
      signal: result.signal || null,
      stdout: boundedDiagnostic(result.stdout),
      stderr: boundedDiagnostic(result.stderr),
    };
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

async function fileDiagnostic(file) {
  try {
    const stat = await fs.lstat(file);
    const bytes = stat.isFile() && !stat.isSymbolicLink() ? await fs.readFile(file) : null;
    return {
      kind: stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other',
      mode: stat.mode & 0o7777,
      uid: stat.uid,
      gid: stat.gid,
      nlink: stat.nlink,
      bytes: stat.size,
      sha256: bytes ? digest(bytes) : null,
      contents: bytes ? boundedDiagnostic(bytes.toString('utf8')) : null,
    };
  } catch (error) {
    return error?.code === 'ENOENT' ? { missing: true } : { error: String(error?.message || error) };
  }
}

async function activationFailureDiagnostic() {
  const checkpoints = '/var/lib/sonuvi/checkpoints';
  const current = await fs.readlink('/opt/sonuvi/current').catch((error) => error?.code === 'ENOENT' ? null : `ERROR:${error?.message || error}`);
  const helperState = Object.fromEntries(await Promise.all([
    'release-activation.lock',
    'release-upgrade-state.json',
    'release-activation-state.json',
    'public-traffic-open.json',
  ].map(async (name) => [name, await fileDiagnostic(path.join(checkpoints, name))])));
  const backupRoot = path.join(checkpoints, 'release-upgrade-backups');
  const backupEntries = await fs.readdir(backupRoot, { withFileTypes: true })
    .then((entries) => entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().slice(-4))
    .catch((error) => error?.code === 'ENOENT' ? [] : [`ERROR:${error?.message || error}`]);
  const masterMigration = Object.fromEntries(await Promise.all(backupEntries
    .filter((name) => !name.startsWith('ERROR:'))
    .map(async (name) => [name, await fileDiagnostic(path.join(backupRoot, name, 'master-configuration.json'))])));
  const services = Object.fromEntries(['sonuvi-api.service', 'sonuvi-web.service'].map((unit) => [unit, {
    show: commandDiagnostic('/usr/bin/systemctl', ['show', '--no-pager', '--property=ActiveState,SubState,MainPID,Result,ExecMainCode,ExecMainStatus,Environment', unit]),
    status: commandDiagnostic('/usr/bin/systemctl', ['status', '--no-pager', '--lines=80', unit]),
    journal: commandDiagnostic('/usr/bin/journalctl', ['--no-pager', '--output=short-precise', '--lines=120', '--unit', unit]),
  }]));
  return JSON.stringify({ current, helperState, backupEntries, masterMigration, services }, null, 2);
}

async function assertGuardedActivation(result) {
  if (result.status === 0 && result.response?.ok === true) return result;
  const diagnostic = await activationFailureDiagnostic();
  assert.fail('guarded activate-existing response: ' + resultDiagnostic(result)
    + '\nfirst-v2 fixture activation diagnostic (captured before cleanup):\n' + diagnostic);
}

async function assertFixtureContainment() {
  const marker = await fs.lstat(FIXTURE_MARKER);
  assert.equal(marker.isFile() && !marker.isSymbolicLink(), true, 'fixture containment marker is unsafe');
  assert.equal(marker.nlink, 1, 'fixture containment marker must not be linked');
  assert.equal(marker.mode & 0o7777, 0o600, 'fixture containment marker mode');
  assert.equal(marker.uid, 0, 'fixture containment marker owner');
  assert.equal(marker.gid, 0, 'fixture containment marker group');
  assert.equal(await fs.readFile(FIXTURE_MARKER, 'utf8'), FIXTURE_MARKER_CONTENTS, 'fixture containment marker contents');
}

async function establishFixtureContainment() {
  const existing = await fs.lstat(FIXTURE_MARKER).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (existing) {
    assert.equal(existing.isFile() && !existing.isSymbolicLink(), true, 'existing fixture containment marker is unsafe');
    assert.equal(existing.nlink, 1, 'existing fixture containment marker must not be linked');
    assert.equal(await fs.readFile(FIXTURE_MARKER, 'utf8'), FIXTURE_MARKER_CONTENTS, 'existing fixture containment marker contents');
  } else {
    await fs.writeFile(FIXTURE_MARKER, FIXTURE_MARKER_CONTENTS, { mode: 0o600, flag: 'wx' });
  }
  await fs.chown(FIXTURE_MARKER, 0, 0);
  await fs.chmod(FIXTURE_MARKER, 0o600);
  await assertFixtureContainment();
}

async function resetFixtureSystemdUnits() {
  await assertFixtureContainment();
  // The disposable fixture owns only these exact systemd names. `disable
  // --now` removes their generated enablement symlinks and stops prior v2
  // processes before the signed v1 installer materializes its own unit bytes.
  for (const unit of FIXTURE_SYSTEMD_UNITS) run('/usr/bin/systemctl', ['disable', '--now', unit]);
  for (const unit of FIXTURE_SYSTEMD_UNITS) {
    const unitPath = path.join(FIXTURE_SYSTEMD_ROOT, unit);
    const dropInPath = unitPath + '.d';
    await fs.rm(unitPath, { recursive: true, force: true });
    await fs.rm(dropInPath, { recursive: true, force: true });
    assert.equal(await fs.lstat(unitPath).then(() => true).catch((error) => error?.code === 'ENOENT' ? false : Promise.reject(error)), false,
      'fixture-owned unit remained after reset: ' + unit);
    assert.equal(await fs.lstat(dropInPath).then(() => true).catch((error) => error?.code === 'ENOENT' ? false : Promise.reject(error)), false,
      'fixture-owned unit drop-in remained after reset: ' + unit);
  }
  assertOk(run('/usr/bin/systemctl', ['daemon-reload']), 'fixture systemd daemon-reload');
  for (const unit of FIXTURE_SYSTEMD_UNITS) run('/usr/bin/systemctl', ['reset-failed', unit]);
}

async function resetFreshV1() {
  await establishFixtureContainment();
  await resetFixtureSystemdUnits();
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

function invokeGuarded(key, input, { tolerateInvalidJson = false } = {}) {
  const result = run('/bin/sh', ['-c', 'exec ' + guardedCommand(key)], {
    input,
    env: capsuleEnvironment(),
  });
  return { ...result, response: tolerateInvalidJson ? lastJson(result) : parseLastJson(result, 'guarded ' + key) };
}

async function compileInterposer() {
  assertOk(run('/usr/bin/gcc', ['-shared', '-fPIC', '-O2', '-Wall', '-Wextra', '-o', INTERPOSER, INTERPOSER_SOURCE, '-ldl']), 'compile first-v2 interruption interposer');
}

function childDiagnostic(child) {
  return JSON.stringify({ pid: child.pid || null, exitCode: child.exitCode, signalCode: child.signalCode || null });
}

async function waitForChildExit(child, label, timeout = 5_000) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve, reject) => {
    let settled = false;
    const settle = (error = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.removeListener('exit', onExit);
      child.removeListener('error', onError);
      if (error) reject(error); else resolve();
    };
    const onExit = () => settle();
    const onError = (error) => settle(error);
    const timer = setTimeout(() => settle(new Error(label + ' did not exit within ' + timeout + 'ms: ' + childDiagnostic(child))), timeout);
    child.once('exit', onExit);
    child.once('error', onError);
    // Avoid the short race between the first state check and listener setup.
    if (child.exitCode !== null || child.signalCode !== null) settle();
  });
}

async function stopChild(child, label, { processGroup = false } = {}) {
  if (child.exitCode === null && child.signalCode === null) {
    let stopped = false;
    if (processGroup && child.pid) {
      try { process.kill(-child.pid, 'SIGKILL'); stopped = true; } catch (error) {
        if (error?.code !== 'ESRCH') throw error;
      }
    }
    if (!stopped) child.kill('SIGKILL');
  }
  await waitForChildExit(child, label);
  // Never wait on close while an interrupted descendant still owns inherited
  // pipes. This fixture needs only the leader's bounded exit confirmation.
  child.stdin?.destroy();
  child.stdout?.destroy();
  child.stderr?.destroy();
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
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  child.stdin.end(firstV2Capsule);
  try {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      if (await fs.lstat(marker).then(() => true).catch(() => false)) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(await fs.lstat(marker).then(() => true).catch(() => false), true,
      'interruption point was not reached: ' + childDiagnostic(child));
  } finally {
    await stopChild(child, 'first-v2 interruption leader', { processGroup: true });
  }
}

async function interruptDurableFirst(request, phase, kind) {
  const marker = '/run/sonuvi-first-v2-durable-' + kind + '-' + request.operationId + '-' + phase;
  await fs.rm(marker, { force: true });
  const child = spawn('/usr/bin/setsid', ['/bin/sh', '-s', '--', ...firstArgs(request)], {
    env: capsuleEnvironment({
      LD_PRELOAD: INTERPOSER,
      SONUVI_FIXTURE_DURABLE_INTERRUPT: phase,
      SONUVI_FIXTURE_DURABLE_MARKER: marker,
    }),
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  child.stdin.end(firstV2Capsule);
  try {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      if (await fs.lstat(marker).then(() => true).catch(() => false)) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(await fs.lstat(marker).then(() => true).catch(() => false), true,
      'durable ' + kind + ' interruption point was not reached (' + phase + '): ' + childDiagnostic(child));
  } finally {
    await stopChild(child, 'first-v2 durable ' + kind + ' interruption leader', { processGroup: true });
  }
}

async function interruptDurableAdmission(request, phase) {
  return interruptDurableFirst(request, phase, 'admission');
}

async function interruptDurableRecovery(request, phase) {
  return interruptDurableFirst(request, phase, 'recovery');
}

async function assertRetainedOperation(operationId, { staged = false } = {}) {
  const directory = path.join(FIRST_ROOT, staged ? '.' + operationId + '.creating' : operationId);
  const stat = await fs.lstat(directory);
  assert.equal(stat.isDirectory() && !stat.isSymbolicLink(), true, 'retained evidence directory is missing: ' + directory);
  const entries = await fs.readdir(directory);
  assert.ok(entries.length > 0, 'retained evidence directory is unexpectedly empty: ' + directory);
  for (const name of entries) {
    assert.equal(['intent.json', 'journal.json', 'incoming.tar', 'candidate'].includes(name)
      || name === '.intent.json-intent.tmp'
      || /^\.journal\.json-(preparing|prepared|promoted|committed|aborted_before_promotion)-[0-7]\.tmp$/.test(name), true,
    'retained evidence contains an unbounded temporary name: ' + name);
  }
}

function evidenceContentFingerprints(snapshot) {
  return new Set(Object.entries(snapshot || {})
    .filter(([, value]) => value.kind === 'file')
    .map(([, value]) => `${value.bytes}:${value.sha256}`));
}

function assertEvidenceBytesRetained(before, after, label) {
  const afterFingerprints = evidenceContentFingerprints(after);
  for (const fingerprint of evidenceContentFingerprints(before)) {
    // Recovery may replace journal.json, but every authenticated prior byte
    // must remain either at its original path or at a bounded receipt path.
    assert.equal(afterFingerprints.has(fingerprint), true, label + ' deleted retained evidence: ' + fingerprint);
  }
}

async function assertCommittedAdmissionReceipt(operationId) {
  const directory = path.join(FIRST_ROOT, operationId);
  const journalPath = path.join(directory, 'journal.json');
  const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  const journalStat = await fs.lstat(journalPath);
  assert.equal(journal.state, 'committed');
  assert.equal(journalStat.nlink, 2, 'committed journal needs its bounded linked receipt');
  const receipts = (await fs.readdir(directory)).filter((name) => /^\.journal\.json-committed-[0-7]\.tmp$/.test(name));
  const linked = [];
  for (const name of receipts) {
    const stat = await fs.lstat(path.join(directory, name));
    if (stat.nlink === 2) linked.push(stat);
  }
  assert.equal(linked.length, 1, 'committed journal needs exactly one linked current receipt');
  assert.equal(linked[0].dev, journalStat.dev);
  assert.equal(linked[0].ino, journalStat.ino);
}

async function assertGuardedStageAcceptsEvidence(request, label) {
  const attemptId = 'boot_first_v2_guard_' + request.operationId.slice(4).replaceAll('-', '') + '_' + label;
  const staged = invokeGuarded('stageRelease', framedStage(v2Envelope, attemptId, await fs.readFile(V2_ARCHIVE), request.targetIdentity));
  assertStatus(staged, 0, 'guarded stage after ' + label);
  assert.equal(staged.response.ok, true, resultDiagnostic(staged));
}

test('actual v1 fresh baseline admits immutable v2, then guarded existing-release activation migrates config with rollback preservation', async () => {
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
  assertStatus(inspected, 0, 'first-v2 inspection response');
  assert.equal(inspected.response.state, 'v1_only_inspected');
  await stageV2Kit();
  const result = invokeFirst(request);
  assertStatus(result, 0, 'first-v2 admission response');
  assert.equal(result.response.contract, GATE_C_FIRST_V2_ADMISSION_CONTRACT);
  assert.equal(result.response.state, 'admitted');
  assert.equal((await fs.realpath('/opt/sonuvi/current')).split(path.sep).at(-1), V1_RELEASE, 'admission changed Server release');
  assert.deepEqual(serviceStates(), servicesBeforeAdmission, 'admission changed systemd service state');
  await assertPreserved(preserved);

  const repeat = invokeFirst(request);
  assertStatus(repeat, 0, 'first-v2 repeat response');
  assert.equal(repeat.response.state, 'already_admitted');
  const stale = invokeFirst({ ...request, envelope: { ...v2Envelope, signature: 'A'.repeat(86) } });
  assert.equal(stale.response.code, 'first_admission_operation_conflict');
  // A lost response can be retried after the client has removed its staged
  // archive: recovery is bound to the durable root-owned journal, not SFTP.
  await fs.rm(path.join(V2_STAGING, 'sonuvi-bootstrap-kit-v2-' + V2_KIT_SHA256 + '.tar'));
  const recovered = invokeFirst({ operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover, operationId: request.operationId,
    targetIdentity: request.targetIdentity, sshUser: request.sshUser });
  assertStatus(recovered, 0, 'first-v2 lost-response recovery');
  assert.equal(recovered.response.state, 'already_admitted');

  const target = request.targetIdentity;
  const staged = invokeGuarded('stageRelease', framedStage(v2Envelope, 'boot_first_v2_existing_stage_0001', await fs.readFile(V2_ARCHIVE), target));
  assertStatus(staged, 0, 'guarded stage response');
  assert.equal(staged.response.ok, true, resultDiagnostic(staged));
  const activated = invokeGuarded('activateExisting', Buffer.from(JSON.stringify({
    operation: 'activate_existing_install',
    attemptId: 'boot_first_v2_existing_stage_0001',
    targetIdentity: target,
    expectedPreviousReleaseId: V1_RELEASE,
    envelope: v2Envelope,
  }), 'utf8'), { tolerateInvalidJson: true });
  // Preserve concrete helper journals, service state, and service logs before
  // a failed test's next reset removes this disposable fixture. The fixture
  // does not weaken the signed helper's health acceptance to obtain a pass.
  await assertGuardedActivation(activated);
  const releaseRecovery = invokeGuarded('recoverExisting', Buffer.from(JSON.stringify({
    operation: 'recover_interrupted_upgrade',
    targetIdentity: target,
  }), 'utf8'));
  assertStatus(releaseRecovery, 0, 'guarded recover-existing response');
  await assertMigratedPreserved(preserved);
});

test('first-admission rejects target, v1 baseline, pending-release, source ownership, and pre-existing v2 states without mutating v1', async () => {
  const preserved = await resetFreshV1();
  await stageV2Kit();
  const base = firstRequest('bfa_22222222-2222-4222-8222-222222222222');

  const wrongTarget = invokeFirst({ ...base, targetIdentity: 'sonuvi-target-v1-' + 'a'.repeat(64) });
  assert.equal(wrongTarget.response.code, 'first_admission_target_mismatch');
  const wrongSSHAccount = invokeFirst({ ...base, sshUser: 'wrong-fixture-user' });
  assert.equal(wrongSSHAccount.response.code, 'first_admission_ssh_user_mismatch');
  const wrongRelease = invokeFirst({ ...base, expectedServerReleaseId: V2_RELEASE });
  assert.equal(wrongRelease.response.code, 'first_admission_v1_invalid');
  const wrongV1 = invokeFirst({ ...base, expectedV1BootstrapKitSHA256: 'b'.repeat(64) });
  assert.equal(wrongV1.response.code, 'first_admission_v1_invalid');
  // v2's envelope is validly signed by the installed anchor, but it cannot
  // authenticate the v1 baseline. A made-up key ID must not become a signer.
  const wrongSignedV1Baseline = invokeFirst({ ...base, v1Envelope: v2Envelope });
  assert.equal(wrongSignedV1Baseline.response.code, 'first_admission_signed_baseline_invalid');
  const wrongV1Signer = invokeFirst({ ...base, v1Envelope: { ...v1Envelope, keyId: 'untrusted-fixture-ed25519' } });
  assert.equal(wrongV1Signer.response.code, 'first_admission_signature_invalid');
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
  assertStatus(alteredRecovery, 0, 'digest-failure recovery response');
  assert.equal(alteredRecovery.response.state, 'aborted_before_promotion');
  const retainedBeforeExistingV2 = await retainedEvidenceSnapshot();
  assert.ok(retainedBeforeExistingV2, 'digest-failure evidence must remain retained');

  // v1 helpers predate the common flock; their visible historical kit path
  // must still make admission require an exclusive maintenance window.
  const historical = spawn('/usr/bin/node', ['--eval', 'setInterval(() => {}, 1000)', path.join(V1_ROOT, 'scripts/sonuvi-release-stage.mjs')], {
    stdio: 'ignore',
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const concurrentHelper = invokeFirst(base);
    assert.equal(concurrentHelper.response.code, 'exclusive_maintenance_required');
  } finally {
    await stopChild(historical, 'historical-helper fixture');
  }

  await fs.mkdir(V2_ROOT, { mode: 0o700 });
  const existing = invokeFirst(base);
  assert.equal(existing.response.code, 'first_admission_state_ambiguous');
  assert.deepEqual(await retainedEvidenceSnapshot(), retainedBeforeExistingV2,
    'a later pre-existing-v2 rejection must retain, not erase or rewrite, prior digest-failure evidence');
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
    assertStatus(recovery, 0, 'NOREPLACE interruption recovery (' + phase + ')');
    assert.equal(recovery.response.state, phase === 'before' ? 'aborted_before_promotion' : 'committed_after_interruption');
  }

  await resetFreshV1();
  await stageV2Kit();
  const lock = path.join(BOOTSTRAP_ROOT, 'bootstrap-admission.lock');
  await fs.writeFile(lock, '', { mode: 0o600 });
  // --no-fork execs /bin/sleep under the lock, so one bounded kill reaps the
  // actual lock holder rather than orphaning a child with inherited pipes.
  const holder = spawn('/usr/bin/flock', ['-n', '--no-fork', lock, '/bin/sleep', '30'], { stdio: 'ignore' });
  try {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const busy = invokeFirst(firstRequest('bfa_55555555-5555-4555-8555-555555555555'));
    assert.equal(busy.response.code, 'operation_busy');
  } finally {
    await stopChild(holder, 'admission-lock holder');
  }
});

test('post-NOREPLACE promoted and committed journal crash windows retain evidence, recover repeatedly, and pass the guard', async () => {
  await compileInterposer();
  const boundaries = [
    'before_write', 'after_write', 'before_fsync', 'after_fsync',
    'before_replace', 'after_replace', 'before_receipt', 'after_receipt',
  ];
  let ordinal = 0x81;
  for (const state of ['journal_promoted', 'journal_committed']) {
    for (const boundary of boundaries) {
      const token = ordinal.toString(16).padStart(2, '0');
      ordinal += 1;
      const operationId = `bfa_${token.repeat(4)}-${token.repeat(2)}-4${token}${token[0]}-8${token}${token[0]}-${token.repeat(6)}`;
      const phase = state + '_' + boundary;
      const preserved = await resetFreshV1();
      await stageV2Kit();
      const request = firstRequest(operationId);
      await interruptDurableAdmission(request, phase);
      const beforeRecovery = await retainedEvidenceSnapshot();
      assert.ok(beforeRecovery, phase + ' must retain first-admission evidence');
      await assertRetainedOperation(operationId);
      assert.equal(await fs.lstat(V2_ROOT).then((stat) => stat.isDirectory() && !stat.isSymbolicLink()).catch(() => false), true,
        phase + ' occurs only after verified NOREPLACE promotion');

      const recoveryRequest = { operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover, operationId,
        targetIdentity: request.targetIdentity, sshUser: request.sshUser };
      const recovered = invokeFirst(recoveryRequest);
      assertStatus(recovered, 0, 'post-NOREPLACE journal recovery (' + phase + ')');
      assert.equal(['committed_after_interruption', 'already_admitted'].includes(recovered.response.state), true, resultDiagnostic(recovered));
      const afterRecovery = await retainedEvidenceSnapshot();
      assertEvidenceBytesRetained(beforeRecovery, afterRecovery, phase);
      await assertRetainedOperation(operationId);
      await assertCommittedAdmissionReceipt(operationId);

      const repeat = invokeFirst(recoveryRequest);
      assertStatus(repeat, 0, 'repeated post-NOREPLACE recovery (' + phase + ')');
      assert.equal(repeat.response.state, 'already_admitted', resultDiagnostic(repeat));
      await assertCommittedAdmissionReceipt(operationId);
      await assertGuardedStageAcceptsEvidence(request, phase);
      await assertPreserved(preserved);
    }
  }
});

test('interrupted recovery repairs post-NOREPLACE evidence without deleting it', async () => {
  await compileInterposer();
  const preserved = await resetFreshV1();
  await stageV2Kit();
  const request = firstRequest('bfa_a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1');
  await interruptDurableAdmission(request, 'journal_promoted_after_replace');
  const beforeRecovery = await retainedEvidenceSnapshot();
  assert.ok(beforeRecovery, 'post-promoted interruption must retain evidence');
  const recoveryRequest = { operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover, operationId: request.operationId,
    targetIdentity: request.targetIdentity, sshUser: request.sshUser };
  await interruptDurableRecovery(recoveryRequest, 'journal_committed_after_replace');
  const afterInterruptedRecovery = await retainedEvidenceSnapshot();
  assertEvidenceBytesRetained(beforeRecovery, afterInterruptedRecovery, 'interrupted recovery');
  await assertRetainedOperation(request.operationId);

  const recovered = invokeFirst(recoveryRequest);
  assertStatus(recovered, 0, 'recovery after an interrupted recovery');
  assert.equal(recovered.response.state, 'already_admitted', resultDiagnostic(recovered));
  await assertCommittedAdmissionReceipt(request.operationId);
  const repeat = invokeFirst(recoveryRequest);
  assertStatus(repeat, 0, 'repeat after interrupted recovery');
  assert.equal(repeat.response.state, 'already_admitted', resultDiagnostic(repeat));
  await assertGuardedStageAcceptsEvidence(request, 'interrupted_recovery');
  await assertPreserved(preserved);
});

test('recovery rejects v1 manifest whitespace drift before mutating a real pending operation', async () => {
  await compileInterposer();
  await resetFreshV1();
  await stageV2Kit();
  const request = firstRequest('bfa_a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2');
  // The complete private operation is deliberately stopped before its public
  // rename so this regression proves digest failure precedes publication too.
  await interruptDurableAdmission(request, 'operation_before_publish');
  const before = await retainedEvidenceSnapshot();
  assert.ok(before, 'pending private operation must retain evidence');
  await assertRetainedOperation(request.operationId, { staged: true });
  const manifestPath = path.join(V1_ROOT, 'bootstrap-kit-manifest.json');
  const original = await fs.readFile(manifestPath);
  const whitespaceOnly = Buffer.concat([original, Buffer.from(' \n', 'utf8')]);
  assert.deepEqual(JSON.parse(whitespaceOnly.toString('utf8')), JSON.parse(original.toString('utf8')));
  await fs.writeFile(manifestPath, whitespaceOnly);

  const recoveryRequest = { operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover, operationId: request.operationId,
    targetIdentity: request.targetIdentity, sshUser: request.sshUser };
  const blocked = invokeFirst(recoveryRequest);
  assertStatus(blocked, 1, 'whitespace-drift recovery refusal');
  assert.equal(blocked.response.code, 'first_admission_v1_invalid', resultDiagnostic(blocked));
  assert.deepEqual(await retainedEvidenceSnapshot(), before,
    'v1 manifest digest failure must leave pending evidence byte-for-byte unchanged');

  // Restore only the exact immutable fixture bytes; no evidence or state is
  // repaired manually before the normal bound recovery is allowed to proceed.
  await fs.writeFile(manifestPath, original);
  const recovered = invokeFirst(recoveryRequest);
  assertStatus(recovered, 0, 'recovery after exact v1 manifest restore');
  assert.equal(recovered.response.state, 'aborted_before_promotion', resultDiagnostic(recovered));
  await assertRetainedOperation(request.operationId);
});

test('first-admission durable write faults retain only bounded evidence and recover only a complete intent', async () => {
  await compileInterposer();
  const incomplete = [
    ['intent_before_write', 'bfa_61616161-6161-4161-8161-616161616161'],
    ['intent_after_write', 'bfa_62626262-6262-4262-8262-626262626262'],
    ['intent_before_fsync', 'bfa_63636363-6363-4363-8363-636363636363'],
    ['intent_after_fsync', 'bfa_64646464-6464-4464-8464-646464646464'],
    ['intent_before_publish', 'bfa_65656565-6565-4565-8565-656565656565'],
  ];
  for (const [phase, operationId] of incomplete) {
    await resetFreshV1();
    await stageV2Kit();
    const request = firstRequest(operationId);
    await interruptDurableAdmission(request, phase);
    const recovery = invokeFirst({ operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover, operationId,
      targetIdentity: request.targetIdentity, sshUser: request.sshUser });
    assertStatus(recovery, 1, 'incomplete intent recovery (' + phase + ')');
    assert.equal(recovery.response.code, 'first_admission_recovery_required', resultDiagnostic(recovery));
    await assertRetainedOperation(operationId, { staged: true });
    assert.equal(await fs.lstat(V2_ROOT).then(() => true).catch(() => false), false, phase + ' must not authorize v2');
  }

  const recoverable = [
    ['intent_after_publish', 'bfa_66666666-6666-4666-8666-666666666666'],
    ['journal_preparing_before_write', 'bfa_67676767-6767-4767-8767-676767676767'],
    ['journal_preparing_after_write', 'bfa_68686868-6868-4868-8868-686868686868'],
    ['journal_preparing_before_fsync', 'bfa_69696969-6969-4969-8969-696969696969'],
    ['journal_preparing_after_fsync', 'bfa_6a6a6a6a-6a6a-4a6a-8a6a-6a6a6a6a6a6a'],
    ['journal_preparing_before_publish', 'bfa_6b6b6b6b-6b6b-4b6b-8b6b-6b6b6b6b6b6b'],
    ['journal_preparing_after_publish', 'bfa_6c6c6c6c-6c6c-4c6c-8c6c-6c6c6c6c6c6c'],
    ['operation_before_publish', 'bfa_6d6d6d6d-6d6d-4d6d-8d6d-6d6d6d6d6d6d'],
    ['operation_after_publish', 'bfa_6e6e6e6e-6e6e-4e6e-8e6e-6e6e6e6e6e6e'],
    // These exercise replaceFile itself: its temporary write/sync, rename-over,
    // and post-rename receipt link are distinct crash boundaries from the
    // initial writeNewFile publication above.
    ['journal_prepared_before_write', 'bfa_75757575-7575-4757-8757-757575757575'],
    ['journal_prepared_after_write', 'bfa_76767676-7676-4767-8767-767676767676'],
    ['journal_prepared_before_fsync', 'bfa_77777777-7777-4777-8777-777777777777'],
    ['journal_prepared_after_fsync', 'bfa_78787878-7878-4787-8787-787878787878'],
    ['journal_prepared_before_replace', 'bfa_6f6f6f6f-6f6f-4f6f-8f6f-6f6f6f6f6f6f'],
    ['journal_prepared_after_replace', 'bfa_70707070-7070-4070-8070-707070707070'],
    ['journal_prepared_before_receipt', 'bfa_79797979-7979-4797-8797-797979797979'],
    ['journal_prepared_after_receipt', 'bfa_7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a'],
  ];
  for (const [phase, operationId] of recoverable) {
    await resetFreshV1();
    await stageV2Kit();
    const request = firstRequest(operationId);
    await interruptDurableAdmission(request, phase);
    const recovery = invokeFirst({ operation: GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover, operationId,
      targetIdentity: request.targetIdentity, sshUser: request.sshUser });
    assertStatus(recovery, 0, 'complete-intent recovery (' + phase + ')');
    assert.equal(recovery.response.state, 'aborted_before_promotion', resultDiagnostic(recovery));
    await assertRetainedOperation(operationId);
    assert.equal(await fs.lstat(V2_ROOT).then(() => true).catch(() => false), false, phase + ' must retain v1-only outcome');
  }
});

test('actual guarded helpers refuse pending and tampered retained first-admission lineage before helper load', async () => {
  for (const [kind, operationId] of [
    ['pending', 'bfa_73737373-7373-4373-8373-737373737373'],
    ['tampered', 'bfa_74747474-7474-4474-8474-747474747474'],
  ]) {
    await resetFreshV1();
    await stageV2Kit();
    const request = firstRequest(operationId);
    const admitted = invokeFirst(request);
    assertStatus(admitted, 0, 'admit before guard-lineage ' + kind);
    const operationRoot = path.join(FIRST_ROOT, operationId);
    const journalPath = path.join(operationRoot, 'journal.json');
    if (kind === 'pending') {
      const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
      journal.state = 'prepared';
      journal.updatedAt = new Date(Date.parse(journal.createdAt) + 1).toISOString();
      await fs.writeFile(journalPath, JSON.stringify(journal) + '\n', { mode: 0o600 });
    } else {
      const detached = path.join(operationRoot, '.journal.json-committed-1.tmp');
      await fs.copyFile(journalPath, detached);
      await fs.chown(detached, 0, 0);
      await fs.chmod(detached, 0o600);
    }
    const blocked = invokeGuarded('stageRelease', Buffer.alloc(0));
    assertStatus(blocked, 1, 'guarded helper refusal (' + kind + ')');
    assert.equal(blocked.response.code, 'bootstrap_recovery_required', resultDiagnostic(blocked));
  }
});

test('first-admission fails closed for unsupported NOREPLACE and a destination collision without overwrite', async () => {
  await compileInterposer();
  for (const [mode, operationId, code] of [
    ['unsupported', 'bfa_71717171-7171-4171-8171-717171717171', 'atomic_noreplace_unavailable'],
    ['collision', 'bfa_72727272-7272-4272-8272-727272727272', 'first_admission_v2_present'],
  ]) {
    const preserved = await resetFreshV1();
    await stageV2Kit();
    const request = firstRequest(operationId);
    const result = invokeFirst(request, { LD_PRELOAD: INTERPOSER, SONUVI_FIXTURE_NOREPLACE_MODE: mode });
    assertStatus(result, 1, 'NOREPLACE ' + mode + ' result');
    assert.equal(result.response.code, code, resultDiagnostic(result));
    await assertPreserved(preserved);
    await assertRetainedOperation(operationId);
    assert.equal(await fs.lstat(path.join(FIRST_ROOT, operationId, 'candidate')).then((stat) => stat.isDirectory()).catch(() => false), true,
      'verified candidate evidence must remain after ' + mode);
    if (mode === 'unsupported') {
      assert.equal(await fs.lstat(V2_ROOT).then(() => true).catch(() => false), false, 'unsupported NOREPLACE must not create v2');
    } else {
      const collision = await fs.lstat(V2_ROOT);
      assert.equal(collision.isDirectory() && !collision.isSymbolicLink(), true);
      assert.deepEqual(await fs.readdir(V2_ROOT), [], 'destination collision must not be overwritten');
    }
  }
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
