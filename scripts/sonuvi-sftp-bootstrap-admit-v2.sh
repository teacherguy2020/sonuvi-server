#!/bin/sh
# Fixed client-delivered first-v2 bootstrap admission capsule.  It is distinct
# from v2-to-v2 replacement: this program only admits a verified v2 kit onto a
# verified, still-preserved v1-only installation. Candidate archive contents
# remain data until both signed envelopes, inventories, and anchors verify.
set -eu
umask 077

contract='sonuvi.gate-c-first-v2-bootstrap-admission.v1'
operation="${1:-invalid}"
request_operation_id="${2:-}"
request_target_identity="${3:-}"
request_ssh_user="${4:-}"

fail() {
  code="$1"
  case "$operation" in
    inspect_first_v2_bootstrap_state|admit_first_v2_bootstrap_kit|recover_first_v2_bootstrap_admission) response_operation="$operation" ;;
    *) response_operation=invalid ;;
  esac
  response_operation_id='bfa_00000000-0000-4000-8000-000000000000'
  case "$request_operation_id" in
    bfa_????????-????-4???-[89ab]???-????????????)
      candidate_uuid="${request_operation_id#bfa_}"
      case "$candidate_uuid" in *[!A-Fa-f0-9_-]*) ;; *) response_operation_id="$request_operation_id" ;; esac
      ;;
  esac
  response_target_identity='sonuvi-target-v1-0000000000000000000000000000000000000000000000000000000000000000'
  case "$request_target_identity" in
    sonuvi-target-v1-*)
      target_suffix="${request_target_identity#sonuvi-target-v1-}"
      if [ "${#target_suffix}" -eq 64 ]; then
        case "$target_suffix" in *[!a-f0-9]*) ;; *) response_target_identity="$request_target_identity" ;; esac
      fi
      ;;
  esac
  response_ssh_user=invalid
  case "$request_ssh_user" in *[!A-Za-z0-9_-]*|'') ;; *) response_ssh_user="$request_ssh_user" ;; esac
  printf 'sonuvi_first_v2_bootstrap_admission_v1:%s\n' "$code" >&2
  printf '{"contract":"%s","operation":"%s","ok":false,"code":"%s","operationId":"%s","targetIdentity":"%s","sshUser":"%s"}\n' \
    "$contract" "$response_operation" "$code" "$response_operation_id" "$response_target_identity" "$response_ssh_user"
  exit "${2:-1}"
}

case "$operation" in
  inspect_first_v2_bootstrap_state) [ "$#" -eq 8 ] || fail invalid_arguments 64 ;;
  admit_first_v2_bootstrap_kit) [ "$#" -eq 12 ] || fail invalid_arguments 64 ;;
  recover_first_v2_bootstrap_admission) [ "$#" -eq 4 ] || fail invalid_arguments 64 ;;
  *) fail invalid_arguments 64 ;;
esac
[ "$(id -u)" -eq 0 ] || fail root_authorization_required 77
[ -n "${SUDO_USER:-}" ] || fail sudo_user_invalid 77
case "$SUDO_USER" in *[!A-Za-z0-9_-]*|'') fail sudo_user_invalid 77 ;; esac

# Lock before Node opens mutable state. The same lock protects v2 guards and
# replacement, while process inspection below covers historical v1 helpers that
# predate this protocol.
base_root=/var/lib/sonuvi-bootstrap
[ -d "$base_root" ] && [ ! -L "$base_root" ] || fail bootstrap_root_invalid 68
[ "$(stat -c %u:%g:%a -- "$base_root")" = '0:0:700' ] || fail bootstrap_root_permissions_invalid 68
lock_file="$base_root/bootstrap-admission.lock"
[ ! -L "$lock_file" ] || fail bootstrap_admission_lock_invalid 68
if [ ! -e "$lock_file" ]; then
  (umask 077; set -C; : > "$lock_file") 2>/dev/null || [ -e "$lock_file" ] || fail bootstrap_admission_lock_invalid 68
fi
[ -f "$lock_file" ] && [ ! -L "$lock_file" ] || fail bootstrap_admission_lock_invalid 68
[ "$(stat -c %u:%g:%a:%h -- "$lock_file")" = '0:0:600:1' ] || fail bootstrap_admission_lock_invalid 68
[ -x /usr/bin/flock ] || fail bootstrap_admission_lock_unavailable 69
exec 9>>"$lock_file"
/usr/bin/flock -n 9 || fail operation_busy 75

/usr/bin/node --input-type=module - "$@" <<'NODE'
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const CONTRACT = 'sonuvi.gate-c-first-v2-bootstrap-admission.v1';
const OPERATIONS = new Set(['inspect_first_v2_bootstrap_state', 'admit_first_v2_bootstrap_kit', 'recover_first_v2_bootstrap_admission']);
const FAILURE_CODES = new Set([
  'atomic_noreplace_unavailable', 'bootstrap_admission_lock_invalid', 'bootstrap_admission_lock_unavailable',
  'bootstrap_root_invalid', 'bootstrap_root_permissions_invalid', 'current_release_mismatch', 'exclusive_maintenance_required',
  'first_admission_candidate_archive_invalid', 'first_admission_candidate_copy_failed', 'first_admission_candidate_digest_invalid',
  'first_admission_candidate_inventory_invalid', 'first_admission_candidate_size_invalid', 'first_admission_envelope_invalid',
  'first_admission_journal_failed', 'first_admission_operation_conflict', 'first_admission_promotion_failed',
  'first_admission_recovery_required', 'first_admission_release_mismatch', 'first_admission_signature_invalid',
  'first_admission_signed_baseline_invalid', 'first_admission_ssh_user_mismatch', 'first_admission_state_ambiguous',
  'first_admission_state_invalid', 'first_admission_target_mismatch', 'first_admission_trust_anchor_mismatch',
  'first_admission_v1_invalid', 'first_admission_v2_present', 'invalid_arguments', 'operation_busy',
  'root_authorization_required', 'server_release_recovery_pending', 'staging_directory_invalid', 'staging_mode_invalid',
  'staging_owner_invalid', 'staging_source_invalid', 'staging_source_missing', 'sudo_user_invalid',
]);
const V1_FILES = Object.freeze([
  'etc/sonuvi/release-trust-anchors.json',
  'scripts/sonuvi-bootstrap-status.mjs',
  'scripts/sonuvi-debian-node-bootstrap.sh',
  'scripts/sonuvi-first-install-activate.mjs',
  'scripts/sonuvi-release-stage.mjs',
  'scripts/sonuvi-target-preflight.sh',
  'src/lib/atomic-file.mjs',
  'src/lib/master-configuration-migration.mjs',
  'src/lib/master-configuration.mjs',
  'src/lib/master-runtime-options.mjs',
  'src/lib/public-web-root.mjs',
  'src/lib/release-artifact.mjs',
  'src/lib/runtime-capabilities.mjs',
  'src/lib/runtime-config-security.mjs',
  'src/lib/sonuvi-bootstrap-contract.mjs',
  'src/lib/sonuvi-bootstrap-progress.mjs',
  'src/lib/sonuvi-bootstrap-status.mjs',
  'src/lib/sonuvi-fresh-install.mjs',
  'src/lib/sonuvi-gate-c-first-install.mjs',
  'src/lib/sonuvi-gate-c-release.mjs',
  'src/lib/sonuvi-gate-c-staging.mjs',
  'src/lib/sonuvi-gate-c-target-preflight.mjs',
]);
const V2_FILES = Object.freeze([
  'etc/sonuvi/release-trust-anchors.json',
  'scripts/sonuvi-bootstrap-status.mjs',
  'scripts/sonuvi-debian-node-bootstrap.sh',
  'scripts/sonuvi-existing-install-upgrade.mjs',
  'scripts/sonuvi-first-install-activate.mjs',
  'scripts/sonuvi-release-stage.mjs',
  'scripts/sonuvi-target-preflight.sh',
  'src/lib/atomic-file.mjs',
  'src/lib/master-configuration-migration.mjs',
  'src/lib/master-configuration-transaction.mjs',
  'src/lib/master-configuration-upgrade.mjs',
  'src/lib/master-configuration.mjs',
  'src/lib/master-runtime-options.mjs',
  'src/lib/public-web-root.mjs',
  'src/lib/release-activation.mjs',
  'src/lib/release-artifact.mjs',
  'src/lib/runtime-capabilities.mjs',
  'src/lib/runtime-config-security.mjs',
  'src/lib/sonuvi-bootstrap-contract.mjs',
  'src/lib/sonuvi-bootstrap-progress.mjs',
  'src/lib/sonuvi-bootstrap-status.mjs',
  'src/lib/sonuvi-fresh-install.mjs',
  'src/lib/sonuvi-gate-c-existing-install-upgrade.mjs',
  'src/lib/sonuvi-gate-c-first-install.mjs',
  'src/lib/sonuvi-gate-c-release.mjs',
  'src/lib/sonuvi-gate-c-staging.mjs',
  'src/lib/sonuvi-gate-c-target-preflight.mjs',
  'src/lib/sonuvi-linux-systemd-upgrade.mjs',
]);
const ROOT = '/var/lib/sonuvi-bootstrap';
const V1 = path.join(ROOT, 'bootstrap-kit-v1');
const V2 = path.join(ROOT, 'bootstrap-kit-v2');
const FIRST_ADMISSIONS = path.join(ROOT, 'bootstrap-kit-first-v2-admissions');
const REPLACEMENTS = path.join(ROOT, 'bootstrap-kit-replacements');
const TRUST_ROOT = '/etc/sonuvi';
const TRUST_FILE = path.join(TRUST_ROOT, 'release-trust-anchors.json');
const CURRENT_LINK = '/opt/sonuvi/current';
const MAX_KIT_BYTES = 16 * 1024 * 1024;
// This one-time bridge intentionally accepts only the actual immutable
// December v1 baseline and the already-published first v2 candidate. Future
// v2-to-v2 packages use the separate replacement protocol.
const SUPPORTED_V1_RELEASE_ID = 'sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee';
const SUPPORTED_V1_KIT_SHA256 = 'dc78044040f8f5ee6d032b5177d04976c9ad54b721fab24d28eb4301afc5be54';
const SUPPORTED_V1_KIT_MANIFEST_SHA256 = '411d87d15810ada07c45cfab128ead8c0807c980d6637fa453298212448f13f1';
const SUPPORTED_V1_RELEASE_MANIFEST_SHA256 = '040d3d9d82ed037541d2c2a37f2fdc1973e5886a3977d58ed9ac2518a24ad97d';
const SUPPORTED_V2_RELEASE_ID = 'sonuvi-7353655ad9f24f03943e6d52add33213ac2bd66941d0bb312487320588ea3354';
const SUPPORTED_V2_KIT_SHA256 = '4a50e64e87ab95a4823316b47b63924e3c91bfb607a5dd1ce92255f065c708f1';
const SUPPORTED_V2_KIT_BYTES = 293376;
const SUPPORTED_V2_KIT_MANIFEST_SHA256 = '3e37e872667f13cc147c4141a46f961a0a3eaf599f2e730a688e1ecf425890ee';
const SUPPORTED_V2_RELEASE_MANIFEST_SHA256 = '409e42f2b1314dd6baaa6434961f2e6214fb79d9f5956b4adaa532394260c912';
const operationIdPattern = /^bfa_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const releasePattern = /^sonuvi-[a-f0-9]{64}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const targetPattern = /^sonuvi-target-v1-[a-f0-9]{64}$/;
const sshUserPattern = /^[A-Za-z0-9_-]{1,64}$/;
const argv = process.argv.slice(2);
const operation = argv[0] || 'invalid';

