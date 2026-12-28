import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMobileCatalog, publicMobileTrack, publicMobileAlbum } from '../src/lib/mobile-track-identity.mjs';
test('catalog years survive track and album projection without changing identity', () => {
 const tracks = [{file:'Artist/Album/01.flac',title:'Song',artist:'Artist',album:'Album',date:'2001-02-03'}];
 const catalog = buildMobileCatalog({tracks}, {trackIdSecret:'test-secret'});
 assert.equal(publicMobileTrack(catalog.tracks[0]).year, '2001-02-03');
 assert.equal(publicMobileAlbum(catalog.albums[0], catalog).year, '2001-02-03');
 const without = buildMobileCatalog({tracks:tracks.map(({date,...track}) => track)}, {trackIdSecret:'test-secret'});
 assert.equal(catalog.tracks[0].id, without.tracks[0].id);
 assert.equal(catalog.albums[0].id, without.albums[0].id);
 assert.equal(publicMobileAlbum(without.albums[0], without).year, null);
});

import {createBrowseIndexAdapter} from '../src/lib/browse-index.mjs';
test('MPD browse ingestion requests date and carries it through native album and queue tracks', async () => {
 const adapter=createBrowseIndexAdapter({statePaths:{browseIndexPath:'/tmp/year-test-unused.json'}, capabilities:{rehearsal:false}, readMpdRaw:async()=>'', runExecFile:async(bin,args)=>{
  if(args.includes('stats'))return {stdout:''};
  assert.ok(args[args.indexOf('-f')+1].includes('%date%'));
  return {stdout:'Artist/Album/01.flac\tArtist\tArtist\tAlbum\tSong\t1\tJazz\t3:00\t\t\t\t2001-02-03'};
 }});
 const index=await adapter.buildBrowseIndex('fixture');
 assert.equal(index.tracks[0].year,'2001-02-03');
 const catalog=buildMobileCatalog(index,{trackIdSecret:'fixture'});
 assert.equal(publicMobileAlbum(catalog.albums[0],catalog).year,'2001-02-03');
});

test('MPD disc numbers keep multi-disc albums in disc order without changing track IDs', async () => {
  const rows = [
    ['03.flac', 'Disc 2 Track 1', '1', '2/2'],
    ['02.flac', 'Disc 1 Track 2', '2', '1/2'],
    ['01.flac', 'Disc 1 Track 1', '1', '1/2'],
  ];
  const adapter = createBrowseIndexAdapter({
    statePaths: { browseIndexPath: '/tmp/disc-test-unused.json' },
    capabilities: { rehearsal: false },
    readMpdRaw: async () => '',
    runExecFile: async (_bin, args) => {
      if (args.includes('stats')) return { stdout: '' };
      assert.ok(args[args.indexOf('-f') + 1].includes('%disc%'));
      return { stdout: rows.map(([file, title, track, disc]) =>
        [`Artist/Album/${file}`, 'Artist', 'Artist', 'Album', title, track, 'Classical', '3:00', '', '', '', '1992', disc].join('\t')).join('\n') };
    },
  });
  const index = await adapter.buildBrowseIndex('fixture');
  const catalog = buildMobileCatalog(index, { trackIdSecret: 'disc-fixture' });
  assert.deepEqual(catalog.albums[0].trackIds.map(id => catalog.byTrackId.get(id).title),
    ['Disc 1 Track 1', 'Disc 1 Track 2', 'Disc 2 Track 1']);
  const secondDisc = catalog.tracks.find(track => track.title === 'Disc 2 Track 1');
  assert.equal(publicMobileTrack(secondDisc).discNumber, 2);
  const legacy = buildMobileCatalog({ tracks: index.tracks.map(({ discNumber, ...track }) => track) },
    { trackIdSecret: 'disc-fixture' });
  assert.ok(legacy.byTrackId.has(secondDisc.id));
});
