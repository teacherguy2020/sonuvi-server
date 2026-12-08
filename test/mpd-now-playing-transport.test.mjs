import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isMpdMetadataPayload,
  neutralMpdIdlePayload,
  resolveMpdMetadataAbsence,
} from '../src/lib/mpd-now-playing-transport.mjs';

const cachedPlay = {
  state: 'play', artist: 'Last Artist', title: 'Last Track', file: 'Music/last.flac',
  albumArtUrl: '/art/last.jpg', displayArtUrl: '/art/last.jpg', _stale: true, _staleAgeMs: 86400001,
};

test('natural completion with a valid empty MPD currentsong clears a cached playing track, including a remaining queue', () => {
  const result = resolveMpdMetadataAbsence({
    status: { state: 'stop', song: '-1', playlistlength: '17' }, cachedPayload: cachedPlay,
  });
  assert.equal(result.kind, 'idle');
  assert.deepEqual(result.payload, neutralMpdIdlePayload({ state: 'stop', status: { playlistlength: '17' } }));
  assert.equal(result.payload.queueTotal, 17);
  assert.equal(result.payload.artist, '');
  assert.equal(result.payload.isAirplay, false);
  assert.equal(result.payload.isUpnp, false);
  assert.equal('_stale' in result.payload, false);
});

test('manual stop and a cold empty queue both return neutral transport-authoritative idle payloads', () => {
  for (const [state, status] of [
    ['stop', { state: 'stop', playlistlength: '4' }],
    ['idle', { state: 'idle', playlistlength: '0' }],
  ]) {
    const result = resolveMpdMetadataAbsence({ status });
    assert.equal(result.kind, 'idle');
    assert.equal(result.payload.state, state);
    assert.equal(result.payload.queueTotal, Number(status.playlistlength));
    assert.equal(result.payload.file, '');
    assert.equal(result.payload.displayMode, 'idle');
  }
});

test('a fresh pause updates cached MPD artwork without retaining cached play or stale flags', () => {
  const result = resolveMpdMetadataAbsence({ status: { state: 'pause' }, cachedPayload: cachedPlay });
  assert.equal(result.kind, 'paused-cache');
  assert.equal(result.payload.state, 'pause');
  assert.equal(result.payload.albumArtUrl, '/art/last.jpg');
  assert.equal('_stale' in result.payload, false);
});

test('cold pause is neutral, while a resume with no metadata can retain only a fresh MPD cache', () => {
  const paused = resolveMpdMetadataAbsence({ status: { state: 'pause', playlistlength: '0' } });
  assert.equal(paused.kind, 'paused-empty');
  assert.equal(paused.payload.state, 'pause');
  assert.equal(paused.payload.file, '');

  const resumed = resolveMpdMetadataAbsence({ status: { state: 'play' }, cachedPayload: cachedPlay });
  assert.equal(resumed.kind, 'playing-cache');
  assert.equal(resumed.payload.state, 'play');
  assert.equal('_stale' in resumed.payload, false);
});

test('invalid status and non-MPD cached owners remain unavailable rather than inventing a stop', () => {
  assert.equal(resolveMpdMetadataAbsence({ status: { state: '' }, cachedPayload: cachedPlay }).kind, 'unavailable');
  assert.equal(resolveMpdMetadataAbsence({ status: { state: 'play' }, cachedPayload: { source: 'upnp-sonuvi', state: 'play' } }).kind, 'metadata-missing');
  assert.equal(isMpdMetadataPayload({ source: 'qobuz-connect' }), false);
  assert.equal(isMpdMetadataPayload({}), true);
});
