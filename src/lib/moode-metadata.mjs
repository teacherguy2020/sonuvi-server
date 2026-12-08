import { spawn as spawnNative } from 'node:child_process';
import path from 'node:path';

import { assertMoodeRemoteCommand, resolveMoodeSshProfile } from './moode-ssh-profile.mjs';
import { runtimeCapabilities } from './runtime-capabilities.mjs';
import { runtimeStatePaths } from './runtime-state-paths.mjs';

const CONTRACT = 'sonuvi.moode-metadata.v1';
const REMOTE_COMMAND = 'sonuvi-metadata-v1';
const MAX_REQUEST_BYTES = 12 * 1024;
const MAX_REPLY_BYTES = 128 * 1024;
const MAX_VALUE_BYTES = 4096;
const FILE_RE = /^(?!\/)(?!.*(?:^|\/)\.\.?\/)[^\0\r\n]{1,1024}\.flac$/i;
const TAG_RE = /^[A-Z0-9_:-]{1,64}$/;

function text(value) { return String(value ?? '').trim(); }
function byteLength(value) { return Buffer.byteLength(String(value ?? ''), 'utf8'); }
function hasControl(value) { return /[\x00-\x1f\x7f]/.test(String(value ?? '')); }

export function validateMetadataRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid metadata request');
  const operation = text(input.operation);
  const file = String(input.file ?? '').trim();
  const tag = text(input.tag).toUpperCase();
  if (!['read', 'read-all', 'write'].includes(operation)) throw new Error('Unsupported metadata operation');
  if (!FILE_RE.test(file) || file.includes('\\') || file.split('/').some((part) => !part || part === '.' || part === '..')) throw new Error('Invalid FLAC library path');
  if (operation !== 'read-all' && !TAG_RE.test(tag)) throw new Error('Invalid metadata tag');
  const request = { contract: CONTRACT, operation, file, ...(operation === 'read-all' ? {} : { tag }) };
  if (operation === 'write') {
    if (typeof input.value !== 'string' || hasControl(input.value) || byteLength(input.value) > MAX_VALUE_BYTES) throw new Error('Invalid metadata value');
    request.value = input.value;
  }
  if (byteLength(JSON.stringify(request)) > MAX_REQUEST_BYTES) throw new Error('Metadata request is too large');
  return Object.freeze(request);
}

function metadataProfile({ env, statePaths, profileDefaults }) {
  const root = path.join(statePaths.secretsRoot, 'metadata-ssh');
  const user = text(env.SONUVI_MOODE_METADATA_USER);
  // This account is deliberately independent from MOODE_SSH_USER, which is
  // also used by display and legacy integrations.
  if (!user) throw new Error('Dedicated moOde metadata account is not configured');
  return resolveMoodeSshProfile({
    env: {
      ...env,
      MOODE_SSH_USER: user,
      SONUVI_MOODE_SSH_ROOT: root,
      SONUVI_MOODE_SSH_IDENTITY: path.join(root, 'metadata_ed25519'),
      SONUVI_MOODE_SSH_KNOWN_HOSTS: path.join(root, 'known_hosts'),
    },
    statePaths,
    profileDefaults: { ...profileDefaults, user },
  });
}

export function metadataSshArgs({ env = process.env, statePaths = runtimeStatePaths({ env }), profileDefaults = {} } = {}) {
  if (!statePaths.sharedStateEnabled || text(env.SONUVI_MOODE_METADATA_PROTOCOL) !== 'v1') throw new Error('Restricted moOde metadata transport is not configured');
  const profile = metadataProfile({ env, statePaths, profileDefaults });
  if (!profile.immutable || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(profile.host) || !/^[a-z_][a-z0-9_-]*$/i.test(profile.user)) throw new Error('Invalid moOde metadata target');
  return [
    '-T',
    '-o', 'ClearAllForwardings=yes',
    '-o', 'PermitLocalCommand=no',
    '-o', 'ForwardAgent=no',
    '-o', 'ForwardX11=no',
    '-o', 'RequestTTY=no',
    ...profile.argsFor(),
    REMOTE_COMMAND,
  ];
}

