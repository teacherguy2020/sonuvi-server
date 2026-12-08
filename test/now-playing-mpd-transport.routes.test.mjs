import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
}
function close(server) {
  return new Promise((resolve) => server.close(resolve));
}
async function freePort() {
  const server = net.createServer();
  await listen(server);
  const port = server.address().port;
  await close(server);
  return port;
}
async function waitFor(url, child) {
  for (let i = 0; i < 50; i += 1) {
    if (child.exitCode !== null) throw new Error('now-playing API exited before listening');
    try {
      const response = await fetch(url);
      if (response.status) return response;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('now-playing API did not listen');
}

test('actual /now-playing route makes a fresh MPD stop authoritative after an empty currentsong', async (t) => {
  const playback = { state: 'play', file: 'Music/last.flac', queueLength: 17, currentFailure: false };
  const mpd = net.createServer((socket) => {
    socket.write('OK MPD 0.24.0\n');
    socket.on('data', (chunk) => {
      const command = String(chunk).trim();
      if (command === 'currentsong') {
        if (playback.currentFailure) socket.write('ACK [5@0] {} currentsong failed\n');
        else socket.write(`${playback.file ? `file: ${playback.file}\nArtist: Last Artist\nTitle: Last Track\nAlbum: Last Album\n` : ''}OK\n`);
      } else if (command === 'status') {
        socket.write(`state: ${playback.state}\nsong: ${playback.file ? '0' : '-1'}\nplaylistlength: ${playback.queueLength}\nOK\n`);
      } else socket.write('OK\n');
    });
  });
  const metadata = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
  });
  await Promise.all([listen(mpd), listen(metadata)]);
  const stateRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'now-playing-route-'));
  const port = await freePort();
  const api = spawn(process.execPath, ['moode-nowplaying-api.mjs'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'ignore', 'ignore'],
    env: {
      ...process.env,
      PORT: String(port), API_LISTEN_HOST: '127.0.0.1',
      MPD_HOST: '127.0.0.1', MPD_PORT: String(mpd.address().port),
      MOODE_BASE_URL: `http://127.0.0.1:${metadata.address().port}`,
      MOODE_SSH_HOST: '127.0.0.1', PIBUZ_HOST: '127.0.0.1', PIBUZ_PORT: String(metadata.address().port),
      PIBUZ_TIMEOUT_MS: '100', QOBUZ_META_TIMEOUT_MS: '100', ENABLE_ALEXA: '0',
      SONUVI_STATE_ROOT: stateRoot, SONUVI_SECRETS_ROOT: path.join(stateRoot, 'secrets'),
    },
  });
  t.after(async () => {
    if (api.exitCode === null) api.kill('SIGTERM');
    await new Promise((resolve) => api.once('exit', resolve));
    await Promise.all([close(mpd), close(metadata)]);
    await fs.rm(stateRoot, { recursive: true, force: true });
  });

  const url = `http://127.0.0.1:${port}/now-playing`;
  const playing = await waitFor(url, api);
  assert.equal(playing.status, 200);
  assert.equal((await playing.json()).state, 'play');

  playback.state = 'stop';
  playback.file = '';
  const stopped = await fetch(url);
  const stoppedBody = await stopped.json();
  assert.equal(stopped.status, 200);
  assert.equal(stoppedBody.state, 'stop');
  assert.equal(stoppedBody.queueTotal, 17);
  assert.equal(stoppedBody.file, '');
  assert.equal(stoppedBody.artist, '');
  assert.equal(stoppedBody.isAirplay, false);
  assert.equal(stoppedBody.isUpnp, false);
  assert.equal(stoppedBody._stale, undefined);

  playback.state = 'play';
  playback.file = 'Music/resumed.flac';
  const resumed = await fetch(url);
  assert.equal((await resumed.json()).state, 'play');

  playback.state = 'pause';
  playback.file = '';
  const paused = await fetch(url);
  const pausedBody = await paused.json();
  assert.equal(pausedBody.state, 'pause');
  assert.equal(pausedBody.file, 'Music/resumed.flac');
  assert.equal(pausedBody._stale, undefined);

  playback.currentFailure = true;
  const outage = await fetch(url);
  const outageBody = await outage.json();
  assert.equal(outage.status, 200);
  assert.equal(outageBody.state, 'pause');
  assert.equal(outageBody._stale, true);
});
