import crypto from 'node:crypto';

/**
 * Client-pinned contract for the one-time v1-only -> v2 bootstrap admission.
 * This is deliberately separate from v2-to-v2 replacement: its journal proves
 * an authenticated absent-v2 origin and never pretends that v1 was a v2
 * predecessor.
 */
export const GATE_C_FIRST_V2_ADMISSION_CONTRACT = 'sonuvi.gate-c-first-v2-bootstrap-admission.v1';
export const GATE_C_FIRST_V2_ADMISSION_JOURNAL_ROOT = '/var/lib/sonuvi-bootstrap/bootstrap-kit-first-v2-admissions';
// Persisted before initial promotion so this one-time origin is never inferred
// later merely from a missing v2 tree.
export const GATE_C_FIRST_V2_ADMISSION_INITIAL_V2_STATE = 'absent';
// Updated with the exact executable digest by the source test/review workflow.
export const GATE_C_FIRST_V2_ADMISSION_CAPSULE_SHA256 = '265132f73cd26bc6773fec8f1857ab647d128f11d1af6dd22378b3c5e50d6606';

// This is a one-time bridge, deliberately pinned to the immutable December
// v1 baseline and the already-published first v2 candidate. A later v2 kit
// belongs to the ordinary replacement protocol, never this admission path.
export const GATE_C_FIRST_V2_ADMISSION_V1_BASELINE = Object.freeze({
  releaseId: 'sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee',
  kitSHA256: 'dc78044040f8f5ee6d032b5177d04976c9ad54b721fab24d28eb4301afc5be54',
  kitManifestSHA256: '411d87d15810ada07c45cfab128ead8c0807c980d6637fa453298212448f13f1',
  releaseManifestSHA256: '040d3d9d82ed037541d2c2a37f2fdc1973e5886a3977d58ed9ac2518a24ad97d',
});
export const GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE = Object.freeze({
  releaseId: 'sonuvi-7353655ad9f24f03943e6d52add33213ac2bd66941d0bb312487320588ea3354',
  kitSHA256: '4a50e64e87ab95a4823316b47b63924e3c91bfb607a5dd1ce92255f065c708f1',
  kitBytes: 293_376,
  kitManifestSHA256: '3e37e872667f13cc147c4141a46f961a0a3eaf599f2e730a688e1ecf425890ee',
  releaseManifestSHA256: '409e42f2b1314dd6baaa6434961f2e6214fb79d9f5956b4adaa532394260c912',
});

export const GATE_C_FIRST_V2_ADMISSION_OPERATIONS = Object.freeze({
  inspect: 'inspect_first_v2_bootstrap_state',
  admit: 'admit_first_v2_bootstrap_kit',
  recover: 'recover_first_v2_bootstrap_admission',
});

export const GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES = Object.freeze([
  'atomic_noreplace_unavailable',
  'bootstrap_admission_lock_invalid',
  'bootstrap_admission_lock_unavailable',
  'bootstrap_root_invalid',
  'bootstrap_root_permissions_invalid',
  'current_release_mismatch',
  'exclusive_maintenance_required',
  'first_admission_candidate_archive_invalid',
  'first_admission_candidate_copy_failed',
  'first_admission_candidate_digest_invalid',
  'first_admission_candidate_inventory_invalid',
  'first_admission_candidate_size_invalid',
  'first_admission_envelope_invalid',
  'first_admission_journal_failed',
  'first_admission_operation_conflict',
  'first_admission_promotion_failed',
  'first_admission_recovery_required',
  'first_admission_release_mismatch',
  'first_admission_signature_invalid',
  'first_admission_signed_baseline_invalid',
  'first_admission_ssh_user_mismatch',
  'first_admission_state_ambiguous',
  'first_admission_state_invalid',
  'first_admission_target_mismatch',
  'first_admission_trust_anchor_mismatch',
  'first_admission_v1_invalid',
  'first_admission_v2_present',
  'invalid_arguments',
  'operation_busy',
  'root_authorization_required',
  'server_release_recovery_pending',
  'staging_directory_invalid',
  'staging_mode_invalid',
  'staging_owner_invalid',
  'staging_source_invalid',
  'staging_source_missing',
  'sudo_user_invalid',
]);

