import test from 'node:test';
import assert from 'node:assert/strict';
import { browseAlbumId, buildMobileCatalog, publicMobileAlbum } from '../src/lib/mobile-track-identity.mjs';
import { buildMobileHomeRows } from '../src/lib/mobile-home-rows.mjs';

function catalog(tracks) {
  return buildMobileCatalog({ tracks }, { trackIdSecret: 'album-membership-fixture' });
}

function track(folder, number, title, tags = {}) {
  return {
    file: `Music/${folder}/${number}.flac`, track: String(number), title,
    album: 'Album', albumArtist: 'Artist', artist: 'Artist', ...tags,
  };
}

test('one untagged track joins the same-folder release without changing any track IDs', () => {
  const untagged = track('Album', 1, 'First', { year: '1994' });
  const release = { mbAlbumId: 'release-a', year: '1995' };
  const second = track('Album', 2, 'Second', release);
  const third = track('Album', 3, 'Third', release);
  const expectedTrackIds = [untagged, second, third].map(row => catalog([row]).tracks[0].id);
  const previousAlbumId = catalog([untagged]).albums[0].id;
  const releaseId = catalog([second, third]).albums[0].id;
  const result = catalog([untagged, second, third]);

  assert.equal(result.counts.albums, 1);
  assert.deepEqual(result.albums[0].trackIds, expectedTrackIds);
  assert.equal(result.byAlbumId.get(previousAlbumId).id, releaseId);
  assert.equal(result.byFile.get(untagged.file).albumId, releaseId);
  assert.equal(publicMobileAlbum(result.albums[0], result).year, '1995');
});

test('a conflicting release or duplicate track position does not absorb an untagged track', () => {
  const first = track('Album', 1, 'First', { mbAlbumId: 'release-a' });
  const second = track('Album', 2, 'Second', { mbAlbumId: 'release-b' });
  const third = track('Album', 3, 'Third');
  assert.equal(catalog([first, second, third]).counts.albums, 3);
  assert.equal(catalog([first, { ...second, mbAlbumId: 'release-a' }, { ...third, track: '2/3' }]).counts.albums, 2);
});

test('collection copies remain addressable while album browse shows the full album', () => {
  const first = track('Album', 1, 'First', { mbAlbumId: 'release-a' });
  const second = track('Album', 2, 'I Keep Forgettin\' (Every Time You’re Near)', { mbAlbumId: 'release-a' });
  const third = track('Album', 3, 'Third', { mbAlbumId: 'release-a' });
  const copied = track('YachtRock/Album', 2, 'I Keep Forgettin (Every Time You\'re Near)');
  const previous = catalog([copied]);
  const result = catalog([first, second, third, copied]);

  assert.equal(result.counts.tracks, 4);
  assert.equal(result.counts.albums, 1);
  assert.equal(result.albums[0].trackCount, 3);
  assert.equal(result.byFile.get(copied.file).id, previous.tracks[0].id);
  assert.equal(result.byAlbumId.get(previous.albums[0].id).trackCount, 1);
  assert.deepEqual(result.artists[0].albumIds, [result.albums[0].id]);
  assert.equal(browseAlbumId(result, result.byFile.get(copied.file).albumId), result.albums[0].id);

  const { rows } = buildMobileHomeRows({
    catalog: result,
    sourcePayloads: new Map([['albums', { ok: true, payload: { items: [copied, first] } }]]),
  });
  const recent = rows.find(row => row.id === 'albums');
  assert.deepEqual(recent.items.map(item => item.albumItem.id), [result.albums[0].id]);
});

test('separate full editions and collection tracks with different titles or release IDs stay visible', () => {
  const songs = [
    track('Album', 1, 'First', { mbAlbumId: 'release-a' }),
    track('Album', 2, 'Second', { mbAlbumId: 'release-a' }),
    track('Album', 3, 'Third', { mbAlbumId: 'release-a' }),
  ];
  assert.equal(catalog([...songs, ...songs.map(row => ({
    ...row, file: row.file.replace('/Album/', '/Collection/Album/'),
  }))]).counts.albums, 2);
  assert.equal(catalog([...songs, track('Collection/Album', 2, 'Different')]).counts.albums, 2);
  assert.equal(catalog([...songs, track('Collection/Album', 2, 'Second', { mbAlbumId: 'release-b' })]).counts.albums, 2);
});