export function isManagedMetadataInvocation(command, args, options, context = {}) {
  if (command !== '/usr/bin/ssh' || !Array.isArray(args) || !options || typeof options !== 'object') return false;
  if (options.shell || options.env || options.uid != null || options.gid != null) return false;
  const stdio = options.stdio;
  if (!Array.isArray(stdio) || stdio.length !== 3 || stdio[0] !== 'pipe' || stdio[1] !== 'pipe' || stdio[2] !== 'pipe') return false;
  try {
    const expected = metadataSshArgs(context);
    return args.length === expected.length && args.every((value, index) => value === expected[index]);
  } catch { return false; }
}

export async function runMetadataSsh(args, payload, { spawn = spawnNative, timeoutMs = 20_000 } = {}) {
  const encoded = `${JSON.stringify(payload)}\n`;
  if (byteLength(encoded) > MAX_REQUEST_BYTES) throw new Error('Metadata request is too large');
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn('/usr/bin/ssh', args, { stdio: ['pipe', 'pipe', 'pipe'] }); } catch (error) { reject(error); return; }
    let stdout = '', stderr = '', settled = false;
    const finish = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(result); };
    const collect = (name, chunk) => {
      const next = (name === 'stdout' ? stdout : stderr) + chunk.toString('utf8');
      if (byteLength(next) > MAX_REPLY_BYTES) { child.kill('SIGKILL'); finish(new Error('Metadata transport reply is too large')); return; }
      if (name === 'stdout') stdout = next; else stderr = next;
    };
    child.stdout.on('data', (chunk) => collect('stdout', chunk));
    child.stderr.on('data', (chunk) => collect('stderr', chunk));
    child.on('error', (error) => finish(error));
    child.on('close', (code, signal) => {
      if (code !== 0) return finish(new Error(`Metadata transport failed${signal ? ` (${signal})` : ''}: ${text(stderr).slice(0, 240) || `exit ${code}`}`));
      let reply;
      try { reply = JSON.parse(stdout); } catch { return finish(new Error('Metadata transport returned invalid JSON')); }
      finish(null, reply);
    });
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(new Error('Metadata transport timed out')); }, timeoutMs);
    child.stdin.on('error', (error) => finish(error));
    child.stdin.end(encoded);
  });
}

export async function requestMoodeMetadata(input, { env = process.env, statePaths = runtimeStatePaths({ env }), profileDefaults = {}, capabilities = runtimeCapabilities({ env }), run = runMetadataSsh } = {}) {
  const request = validateMetadataRequest(input);
  assertMoodeRemoteCommand(request.operation === 'write' ? 'library-metadata-write' : 'library-metadata-read', { capabilities });
  const reply = await run(metadataSshArgs({ env, statePaths, profileDefaults }), request);
  if (!reply || reply.contract !== CONTRACT || reply.file !== request.file || reply.operation !== request.operation || reply.ok !== true || reply.verified !== true) throw new Error('moOde did not verify the requested metadata');
  if (request.operation === 'read-all') {
    if (!Array.isArray(reply.tags)) throw new Error('moOde returned invalid tag readback');
    return Object.freeze({ ...reply, tags: reply.tags.map((value) => String(value)) });
  }
  if (reply.tag !== request.tag || !Array.isArray(reply.values)) throw new Error('moOde returned invalid named-tag readback');
  const values = reply.values.map((value) => String(value));
  if (request.operation === 'write' && JSON.stringify(values) !== JSON.stringify(request.value ? [request.value] : [])) throw new Error('moOde readback did not match the requested metadata');
  return Object.freeze({ ...reply, values });
}

export { CONTRACT as MOODE_METADATA_CONTRACT, REMOTE_COMMAND as MOODE_METADATA_REMOTE_COMMAND };
