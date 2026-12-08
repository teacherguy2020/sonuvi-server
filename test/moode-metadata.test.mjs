import assert from 'node:assert/strict';
import test from 'node:test';

import { createRuntimeCapabilities } from '../src/lib/runtime-capabilities.mjs';
import { createRuntimeStatePaths } from '../src/lib/runtime-state-paths.mjs';
import { isManagedMetadataInvocation, metadataSshArgs, requestMoodeMetadata, validateMetadataRequest } from '../src/lib/moode-metadata.mjs';
import { registerConfigLibraryHealthPerformersRoutes } from '../src/routes/config.library-health-performers.routes.mjs';

const env = { SONUVI_STATE_ROOT: '/var/lib/sonuvi', SONUVI_SECRETS_ROOT: '/var/lib/sonuvi/protected', SONUVI_MOODE_METADATA_PROTOCOL: 'v1', MOODE_SSH_HOST: 'moode.local', MOODE_SSH_USER: 'display-user', SONUVI_MOODE_METADATA_USER: 'metadata' };
const statePaths = createRuntimeStatePaths({ cwd: '/candidate', env });

test('metadata transport uses a dedicated pinned identity and exactly one fixed remote command', () => {
  const args = metadataSshArgs({ env, statePaths });
  assert.ok(args.includes('/var/lib/sonuvi/protected/metadata-ssh/metadata_ed25519'));
  assert.ok(args.includes('UserKnownHostsFile=/var/lib/sonuvi/protected/metadata-ssh/known_hosts'));
  assert.ok(args.includes('StrictHostKeyChecking=yes'));
  assert.ok(args.includes('metadata@moode.local'));
  assert.equal(args.includes('display-user@moode.local'), false);
  assert.equal(args.at(-1), 'sonuvi-metadata-v1');
  assert.equal(args.includes('-n'), false);
  assert.equal(isManagedMetadataInvocation('/usr/bin/ssh', args, { stdio: ['pipe', 'pipe', 'pipe'] }, { env, statePaths }), true);
  assert.equal(isManagedMetadataInvocation('/usr/bin/ssh', [...args.slice(0, -1), 'sonuvi-metadata-v1;id'], { stdio: ['pipe', 'pipe', 'pipe'] }, { env, statePaths }), false);
  assert.equal(isManagedMetadataInvocation('/usr/bin/ssh', args, { stdio: ['pipe', 'pipe', 'pipe'], shell: true }, { env, statePaths }), false);
  const missingAccount = { ...env }; delete missingAccount.SONUVI_MOODE_METADATA_USER;
  assert.throws(() => metadataSshArgs({ env: missingAccount, statePaths }), /Dedicated moOde metadata account/);
});

test('metadata request rejects traversal, controls, injection and bad acknowledgements', async () => {
  for (const request of [
    { operation: 'write', file: '../escape.flac', tag: 'GENRE', value: 'Jazz' },
    { operation: 'write', file: 'album/a.flac', tag: 'GENRE;id', value: 'Jazz' },
    { operation: 'write', file: 'album/a.flac', tag: 'GENRE', value: 'Jazz\nrm -rf /' },
    { operation: 'read-all', file: 'album/a.mp3' },
  ]) assert.throws(() => validateMetadataRequest(request));
  const capabilities = createRuntimeCapabilities({ env });
  await assert.rejects(requestMoodeMetadata({ operation: 'write', file: 'album/a.flac', tag: 'GENRE', value: 'Christmas' }, {
    env, statePaths, capabilities,
    run: async () => ({ contract: 'sonuvi.moode-metadata.v1', ok: true, verified: true, operation: 'write', file: 'album/a.flac', tag: 'GENRE', values: ['Vocal Jazz'] }),
  }), /readback did not match/);
  const all = await requestMoodeMetadata({ operation: 'read-all', file: 'album/a.flac' }, {
    env, statePaths, capabilities,
    run: async (_args, payload) => ({ contract: 'sonuvi.moode-metadata.v1', ok: true, verified: true, operation: payload.operation, file: payload.file, tags: ['GENRE=Vocal Jazz'] }),
  });
  assert.deepEqual(all.tags, ['GENRE=Vocal Jazz']);
});

