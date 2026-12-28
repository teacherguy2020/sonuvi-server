import { randomUUID } from 'node:crypto';
import http from 'node:http';
const restartInstanceId = randomUUID();
export const SONUVI_SERVICES = Object.freeze(['sonuvi-api.service', 'sonuvi-web.service']);
export const SONUVI_DOCKER_SERVICES = Object.freeze(['sonuvi-docker-api.service', 'sonuvi-docker-web.service']);
export const SONUVI_RESTART_POLICY = 'sonuvi-pair-polkit-v1';
export const SONUVI_DOCKER_RESTART_POLICY = 'sonuvi-docker-host-proxy-v1';
export const SONUVI_RESTART_PROXY_SOCKET = '/run/sonuvi-restart/restart.sock';
const OPTIONS = Object.freeze({ timeout: 5000 });
const UNAVAILABLE = 'Automatic restart unavailable. An administrator must restart the Sonuvi API and web services together and verify health.';

function serviceState(stdout) { return Object.fromEntries(String(stdout).trim().split('\n').map(line => line.split('='))); }
function dockerProxyConfiguration(env = process.env) {
  if (env.SONUVI_RESTART_PROXY_SOCKET !== SONUVI_RESTART_PROXY_SOCKET || !/^[A-Za-z0-9_-]{32,512}$/.test(String(env.SONUVI_RESTART_PROXY_TOKEN || ''))) throw new Error(UNAVAILABLE);
  return { socketPath: SONUVI_RESTART_PROXY_SOCKET, token: env.SONUVI_RESTART_PROXY_TOKEN };
}
export function requestDockerRestartProxy({ method, env = process.env, request = http.request } = {}) {
  let proxy;
  try { proxy = dockerProxyConfiguration(env); } catch (error) { return Promise.reject(error); }
  const path = method === 'GET' ? '/v1/status' : '/v1/restart';
  return new Promise((resolve, reject) => {
    const requestHandle = request({ socketPath: proxy.socketPath, path, method, headers: { authorization: `Bearer ${proxy.token}`, connection: 'close' }, timeout: OPTIONS.timeout }, response => {
      let raw = '';
      response.setEncoding('utf8'); response.on('data', chunk => { raw += chunk; if (raw.length > 4096) response.destroy(); });
      response.once('error', reject); response.once('end', () => {
        let body; try { body = JSON.parse(raw); } catch { return reject(new Error(UNAVAILABLE)); }
        if (response.statusCode < 200 || response.statusCode >= 300) return reject(new Error(UNAVAILABLE));
        resolve(body);
      });
    });
    requestHandle.once('timeout', () => requestHandle.destroy(new Error(UNAVAILABLE)));
    requestHandle.once('error', () => reject(new Error(UNAVAILABLE)));
    requestHandle.end();
  });
}

export async function checkSonuviRestart(execFileP, policyFor = () => process.env.SONUVI_SERVICE_RESTART_POLICY, proxyRequest = requestDockerRestartProxy) {
  const policy = await policyFor();
  if (policy === SONUVI_DOCKER_RESTART_POLICY) {
    const result = await proxyRequest({ method: 'GET' });
    if (!result?.available || JSON.stringify(result.services) !== JSON.stringify(SONUVI_DOCKER_SERVICES)) throw new Error(UNAVAILABLE);
    return { available: true, authorization: 'authenticated-host-restart-proxy', permissionProbe: 'not-performed', services: [...SONUVI_DOCKER_SERVICES], transport: 'host-proxy' };
  }
  if (policy !== SONUVI_RESTART_POLICY) throw new Error(UNAVAILABLE);
  for (const unit of SONUVI_SERVICES) {
    const { stdout } = await execFileP('/usr/bin/systemctl', ['show', unit, '--property=LoadState,ActiveState', '--no-pager'], OPTIONS);
    const state = serviceState(stdout);
    if (state.LoadState !== 'loaded' || state.ActiveState !== 'active') throw new Error(UNAVAILABLE);
  }
  return { available: true, authorization: 'operator-configured-polkit', permissionProbe: 'not-performed', services: [...SONUVI_SERVICES], transport: 'polkit' };
}

export function registerSonuviRestartRoutes(app, {
  requireTrackKey, execFileP, policyFor, proxyRequest = requestDockerRestartProxy, log = { error() {} },
  statusPath = '/config/restart-services/status', restartPaths = ['/config/restart-api', '/config/restart-services'],
}) {
  let pending = false;
  app.get(statusPath, async (req, res) => {
    if (await requireTrackKey(req, res) !== true) return;
    try {
      const status = await checkSonuviRestart(execFileP, policyFor, proxyRequest);
      const { transport, ...publicStatus } = status;
      return res.json({ ok: true, instanceId: restartInstanceId, ...publicStatus });
    } catch { return res.json({ ok: true, available: false, services: [...SONUVI_SERVICES], reason: UNAVAILABLE }); }
  });
  const handler = async (req, res) => {
    if (await requireTrackKey(req, res) !== true) return;
    if (Object.keys(req.body || {}).length) return res.status(400).json({ ok: false, error: 'Restart accepts no targets or options' });
    if (pending) return res.status(409).json({ ok: false, error: 'Restart already pending' });
    pending = true;
    try {
      const status = await checkSonuviRestart(execFileP, policyFor, proxyRequest);
      res.once('close', () => { if (!res.writableFinished) pending = false; });
      res.once('finish', () => {
        const command = status.transport === 'host-proxy'
          ? proxyRequest({ method: 'POST' })
          : execFileP('/usr/bin/systemctl', ['--no-ask-password', '--no-block', 'restart', ...SONUVI_SERVICES], OPTIONS);
        Promise.resolve(command).catch(() => { pending = false; log.error?.('[config/restart] Sonuvi restart request failed; administrator action required'); });
      });
      return res.status(202).json({ ok: true, instanceId: restartInstanceId, restartAccepted: true, restartQueued: false, restarted: false, services: status.services, message: 'Restart accepted; verify both services recover.' });
    } catch {
      pending = false;
      return res.status(503).json({ ok: false, restartAccepted: false, restarted: false, error: UNAVAILABLE });
    }
  };
  for (const route of restartPaths) app.post(route, handler);
}