const operations = new Set(Object.values(GATE_C_FIRST_V2_ADMISSION_OPERATIONS));
const failureCodes = new Set(GATE_C_FIRST_V2_ADMISSION_FAILURE_CODES);
const releasePattern = /^sonuvi-[a-f0-9]{64}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const targetPattern = /^sonuvi-target-v1-[a-f0-9]{64}$/;
const operationIdPattern = /^bfa_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sshUserPattern = /^[A-Za-z0-9_-]{1,64}$/;
const maxKitBytes = 16 * 1024 * 1024;

function text(value) {
  return String(value ?? '').trim();
}

function sameKeys(value, expected, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join(',') !== [...expected].sort().join(',')) {
    throw new Error(`${label} is invalid`);
  }
}

function validRelease(value, label) {
  const result = text(value);
  if (!releasePattern.test(result)) throw new Error(`${label} is invalid`);
  return result;
}

function validDigest(value, label) {
  const result = text(value);
  if (!digestPattern.test(result)) throw new Error(`${label} is invalid`);
  return result;
}

function validTarget(value) {
  const result = text(value);
  if (!targetPattern.test(result)) throw new Error('first-v2 admission target identity is invalid');
  return result;
}

function validOperationId(value) {
  const result = text(value);
  if (!operationIdPattern.test(result)) throw new Error('first-v2 admission operation ID is invalid');
  return result;
}

function validSSHUser(value) {
  const result = text(value);
  if (!sshUserPattern.test(result)) throw new Error('first-v2 admission SSH user is invalid');
  return result;
}

function validBytes(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maxKitBytes) {
    throw new Error('first-v2 admission kit size is invalid');
  }
  return value;
}

function envelopeBytes(envelope, label) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    throw new Error(`${label} is invalid`);
  }
  const bytes = Buffer.from(JSON.stringify(envelope), 'utf8');
  if (bytes.length < 1 || bytes.length > 64 * 1024) throw new Error(`${label} is invalid`);
  return bytes;
}

function envelopeArgument(envelope, label) {
  return envelopeBytes(envelope, label).toString('base64url');
}

function assertSupportedV1Baseline(value) {
  const release = value?.expectedV1BootstrapReleaseId ?? value?.v1BootstrapReleaseId;
  const kit = value?.expectedV1BootstrapKitSHA256 ?? value?.v1BootstrapKitSHA256;
  if (value?.expectedServerReleaseId !== GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseId
    || release !== GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseId
    || kit !== GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.kitSHA256) {
    throw new Error('first-v2 admission v1 baseline pins are unsupported');
  }
}

function assertSupportedV2Candidate({ replacementReleaseId, replacementKitSHA256, replacementKitBytes }) {
  if (replacementReleaseId !== GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.releaseId
    || replacementKitSHA256 !== GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitSHA256
    || replacementKitBytes !== GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitBytes) {
    throw new Error('first-v2 admission v2 candidate pins are unsupported');
  }
}