test('album overwrite reports zero, partial, and verified results without treating failures as applied', async () => {
  let handler;
  registerConfigLibraryHealthPerformersRoutes({ get() {}, post(route, value) { if (route.endsWith('album-tags-overwrite')) handler = value; } }, {
    requireTrackKey: () => true,
    log: { debug() {} },
    execFileP: async (command, args) => args.at(-1) === 'listall'
      ? { stdout: 'Diana Krall Christmas Songs/01.flac\nDiana Krall Christmas Songs/02.flac\nDiana Krall Christmas Songs/notes.mp3\n' }
      : { stdout: '' },
    metadataTransport: async ({ file, value }) => {
      assert.equal(value, 'Christmas');
      if (file.endsWith('02.flac')) throw new Error('readback mismatch\nignored');
      return { ok: true, verified: true };
    },
  });
  const request = async (body) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    await handler({ body }, res); return res;
  };
  const partial = await request({ folder: 'Diana Krall Christmas Songs', tag: 'GENRE', value: 'Christmas' });
  assert.equal(partial.statusCode, 207);
  assert.equal(partial.body.ok, false);
  assert.equal(partial.body.partial, true);
  assert.equal(partial.body.updated, 1);
  assert.equal(partial.body.failed, 1);
  assert.match(partial.body.errors[0].error, /readback mismatch ignored/);
  const zero = await request({ folder: 'Diana Krall Christmas Songs', tag: 'GENRE', value: '' });
  assert.equal(zero.statusCode, 400);
});

test('album overwrite retains auth guard and does not count an unverified transport reply', async () => {
  let handler; let listed = 0; let writes = 0;
  registerConfigLibraryHealthPerformersRoutes({ get() {}, post(route, value) { if (route.endsWith('album-tags-overwrite')) handler = value; } }, {
    requireTrackKey: () => false,
    log: { debug() {} },
    execFileP: async () => { listed += 1; return { stdout: 'album/01.flac\n' }; },
    metadataTransport: async () => { writes += 1; return { ok: true, verified: true }; },
  });
  const denied = { status() { throw new Error('should not respond after an existing guard handles denial'); } };
  await handler({ body: { folder: 'album', tag: 'GENRE', value: 'default' } }, denied);
  assert.equal(listed, 0); assert.equal(writes, 0);

  registerConfigLibraryHealthPerformersRoutes({ get() {}, post(route, value) { if (route.endsWith('album-tags-overwrite')) handler = value; } }, {
    requireTrackKey: () => true,
    log: { debug() {} },
    execFileP: async (_command, args) => args.at(-1) === 'listall' ? { stdout: 'album/01.flac\nalbum/02.flac\n' } : { stdout: '' },
    metadataTransport: async ({ file, value }) => { writes += 1; assert.equal(value, file.endsWith('01.flac') ? 'override' : 'default'); return { ok: false, verified: false }; },
  });
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ body: { folder: 'album', tag: 'GENRE', value: 'default', perTrack: [{ file: 'album/01.flac', value: 'override' }] } }, res);
  assert.equal(res.statusCode, 502); assert.equal(res.body.updated, 0); assert.equal(res.body.failed, 2); assert.equal(res.body.ok, false);
});

test('immutable runtime boundary admits only the exact metadata spawn invocation', () => {
  // Dynamic import avoids retaining a separately patched child_process reference.
  return import('../src/lib/rehearsal-runtime-boundary.mjs').then(({ installRehearsalRuntimeBoundary }) => {
    const invocations = [];
    const childProcessModule = { spawn(command, argv, options) { invocations.push({ command, argv, options }); return 'allowed'; } };
    const args = metadataSshArgs({ env, statePaths });
    installRehearsalRuntimeBoundary({ environment: env, statePaths, capabilities: createRuntimeCapabilities({ env }), childProcessModule, globalObject: {}, moodeProfileDefaults: { host: 'moode.local', user: 'metadata' } });
    assert.equal(childProcessModule.spawn('/usr/bin/ssh', args, { stdio: ['pipe', 'pipe', 'pipe'] }), 'allowed');
    assert.equal(invocations.length, 1);
    assert.throws(() => childProcessModule.spawn('/usr/bin/ssh', [...args, 'id'], { stdio: ['pipe', 'pipe', 'pipe'] }), /Raw SSH\/SCP transport is disabled/);
  });
});