class GateError extends Error {
  constructor(code) { super(code); this.code = code; }
}
let operationPhase = 'request';
const PHASE_FAILURE_CODES = Object.freeze({
  request: 'invalid_arguments', target: 'first_admission_target_mismatch', root: 'bootstrap_root_invalid',
  first_root: 'first_admission_recovery_required', history: 'first_admission_recovery_required',
  release: 'current_release_mismatch', server_recovery: 'server_release_recovery_pending',
  maintenance: 'exclusive_maintenance_required', v1: 'first_admission_v1_invalid', v2: 'first_admission_v2_present',
  trust: 'first_admission_trust_anchor_mismatch', envelope: 'first_admission_envelope_invalid',
  staging: 'staging_directory_invalid', journal: 'first_admission_journal_failed',
  copy: 'first_admission_candidate_copy_failed', candidate: 'first_admission_candidate_inventory_invalid',
  promotion: 'first_admission_promotion_failed', recovery: 'first_admission_recovery_required',
});
function phase(value) { operationPhase = value; }
function fail(code) { throw new GateError(FAILURE_CODES.has(code) ? code : 'first_admission_state_invalid'); }
function sameKeys(value, expected) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}
function canonicalJson(value) { return JSON.stringify(canonical(value)); }
function sha256(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }
function validId(value) { return typeof value === 'string' && operationIdPattern.test(value); }
function validDigest(value) { return typeof value === 'string' && digestPattern.test(value); }
function validRelease(value) { return typeof value === 'string' && releasePattern.test(value); }
function validTarget(value) { return typeof value === 'string' && targetPattern.test(value); }
function validSSHUser(value) { return typeof value === 'string' && sshUserPattern.test(value); }
function modeOf(stat) { return stat.mode & 0o7777; }
function ownerIsRoot(stat) { return stat.uid === 0 && stat.gid === 0; }
function validTimestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
function expectedDirectories(files) {
  const directories = new Set();
  for (const file of files) {
    let directory = path.posix.dirname(file);
    while (directory && directory !== '.') {
      directories.add(directory);
      directory = path.posix.dirname(directory);
    }
  }
  return [...directories].sort();
}
async function entry(filePath, { kind, mode, optional = false } = {}) {
  let stat;
  try { stat = await fs.lstat(filePath); } catch (error) {
    if (optional && error?.code === 'ENOENT') return null;
    fail('bootstrap_root_invalid');
  }
  if (stat.isSymbolicLink() || !ownerIsRoot(stat)
    || (kind === 'directory' && !stat.isDirectory()) || (kind === 'file' && !stat.isFile())
    || (mode !== undefined && modeOf(stat) !== mode)) fail('bootstrap_root_invalid');
  return stat;
}
function normalizedTrustAnchors(value, code = 'first_admission_trust_anchor_mismatch') {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length < 1 || Object.keys(value).length > 32) fail(code);
  const values = [];
  for (const keyId of Object.keys(value).sort()) {
    const pem = value[keyId];
    if (!/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(keyId) || typeof pem !== 'string' || pem.length > 16 * 1024) fail(code);
    let key;
    try { key = crypto.createPublicKey(pem); } catch { fail(code); }
    if (key.asymmetricKeyType !== 'ed25519') fail(code);
    values.push([keyId, key.export({ type: 'spki', format: 'der' }).toString('base64')]);
  }
  return values;
}
function trustFingerprint(value, code) {
  return sha256(Buffer.from(JSON.stringify(normalizedTrustAnchors(value, code)), 'utf8'));
}
async function anchorContext() {
  await entry(TRUST_ROOT, { kind: 'directory', mode: 0o755 });
  const trustStat = await entry(TRUST_FILE, { kind: 'file', mode: 0o644 });
  if (trustStat.nlink !== 1 || trustStat.size < 2 || trustStat.size > 64 * 1024) fail('first_admission_trust_anchor_mismatch');
  const bytes = await fs.readFile(TRUST_FILE).catch(() => fail('first_admission_trust_anchor_mismatch'));
  let anchors;
  try { anchors = JSON.parse(bytes.toString('utf8')); } catch { fail('first_admission_trust_anchor_mismatch'); }
  return { anchors, fingerprint: trustFingerprint(anchors, 'first_admission_trust_anchor_mismatch') };
}
function normalizeMetadata(input, code) {
  if (!sameKeys(input, ['artifact', 'bootstrap', 'contract', 'expiresAt', 'issuedAt', 'manifestSha256', 'releaseId', 'target'])
    || input.contract !== 'sonuvi.gate-c-release-metadata.v1'
    || !sameKeys(input.target, ['architecture', 'os']) || input.target.os !== 'linux' || input.target.architecture !== 'arm64'
    || !sameKeys(input.artifact, ['bytes', 'format', 'sha256']) || input.artifact.format !== 'sonuvi.release-tar.v1'
    || !Number.isSafeInteger(input.artifact.bytes) || input.artifact.bytes < 1 || input.artifact.bytes > 8 * 1024 * 1024 * 1024
    || !sameKeys(input.bootstrap, ['sha256', 'version']) || ![1, 2].includes(input.bootstrap.version)
    || !validRelease(input.releaseId) || !validDigest(input.manifestSha256) || !validDigest(input.artifact.sha256)
    || !validDigest(input.bootstrap.sha256) || !validTimestamp(input.issuedAt)
    || !(input.expiresAt === null || validTimestamp(input.expiresAt))
    || (input.expiresAt !== null && Date.parse(input.expiresAt) <= Date.parse(input.issuedAt))) fail(code);
  return canonical(input);
}
function verifyEnvelope(encoded, anchors, code) {
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9_-]{16,87382}$/.test(encoded)) fail(code);
  let envelope;
  let raw;
  try {
    raw = Buffer.from(encoded, 'base64url');
    if (raw.length < 1 || raw.length > 64 * 1024 || raw.toString('base64url') !== encoded) fail(code);
    envelope = JSON.parse(raw.toString('utf8'));
  } catch { fail(code); }
  if (!sameKeys(envelope, ['contract', 'keyId', 'payload', 'signature'])
    || envelope.contract !== 'sonuvi.gate-c-release-envelope.v1'
    || typeof envelope.keyId !== 'string' || !/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(envelope.keyId)
    || typeof envelope.signature !== 'string' || !/^[A-Za-z0-9_-]{80,256}$/.test(envelope.signature)) fail(code);
  const signature = Buffer.from(envelope.signature, 'base64url');
  if (signature.length !== 64 || signature.toString('base64url') !== envelope.signature) fail(code);
  const publicKeyPem = anchors[envelope.keyId];
  if (typeof publicKeyPem !== 'string') fail('first_admission_signature_invalid');
  const metadata = normalizeMetadata(envelope.payload, code);
  let valid = false;
  try {
    const key = crypto.createPublicKey(publicKeyPem);
    valid = key.asymmetricKeyType === 'ed25519'
      && crypto.verify(null, Buffer.from(canonicalJson(metadata), 'utf8'), key, signature);
  } catch { fail('first_admission_signature_invalid'); }
  if (!valid || (metadata.expiresAt !== null && Date.parse(metadata.expiresAt) <= Date.now())) fail('first_admission_signature_invalid');
  return { envelope, metadata, digest: sha256(raw) };
}
async function currentTargetIdentity() {
  const machinePath = '/etc/machine-id';
  const stat = await fs.lstat(machinePath).catch(() => null);
  if (!stat || !stat.isFile() || stat.isSymbolicLink() || !ownerIsRoot(stat)) fail('first_admission_target_mismatch');
  const machine = (await fs.readFile(machinePath, 'utf8').catch(() => '')).trim();
  if (!/^[a-f0-9]{32}$/.test(machine)) fail('first_admission_target_mismatch');
  return `sonuvi-target-v1-${sha256(Buffer.from(`sonuvi.gate-c.target.v1:${machine}`, 'utf8'))}`;
}
async function currentRelease(expectedReleaseId) {
  await entry('/opt/sonuvi', { kind: 'directory', mode: 0o755 });
  await entry('/opt/sonuvi/releases', { kind: 'directory' });
  const current = await fs.lstat(CURRENT_LINK).catch(() => null);
  if (!current || !current.isSymbolicLink() || !ownerIsRoot(current)
    || await fs.readlink(CURRENT_LINK).catch(() => '') !== `releases/${expectedReleaseId}`) fail('current_release_mismatch');
  const releaseRoot = path.join('/opt/sonuvi/releases', expectedReleaseId);
  await entry(releaseRoot, { kind: 'directory' });
  if (await fs.realpath(CURRENT_LINK).catch(() => '') !== await fs.realpath(releaseRoot).catch(() => '')) fail('current_release_mismatch');
  const manifestPath = path.join(releaseRoot, 'release-manifest.json');
  const manifestStat = await fs.lstat(manifestPath).catch(() => null);
  if (!manifestStat || !manifestStat.isFile() || manifestStat.isSymbolicLink() || !ownerIsRoot(manifestStat)
    || manifestStat.nlink !== 1 || manifestStat.size < 2 || manifestStat.size > 2 * 1024 * 1024 || (modeOf(manifestStat) & 0o022)) fail('current_release_mismatch');
  let manifestBytes;
  let manifest;
  try { manifestBytes = await fs.readFile(manifestPath); manifest = JSON.parse(manifestBytes.toString('utf8')); } catch { fail('current_release_mismatch'); }
  if (manifest?.releaseId !== expectedReleaseId) fail('current_release_mismatch');
  return { manifestSHA256: sha256(manifestBytes) };
}
async function assertNoServerReleaseRecovery() {
  const checkpointRoot = '/var/lib/sonuvi/checkpoints';
  const lock = path.join(checkpointRoot, 'release-activation.lock');
  if (await fs.lstat(lock).then(() => true).catch((error) => error?.code === 'ENOENT' ? false : true)) fail('server_release_recovery_pending');
  const statePath = path.join(checkpointRoot, 'release-upgrade-state.json');
  const stat = await fs.lstat(statePath).catch((error) => error?.code === 'ENOENT' ? null : fail('server_release_recovery_pending'));
  if (!stat) return;
  if (!stat.isFile() || stat.isSymbolicLink() || !ownerIsRoot(stat)) fail('server_release_recovery_pending');
  let state;
  try { state = JSON.parse(await fs.readFile(statePath, 'utf8')); } catch { fail('server_release_recovery_pending'); }
  if (state?.contract !== 'sonuvi.release-activation.v1' || !['committed', 'rolled-back', 'recovered'].includes(state.phase)) {
    fail('server_release_recovery_pending');
  }
}
async function assertNoHistoricalHelpers() {
  // Old v1 helpers never took the shared flock. Treat every executable or
  // imported module from either installed kit as conflicting maintenance, not
  // just the newer replacement helper names.
  const helperPattern = /\/var\/lib\/sonuvi-bootstrap\/bootstrap-kit-(?:v1|v2)\/(?:scripts|src\/lib)\//;
  const legacyCapsulePattern = /(?:^|\s)(?:\/bin\/sh|sh) -s -- [a-f0-9]{64} [0-9]{1,8}(?:\s|$)/;
  const entries = await fs.readdir('/proc').catch(() => fail('exclusive_maintenance_required'));
  for (const value of entries) {
    if (!/^[1-9][0-9]*$/.test(value)) continue;
    const command = await fs.readFile(`/proc/${value}/cmdline`).catch(() => null);
    if (!command?.length) continue;
    const line = command.toString('utf8').replaceAll('\0', ' ');
    if (helperPattern.test(line) || legacyCapsulePattern.test(line)) fail('exclusive_maintenance_required');
  }
}
async function assertKitTree(rootPath, { version, files, markerName, expectedMarker = null, expectedReleaseId = null, expectedAnchorFingerprint = null, label }) {
  const treeCode = label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid';
  const kitEntry = async (candidate, options) => {
    try { return await entry(candidate, options); } catch (error) {
      if (error instanceof GateError && error.code === 'bootstrap_root_invalid') fail(treeCode);
      throw error;
    }
  };
  await kitEntry(rootPath, { kind: 'directory', mode: 0o700 });
  const markerPath = path.join(rootPath, markerName);
  const manifestPath = path.join(rootPath, 'bootstrap-kit-manifest.json');
  const markerStat = await kitEntry(markerPath, { kind: 'file', mode: 0o600 });
  const manifestStat = await kitEntry(manifestPath, { kind: 'file', mode: 0o600 });
  if (markerStat.nlink !== 1 || manifestStat.nlink !== 1 || markerStat.size < 1 || markerStat.size > 128 || manifestStat.size < 2 || manifestStat.size > 128 * 1024) {
    fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
  }
  const marker = (await fs.readFile(markerPath, 'utf8')).trim();
  if (!validDigest(marker) || (expectedMarker && marker !== expectedMarker)) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
  const manifestBytes = await fs.readFile(manifestPath);
  let manifest;
  try { manifest = JSON.parse(manifestBytes.toString('utf8')); } catch { fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid'); }
  if (!sameKeys(manifest, ['contract', 'files', 'keyId', 'releaseId', 'target', 'version'])
    || manifest.contract !== `sonuvi.gate-c-bootstrap-kit.v${version}` || manifest.version !== version
    || !validRelease(manifest.releaseId) || (expectedReleaseId && manifest.releaseId !== expectedReleaseId)
    || typeof manifest.keyId !== 'string' || !/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(manifest.keyId)
    || !sameKeys(manifest.target, ['architecture', 'os']) || manifest.target.os !== 'linux' || manifest.target.architecture !== 'arm64'
    || !Array.isArray(manifest.files)) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
  const expectedSet = new Set(files);
  const manifestPaths = manifest.files.map((file) => file?.path).sort();
  if (JSON.stringify(manifestPaths) !== JSON.stringify(files)) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
  const actual = [];
  const visited = [];
  async function walk(directory, relative = '') {
    const children = await fs.readdir(directory, { withFileTypes: true }).catch(() => fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid'));
    for (const childEntry of children.sort((a, b) => a.name.localeCompare(b.name))) {
      const childPath = path.join(directory, childEntry.name);
      const child = relative ? path.posix.join(relative, childEntry.name) : childEntry.name;
      const stat = await fs.lstat(childPath).catch(() => fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid'));
      if (stat.isSymbolicLink() || !ownerIsRoot(stat)) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
      if (stat.isDirectory()) {
        if (modeOf(stat) !== 0o700) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
        visited.push(child);
        await walk(childPath, child);
      } else if (stat.isFile()) {
        if (modeOf(stat) !== 0o600 || stat.nlink !== 1) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
        visited.push(child);
        if (child === markerName || child === 'bootstrap-kit-manifest.json') continue;
        if (!expectedSet.has(child)) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
        const bytes = await fs.readFile(childPath);
        actual.push({ path: child, bytes: bytes.length, sha256: sha256(bytes) });
      } else fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
    }
  }
  await walk(rootPath);
  actual.sort((a, b) => a.path.localeCompare(b.path));
  const expectedTree = [...files, 'bootstrap-kit-manifest.json', markerName, ...expectedDirectories(files)].sort();
  if (JSON.stringify(visited.sort()) !== JSON.stringify(expectedTree)) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
  const manifestFiles = manifest.files.map((file) => {
    if (!sameKeys(file, ['bytes', 'path', 'sha256']) || !expectedSet.has(file.path) || !Number.isSafeInteger(file.bytes)
      || file.bytes < 0 || !validDigest(file.sha256)) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
    return { path: file.path, bytes: file.bytes, sha256: file.sha256 };
  }).sort((a, b) => a.path.localeCompare(b.path));
  if (JSON.stringify(manifestFiles) !== JSON.stringify(actual)) fail(label === 'v1' ? 'first_admission_v1_invalid' : 'first_admission_candidate_inventory_invalid');
  const kitAnchorPath = path.join(rootPath, 'etc/sonuvi/release-trust-anchors.json');
  await kitEntry(kitAnchorPath, { kind: 'file', mode: 0o600 });
  let kitAnchors;
  try { kitAnchors = JSON.parse(await fs.readFile(kitAnchorPath, 'utf8')); } catch { fail('first_admission_trust_anchor_mismatch'); }
  const fingerprint = trustFingerprint(kitAnchors, 'first_admission_trust_anchor_mismatch');
  if (!Object.hasOwn(kitAnchors, manifest.keyId)
    || (expectedAnchorFingerprint && fingerprint !== expectedAnchorFingerprint)) fail('first_admission_trust_anchor_mismatch');
  return { marker, manifest, manifestSHA256: sha256(manifestBytes), trustAnchorSHA256: fingerprint };
}
async function optionalV2() {
  const stat = await fs.lstat(V2).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_state_ambiguous'));
  if (!stat) return null;
  if (!stat.isDirectory() || stat.isSymbolicLink()) fail('first_admission_state_ambiguous');
  return stat;
}
async function ensureFirstRoot() {
  const stat = await fs.lstat(FIRST_ADMISSIONS).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required'));
  if (!stat) {
    await fs.mkdir(FIRST_ADMISSIONS, { mode: 0o700 }).catch(() => fail('first_admission_journal_failed'));
    await fs.chown(FIRST_ADMISSIONS, 0, 0).catch(() => fail('first_admission_journal_failed'));
    await fs.chmod(FIRST_ADMISSIONS, 0o700).catch(() => fail('first_admission_journal_failed'));
    await syncDirectory(ROOT);
    return;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink() || !ownerIsRoot(stat) || modeOf(stat) !== 0o700) fail('first_admission_recovery_required');
}
async function assertReplacementHistoryClear() {
  const stat = await fs.lstat(REPLACEMENTS).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required'));
  if (!stat) return;
  if (!stat.isDirectory() || stat.isSymbolicLink() || !ownerIsRoot(stat) || modeOf(stat) !== 0o700) fail('first_admission_recovery_required');
  const entries = await fs.readdir(REPLACEMENTS).catch(() => fail('first_admission_recovery_required'));
  if (entries.length !== 0) fail('first_admission_recovery_required');
}
async function syncDirectory(directory) {
  const handle = await fs.open(directory, 'r').catch(() => fail('first_admission_journal_failed'));
  try { await handle.sync(); } finally { await handle.close().catch(() => {}); }
}
// Durable-write receipts are intentionally retained rather than treated as
// disposable dotfiles. A power loss can occur after a temporary inode has
// been created, after its data is synced, after it has been linked into place,
// or while a later journal replacement is being published. These exact,
// operation-local names are the only non-final children that readers accept.
// They are not a general "ignore .tmp" rule.
const JOURNAL_STATES = Object.freeze(['preparing', 'prepared', 'promoted', 'committed', 'aborted_before_promotion']);
const JOURNAL_STATE_SET = new Set(JOURNAL_STATES);
const JOURNAL_STATE_ORDER = Object.freeze(Object.fromEntries(JOURNAL_STATES.map((state, index) => [state, index])));
const JOURNAL_TEMPORARY_GENERATIONS = 8;
const INTENT_TEMPORARY_NAME = '.intent.json-intent.tmp';
function journalTemporaryName(state, generation) {
  if (!JOURNAL_STATE_SET.has(state) || !Number.isInteger(generation) || generation < 0 || generation >= JOURNAL_TEMPORARY_GENERATIONS) {
    fail('first_admission_journal_failed');
  }
  return `.journal.json-${state}-${generation}.tmp`;
}
function journalTemporaryNames(state) {
  return Array.from({ length: JOURNAL_TEMPORARY_GENERATIONS }, (_, generation) => journalTemporaryName(state, generation));
}
function temporaryDescriptor(name) {
  if (name === INTENT_TEMPORARY_NAME) return { kind: 'intent', state: null, generation: 0 };
  const match = /^\.journal\.json-(preparing|prepared|promoted|committed|aborted_before_promotion)-([0-7])\.tmp$/.exec(name);
  if (!match) return null;
  return { kind: 'journal', state: match[1], generation: Number(match[2]) };
}
function operationStagingName(operationId) { return `.${operationId}.creating`; }
function canonicalBytes(value) { return Buffer.from(`${JSON.stringify(value)}\n`, 'utf8'); }
function isPrefix(bytes, complete) {
  return bytes.length <= complete.length && complete.subarray(0, bytes.length).equals(bytes);
}
function journalTimestamp(intent, state) {
  if (!JOURNAL_STATE_SET.has(state)) fail('first_admission_state_invalid');
  const created = Date.parse(intent.createdAt);
  const timestamp = new Date(created + JOURNAL_STATE_ORDER[state]).toISOString();
  if (!validTimestamp(timestamp)) fail('first_admission_state_invalid');
  return timestamp;
}
async function durableTemporary(directory, names, contents) {
  for (const name of names) {
    const temporary = path.join(directory, name);
    const existing = await fs.lstat(temporary).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_journal_failed'));
    if (!existing) {
      const handle = await fs.open(temporary, 'wx', 0o600).catch(() => fail('first_admission_journal_failed'));
      try {
        await handle.writeFile(contents);
        await handle.chown(0, 0);
        await handle.chmod(0o600);
        await handle.sync();
      } catch (error) {
        if (error instanceof GateError) throw error;
        fail('first_admission_journal_failed');
      } finally { await handle.close().catch(() => {}); }
      await syncDirectory(directory);
      return { name, temporary };
    }
    if (!existing.isFile() || existing.isSymbolicLink() || !ownerIsRoot(existing) || modeOf(existing) !== 0o600
      || existing.nlink !== 1 || existing.size > 64 * 1024) fail('first_admission_recovery_required');
    const bytes = await fs.readFile(temporary).catch(() => fail('first_admission_recovery_required'));
    if (bytes.length !== existing.size || !isPrefix(bytes, contents)) fail('first_admission_recovery_required');
    if (bytes.equals(contents)) {
      const handle = await fs.open(temporary, 'r').catch(() => fail('first_admission_recovery_required'));
      try { await handle.sync(); } finally { await handle.close().catch(() => {}); }
      await syncDirectory(directory);
      return { name, temporary };
    }
    // A short, authenticated prefix is immutable evidence of an interrupted
    // attempt. Keep it and use the next bounded generation for recovery.
  }
  fail('first_admission_recovery_required');
}
async function writeNewFile(directory, name, contents, temporaryNames) {
  const target = path.join(directory, name);
  const { temporary } = await durableTemporary(directory, temporaryNames, contents);
  await fs.link(temporary, target).catch(() => fail('first_admission_operation_conflict'));
  // Keep both hard links as a bounded, validated publication receipt. There
  // is deliberately no best-effort unlink whose interruption could strand an
  // otherwise authenticated operation.
  await syncDirectory(directory);
}
async function retainCurrentJournal(directory, journal) {
  if (!journal || !JOURNAL_STATE_SET.has(journal.state)) fail('first_admission_recovery_required');
  const target = path.join(directory, 'journal.json');
  const stat = await fs.lstat(target).catch(() => fail('first_admission_recovery_required'));
  const expected = canonicalBytes(journal);
  if (!stat.isFile() || stat.isSymbolicLink() || !ownerIsRoot(stat) || modeOf(stat) !== 0o600
    || ![1, 2].includes(stat.nlink) || stat.size !== expected.length) fail('first_admission_recovery_required');
  const bytes = await fs.readFile(target).catch(() => fail('first_admission_recovery_required'));
  if (!bytes.equals(expected)) fail('first_admission_recovery_required');
  if (stat.nlink === 2) return;
  // A prior rename may have reached journal.json immediately before a crash,
  // before its receipt hard link was created. Preserve that current state
  // before replacing it; no valid evidence is ever unlinked by recovery.
  for (const name of journalTemporaryNames(journal.state)) {
    const receipt = path.join(directory, name);
    const existing = await fs.lstat(receipt).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required'));
    if (existing) {
      if (!existing.isFile() || existing.isSymbolicLink() || !ownerIsRoot(existing) || modeOf(existing) !== 0o600
        || existing.nlink !== 1 || existing.size > expected.length) fail('first_admission_recovery_required');
      const observed = await fs.readFile(receipt).catch(() => fail('first_admission_recovery_required'));
      if (observed.length !== existing.size || !isPrefix(observed, expected)) fail('first_admission_recovery_required');
      continue;
    }
    await fs.link(target, receipt).catch(() => fail('first_admission_journal_failed'));
    await syncDirectory(directory);
    return;
  }
  fail('first_admission_recovery_required');
}
async function replaceFile(directory, name, contents, state, previousJournal) {
  const target = path.join(directory, name);
  await retainCurrentJournal(directory, previousJournal);
  const { temporary } = await durableTemporary(directory, journalTemporaryNames(state), contents);
  await fs.rename(temporary, target).catch(() => fail('first_admission_journal_failed'));
  await syncDirectory(directory);
  // Re-link the newly current journal under its bounded receipt name. Prior
  // receipts remain hard-linked after their current journal is replaced.
  await fs.link(target, temporary).catch(() => fail('first_admission_journal_failed'));
  await syncDirectory(directory);
}
function makeIntent(request, v1, anchors, installed, user, createdAt) {
  return {
    contract: CONTRACT,
    operationId: request.operationId,
    targetIdentity: request.targetIdentity,
    sshUser: request.sshUser,
    sshUID: user.uid,
    sshGID: user.gid,
    expectedServerReleaseId: request.expectedServerReleaseId,
    installedServerManifestSHA256: installed.manifestSHA256,
    // A durable, explicit proof that this operation began without a v2 root.
    // Recovery never derives admission authority from a later missing path.
    initialV2State: 'absent',
    v1BootstrapReleaseId: v1.manifest.releaseId,
    v1BootstrapKitSHA256: v1.marker,
    v1ManifestSHA256: v1.manifestSHA256,
    v1TrustAnchorSHA256: anchors.fingerprint,
    signedV1EnvelopeSHA256: request.signedV1EnvelopeSHA256,
    replacementReleaseId: request.replacementReleaseId,
    replacementKitSHA256: request.replacementKitSHA256,
    replacementKitBytes: request.replacementKitBytes,
    replacementManifestSHA256: SUPPORTED_V2_KIT_MANIFEST_SHA256,
    signedEnvelopeSHA256: request.signedEnvelopeSHA256,
    createdAt,
  };
}
function journalFromIntent(intent, state) {
  return { ...intent, state, updatedAt: journalTimestamp(intent, state) };
}
const INTENT_KEYS = Object.freeze([
  'contract', 'createdAt', 'expectedServerReleaseId', 'initialV2State', 'installedServerManifestSHA256', 'operationId', 'replacementKitBytes', 'replacementKitSHA256',
  'replacementManifestSHA256', 'replacementReleaseId', 'signedEnvelopeSHA256', 'signedV1EnvelopeSHA256', 'sshGID', 'sshUID', 'sshUser',
  'targetIdentity', 'v1BootstrapKitSHA256', 'v1BootstrapReleaseId', 'v1ManifestSHA256', 'v1TrustAnchorSHA256',
]);
const JOURNAL_KEYS = Object.freeze([...INTENT_KEYS, 'state', 'updatedAt']);
function validIntentFields(value, expectedId = null) {
  return value.contract === CONTRACT && validId(value.operationId) && (!expectedId || value.operationId === expectedId)
    && validTarget(value.targetIdentity) && validSSHUser(value.sshUser)
    && Number.isSafeInteger(value.sshUID) && value.sshUID >= 1 && Number.isSafeInteger(value.sshGID) && value.sshGID >= 1
    && value.expectedServerReleaseId === SUPPORTED_V1_RELEASE_ID && value.installedServerManifestSHA256 === SUPPORTED_V1_RELEASE_MANIFEST_SHA256
    && value.initialV2State === 'absent'
    && value.v1BootstrapReleaseId === SUPPORTED_V1_RELEASE_ID && value.v1BootstrapKitSHA256 === SUPPORTED_V1_KIT_SHA256
    && value.v1ManifestSHA256 === SUPPORTED_V1_KIT_MANIFEST_SHA256 && validDigest(value.v1TrustAnchorSHA256)
    && validDigest(value.signedV1EnvelopeSHA256) && value.replacementReleaseId === SUPPORTED_V2_RELEASE_ID
    && value.replacementKitSHA256 === SUPPORTED_V2_KIT_SHA256 && value.replacementKitBytes === SUPPORTED_V2_KIT_BYTES
    && value.replacementManifestSHA256 === SUPPORTED_V2_KIT_MANIFEST_SHA256
    && validDigest(value.signedEnvelopeSHA256) && validTimestamp(value.createdAt);
}
function validIntent(value, expectedId = null) {
  return sameKeys(value, INTENT_KEYS) && validIntentFields(value, expectedId);
}
function validJournal(value, expectedId = null) {
  return sameKeys(value, JOURNAL_KEYS) && validIntentFields(value, expectedId)
    && JOURNAL_STATE_SET.has(value.state)
    && validTimestamp(value.updatedAt) && Date.parse(value.updatedAt) >= Date.parse(value.createdAt);
}
function sameIntent(intent, journal) {
  return Object.entries(intent).every(([key, value]) => journal[key] === value);
}
async function readJsonFile(directory, name, validator, operationId, code = 'first_admission_recovery_required') {
  const file = path.join(directory, name);
  const stat = await fs.lstat(file).catch((error) => error?.code === 'ENOENT' ? null : fail(code));
  if (!stat) return null;
  if (!stat.isFile() || stat.isSymbolicLink() || !ownerIsRoot(stat) || modeOf(stat) !== 0o600
    || ![1, 2].includes(stat.nlink) || stat.size < 2 || stat.size > 64 * 1024) fail(code);
  let bytes;
  let value;
  try { bytes = await fs.readFile(file); value = JSON.parse(bytes.toString('utf8')); } catch { fail(code); }
  if (bytes.length !== stat.size || !validator(value, operationId) || !bytes.equals(canonicalBytes(value))) fail(code);
  return { value, stat, bytes };
}
function sameInode(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}
async function readTemporary(directory, name, descriptor) {
  const file = path.join(directory, name);
  const stat = await fs.lstat(file).catch(() => fail('first_admission_recovery_required'));
  if (!stat.isFile() || stat.isSymbolicLink() || !ownerIsRoot(stat) || modeOf(stat) !== 0o600
    || ![1, 2].includes(stat.nlink) || stat.size > 64 * 1024) fail('first_admission_recovery_required');
  const bytes = await fs.readFile(file).catch(() => fail('first_admission_recovery_required'));
  if (bytes.length !== stat.size) fail('first_admission_recovery_required');
  return { name, descriptor, stat, bytes };
}
async function readOperationDirectory(directory, operationId, { staged = false } = {}) {
  const stat = await fs.lstat(directory).catch(() => fail('first_admission_recovery_required'));
  if (!stat.isDirectory() || stat.isSymbolicLink() || !ownerIsRoot(stat) || modeOf(stat) !== 0o700) fail('first_admission_recovery_required');
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => fail('first_admission_recovery_required'));
  if (entries.length > 44) fail('first_admission_recovery_required');
  const temporaries = [];
  for (const item of entries) {
    if (item.isSymbolicLink()) fail('first_admission_recovery_required');
    if (['intent.json', 'journal.json', 'incoming.tar', 'candidate'].includes(item.name)) continue;
    const descriptor = temporaryDescriptor(item.name);
    if (!descriptor) fail('first_admission_recovery_required');
    temporaries.push(await readTemporary(directory, item.name, descriptor));
  }
  const intentFile = await readJsonFile(directory, 'intent.json', validIntent, operationId);
  if (!intentFile) fail('first_admission_recovery_required');
  const intent = intentFile.value;
  const intentTemporaries = temporaries.filter((temporary) => temporary.descriptor.kind === 'intent');
  if (intentTemporaries.length > 1) fail('first_admission_recovery_required');
  if (intentTemporaries.length === 1) {
    const temporary = intentTemporaries[0];
    if (intentFile.stat.nlink !== 2 || temporary.stat.nlink !== 2 || !sameInode(intentFile.stat, temporary.stat)
      || !temporary.bytes.equals(intentFile.bytes)) fail('first_admission_recovery_required');
  } else if (intentFile.stat.nlink !== 1) fail('first_admission_recovery_required');

  const journalFile = await readJsonFile(directory, 'journal.json', validJournal, operationId);
  const journal = journalFile?.value || null;
  if (journal && !sameIntent(intent, journal)) fail('first_admission_recovery_required');
  const journalTemporaries = temporaries.filter((temporary) => temporary.descriptor.kind === 'journal');
  let currentJournalReceipt = null;
  for (const temporary of journalTemporaries) {
    const expected = canonicalBytes(journalFromIntent(intent, temporary.descriptor.state));
    if (!isPrefix(temporary.bytes, expected)) fail('first_admission_recovery_required');
    const current = Boolean(journal && journal.state === temporary.descriptor.state);
    if (temporary.stat.nlink === 2) {
      if (!current || currentJournalReceipt || !journalFile || journalFile.stat.nlink !== 2
        || !sameInode(journalFile.stat, temporary.stat) || !temporary.bytes.equals(expected)
        || !journalFile.bytes.equals(expected)) fail('first_admission_recovery_required');
      currentJournalReceipt = temporary;
    } else if (temporary.stat.nlink !== 1 || (current && temporary.bytes.equals(expected))) {
      // A completed current-state receipt must be paired with journal.json.
      // Only a strict prefix can be a retained interrupted retry generation.
      fail('first_admission_recovery_required');
    }
    // A one-link strict prefix is a retained interrupted generation. It is
    // accepted only because the bounded name, owner/mode/link count, and exact
    // intent-bound byte prefix all verify.
  }
  if (journalFile && ((journalFile.stat.nlink === 2 && !currentJournalReceipt)
    || (journalFile.stat.nlink === 1 && currentJournalReceipt))) fail('first_admission_recovery_required');

  const incoming = await fs.lstat(path.join(directory, 'incoming.tar')).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required'));
  if (incoming && (!incoming.isFile() || incoming.isSymbolicLink() || !ownerIsRoot(incoming) || modeOf(incoming) !== 0o600
    || incoming.nlink !== 1 || incoming.size < 0 || incoming.size > MAX_KIT_BYTES)) fail('first_admission_recovery_required');
  const candidate = await fs.lstat(path.join(directory, 'candidate')).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required'));
  if (candidate && (!candidate.isDirectory() || candidate.isSymbolicLink() || !ownerIsRoot(candidate) || modeOf(candidate) !== 0o700)) fail('first_admission_recovery_required');
  return { directory, intent, journal, staged };
}
async function readOperation(operationId, { allowStaged = false } = {}) {
  const directory = path.join(FIRST_ADMISSIONS, operationId);
  const staging = path.join(FIRST_ADMISSIONS, operationStagingName(operationId));
  const [finalStat, stagingStat] = await Promise.all([
    fs.lstat(directory).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required')),
    fs.lstat(staging).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required')),
  ]);
  if (finalStat && stagingStat) fail('first_admission_recovery_required');
  if (finalStat) return readOperationDirectory(directory, operationId);
  if (!stagingStat) return null;
  if (!allowStaged) fail('first_admission_recovery_required');
  return readOperationDirectory(staging, operationId, { staged: true });
}
async function allOperations() {
  const root = await fs.lstat(FIRST_ADMISSIONS).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required'));
  if (!root) return [];
  if (!root.isDirectory() || root.isSymbolicLink() || !ownerIsRoot(root) || modeOf(root) !== 0o700) fail('first_admission_recovery_required');
  const entries = await fs.readdir(FIRST_ADMISSIONS, { withFileTypes: true }).catch(() => fail('first_admission_recovery_required'));
  if (entries.length > 128) fail('first_admission_recovery_required');
  const records = [];
  for (const item of entries) {
    // A .bfa_<id>.creating directory has not crossed the authenticated
    // publication boundary. It is intentionally visible only to recovery of
    // that exact ID, never to a new admission or an upgrade helper.
    if (!item.isDirectory() || item.isSymbolicLink() || !validId(item.name)) fail('first_admission_recovery_required');
    records.push(await readOperation(item.name));
  }
  records.sort((left, right) => Date.parse(left.intent.createdAt) - Date.parse(right.intent.createdAt));
  const identities = new Set();
  let previous = null;
  for (const record of records) {
    if (identities.has(record.intent.operationId) || (previous && Date.parse(record.intent.createdAt) <= Date.parse(previous.intent.createdAt))) {
      fail('first_admission_recovery_required');
    }
    identities.add(record.intent.operationId);
    if (!record.journal || !['committed', 'aborted_before_promotion'].includes(record.journal.state)) {
      fail('first_admission_recovery_required');
    }
    if (previous && (record.intent.targetIdentity !== previous.intent.targetIdentity
      || record.intent.v1BootstrapKitSHA256 !== previous.intent.v1BootstrapKitSHA256
      || record.intent.v1ManifestSHA256 !== previous.intent.v1ManifestSHA256
      || record.intent.installedServerManifestSHA256 !== previous.intent.installedServerManifestSHA256)) fail('first_admission_recovery_required');
    previous = record;
  }
  const committed = records.filter((record) => record.journal.state === 'committed');
  if (committed.length > 1) fail('first_admission_recovery_required');
  return records;
}
async function assertNoOtherFirstAdmissions(operationId) {
  const root = await fs.lstat(FIRST_ADMISSIONS).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required'));
  if (!root) return;
  if (!root.isDirectory() || root.isSymbolicLink() || !ownerIsRoot(root) || modeOf(root) !== 0o700) fail('first_admission_recovery_required');
  const entries = await fs.readdir(FIRST_ADMISSIONS, { withFileTypes: true }).catch(() => fail('first_admission_recovery_required'));
  const ownStaging = operationStagingName(operationId);
  for (const item of entries) {
    if (!item.isDirectory() || item.isSymbolicLink()) fail('first_admission_recovery_required');
    if (item.name === operationId || item.name === ownStaging) continue;
    if (!validId(item.name)) fail('first_admission_recovery_required');
    const record = await readOperation(item.name);
    if (!record?.journal || !['committed', 'aborted_before_promotion'].includes(record.journal.state)) {
      fail('first_admission_recovery_required');
    }
    if (record.journal.state === 'committed') fail('first_admission_state_ambiguous');
  }
}
async function createOperation(intent) {
  const directory = path.join(FIRST_ADMISSIONS, intent.operationId);
  const staging = path.join(FIRST_ADMISSIONS, operationStagingName(intent.operationId));
  const existing = await fs.lstat(directory).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_journal_failed'));
  if (existing) fail('first_admission_operation_conflict');
  await fs.mkdir(staging, { mode: 0o700 }).catch(() => fail('first_admission_operation_conflict'));
  await fs.chown(staging, 0, 0).catch(() => fail('first_admission_journal_failed'));
  await fs.chmod(staging, 0o700).catch(() => fail('first_admission_journal_failed'));
  await syncDirectory(FIRST_ADMISSIONS);
  await writeNewFile(staging, 'intent.json', canonicalBytes(intent), [INTENT_TEMPORARY_NAME]);
  const journal = journalFromIntent(intent, 'preparing');
  await writeNewFile(staging, 'journal.json', canonicalBytes(journal), journalTemporaryNames('preparing'));
  const finalBeforePublish = await fs.lstat(directory).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_journal_failed'));
  if (finalBeforePublish) fail('first_admission_operation_conflict');
  await fs.rename(staging, directory).catch(() => fail('first_admission_journal_failed'));
  await syncDirectory(FIRST_ADMISSIONS);
  return { directory, intent, journal, staged: false };
}
async function publishStagedOperation(record) {
  if (!record?.staged) return record;
  const directory = path.join(FIRST_ADMISSIONS, record.intent.operationId);
  const existing = await fs.lstat(directory).catch((error) => error?.code === 'ENOENT' ? null : fail('first_admission_recovery_required'));
  if (existing) fail('first_admission_recovery_required');
  await fs.rename(record.directory, directory).catch(() => fail('first_admission_recovery_required'));
  await syncDirectory(FIRST_ADMISSIONS).catch(() => fail('first_admission_recovery_required'));
  record.directory = directory;
  record.staged = false;
  return record;
}
async function transition(record, state) {
  if (!record?.journal || !JOURNAL_STATE_SET.has(state) || JOURNAL_STATE_ORDER[state] <= JOURNAL_STATE_ORDER[record.journal.state]) {
    fail('first_admission_state_invalid');
  }
  const updated = journalFromIntent(record.intent, state);
  await replaceFile(record.directory, 'journal.json', canonicalBytes(updated), state, record.journal);
  record.journal = updated;
  return updated;
}
function sudoIdentity(expectedSSHUser, expectedIdentity = null) {
  const sudoUser = process.env.SUDO_USER || '';
  if (!validSSHUser(sudoUser)) fail('sudo_user_invalid');
  if (sudoUser !== expectedSSHUser) fail('first_admission_ssh_user_mismatch');
  let uid; let gid; let passwd;
  try {
    uid = Number(execFileSync('/usr/bin/id', ['-u', sudoUser], { encoding: 'utf8' }).trim());
    gid = Number(execFileSync('/usr/bin/id', ['-g', sudoUser], { encoding: 'utf8' }).trim());
    passwd = execFileSync('/usr/bin/getent', ['passwd', sudoUser], { encoding: 'utf8' }).trim();
  } catch { fail('sudo_user_invalid'); }
  if (!Number.isSafeInteger(uid) || uid < 1 || !Number.isSafeInteger(gid) || gid < 1
    || Number(process.env.SUDO_UID) !== uid || Number(process.env.SUDO_GID) !== gid) fail('sudo_user_invalid');
  if (expectedIdentity && (uid !== expectedIdentity.uid || gid !== expectedIdentity.gid)) fail('first_admission_ssh_user_mismatch');
  return { uid, gid, passwd };
}
async function sourceHome(expectedSSHUser, expectedIdentity = null) {
  const { uid, gid, passwd } = sudoIdentity(expectedSSHUser, expectedIdentity);
  const fields = passwd.split(':');
  if (fields.length < 7 || fields[0] !== expectedSSHUser || !path.isAbsolute(fields[5])) fail('staging_directory_invalid');
  const home = await fs.realpath(fields[5]).catch(() => null);
  if (!home || home !== fields[5] || home === '/') fail('staging_directory_invalid');
  const { constants } = await import('node:fs');
  const handles = [];
  const openDirectory = async (parent, child, first = false) => {
    const candidate = first ? child : `/proc/self/fd/${parent.fd}/${child}`;
    const handle = await fs.open(candidate, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW).catch(() => fail('staging_directory_invalid'));
    const stat = await handle.stat();
    // The account home may retain a conventional read-only 0755 mode, but it
    // must be owned by the authenticated user and never writable by group or
    // others. Every actual staging component is exactly private 0700.
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid || stat.gid !== gid
      || (first ? (modeOf(stat) & 0o022) !== 0 : modeOf(stat) !== 0o700)) {
      await handle.close().catch(() => {}); fail('staging_owner_invalid');
    }
    handles.push(handle);
    return handle;
  };
  let directoryHandle = await openDirectory(null, home, true);
  for (const segment of ['.local', 'share', 'sonuvi-bootstrap-v2']) directoryHandle = await openDirectory(directoryHandle, segment);
  return { uid, gid, directoryHandle, handles };
}
async function closeSourceHome(user) {
  for (const handle of [...(user?.handles || [])].reverse()) await handle.close().catch(() => {});
}
async function stagedArchiveHandle(user, digest) {
  const { constants } = await import('node:fs');
  const name = `sonuvi-bootstrap-kit-v2-${digest}.tar`;
  const source = `/proc/self/fd/${user.directoryHandle.fd}/${name}`;
  const handle = await fs.open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch((error) => {
    fail(error?.code === 'ELOOP' ? 'staging_source_invalid' : 'staging_source_missing');
  });
  const stat = await handle.stat();
  if (!stat.isFile() || stat.nlink !== 1) { await handle.close(); fail('staging_source_invalid'); }
  return handle;
}
async function copyStagedArchive(source, destination, expectedBytes, expectedDigest, uid, gid) {
  const { constants } = await import('node:fs');
  let output;
  try {
    const before = await source.stat();
    if (!before.isFile() || before.uid !== uid || before.gid !== gid) fail('staging_owner_invalid');
    if (before.nlink !== 1) fail('staging_source_invalid');
    if (modeOf(before) !== 0o600) fail('staging_mode_invalid');
    if (before.size !== expectedBytes) fail('first_admission_candidate_size_invalid');
    output = await fs.open(destination, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
    const hash = crypto.createHash('sha256');
    const buffer = Buffer.alloc(64 * 1024);
    let offset = 0;
    while (offset < expectedBytes) {
      const { bytesRead } = await source.read(buffer, 0, Math.min(buffer.length, expectedBytes - offset), offset);
      if (bytesRead <= 0) fail('first_admission_candidate_size_invalid');
      const chunk = buffer.subarray(0, bytesRead);
      hash.update(chunk);
      let written = 0;
      while (written < bytesRead) {
        const result = await output.write(chunk, written, bytesRead - written, offset + written);
        if (result.bytesWritten <= 0) fail('first_admission_candidate_archive_invalid');
        written += result.bytesWritten;
      }
      offset += bytesRead;
    }
    const after = await source.stat();
    if (after.dev !== before.dev || after.ino !== before.ino || after.size !== before.size || after.mtimeMs !== before.mtimeMs
      || after.nlink !== before.nlink) fail('staging_source_invalid');
    if (hash.digest('hex') !== expectedDigest) fail('first_admission_candidate_digest_invalid');
    await output.chown(0, 0); await output.chmod(0o600); await output.sync();
  } finally { await output?.close().catch(() => {}); }
}
const SAFE_EXTRACT_PY = String.raw`import json, os, posixpath, sys, tarfile
archive_path, destination, expected_json = sys.argv[1:4]
expected = set(json.loads(expected_json))
expected_dirs = set()
for item in expected:
    parent = posixpath.dirname(item)
    while parent and parent != '.':
        expected_dirs.add(parent)
        parent = posixpath.dirname(parent)
expected_files = expected - expected_dirs
if not expected or len(expected) > 128: raise SystemExit(2)
os.mkdir(destination, 0o700)
with tarfile.open(archive_path, mode='r:') as archive:
    members = archive.getmembers()
    if not members or len(members) != len(expected) or len(members) > 128: raise SystemExit(3)
    seen = set(); normalized = []; total = 0
    for member in members:
        name = member.name
        if not name or name.startswith('/') or '\\' in name or '\x00' in name or member.pax_headers: raise SystemExit(4)
        if member.isdir() and name.endswith('/'): name = name[:-1]
        if posixpath.normpath(name) != name or name in ('.', '..') or any(part in ('', '.', '..') for part in name.split('/')): raise SystemExit(5)
        if name in seen or name not in expected: raise SystemExit(6)
        if member.isdir():
            if name not in expected_dirs or member.mode != 0o700: raise SystemExit(7)
            normalized.append((member, name, True))
        elif member.isfile():
            if name not in expected_files or member.mode != 0o600: raise SystemExit(8)
            if member.size < 0 or member.size > 16 * 1024 * 1024: raise SystemExit(9)
            total += member.size
            if total > 32 * 1024 * 1024: raise SystemExit(10)
            normalized.append((member, name, False))
        else: raise SystemExit(11)
        if member.uid < 0 or member.gid < 0 or member.uid > 2147483647 or member.gid > 2147483647: raise SystemExit(12)
        seen.add(name)
    if seen != expected: raise SystemExit(13)
    for member, name, is_directory in sorted(normalized, key=lambda item: (not item[2], item[1])):
        target = os.path.join(destination, *name.split('/'))
        if is_directory:
            os.mkdir(target, 0o700); os.chown(target, 0, 0); continue
        parent = os.path.dirname(target)
        if not os.path.isdir(parent) or os.path.islink(parent): raise SystemExit(14)
        source = archive.extractfile(member)
        if source is None: raise SystemExit(15)
        fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
        try:
            remaining = member.size
            with os.fdopen(fd, 'wb', closefd=False) as output:
                while remaining:
                    chunk = source.read(min(65536, remaining))
                    if not chunk: raise SystemExit(16)
                    output.write(chunk); remaining -= len(chunk)
                output.flush(); os.fsync(fd)
            os.fchown(fd, 0, 0); os.fchmod(fd, 0o600)
        finally:
            os.close(fd); source.close()
os.chown(destination, 0, 0); os.chmod(destination, 0o700)
for current, dirs, files in os.walk(destination, topdown=False, followlinks=False):
    for name in dirs:
        target = os.path.join(current, name); os.chown(target, 0, 0); os.chmod(target, 0o700)
    fd = os.open(current, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
    try: os.fsync(fd)
    finally: os.close(fd)
`;
async function extractCandidate(archive, destination) {
  const expected = ['bootstrap-kit-manifest.json', ...V2_FILES, ...expectedDirectories(V2_FILES)];
  try {
    execFileSync('/usr/bin/python3', ['-c', SAFE_EXTRACT_PY, archive, destination, JSON.stringify(expected)], {
      stdio: ['ignore', 'ignore', 'ignore'], timeout: 30_000,
    });
  } catch { fail('first_admission_candidate_archive_invalid'); }
}
async function writeV2Marker(candidateRoot, digest) {
  const marker = path.join(candidateRoot, '.sonuvi-bootstrap-kit-v2.sha256');
  const handle = await fs.open(marker, 'wx', 0o600).catch(() => fail('first_admission_candidate_inventory_invalid'));
  try { await handle.writeFile(`${digest}\n`, 'utf8'); await handle.chown(0, 0); await handle.chmod(0o600); await handle.sync(); }
  finally { await handle.close().catch(() => {}); }
  await syncDirectory(candidateRoot);
}
const NOREPLACE_PY = `import ctypes, errno, os, sys
source, destination = sys.argv[1:3]
source_stat = os.lstat(source)
if not os.path.isdir(source) or os.path.islink(source): raise SystemExit(20)
if os.path.lexists(destination): raise SystemExit(errno.EEXIST)
libc = ctypes.CDLL(None, use_errno=True)
try: renameat2 = libc.renameat2
except AttributeError: raise SystemExit(errno.ENOSYS)
renameat2.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
renameat2.restype = ctypes.c_int
result = renameat2(-100, os.fsencode(source), -100, os.fsencode(destination), 1)
if result != 0: raise SystemExit(ctypes.get_errno() or 1)
for parent in {os.path.dirname(source), os.path.dirname(destination)}:
    fd = os.open(parent, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
    try: os.fsync(fd)
    finally: os.close(fd)
`;
async function promoteNoReplace(candidate) {
  await entry(candidate, { kind: 'directory', mode: 0o700 });
  if (await optionalV2()) fail('first_admission_v2_present');
  try {
    execFileSync('/usr/bin/python3', ['-c', NOREPLACE_PY, candidate, V2], { stdio: ['ignore', 'ignore', 'ignore'], timeout: 10_000 });
  } catch (error) {
    // ENOSYS/EOPNOTSUPP/EINVAL mean this host cannot prove the required
    // RENAME_NOREPLACE semantics.  Do not substitute a weaker promotion.
    if ([22, 38, 95].includes(error?.status)) fail('atomic_noreplace_unavailable');
    if (error?.status === 17) fail('first_admission_v2_present');
    if (error?.status === 20) fail('first_admission_recovery_required');
    fail('first_admission_promotion_failed');
  }
}
function parseInspectArgs() {
  if (argv.length !== 8) fail('invalid_arguments');
  const [, operationId, targetIdentity, sshUser, expectedServerReleaseId, expectedV1BootstrapReleaseId, expectedV1BootstrapKitSHA256, v1Envelope] = argv;
  if (!validId(operationId) || !validTarget(targetIdentity) || !validSSHUser(sshUser) || !validRelease(expectedServerReleaseId)
    || !validRelease(expectedV1BootstrapReleaseId) || !validDigest(expectedV1BootstrapKitSHA256)) fail('invalid_arguments');
  if (expectedServerReleaseId !== SUPPORTED_V1_RELEASE_ID || expectedV1BootstrapReleaseId !== SUPPORTED_V1_RELEASE_ID
    || expectedV1BootstrapKitSHA256 !== SUPPORTED_V1_KIT_SHA256) fail('first_admission_v1_invalid');
  return { operationId, targetIdentity, sshUser, expectedServerReleaseId, expectedV1BootstrapReleaseId, expectedV1BootstrapKitSHA256, v1Envelope };
}
function parseAdmitArgs() {
  if (argv.length !== 12) fail('invalid_arguments');
  const [, operationId, targetIdentity, sshUser, expectedServerReleaseId, expectedV1BootstrapReleaseId, expectedV1BootstrapKitSHA256,
    replacementReleaseId, replacementKitSHA256, rawBytes, v1Envelope, envelope] = argv;
  if (!validId(operationId) || !validTarget(targetIdentity) || !validSSHUser(sshUser) || !validRelease(expectedServerReleaseId)
    || !validRelease(expectedV1BootstrapReleaseId) || !validDigest(expectedV1BootstrapKitSHA256) || !validRelease(replacementReleaseId)
    || !validDigest(replacementKitSHA256) || !/^[1-9][0-9]{0,7}$/.test(rawBytes) || Number(rawBytes) > MAX_KIT_BYTES) fail('invalid_arguments');
  if (expectedServerReleaseId !== SUPPORTED_V1_RELEASE_ID || expectedV1BootstrapReleaseId !== SUPPORTED_V1_RELEASE_ID
    || expectedV1BootstrapKitSHA256 !== SUPPORTED_V1_KIT_SHA256) fail('first_admission_v1_invalid');
  if (replacementReleaseId !== SUPPORTED_V2_RELEASE_ID || replacementKitSHA256 !== SUPPORTED_V2_KIT_SHA256
    || Number(rawBytes) !== SUPPORTED_V2_KIT_BYTES) fail('first_admission_release_mismatch');
  if (typeof v1Envelope !== 'string' || typeof envelope !== 'string') fail('invalid_arguments');
  return {
    operationId, targetIdentity, sshUser, expectedServerReleaseId, expectedV1BootstrapReleaseId, expectedV1BootstrapKitSHA256,
    replacementReleaseId, replacementKitSHA256, replacementKitBytes: Number(rawBytes), v1Envelope, envelope,
    signedV1EnvelopeSHA256: sha256(Buffer.from(v1Envelope, 'base64url')),
    signedEnvelopeSHA256: sha256(Buffer.from(envelope, 'base64url')),
  };
}
function responseBase(journal, state, operationName = operation) {
  return {
    contract: CONTRACT, operation: operationName, ok: true, state, operationId: journal.operationId,
    targetIdentity: journal.targetIdentity, sshUser: journal.sshUser, expectedServerReleaseId: journal.expectedServerReleaseId,
    installedServerManifestSHA256: journal.installedServerManifestSHA256, initialV2State: journal.initialV2State,
    v1BootstrapReleaseId: journal.v1BootstrapReleaseId, v1BootstrapKitSHA256: journal.v1BootstrapKitSHA256,
    replacementReleaseId: journal.replacementReleaseId, replacementKitSHA256: journal.replacementKitSHA256,
    replacementKitBytes: journal.replacementKitBytes, replacementManifestSHA256: journal.replacementManifestSHA256,
  };
}
function shortRecoveryResponse(operationId, targetIdentity, sshUser, state) {
  return { contract: CONTRACT, operation, ok: true, state, operationId, targetIdentity, sshUser };
}
function failureResponse(code) {
  return {
    contract: CONTRACT, operation: OPERATIONS.has(operation) ? operation : 'invalid', ok: false,
    code: FAILURE_CODES.has(code) ? code : 'first_admission_state_invalid',
    operationId: validId(argv[1]) ? argv[1] : 'bfa_00000000-0000-4000-8000-000000000000',
    targetIdentity: validTarget(argv[2]) ? argv[2] : 'sonuvi-target-v1-0000000000000000000000000000000000000000000000000000000000000000',
    sshUser: validSSHUser(argv[3]) ? argv[3] : 'invalid',
  };
}
async function validateBaseline(request, { requireAbsentV2 = true } = {}) {
  phase('target');
  if (await currentTargetIdentity() !== request.targetIdentity) fail('first_admission_target_mismatch');
  phase('release');
  const installed = await currentRelease(request.expectedServerReleaseId);
  phase('server_recovery');
  await assertNoServerReleaseRecovery();
  phase('maintenance');
  await assertNoHistoricalHelpers();
  phase('history');
  await assertReplacementHistoryClear();
  const operations = await allOperations();
  if (operations.some((record) => record.journal.state === 'committed')) fail('first_admission_state_ambiguous');
  phase('trust');
  const anchors = await anchorContext();
  phase('v1');
  const v1 = await assertKitTree(V1, {
    version: 1, files: V1_FILES, markerName: '.sonuvi-bootstrap-kit-v1.sha256',
    expectedMarker: request.expectedV1BootstrapKitSHA256, expectedReleaseId: request.expectedV1BootstrapReleaseId,
    expectedAnchorFingerprint: anchors.fingerprint, label: 'v1',
  });
  if (v1.manifest.releaseId !== SUPPORTED_V1_RELEASE_ID || v1.marker !== SUPPORTED_V1_KIT_SHA256
    || v1.manifestSHA256 !== SUPPORTED_V1_KIT_MANIFEST_SHA256) fail('first_admission_v1_invalid');
  for (const record of operations) {
    if (record.intent.targetIdentity !== request.targetIdentity || record.intent.sshUser !== request.sshUser
      || record.intent.expectedServerReleaseId !== request.expectedServerReleaseId
      || record.intent.installedServerManifestSHA256 !== installed.manifestSHA256
      || record.intent.v1BootstrapKitSHA256 !== v1.marker || record.intent.v1BootstrapReleaseId !== v1.manifest.releaseId
      || record.intent.v1ManifestSHA256 !== v1.manifestSHA256 || record.intent.v1TrustAnchorSHA256 !== anchors.fingerprint) {
      fail('first_admission_recovery_required');
    }
  }
  phase('envelope');
  const baseline = verifyEnvelope(request.v1Envelope, anchors.anchors, 'first_admission_signed_baseline_invalid');
  if (baseline.metadata.bootstrap.version !== 1 || baseline.metadata.bootstrap.sha256 !== v1.marker
    || baseline.metadata.releaseId !== v1.manifest.releaseId || baseline.metadata.releaseId !== request.expectedServerReleaseId
    || baseline.metadata.manifestSha256 !== SUPPORTED_V1_RELEASE_MANIFEST_SHA256
    || installed.manifestSHA256 !== SUPPORTED_V1_RELEASE_MANIFEST_SHA256 || baseline.envelope.keyId !== v1.manifest.keyId) {
    fail('first_admission_signed_baseline_invalid');
  }
  phase('v2');
  const v2 = await optionalV2();
  if (requireAbsentV2 && v2) {
    try {
      await assertKitTree(V2, {
        version: 2, files: V2_FILES, markerName: '.sonuvi-bootstrap-kit-v2.sha256',
        expectedAnchorFingerprint: anchors.fingerprint, label: 'v2',
      });
    } catch (error) {
      if (error instanceof GateError) fail('first_admission_state_ambiguous');
      throw error;
    }
    fail('first_admission_v2_present');
  }
  return { anchors, installed, v1, v2, baseline };
}
async function inspect(request) {
  // Inspection proves the v1-only state independently of whether the client
  // has already staged a candidate archive. It still binds the sudo identity.
  sudoIdentity(request.sshUser);
  const { installed, v1 } = await validateBaseline(request);
  return {
    contract: CONTRACT, operation, ok: true, state: 'v1_only_inspected', operationId: request.operationId,
    targetIdentity: request.targetIdentity, sshUser: request.sshUser, expectedServerReleaseId: request.expectedServerReleaseId,
    installedServerManifestSHA256: installed.manifestSHA256,
    v1BootstrapReleaseId: v1.manifest.releaseId, v1BootstrapKitSHA256: v1.marker,
  };
}
async function assertExistingCommitted(request, caller, installed) {
  const record = await readOperation(request.operationId);
  if (!record || !record.journal) return null;
  const same = record.intent.targetIdentity === request.targetIdentity && record.intent.sshUser === request.sshUser
    && record.intent.expectedServerReleaseId === request.expectedServerReleaseId
    && record.intent.v1BootstrapReleaseId === request.expectedV1BootstrapReleaseId
    && record.intent.v1BootstrapKitSHA256 === request.expectedV1BootstrapKitSHA256
    && record.intent.replacementReleaseId === request.replacementReleaseId
    && record.intent.replacementKitSHA256 === request.replacementKitSHA256
    && record.intent.replacementKitBytes === request.replacementKitBytes
    && record.intent.signedV1EnvelopeSHA256 === request.signedV1EnvelopeSHA256
    && record.intent.signedEnvelopeSHA256 === request.signedEnvelopeSHA256;
  if (!same) fail('first_admission_operation_conflict');
  if (!installed || record.intent.installedServerManifestSHA256 !== installed.manifestSHA256) fail('current_release_mismatch');
  if (!caller || caller.uid !== record.intent.sshUID || caller.gid !== record.intent.sshGID) fail('first_admission_ssh_user_mismatch');
  if (record.journal.state !== 'committed') fail('first_admission_recovery_required');
  const anchors = await anchorContext();
  const v1 = await assertKitTree(V1, {
    version: 1, files: V1_FILES, markerName: '.sonuvi-bootstrap-kit-v1.sha256',
    expectedMarker: record.intent.v1BootstrapKitSHA256, expectedReleaseId: record.intent.v1BootstrapReleaseId,
    expectedAnchorFingerprint: record.intent.v1TrustAnchorSHA256, label: 'v1',
  });
  const v2 = await assertKitTree(V2, {
    version: 2, files: V2_FILES, markerName: '.sonuvi-bootstrap-kit-v2.sha256',
    expectedMarker: record.intent.replacementKitSHA256, expectedReleaseId: record.intent.replacementReleaseId,
    expectedAnchorFingerprint: record.intent.v1TrustAnchorSHA256, label: 'v2',
  });
  if (anchors.fingerprint !== record.intent.v1TrustAnchorSHA256
    || v1.manifestSHA256 !== record.intent.v1ManifestSHA256 || v2.manifestSHA256 !== SUPPORTED_V2_KIT_MANIFEST_SHA256
    || !v2.manifest.keyId) fail('first_admission_trust_anchor_mismatch');
  return responseBase(record.journal, 'already_admitted');
}
async function admit(request) {
  // Do not create a first-admission root before proving the v1-only origin.
  // In particular, an accidental request against an existing v2 deployment
  // must leave its established guard/history layout byte-for-byte alone.
  phase('first_root');
  phase('target');
  if (await currentTargetIdentity() !== request.targetIdentity) fail('first_admission_target_mismatch');
  const caller = sudoIdentity(request.sshUser);
  phase('release');
  const installed = await currentRelease(request.expectedServerReleaseId);
  // Replays must remain bound to the current machine, authenticated account,
  // installed v1 release manifest and maintenance window even though no
  // candidate archive needs to be reopened.
  await allOperations();
  const existing = await assertExistingCommitted(request, caller, installed);
  if (existing) {
    phase('server_recovery');
    await assertNoServerReleaseRecovery();
    phase('maintenance');
    await assertNoHistoricalHelpers();
    phase('history');
    await assertReplacementHistoryClear();
    return existing;
  }
  phase('staging');
  const user = await sourceHome(request.sshUser, caller);
  try {
    const baseline = await validateBaseline(request);
    const candidate = verifyEnvelope(request.envelope, baseline.anchors.anchors, 'first_admission_envelope_invalid');
    if (candidate.metadata.bootstrap.version !== 2 || candidate.metadata.bootstrap.sha256 !== request.replacementKitSHA256
      || candidate.metadata.releaseId !== request.replacementReleaseId || candidate.metadata.releaseId === request.expectedServerReleaseId
      || candidate.metadata.manifestSha256 !== SUPPORTED_V2_RELEASE_MANIFEST_SHA256) {
      fail('first_admission_release_mismatch');
    }
    const staged = await stagedArchiveHandle(user, request.replacementKitSHA256);
    const stagedStat = await staged.stat();
    await staged.close();
    if (!stagedStat.isFile() || stagedStat.uid !== user.uid || stagedStat.gid !== user.gid) fail('staging_owner_invalid');
    if (modeOf(stagedStat) !== 0o600) fail('staging_mode_invalid');
    if (stagedStat.size !== request.replacementKitBytes) fail('first_admission_candidate_size_invalid');
    phase('journal');
    // This is the first persistent first-admission mutation, after the
    // v1-only proof, envelope verification, and staged-source inspection.
    await ensureFirstRoot();
    const previousOperations = await allOperations();
    const newest = previousOperations.at(-1)?.journal?.updatedAt || previousOperations.at(-1)?.intent?.createdAt || null;
    const createdAt = new Date(Math.max(Date.now(), newest ? Date.parse(newest) + 1 : 0)).toISOString();
    const intent = makeIntent(request, baseline.v1, baseline.anchors, baseline.installed, user, createdAt);
    let record = await createOperation(intent);
    phase('copy');
    const source = await stagedArchiveHandle(user, request.replacementKitSHA256);
    try { await copyStagedArchive(source, path.join(record.directory, 'incoming.tar'), request.replacementKitBytes, request.replacementKitSHA256, user.uid, user.gid); }
    finally { await source.close().catch(() => {}); }
    phase('candidate');
    const candidateRoot = path.join(record.directory, 'candidate');
    await extractCandidate(path.join(record.directory, 'incoming.tar'), candidateRoot);
    await writeV2Marker(candidateRoot, request.replacementKitSHA256);
    const candidateTree = await assertKitTree(candidateRoot, {
      version: 2, files: V2_FILES, markerName: '.sonuvi-bootstrap-kit-v2.sha256', expectedMarker: request.replacementKitSHA256,
      expectedReleaseId: request.replacementReleaseId, expectedAnchorFingerprint: baseline.anchors.fingerprint, label: 'v2',
    });
    if (candidateTree.manifest.keyId !== candidate.envelope.keyId || candidateTree.manifestSHA256 !== SUPPORTED_V2_KIT_MANIFEST_SHA256) {
      fail('first_admission_release_mismatch');
    }
    record.journal = await transition(record, 'prepared');
    phase('promotion');
    await promoteNoReplace(candidateRoot);
    const promotedTree = await assertKitTree(V2, {
      version: 2, files: V2_FILES, markerName: '.sonuvi-bootstrap-kit-v2.sha256', expectedMarker: request.replacementKitSHA256,
      expectedReleaseId: request.replacementReleaseId, expectedAnchorFingerprint: baseline.anchors.fingerprint, label: 'v2',
    });
    if (promotedTree.manifestSHA256 !== SUPPORTED_V2_KIT_MANIFEST_SHA256) fail('first_admission_promotion_failed');
    record.journal = await transition(record, 'promoted');
    record.journal = await transition(record, 'committed');
    return responseBase(record.journal, 'admitted');
  } finally { await closeSourceHome(user); }
}
async function recover(operationId, targetIdentity, sshUser) {
  // Recovery only reads an already-created evidence root.  It must not create
  // an empty first-admission root on a historical v2 deployment.
  phase('first_root');
  phase('target');
  if (await currentTargetIdentity() !== targetIdentity) fail('first_admission_target_mismatch');
  phase('maintenance');
  await assertNoHistoricalHelpers();
  phase('history');
  await assertReplacementHistoryClear();
  await assertNoOtherFirstAdmissions(operationId);
  // Recovering an absent operation still proves that this invocation comes from
  // the requested authenticated account; it never trusts a caller-supplied
  // account name alone.
  const caller = sudoIdentity(sshUser);
  const record = await readOperation(operationId, { allowStaged: true });
  if (!record) {
    if (await optionalV2()) fail('first_admission_state_ambiguous');
    return shortRecoveryResponse(operationId, targetIdentity, sshUser, 'no_recovery_required');
  }
  if (record.intent.targetIdentity !== targetIdentity || record.intent.sshUser !== sshUser
    || caller.uid !== record.intent.sshUID || caller.gid !== record.intent.sshGID) {
    fail('first_admission_ssh_user_mismatch');
  }
  // Recovery uses durable root-owned evidence, never a mutable client staging
  // file. A completed transfer may have been removed after a lost reply.
  phase('release');
  const installed = await currentRelease(record.intent.expectedServerReleaseId);
  if (installed.manifestSHA256 !== record.intent.installedServerManifestSHA256) fail('current_release_mismatch');
  phase('server_recovery');
  await assertNoServerReleaseRecovery();
  phase('trust');
  const anchors = await anchorContext();
  phase('v1');
  const v1 = await assertKitTree(V1, {
    version: 1, files: V1_FILES, markerName: '.sonuvi-bootstrap-kit-v1.sha256', expectedMarker: record.intent.v1BootstrapKitSHA256,
    expectedReleaseId: record.intent.v1BootstrapReleaseId, expectedAnchorFingerprint: record.intent.v1TrustAnchorSHA256, label: 'v1',
  });
  // The root-owned intent binds the exact signed v1 manifest bytes, not only
  // its parsed inventory. This must happen before publishing a complete
  // private staging directory or writing any recovery receipt.
  if (v1.manifestSHA256 !== record.intent.v1ManifestSHA256
    || v1.manifestSHA256 !== SUPPORTED_V1_KIT_MANIFEST_SHA256) fail('first_admission_v1_invalid');
  if (anchors.fingerprint !== record.intent.v1TrustAnchorSHA256) fail('first_admission_trust_anchor_mismatch');
  // A complete intent may have survived before its staging directory crossed
  // into the public operation name. It is still bound to this exact caller,
  // target, v1 baseline, and installed release before recovery publishes it.
  await publishStagedOperation(record);
  const v2 = await optionalV2();
  if (!record.journal) {
    if (v2) {
      const found = await assertKitTree(V2, { version: 2, files: V2_FILES, markerName: '.sonuvi-bootstrap-kit-v2.sha256',
        expectedMarker: record.intent.replacementKitSHA256, expectedReleaseId: record.intent.replacementReleaseId,
        expectedAnchorFingerprint: record.intent.v1TrustAnchorSHA256, label: 'v2' });
      if (!found || found.manifestSHA256 !== SUPPORTED_V2_KIT_MANIFEST_SHA256) fail('first_admission_recovery_required');
      record.journal = journalFromIntent(record.intent, 'promoted');
      await writeNewFile(record.directory, 'journal.json', canonicalBytes(record.journal), journalTemporaryNames('promoted'));
      record.journal = await transition(record, 'committed');
      return responseBase(record.journal, 'committed_after_interruption');
    }
    record.journal = journalFromIntent(record.intent, 'aborted_before_promotion');
    await writeNewFile(record.directory, 'journal.json', canonicalBytes(record.journal), journalTemporaryNames('aborted_before_promotion'));
    return shortRecoveryResponse(operationId, targetIdentity, sshUser, 'aborted_before_promotion');
  }
  if (record.journal.state === 'committed') {
    const committedTree = await assertKitTree(V2, { version: 2, files: V2_FILES, markerName: '.sonuvi-bootstrap-kit-v2.sha256',
      expectedMarker: record.intent.replacementKitSHA256, expectedReleaseId: record.intent.replacementReleaseId,
      expectedAnchorFingerprint: record.intent.v1TrustAnchorSHA256, label: 'v2' });
    if (committedTree.manifestSHA256 !== SUPPORTED_V2_KIT_MANIFEST_SHA256) fail('first_admission_recovery_required');
    // A crash can leave the final journal rename durable just before its
    // receipt link. Re-create only that bounded hard-link receipt; no journal
    // evidence is deleted or rewritten merely because recovery is repeated.
    await retainCurrentJournal(record.directory, record.journal);
    return responseBase(record.journal, 'already_admitted');
  }
  if (record.journal.state === 'aborted_before_promotion') {
    if (v2) fail('first_admission_recovery_required');
    await retainCurrentJournal(record.directory, record.journal);
    return shortRecoveryResponse(operationId, targetIdentity, sshUser, 'aborted_before_promotion');
  }
  if (!v2) {
    // A promoted journal is durable evidence that NOREPLACE completed. Its
    // disappearance cannot be reclassified as a pre-promotion abort.
    if (!['preparing', 'prepared'].includes(record.journal.state)) fail('first_admission_recovery_required');
    record.journal = await transition(record, 'aborted_before_promotion');
    return shortRecoveryResponse(operationId, targetIdentity, sshUser, 'aborted_before_promotion');
  }
  const recoveredTree = await assertKitTree(V2, { version: 2, files: V2_FILES, markerName: '.sonuvi-bootstrap-kit-v2.sha256',
    expectedMarker: record.intent.replacementKitSHA256, expectedReleaseId: record.intent.replacementReleaseId,
    expectedAnchorFingerprint: record.intent.v1TrustAnchorSHA256, label: 'v2' });
  if (recoveredTree.manifestSHA256 !== SUPPORTED_V2_KIT_MANIFEST_SHA256) fail('first_admission_recovery_required');
  // A power loss after the promoted journal has been published is already a
  // verified post-NOREPLACE state. transition() correctly rejects a duplicate
  // state, so it must advance directly to committed rather than replaying
  // promoted and converting a recoverable operation into a local failure.
  if (record.journal.state !== 'promoted') record.journal = await transition(record, 'promoted');
  record.journal = await transition(record, 'committed');
  return responseBase(record.journal, 'committed_after_interruption');
}
async function main() {
  phase('request');
  if (process.getuid?.() !== 0 || !OPERATIONS.has(operation)) fail('root_authorization_required');
  phase('root');
  await entry(ROOT, { kind: 'directory', mode: 0o700 });
  if (operation === 'inspect_first_v2_bootstrap_state') return inspect(parseInspectArgs());
  if (operation === 'admit_first_v2_bootstrap_kit') return admit(parseAdmitArgs());
  if (operation === 'recover_first_v2_bootstrap_admission') {
    if (argv.length !== 4 || !validId(argv[1]) || !validTarget(argv[2]) || !validSSHUser(argv[3])) fail('invalid_arguments');
    return recover(argv[1], argv[2], argv[3]);
  }
  fail('invalid_arguments');
}
try {
  const result = await main();
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (error) {
  const code = FAILURE_CODES.has(error?.code) ? error.code : (PHASE_FAILURE_CODES[operationPhase] || 'first_admission_state_invalid');
  process.stderr.write(`sonuvi_first_v2_bootstrap_admission_v1:${code}:${operationPhase}\n`);
  process.stdout.write(`${JSON.stringify(failureResponse(code))}\n`);
  process.exitCode = 1;
}
NODE