function normalizedAdmissionRequest(input) {
  sameKeys(input, [
    'envelope', 'expectedServerReleaseId', 'expectedV1BootstrapKitSHA256', 'expectedV1BootstrapReleaseId',
    'operation', 'operationId', 'replacementKitBytes', 'replacementKitSHA256', 'replacementReleaseId',
    'sshUser', 'targetIdentity', 'v1Envelope',
  ], 'first-v2 admission request');
  if (input.operation !== GATE_C_FIRST_V2_ADMISSION_OPERATIONS.admit) {
    throw new Error('first-v2 admission operation is unsupported');
  }
  const v1EnvelopeBytes = envelopeBytes(input.v1Envelope, 'first-v2 signed v1 envelope');
  const envelopeBytesValue = envelopeBytes(input.envelope, 'first-v2 signed v2 envelope');
  const normalized = {
    operation: input.operation,
    operationId: validOperationId(input.operationId),
    targetIdentity: validTarget(input.targetIdentity),
    sshUser: validSSHUser(input.sshUser),
    expectedServerReleaseId: validRelease(input.expectedServerReleaseId, 'expected installed Server release ID'),
    expectedV1BootstrapReleaseId: validRelease(input.expectedV1BootstrapReleaseId, 'expected v1 bootstrap release ID'),
    expectedV1BootstrapKitSHA256: validDigest(input.expectedV1BootstrapKitSHA256, 'expected v1 bootstrap-kit digest'),
    replacementReleaseId: validRelease(input.replacementReleaseId, 'replacement release ID'),
    replacementKitSHA256: validDigest(input.replacementKitSHA256, 'replacement bootstrap-kit digest'),
    replacementKitBytes: validBytes(input.replacementKitBytes),
    signedV1EnvelopeSHA256: crypto.createHash('sha256').update(v1EnvelopeBytes).digest('hex'),
    signedEnvelopeSHA256: crypto.createHash('sha256').update(envelopeBytesValue).digest('hex'),
    v1Envelope: input.v1Envelope,
    envelope: input.envelope,
  };
  assertSupportedV1Baseline(normalized);
  assertSupportedV2Candidate(normalized);
  return Object.freeze(normalized);
}

export function normalizeGateCFirstV2AdmissionRequest(input = {}) {
  return normalizedAdmissionRequest(input);
}

function inspectArguments(request) {
  sameKeys(request, [
    'expectedServerReleaseId', 'expectedV1BootstrapKitSHA256', 'expectedV1BootstrapReleaseId',
    'operation', 'operationId', 'sshUser', 'targetIdentity', 'v1Envelope',
  ], 'first-v2 inspection request');
  if (request.operation !== GATE_C_FIRST_V2_ADMISSION_OPERATIONS.inspect) {
    throw new Error('first-v2 inspection operation is unsupported');
  }
  const baseline = {
    expectedServerReleaseId: validRelease(request.expectedServerReleaseId, 'expected installed Server release ID'),
    expectedV1BootstrapReleaseId: validRelease(request.expectedV1BootstrapReleaseId, 'expected v1 bootstrap release ID'),
    expectedV1BootstrapKitSHA256: validDigest(request.expectedV1BootstrapKitSHA256, 'expected v1 bootstrap-kit digest'),
  };
  assertSupportedV1Baseline(baseline);
  return [
    request.operation,
    validOperationId(request.operationId),
    validTarget(request.targetIdentity),
    validSSHUser(request.sshUser),
    baseline.expectedServerReleaseId,
    baseline.expectedV1BootstrapReleaseId,
    baseline.expectedV1BootstrapKitSHA256,
    envelopeArgument(request.v1Envelope, 'first-v2 signed v1 envelope'),
  ];
}

function recoverArguments(request) {
  sameKeys(request, ['operation', 'operationId', 'sshUser', 'targetIdentity'], 'first-v2 recovery request');
  if (request.operation !== GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover) {
    throw new Error('first-v2 recovery operation is unsupported');
  }
  return [request.operation, validOperationId(request.operationId), validTarget(request.targetIdentity), validSSHUser(request.sshUser)];
}

function commandArguments(request) {
  if (request?.operation === GATE_C_FIRST_V2_ADMISSION_OPERATIONS.admit) {
    const normalized = normalizedAdmissionRequest(request);
    return [
      normalized.operation,
      normalized.operationId,
      normalized.targetIdentity,
      normalized.sshUser,
      normalized.expectedServerReleaseId,
      normalized.expectedV1BootstrapReleaseId,
      normalized.expectedV1BootstrapKitSHA256,
      normalized.replacementReleaseId,
      normalized.replacementKitSHA256,
      String(normalized.replacementKitBytes),
      envelopeArgument(normalized.v1Envelope, 'first-v2 signed v1 envelope'),
      envelopeArgument(normalized.envelope, 'first-v2 signed v2 envelope'),
    ];
  }
  if (request?.operation === GATE_C_FIRST_V2_ADMISSION_OPERATIONS.inspect) return inspectArguments(request);
  if (request?.operation === GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover) return recoverArguments(request);
  throw new Error('first-v2 admission operation is unsupported');
}

