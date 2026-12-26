// Root-only host helper. systemd parses EnvironmentFile inputs before this
// process starts; this helper never shell-sources them or receives values in
// command arguments. It writes the API-only ephemeral JSON projection.
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const args = new Map();
for (let index = 2; index < process.argv.length; index += 2) args.set(process.argv[index], process.argv[index + 1]);
const allowlist = args.get('--allowlist'), output = args.get('--output');
const uid = Number(args.get('--uid')), gid = Number(args.get('--gid'));
const fail = message => { process.stderr.write(`API projection refused: ${message}\n`); process.exit(64); };
if (!allowlist || !output || !path.isAbsolute(allowlist) || !path.isAbsolute(output) || uid !== 0 || gid !== 980) fail('projection owner must be root:980 exactly');
let names;
try { names = (await fs.readFile(allowlist, 'utf8')).split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#')); } catch { fail('allowlist is unreadable'); }
if (!names.length || names.length > 512 || names.some(name => !/^[A-Z][A-Z0-9_]{0,127}$/.test(name))) fail('allowlist is invalid');
const selected = {};
const forbidden = name => name === 'PATH' || name === 'NODE_OPTIONS' || name === 'NODE_PATH' || name.startsWith('LD_') || name.startsWith('DYLD_');
for (const name of new Set(names)) {
  if (forbidden(name)) fail(`forbidden projected variable ${name}`);
  if (Object.hasOwn(process.env, name)) selected[name] = process.env[name];
}
for (const name of ['MOBILE_API_ENABLED', 'MOBILE_API_SECRET', 'MOBILE_TRACK_ID_SECRET', 'TRACK_KEY']) if (!selected[name]) fail(`required ${name} is absent`);
const directory = path.dirname(output), temporary = path.join(directory, `.${path.basename(output)}.${process.pid}.tmp`);
try {
  const target = await fs.open(temporary, 'wx', 0o440);
  try { await target.writeFile(JSON.stringify(selected)); await target.sync(); } finally { await target.close(); }
  await fs.chown(temporary, uid, gid);
  await fs.chmod(temporary, 0o440);
  await fs.rename(temporary, output);
  const handle = await fs.open(directory, 'r'); try { await handle.sync(); } finally { await handle.close(); }
} finally { await fs.rm(temporary, { force: true }); }
