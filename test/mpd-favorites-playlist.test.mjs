import assert from 'node:assert/strict';
import test from 'node:test';

import { createMpdFavoritesPlaylistWriter } from '../src/lib/mpd-favorites-playlist.mjs';
import { createFavoriteHandler } from '../src/routes/favorites.routes.mjs';
import { mpdEscapeValue, mpdHasACK } from '../src/services/mpd.service.mjs';

function response() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

function unquote(value) {
  return JSON.parse(value);
}

function fakeMpd(initial = [], { onCommand = null } = {}) {
  const state = [...initial];
  const commands = [];
  const query = async (command) => {
    commands.push(command);
    await onCommand?.(command, state, commands);
    if (command.startsWith('listplaylistinfo ')) {
      return `${state.map((file) => `file: ${file}\n`).join('')}OK\n`;
    }
    const add = command.match(/^playlistadd\s+("(?:[^"\\]|\\.)*")\s+("(?:[^"\\]|\\.)*")$/);
    if (add) { state.push(unquote(add[2])); return 'OK\n'; }
    const remove = command.match(/^playlistdelete\s+("(?:[^"\\]|\\.)*")\s+(\d+)$/);
    if (remove) { state.splice(Number(remove[2]), 1); return 'OK\n'; }
    throw new Error(`unexpected MPD command: ${command}`);
  };
  return { state, commands, query };
}

function writer(mpd, extra = {}) {
  return createMpdFavoritesPlaylistWriter({
    playlistName: 'Favorites', mpdQueryRaw: mpd.query, mpdEscapeValue, mpdHasACK,
    ...extra,
  });
}

test('stored Favorites writer serializes overlapping add/remove and repeated URI operations', async () => {
  const mpd = fakeMpd(['one.flac', 'two.flac']);
  const client = writer(mpd);
  const [removed, added] = await Promise.all([
    client.set('two.flac', false),
    client.set('three.flac', true),
  ]);
  assert.equal(removed.isFavorite, false);
  assert.equal(added.isFavorite, true);
  assert.deepEqual(mpd.state, ['one.flac', 'three.flac']);

  const repeatedStart = mpd.commands.length;
  const [firstRetry, secondRetry] = await Promise.all([
    client.set('repeat.flac', true),
    client.set('repeat.flac', true),
  ]);
  assert.equal(firstRetry.isFavorite, true);
  assert.equal(secondRetry.isFavorite, true);
  assert.equal(mpd.commands.slice(repeatedStart).filter((command) => command.startsWith('playlistadd ')).length, 1);
  assert.deepEqual(mpd.state, ['one.flac', 'three.flac', 'repeat.flac']);
  assert.ok(mpd.commands.every((command) => !/^(?:add|delete|clear|playlistinfo)\b/.test(command)));
});

test('stored Favorites writer is idempotent, removes all exact duplicates backwards, and leaves similarly named URIs', async () => {
  const exact = 'USB/A "quoted" \\ song.flac';
  const mpd = fakeMpd(['prefix.flac', exact, 'prefix.flac.bak', exact, 'tail.flac']);
  const client = writer(mpd);
  const present = await client.set(exact, true);
  assert.equal(present.changed, false);
  assert.equal(mpd.commands.filter((command) => command.startsWith('playlistadd ')).length, 0);
  const absent = await client.set(exact, false);
  assert.equal(absent.isFavorite, false);
  assert.deepEqual(mpd.state, ['prefix.flac', 'prefix.flac.bak', 'tail.flac']);
  assert.deepEqual(mpd.commands.filter((command) => command.startsWith('playlistdelete ')), [
    `playlistdelete "Favorites" 3`, `playlistdelete "Favorites" 1`,
  ]);
  const quoted = await client.set(exact, true);
  assert.equal(quoted.isFavorite, true);
  assert.ok(mpd.commands.includes(`playlistadd "Favorites" ${mpdEscapeValue(exact)}`));
});

test('stored Favorites writer rejects control injection before MPD and blocks writes in a read-only runtime', async () => {
  const mpd = fakeMpd();
  const client = writer(mpd);
  await assert.rejects(client.set('safe.flac\nclear', true), { code: 'FAVORITES_INVALID_URI' });
  assert.deepEqual(mpd.commands, []);
  const blocked = writer(mpd, { assertMutation: () => { const error = new Error('blocked'); error.code = 'SONUVI_REHEARSAL_DENIED'; throw error; } });
  await assert.rejects(blocked.set('safe.flac', true), { code: 'SONUVI_REHEARSAL_DENIED' });
  assert.deepEqual(mpd.commands, []);
});

test('stored Favorites writer rejects ACKs, distinguishes a missing playlist, and refuses false readback success', async () => {
  const missing = writer({ query: async () => 'ACK [50@0] {Favorites} No such playlist\n', state: [], commands: [] });
  await assert.rejects(missing.set('safe.flac', true), { code: 'FAVORITES_PLAYLIST_MISSING' });

  let reads = 0;
  const ack = writer({ query: async (command) => {
    if (command.startsWith('listplaylistinfo ')) return 'OK\n';
    return 'ACK [4@0] {Favorites} permission denied\n';
  } });
  await assert.rejects(ack.set('safe.flac', true), { code: 'FAVORITES_PLAYLIST_UNAVAILABLE' });

  const mismatch = writer({ query: async (command) => {
    if (command.startsWith('listplaylistinfo ')) return `${reads++ ? '' : ''}OK\n`;
    if (command.startsWith('playlistadd ')) return 'OK\n';
    throw new Error('unexpected');
  } });
  await assert.rejects(mismatch.set('safe.flac', true), { code: 'FAVORITES_READBACK_MISMATCH' });
});

test('the actual shared handler resolves its target once, forwards no transport details, and returns verified writer state', async () => {
  const mpd = fakeMpd();
  const client = writer(mpd);
  let currentCalls = 0;
  const handler = createFavoriteHandler({
    fetchCurrentSong: async () => ({ file: (++currentCalls === 1) ? 'one.flac' : 'wrong.flac' }),
    isStreamPath: () => false,
    isAirplayFile: () => false,
    writer: client,
  });
  const first = response();
  await handler({ body: { favorite: true } }, first);
  assert.deepEqual(first.body, { ok: true, file: 'one.flac', isFavorite: true });
  assert.equal(currentCalls, 1);

  const failure = createFavoriteHandler({
    fetchCurrentSong: async () => ({ file: 'unsafe.flac' }), isStreamPath: () => false, isAirplayFile: () => false,
    writer: { set: async () => { throw new Error('mpd://secret-host protocol failure'); } },
  });
  const failed = response();
  await failure({ body: { favorite: true } }, failed);
  assert.equal(failed.statusCode, 500);
  assert.deepEqual(failed.body, { ok: false, error: 'favorite update failed' });
});
