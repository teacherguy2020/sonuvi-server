#!/usr/bin/env node
// Root-owned host helper for Docker production. The API reaches this fixed Unix
// socket with a projected capability; no container gets D-Bus, systemd, Docker,
// or a writable host directory.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import process from 'node:process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export const DOCKER_RESTART_SERVICES = Object.freeze(['sonuvi-docker-api.service', 'sonuvi-docker-web.service']);
export const RESTART_PROXY_SOCKET = '/run/sonuvi-restart/restart.sock';
const execute = promisify(execFile);
const MAX_REQUEST_BYTES = 1024;
const DEDUPLICATION_WINDOW_MS = 5000;

function fail(message) { throw new Error(`restart_proxy_${message}`); }
function safeEqual(left, right) {
  const a = Buffer.from(String(left)), b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function reply(response, status, body) {
  const encoded = JSON.stringify(body);
  response.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(encoded), connection: 'close' });
  response.end(encoded);
}
function parseState(stdout) { return Object.fromEntries(String(stdout).trim().split('\n').map(line => line.split('='))); }

export function socketActivationFD({ env = process.env, pid = process.pid } = {}) {
  const count = Number(env.LISTEN_FDS || '0'), owner = Number(env.LISTEN_PID || '0');
  if (count === 0 && owner === 0) return null;
  if (count !== 1 || owner !== pid) fail('socket_activation_invalid');
  return 3;
}

export async function startProductionRestartProxy({
  env = process.env, getuid = () => process.getuid?.(), socketPath = RESTART_PROXY_SOCKET, allowTestSocket = false, listenFD = null,
  execFileP = execute, chmod = fs.chmod, chown = fs.chown, unlink = fs.unlink,
} = {}) {
  if (getuid() !== 0) fail('host_root_required');
  if (env.SONUVI_EXECUTION_MODE !== 'production') fail('production_mode_required');
  if (socketPath !== RESTART_PROXY_SOCKET && !allowTestSocket) fail('fixed_socket_required');
  if (listenFD !== null && (!Number.isInteger(listenFD) || listenFD < 3 || socketPath !== RESTART_PROXY_SOCKET)) fail('socket_activation_invalid');
  const token = String(env.SONUVI_RESTART_PROXY_TOKEN || '');
  if (!/^[A-Za-z0-9_-]{32,512}$/.test(token)) fail('token_invalid');
  if (listenFD === null) await unlink(socketPath).catch(error => { if (error.code !== 'ENOENT') throw error; });
  let pending = false, pendingTimer = null;
  const ready = async () => {
    for (const unit of DOCKER_RESTART_SERVICES) {
      const { stdout } = await execFileP('/usr/bin/systemctl', ['show', unit, '--property=LoadState,ActiveState', '--no-pager'], { timeout: 5000 });
      const state = parseState(stdout);
      if (state.LoadState !== 'loaded' || state.ActiveState !== 'active') return false;
    }
    return true;
  };
  const server = http.createServer(async (request, response) => {
    let size = 0;
    request.on('data', chunk => { size += chunk.length; if (size > MAX_REQUEST_BYTES) request.destroy(); });
    request.on('error', () => {});
    request.on('end', async () => {
      if (size > MAX_REQUEST_BYTES || !safeEqual(request.headers.authorization?.replace(/^Bearer\s+/i, '') || '', token)) return reply(response, 403, { ok: false });
      if (request.url === '/v1/status' && request.method === 'GET') {
        try { return reply(response, 200, { ok: true, available: await ready(), services: [...DOCKER_RESTART_SERVICES] }); }
        catch { return reply(response, 503, { ok: false, available: false, services: [...DOCKER_RESTART_SERVICES] }); }
      }
      if (request.url !== '/v1/restart' || request.method !== 'POST' || size !== 0 || pending) return reply(response, pending ? 409 : 404, { ok: false });
      // Claim before awaiting readiness: otherwise two concurrently accepted
      // requests can both observe pending=false and queue duplicate restarts.
      pending = true;
      try {
        if (!await ready()) { pending = false; return reply(response, 503, { ok: false }); }
        await execFileP('/usr/bin/systemctl', ['--no-ask-password', '--no-block', 'restart', ...DOCKER_RESTART_SERVICES], { timeout: 5000 });
        // systemctl --no-block acknowledges queue admission, not completion. Hold
        // this proxy-local gate across the handoff so retry storms cannot queue a
        // second pair restart while systemd owns the first transaction.
        pendingTimer = setTimeout(() => { pending = false; pendingTimer = null; }, DEDUPLICATION_WINDOW_MS);
        pendingTimer.unref?.();
        return reply(response, 202, { ok: true, services: [...DOCKER_RESTART_SERVICES] });
      } catch { pending = false; return reply(response, 503, { ok: false }); }
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(listenFD === null ? socketPath : { fd: listenFD }, resolve); });
  if (listenFD === null) { await chown(socketPath, 0, 980); await chmod(socketPath, 0o660); }
  return {
    server,
    async stop() { if (pendingTimer) clearTimeout(pendingTimer); await new Promise(resolve => server.close(resolve)); if (listenFD === null) await unlink(socketPath).catch(error => { if (error.code !== 'ENOENT') throw error; }); },
  };
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  try {
    const lifecycle = await startProductionRestartProxy({ listenFD: socketActivationFD() });
    const stop = async signal => { await lifecycle.stop(); process.exit(signal === 'SIGTERM' ? 0 : 1); };
    process.once('SIGTERM', () => { void stop('SIGTERM'); });
    process.once('SIGINT', () => { void stop('SIGINT'); });
  } catch (error) { process.stderr.write(`production restart proxy refused: ${error.message}\n`); process.exit(64); }
}