/** Build the only client-approved interactive-sudo invocation for first admission. */
export function gateCFirstV2AdmissionCommand(request, { requiresPassword = true } = {}) {
  const args = commandArguments(request);
  const sudo = requiresPassword ? "/usr/bin/sudo -S -k -p ''" : '/usr/bin/sudo -n';
  return `${sudo} -- /bin/sh -s -- ${args.join(' ')}`;
}

function expectedBinding(value, expected) {
  const operationId = validOperationId(value.operationId);
  const targetIdentity = validTarget(value.targetIdentity);
  const sshUser = validSSHUser(value.sshUser);
  if ((expected.operationId && operationId !== expected.operationId)
    || (expected.targetIdentity && targetIdentity !== expected.targetIdentity)
    || (expected.sshUser && sshUser !== expected.sshUser)) {
    throw new Error('first-v2 admission response binding is invalid');
  }
  return { operationId, targetIdentity, sshUser };
}

export function normalizeGateCFirstV2AdmissionResponse(value, expected = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || value.contract !== GATE_C_FIRST_V2_ADMISSION_CONTRACT
    || !operations.has(value.operation) || value.operation !== expected.operation
    || typeof value.ok !== 'boolean') {
    throw new Error('first-v2 admission response is invalid');
  }
  const binding = expectedBinding(value, expected);
  if (!value.ok) {
    sameKeys(value, ['code', 'contract', 'ok', 'operation', 'operationId', 'sshUser', 'targetIdentity'], 'first-v2 admission failure response');
    if (!failureCodes.has(value.code)) throw new Error('first-v2 admission response code is invalid');
    return Object.freeze(value);
  }
  const shortRecovery = new Set(['aborted_before_promotion', 'no_recovery_required']);
  if (shortRecovery.has(value.state)) {
    sameKeys(value, ['contract', 'operation', 'ok', 'operationId', 'sshUser', 'state', 'targetIdentity'], 'first-v2 admission recovery response');
    if (value.operation !== GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover) {
      throw new Error('first-v2 admission recovery state is invalid');
    }
    return Object.freeze(value);
  }
  if (value.operation === GATE_C_FIRST_V2_ADMISSION_OPERATIONS.inspect) {
    sameKeys(value, [
      'contract', 'expectedServerReleaseId', 'installedServerManifestSHA256', 'operation', 'operationId', 'ok', 'sshUser', 'state', 'targetIdentity',
      'v1BootstrapKitSHA256', 'v1BootstrapReleaseId',
    ], 'first-v2 admission inspection response');
    if (value.state !== 'v1_only_inspected') throw new Error('first-v2 admission inspection state is invalid');
    const response = {
      ...value,
      ...binding,
      expectedServerReleaseId: validRelease(value.expectedServerReleaseId, 'response installed Server release ID'),
      installedServerManifestSHA256: validDigest(value.installedServerManifestSHA256, 'response installed Server manifest digest'),
      v1BootstrapReleaseId: validRelease(value.v1BootstrapReleaseId, 'response v1 bootstrap release ID'),
      v1BootstrapKitSHA256: validDigest(value.v1BootstrapKitSHA256, 'response v1 bootstrap-kit digest'),
    };
    assertSupportedV1Baseline(response);
    if (response.installedServerManifestSHA256 !== GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseManifestSHA256) {
      throw new Error('first-v2 admission response installed-manifest binding is invalid');
    }
    for (const [key, responseKey, label, validator] of [
      ['expectedServerReleaseId', 'expectedServerReleaseId', 'installed-release', validRelease],
      ['expectedV1BootstrapReleaseId', 'v1BootstrapReleaseId', 'v1-release', validRelease],
      ['expectedV1BootstrapKitSHA256', 'v1BootstrapKitSHA256', 'v1-kit', validDigest],
    ]) {
      if (expected[key] && response[responseKey] !== validator(expected[key], label)) {
        throw new Error(`first-v2 admission response ${label} binding is invalid`);
      }
    }
    return Object.freeze(response);
  }
  sameKeys(value, [
    'contract', 'expectedServerReleaseId', 'installedServerManifestSHA256', 'operation', 'operationId', 'ok', 'replacementKitBytes',
    'initialV2State', 'replacementKitSHA256', 'replacementManifestSHA256', 'replacementReleaseId', 'sshUser', 'state', 'targetIdentity', 'v1BootstrapKitSHA256', 'v1BootstrapReleaseId',
  ], 'first-v2 admission success response');
  const states = {
    [GATE_C_FIRST_V2_ADMISSION_OPERATIONS.admit]: new Set(['admitted', 'already_admitted']),
    [GATE_C_FIRST_V2_ADMISSION_OPERATIONS.recover]: new Set(['already_admitted', 'committed_after_interruption']),
  }[value.operation];
  if (!states?.has(value.state)) throw new Error('first-v2 admission response state is invalid');
  const response = {
    ...value,
    ...binding,
    expectedServerReleaseId: validRelease(value.expectedServerReleaseId, 'response installed Server release ID'),
    installedServerManifestSHA256: validDigest(value.installedServerManifestSHA256, 'response installed Server manifest digest'),
    initialV2State: text(value.initialV2State),
    v1BootstrapReleaseId: validRelease(value.v1BootstrapReleaseId, 'response v1 bootstrap release ID'),
    v1BootstrapKitSHA256: validDigest(value.v1BootstrapKitSHA256, 'response v1 bootstrap-kit digest'),
    replacementReleaseId: validRelease(value.replacementReleaseId, 'response replacement release ID'),
    replacementKitSHA256: validDigest(value.replacementKitSHA256, 'response replacement bootstrap-kit digest'),
    replacementKitBytes: validBytes(value.replacementKitBytes),
    replacementManifestSHA256: validDigest(value.replacementManifestSHA256, 'response replacement kit manifest digest'),
  };
  assertSupportedV1Baseline(response);
  if (response.initialV2State !== GATE_C_FIRST_V2_ADMISSION_INITIAL_V2_STATE) {
    throw new Error('first-v2 admission response initial-v2 binding is invalid');
  }
  assertSupportedV2Candidate(response);
  if (response.replacementManifestSHA256 !== GATE_C_FIRST_V2_ADMISSION_V2_CANDIDATE.kitManifestSHA256) {
    throw new Error('first-v2 admission response replacement-manifest binding is invalid');
  }
  if (response.installedServerManifestSHA256 !== GATE_C_FIRST_V2_ADMISSION_V1_BASELINE.releaseManifestSHA256) {
    throw new Error('first-v2 admission response installed-manifest binding is invalid');
  }
  for (const [key, label, validator] of [
    ['expectedServerReleaseId', 'installed-release', validRelease],
    ['expectedV1BootstrapReleaseId', 'v1-release', validRelease],
    ['expectedV1BootstrapKitSHA256', 'v1-kit', validDigest],
    ['replacementReleaseId', 'replacement-release', validRelease],
    ['replacementKitSHA256', 'replacement-kit', validDigest],
    ['replacementKitBytes', 'replacement-bytes', validBytes],
  ]) {
    if (expected[key] && response[{ expectedV1BootstrapReleaseId: 'v1BootstrapReleaseId', expectedV1BootstrapKitSHA256: 'v1BootstrapKitSHA256' }[key] || key] !== validator(expected[key], label)) {
      throw new Error(`first-v2 admission response ${label} binding is invalid`);
    }
  }
  return Object.freeze(response);
}

export function firstV2AdmissionOperationId() {
  return `bfa_${crypto.randomUUID()}`;
}

export function firstV2AdmissionEnvelopeArgument(envelope) {
  return envelopeArgument(envelope, 'first-v2 signed envelope');
}
