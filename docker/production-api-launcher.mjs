import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import process from 'node:process';

const projection = process.env.SONUVI_API_ENV_PROJECTION;
const fail = message => { process.stderr.write(`production API container refused to start: ${message}\n`); process.exit(64); };
if (projection !== '/run/sonuvi-api/now-playing.json') fail('API secret projection path is fixed');
let stat, values;
try { stat = await fs.lstat(projection); } catch { fail('root-created API secret projection is unavailable'); }
if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== 0 || stat.gid !== 980 || (stat.mode & 0o777) !== 0o440 || stat.size < 2 || stat.size > 131072) fail('API secret projection has unsafe metadata');
try { values = JSON.parse(await fs.readFile(projection, 'utf8')); } catch { fail('API secret projection is invalid'); }
if (!values || Array.isArray(values) || Object.getPrototypeOf(values) !== Object.prototype) fail('API secret projection is not an object');
const reserved = new Set(['SONUVI_DOCKER_PRODUCTION_ACK', 'SONUVI_EXECUTION_MODE', 'SONUVI_RELEASE_ROOT', 'SONUVI_RELEASE_MANIFEST', 'SONUVI_PUBLIC_WEB_ROOT', 'SONUVI_STATE_ROOT', 'SONUVI_CONFIG_ROOT', 'SONUVI_SECRETS_ROOT', 'SONUVI_MOODE_SSH_ROOT', 'SONUVI_ACTIVATION_STATE', 'SONUVI_API_ENV_PROJECTION', 'SONUVI_API_LISTEN_HOST', 'SONUVI_LOCAL_HTTPS_ENABLED', 'SONUVI_SERVICE_RESTART_POLICY', 'SONUVI_RESTART_PROXY_SOCKET', 'PORT', 'MUSIC_LIBRARY_ROOT', 'PI4_MOUNT_BASE', 'SONUVI_WEB_PORT', 'SONUVI_WEB_HOST', 'SONUVI_FRESH_BROWSER_HTTPS', 'SONUVI_WEB_TLS_CERT', 'SONUVI_WEB_TLS_KEY', 'SONUVI_WEB_TLS_PORT']);
for (const [name, value] of Object.entries(values)) {
  if (!/^[A-Z][A-Z0-9_]{0,127}$/.test(name) || typeof value !== 'string' || value.includes('\0') || reserved.has(name) || name === 'PATH' || name === 'NODE_OPTIONS' || name === 'NODE_PATH' || name.startsWith('LD_') || name.startsWith('DYLD_')) fail('API secret projection has an invalid entry');
}
for (const name of ['MOBILE_API_ENABLED', 'MOBILE_API_SECRET', 'MOBILE_TRACK_ID_SECRET', 'TRACK_KEY']) {
  if (!values[name]) fail(`API secret projection lacks ${name}`);
}
const environment = { ...process.env, ...values };
// The projection is deliberately never inherited by web: only this child sees
// its values, and neither launcher nor verifier prints them.
for (const name of ['SONUVI_WEB_PORT', 'SONUVI_WEB_HOST', 'SONUVI_FRESH_BROWSER_HTTPS', 'SONUVI_WEB_TLS_CERT', 'SONUVI_WEB_TLS_KEY']) delete environment[name];
const run = (script, args = []) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [script, ...args], { cwd: '/app', env: environment, stdio: 'inherit' });
  child.once('error', reject);
  child.once('exit', code => code === 0 ? resolve() : reject(new Error(`${script} exited ${code ?? 1}`)));
});
try {
  await run('/usr/local/lib/sonuvi/production-listener-contract.mjs', ['api']);
  await run('/usr/local/lib/sonuvi/production-api-state-contract.mjs');
  await run('/app/scripts/verify-release-runtime.mjs', ['--container-runtime', '--require-remote-playback']);
} catch (error) { fail(error.message); }
const child = spawn(process.execPath, ['moode-nowplaying-api.mjs'], { cwd: '/app', env: environment, stdio: 'inherit' });
child.once('error', error => fail(error.message));
child.once('exit', (code, signal) => process.exitCode = code ?? (signal ? 1 : 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
