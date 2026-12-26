#!/usr/bin/env node
// Long-lived systemd child: admission waits for Compose health, then polling
// turns a dead/unhealthy detached container into a failed unit and cleanup.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import process from 'node:process';
const execute = promisify(execFile);
const role = process.argv[2];
if (!['sonuvi-api', 'sonuvi-web'].includes(role)) throw new Error('invalid Docker supervisor role');
const cli = '/opt/sonuvi/docker-production/private-docker-cli';
const compose = ['compose', '--env-file', '/etc/sonuvi/docker-cutover.env', '-f', '/opt/sonuvi/docker-production/compose.production.yaml'];
let stopping = false;
let stopPromise = null;
async function run(args, options = {}) { return execute(cli, args, { timeout: 90000, ...options }); }
async function stop() {
  // This is candidate-only cleanup. Removing the detached role after stopping
  // it makes ordered systemd shutdown prove there is no surviving candidate
  // writer before native restoration. If the private engine is gone the fixed
  // client fails harmlessly; pair recovery will not touch native writers.
  await run([...compose, 'rm', '--stop', '--force', role], { timeout: 45000 }).catch(() => {});
}
function stopOnce() {
  stopping = true;
  stopPromise ??= stop();
  return stopPromise;
}
async function ready() {
  if (!process.env.NOTIFY_SOCKET) return;
  await execute('/usr/bin/systemd-notify', ['--ready', `--status=${role} healthy on private Docker`], { timeout: 5000 });
}
async function terminate() {
  await stopOnce();
  process.exit(0);
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { void terminate(); });
try {
  await run([...compose, 'up', '--detach', '--wait', '--wait-timeout', '90', '--no-deps', '--force-recreate', role], { timeout: 120000 });
  // A stop can race `compose up --wait`; do not announce a just-stopped role
  // ready or resume polling it after systemd begins ordered pair shutdown.
  if (stopping) await stopOnce();
  else {
    await ready();
    while (!stopping) {
      const { stdout } = await run([...compose, 'ps', '--format', 'json', role], { timeout: 10000 });
      const rows = JSON.parse(stdout || '[]');
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (!row || row.State !== 'running' || (row.Health && row.Health !== 'healthy')) throw new Error(`${role} is no longer healthy`);
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
    await stopOnce();
  }
} catch (error) {
  if (!stopping) {
    await stopOnce();
    process.stderr.write(`Docker ${role} supervision failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
