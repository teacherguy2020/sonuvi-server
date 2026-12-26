import fs from 'node:fs/promises';
import process from 'node:process';
const fail = message => { process.stderr.write(`production API state contract refused: ${message}\n`); process.exit(64); };
const directory = async (target, { writable = false } = {}) => {
  let stat;
  try { stat = await fs.lstat(target); } catch { fail(`${target} is unavailable`); }
  if (!stat.isDirectory() || stat.isSymbolicLink()) fail(`${target} must be a real directory`);
  try { await fs.access(target, fs.constants.R_OK | (writable ? fs.constants.W_OK : 0)); } catch { fail(`${target} has incorrect access`); }
};
const file = async target => {
  let stat;
  try { stat = await fs.lstat(target); } catch { fail(`${target} is unavailable`); }
  if (!stat.isFile() || stat.isSymbolicLink()) fail(`${target} must be a regular file`);
  try { await fs.access(target, fs.constants.R_OK); } catch { fail(`${target} is unreadable`); }
};
await directory('/var/lib/sonuvi/config');
await directory('/var/lib/sonuvi/data', { writable: true });
await directory('/var/lib/sonuvi/cache', { writable: true });
await directory('/var/lib/sonuvi/logs', { writable: true });
await directory('/var/lib/sonuvi/protected/ssh');
await directory('/var/lib/sonuvi/protected/integrations/lastfm', { writable: true });
await directory('/var/lib/sonuvi/music');
await directory('/var/lib/sonuvi/music/Podcasts', { writable: true });
await file('/var/lib/sonuvi/config/now-playing.config.json');
// Browser ownership is established by the verifier already inside the real config
// directory; do not add a second administrator identity/key mount.
await file('/var/lib/sonuvi/config/administrator-verifier.json');
await file('/var/lib/sonuvi/docker-activation/release-activation-state.json');
