#!/usr/bin/env node
// Host-only lifecycle adapter installed beside the Docker production units. It
// deliberately has no checkout-relative imports: this is the complete host
// helper, not application code copied from an arbitrary working tree.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { spawn } from 'node:child_process';

const LOCAL_TLS_CONTRACT = 'sonuvi.local-tls-trust.v1';
const LOCAL_TLS_PORT = 8443;
const fail = message => { process.stderr.write(`production Avahi lifecycle refused: ${message}\n`); process.exit(64); };

function localTLSHostname(serverId) {
  if (!/^sonuvi-[A-Za-z0-9_-]{43}$/.test(serverId || '')) throw new Error('local_tls_identity_invalid');
  return `sonuvi-${crypto.createHash('sha256').update(serverId).digest('hex').slice(0, 24)}.local`;
}

async function readProtected(file, ownerUID) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== ownerUID || (stat.mode & 0o027) || stat.size > 65536) throw new Error('local_tls_file_unsafe');
    return await handle.readFile('utf8');
  } finally { await handle.close(); }
}

export async function readInstalledLocalTLSBundle({ stateRoot = '/var/lib/sonuvi', ownerUID = 0, now = Date.now() } = {}) {
  const file = path.join(stateRoot, 'config', 'local-tls.json');
  let raw;
  try { raw = await readProtected(file, ownerUID); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const bundle = JSON.parse(raw), hostname = localTLSHostname(bundle?.serverId);
  if (!bundle || bundle.contract !== LOCAL_TLS_CONTRACT || bundle.origin !== `https://${hostname}:${LOCAL_TLS_PORT}`) throw new Error('local_tls_bundle_invalid');
  const root = new crypto.X509Certificate(Buffer.from(bundle.anchorDER || '', 'base64'));
  const leaf = new crypto.X509Certificate(bundle.cert);
  if (!root.ca || leaf.ca || !root.verify(root.publicKey) || !leaf.verify(root.publicKey)
      || leaf.checkHost(hostname, { wildcards: false }) !== hostname || !leaf.keyUsage?.includes('1.3.6.1.5.5.7.3.1')
      || !leaf.checkPrivateKey(crypto.createPrivateKey(bundle.key)) || Date.parse(root.validFrom) > now
      || Date.parse(root.validTo) <= now || Date.parse(leaf.validFrom) > now || Date.parse(leaf.validTo) <= now) throw new Error('local_tls_certificate_invalid');
  return bundle;
}

export function localAdvertisementAddresses(interfaces) {
  return [...new Set(Object.entries(interfaces).filter(([name]) => !/^(lo|docker|veth|br-|tun|tap|utun)/.test(name))
    .flatMap(([, rows]) => rows || []).filter(row => !row.internal && row.family === 'IPv4')
    .map(row => row.address).filter(address => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address)))].sort();
}

export function startLocalAdvertisement({ serverId, interfaces = os.networkInterfaces,
  launch = (file, args) => spawn(file, args, { stdio: 'ignore', shell: false }), onUnavailable = () => {}, intervalMS = 30000 } = {}) {
  const hostname = localTLSHostname(serverId), origin = `https://${hostname}:${LOCAL_TLS_PORT}`;
  let processes = [], signature = '', stopped = false, failed = false;
  const retire = () => { for (const child of processes) child.kill('SIGTERM'); processes = []; };
  const update = () => {
    if (stopped) return;
    const addresses = localAdvertisementAddresses(interfaces()), next = addresses.join(',');
    if (next === signature && !failed) return;
    retire(); signature = next; failed = false;
    if (!addresses.length) { onUnavailable(); return; }
    const start = (file, args) => {
      try {
        const child = launch(file, args);
        if (!child || typeof child.once !== 'function' || typeof child.kill !== 'function') throw new Error('avahi_child_unavailable');
        processes.push(child);
        const unavailable = () => { if (!stopped && processes.includes(child)) { failed = true; onUnavailable(); } };
        child.once('error', unavailable); child.once('exit', unavailable);
      } catch { failed = true; onUnavailable(); }
    };
    for (const address of addresses) start('/usr/bin/avahi-publish-address', ['-R', hostname, address]);
    start('/usr/bin/avahi-publish-service', ['-H', hostname, `Sonuvi ${hostname.slice(7, 13)}`, '_sonuvi._tcp', String(LOCAL_TLS_PORT), `url=${origin}`, `browserUrl=https://${hostname}:8444`, `serverId=${serverId}`]);
  };
  // Keep the interval referenced: if all publisher children are absent, this
  // host helper must stay alive to retry rather than letting systemd lose it.
  update(); const timer = setInterval(update, intervalMS);
  return { update, stop() { stopped = true; clearInterval(timer); retire(); } };
}

export async function startProductionAvahi({ env = process.env, getuid = () => process.getuid?.(), loadBundle = readInstalledLocalTLSBundle, start = startLocalAdvertisement } = {}) {
  if (getuid() !== 0) throw new Error('host_root_required');
  if (env.SONUVI_EXECUTION_MODE !== 'production') throw new Error('production_mode_required');
  if (env.SONUVI_STATE_ROOT !== '/var/lib/sonuvi') throw new Error('fixed_state_root_required');
  const bundle = await loadBundle({ stateRoot: '/var/lib/sonuvi', ownerUID: 0 });
  if (!bundle?.serverId) throw new Error('local_tls_bundle_unavailable');
  return start({ serverId: bundle.serverId, onUnavailable: () => process.stderr.write('Sonuvi LAN discovery unavailable; no advertisement is active.\n') });
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  let lifecycle;
  try { lifecycle = await startProductionAvahi(); } catch (error) { fail(error.message); }
  const stop = signal => { lifecycle.stop(); process.exit(signal === 'SIGTERM' ? 0 : 1); };
  process.once('SIGTERM', () => stop('SIGTERM'));
  process.once('SIGINT', () => stop('SIGINT'));
}
