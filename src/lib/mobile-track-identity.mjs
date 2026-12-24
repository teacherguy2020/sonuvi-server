import path from 'node:path';
import { isMusicLibraryTrack } from './music-library-counts.mjs';
import { createMobileTrackId } from './mobile-auth.mjs';
import { audioQualitySummaryForTracks, sourceAudioFromQuality } from './browse-index-quality.mjs';

function norm(value) {
  return String(value || '').trim().toLocaleLowerCase();
}

function clean(value) {
  return String(value || '').trim();
}

function parseTrackNumber(value) {
  const match = String(value || '').match(/^\s*(\d+)/);
  return match ? Number(match[1]) : 0;
}

function extension(file) {
  return path.extname(String(file || '')).replace(/^\./, '').toLowerCase();
}

function isRemoteOrPseudoFile(file) {
  const value = clean(file).toLowerCase();
  return !value
    || /^https?:\/\//.test(value)
    || /^rtmp:|^rtsp:|^mms:|^spotify:|^airplay:|^upnp:/.test(value);
}

function safeQualityReason(value) {
  const reason = clean(value);
  return new Set([
    'not-yet-analyzed', 'source-revision-changed', 'source-unavailable',
    'probe-failed', 'unrecognized-audio',
  ]).has(reason) ? reason : null;
}

function publicAudioQuality(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const positive = (item) => Number.isInteger(Number(item)) && Number(item) > 0 ? Number(item) : null;
  const finite = (item) => Number.isFinite(Number(item)) && Number(item) >= 0 ? Number(item) : null;
  const revision = value.sourceRevision && typeof value.sourceRevision === 'object' && !Array.isArray(value.sourceRevision)
    ? {
      sizeBytes: positive(value.sourceRevision.sizeBytes),
      modifiedMs: finite(value.sourceRevision.modifiedMs),
      mpdLastModified: clean(value.sourceRevision.mpdLastModified) || null,
      probeVersion: positive(value.sourceRevision.probeVersion),
    }
    : null;
  return {
    status: clean(value.status) || 'pending',
    verificationStatus: clean(value.verificationStatus) || clean(value.status) || 'pending',
    reason: safeQualityReason(value.reason),
    provenance: clean(value.provenance) || 'library-maintenance',
    badgeEligibility: ['hi-res', 'lossless'].includes(clean(value.badgeEligibility)) ? clean(value.badgeEligibility) : 'none',
    codec: clean(value.codec) || null,
    codecKind: ['lossless', 'lossy', 'unknown'].includes(clean(value.codecKind)) ? clean(value.codecKind) : 'unknown',
    container: clean(value.container) || null,
    bitDepth: positive(value.bitDepth),
    bitDepthStatus: clean(value.bitDepthStatus) || null,
    sampleRateHz: positive(value.sampleRateHz),
    channels: positive(value.channels),
    encodedBitrateBps: positive(value.encodedBitrateBps),
    encodedBitrateStatus: clean(value.encodedBitrateStatus) || null,
    encodedBitrateProvenance: clean(value.encodedBitrateProvenance) || null,
    ...(clean(value.verifiedAt) ? { verifiedAt: clean(value.verifiedAt) } : {}),
    ...(clean(value.retryAfter) ? { retryAfter: clean(value.retryAfter) } : {}),
    ...(revision ? { sourceRevision: revision } : {}),
  };
}

function publicAlbumAudioQuality(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const nonNegative = (item) => Number.isInteger(Number(item)) && Number(item) >= 0 ? Number(item) : 0;
  return {
    trackCount: nonNegative(value.trackCount),
    verifiedTrackCount: nonNegative(value.verifiedTrackCount),
    pendingTrackCount: nonNegative(value.pendingTrackCount),
    failedTrackCount: nonNegative(value.failedTrackCount),
    lossyTrackCount: nonNegative(value.lossyTrackCount),
    losslessTrackCount: nonNegative(value.losslessTrackCount),
    hiResTrackCount: nonNegative(value.hiResTrackCount),
    unknownTrackCount: nonNegative(value.unknownTrackCount),
    verificationStatus: clean(value.verificationStatus) || 'incomplete',
    badgeEligibility: ['hi-res', 'lossless'].includes(clean(value.badgeEligibility)) ? clean(value.badgeEligibility) : 'none',
  };
}

function albumIdentity(track) {
  const mbAlbumId = clean(track?.mbAlbumId);
  const file = clean(track?.file);
  const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : file;
  if (mbAlbumId) return `mbalbum:${mbAlbumId}|folder:${norm(folder)}`;

  // The parent folder remains server-side and differentiates duplicate
  // masterings/editions that share artist and album tags.
  return [
    'album',
    norm(track?.albumArtist || track?.artist),
    norm(track?.album),
    norm(folder),
  ].join('|');
}

function albumCredit(track) {
  return [norm(track?.albumArtist || track?.artist), norm(track?.album)];
}

function findUntaggedAlbumTracks(tracks) {
  const folders = new Map();
  for (const track of tracks) {
    const file = clean(track?.file);
    if (isRemoteOrPseudoFile(file) || !file.includes('/') || !isMusicLibraryTrack(track)) continue;
    const [artist, album] = albumCredit(track);
    if (!artist || !album) continue;
    const key = JSON.stringify([path.posix.dirname(file), artist, album]);
    if (!folders.has(key)) folders.set(key, []);
    folders.get(key).push(track);
  }

  const adopted = new Map();
  for (const tracksInFolder of folders.values()) {
    const tagged = tracksInFolder.filter(track => clean(track.mbAlbumId));
    if (tagged.length < 2 || tracksInFolder.length !== tagged.length + 1) continue;
    if (new Set(tagged.map(track => clean(track.mbAlbumId))).size !== 1) continue;
    const positions = tracksInFolder.map(track => parseTrackNumber(track.track));
    if (positions.includes(0) || new Set(positions).size !== positions.length) continue;
    const canonical = tagged.find(track => clean(track.year || track.date)) || tagged[0];
    adopted.set(tracksInFolder.find(track => !clean(track.mbAlbumId)), canonical);
  }
  return adopted;
}

function albumTrackPositions(album, tracksById) {
  const positions = new Map();
  for (const id of album.trackIds) {
    const track = tracksById.get(id);
    const title = norm(track?.title).replace(/[\p{P}\s]/gu, '');
    if (!track?.trackNumber || !title || positions.has(track.trackNumber)) return null;
    positions.set(track.trackNumber, title);
  }
  return positions;
}

function findCollectionAlbumCopies(albums, tracksById) {
  const byFolder = new Map();
  for (const album of albums) {
    if (!byFolder.has(album.folder)) byFolder.set(album.folder, []);
    byFolder.get(album.folder).push(album);
  }

  // A collection like Music/Collection/Album can contain a few tracks
  // also found in Music/Album. Keep the copies playable through their
  // track IDs while omitting that partial entry from album browse.
  const copies = new Map();
  for (const album of albums) {
    const parent = path.posix.dirname(album.folder);
    const sibling = path.posix.join(path.posix.dirname(parent), path.posix.basename(album.folder));
    if (sibling === album.folder) continue;
    const candidates = (byFolder.get(sibling) || []).filter(candidate =>
      candidate.trackCount >= 3 && candidate.trackCount > album.trackCount
      && norm(candidate.album) === norm(album.album) && norm(candidate.artist) === norm(album.artist)
      && (!album.releaseId || album.releaseId === candidate.releaseId));
    if (candidates.length !== 1) continue;
    const partial = albumTrackPositions(album, tracksById);
    const complete = albumTrackPositions(candidates[0], tracksById);
    if (!partial || !complete || Array.from(complete.keys()).some(position => position > complete.size)) continue;
    if (Array.from(partial).every(([position, title]) => complete.get(position) === title)) {
      copies.set(album.id, candidates[0].id);
    }
  }
  return copies;
}

function artistIdentity(track) {
  const mbArtistId = clean(track?.mbArtistId);
  if (mbArtistId) return `mbartist:${mbArtistId}`;
  return `artist:${norm(track?.albumArtist || track?.artist)}`;
}

function trackIdentity(track) {
  const mbTrackId = clean(track?.mbTrackId);
  if (mbTrackId) return `mbtrack:${mbTrackId}|album:${albumIdentity(track)}`;

  return [
    'track',
    clean(track?.file),
    norm(track?.artist),
    norm(track?.albumArtist),
    norm(track?.album),
    norm(track?.title),
    parseTrackNumber(track?.track),
  ].join('|');
}

function trackSort(a, b) {
  const album = `${norm(a?.albumArtist || a?.artist)}|${norm(a?.album)}`
    .localeCompare(`${norm(b?.albumArtist || b?.artist)}|${norm(b?.album)}`);
  if (album) return album;
  const disc = (a?.discNumber || 1) - (b?.discNumber || 1);
  if (disc) return disc;
  const trackNo = parseTrackNumber(a?.track) - parseTrackNumber(b?.track);
  if (trackNo) return trackNo;
  return norm(a?.title).localeCompare(norm(b?.title));
}

export function buildMobileCatalog(index, { trackIdSecret } = {}) {
  const secret = String(trackIdSecret || '');
  if (!secret) throw new Error('mobile track ID secret is not configured');

  const rows = Array.isArray(index?.tracks) ? index.tracks : [];
  const tracks = [];
  const musicTrackIDs = new Set();
  const byTrackId = new Map();
  const byFile = new Map();
  const albumsById = new Map();
  const artistsById = new Map();
  const albumAliases = new Map();
  const adopted = findUntaggedAlbumTracks(rows);

  for (const source of rows) {
    const file = clean(source?.file);
    if (isRemoteOrPseudoFile(file)) continue;

    const canonical = adopted.get(source);
    const albumSource = canonical || source;
    const trackId = createMobileTrackId({ secret, trackIdentity: trackIdentity(source) });
    const albumId = createMobileTrackId({ secret, trackIdentity: albumIdentity(albumSource) }).replace(/^trk_/, 'alb_');
    const artistId = createMobileTrackId({ secret, trackIdentity: artistIdentity(source) }).replace(/^trk_/, 'art_');
    const indexedSourceAudio = sourceAudioFromQuality(source?.audioQuality);
    const record = {
      id: trackId,
      albumId,
      artistId,
      title: clean(source?.title),
      artist: clean(source?.artist || source?.albumArtist),
      albumArtist: clean(source?.albumArtist || source?.artist),
      album: clean(source?.album),
      year: clean(source?.year || source?.date),
      trackNumber: parseTrackNumber(source?.track),
      discNumber: parseTrackNumber(source?.discNumber) || null,
      track: clean(source?.track),
      genre: clean(source?.genre),
      durationSec: Number(source?.durationSec || 0) || 0,
      ...(source?.audioQuality && typeof source.audioQuality === 'object'
        ? { audioQuality: source.audioQuality }
        : {}),
      ...(source?.sourceAudio && typeof source.sourceAudio === 'object'
        ? { sourceAudio: source.sourceAudio }
        : (indexedSourceAudio ? { sourceAudio: indexedSourceAudio } : {})),
      format: extension(file),
      musicBrainz: {
        trackId: clean(source?.mbTrackId),
        albumId: clean(source?.mbAlbumId),
        artistId: clean(source?.mbArtistId),
      },
      file,
      // Internal classification only; not added to the public track DTO.
      isMusic: isMusicLibraryTrack(source),
    };

    tracks.push(record);
    if (record.isMusic) musicTrackIDs.add(record.id);
    byTrackId.set(trackId, record);
    byFile.set(file, record);

    // Retain every playable identity, but never group episodes/videos as albums.
    if (!record.isMusic) continue;

    if (canonical) {
      const previousId = createMobileTrackId({ secret, trackIdentity: albumIdentity(source) }).replace(/^trk_/, 'alb_');
      albumAliases.set(previousId, albumId);
    }
    if (!albumsById.has(albumId)) {
      albumsById.set(albumId, {
        id: albumId,
        album: clean(albumSource.album),
        artist: clean(albumSource.albumArtist || albumSource.artist),
        artistId: canonical
          ? createMobileTrackId({ secret, trackIdentity: artistIdentity(albumSource) }).replace(/^trk_/, 'art_')
          : artistId,
        genre: clean(albumSource.genre),
        folder: path.posix.dirname(file),
        releaseId: clean(albumSource.mbAlbumId),
        durationSec: 0,
        trackIds: [],
      });
    }
    const album = albumsById.get(albumId);
    if (canonical) album.preferredYear = clean(canonical.year || canonical.date);
    album.durationSec += record.durationSec;
    album.trackIds.push(trackId);

    if (!artistsById.has(artistId)) {
      artistsById.set(artistId, {
        id: artistId,
        artist: record.albumArtist || record.artist,
        albumIds: new Set(),
        trackCount: 0,
      });
    }
    const artist = artistsById.get(artistId);
    artist.albumIds.add(albumId);
    artist.trackCount += 1;
  }

  tracks.sort(trackSort);

  const allAlbums = Array.from(albumsById.values())
    .map((album) => ({
      ...album,
      trackIds: album.trackIds.sort((a, b) => {
        const left = byTrackId.get(a);
        const right = byTrackId.get(b);
        return (left?.discNumber || 1) - (right?.discNumber || 1)
          || (left?.trackNumber || 0) - (right?.trackNumber || 0);
      }),
      trackCount: album.trackIds.length,
      audioQuality: audioQualitySummaryForTracks(album.trackIds.map((trackId) => byTrackId.get(trackId)).filter(Boolean)),
    }))
    .sort((a, b) => `${a.artist}|${a.album}`.localeCompare(`${b.artist}|${b.album}`));
  const collectionCopies = findCollectionAlbumCopies(allAlbums, byTrackId);
  const albums = allAlbums.filter(album => !collectionCopies.has(album.id));
  const byAlbumId = new Map(allAlbums.map(album => [album.id, album]));
  for (const [oldId, currentId] of albumAliases) {
    if (!byAlbumId.has(oldId)) byAlbumId.set(oldId, byAlbumId.get(currentId));
  }

  const artists = Array.from(artistsById.values())
    .map((artist) => ({ ...artist, albumIds: Array.from(artist.albumIds).filter(id => !collectionCopies.has(id)).sort() }))
    .sort((a, b) => norm(a.artist).localeCompare(norm(b.artist)));

  const musicTracks = tracks.filter(track => musicTrackIDs.has(track.id));
  return {
    builtAt: String(index?.builtAt || ''),
    counts: { tracks: musicTracks.length,
      albums: albums.length,
      artists: new Set(musicTracks.map(track => track.artistId)).size },
    tracks,
    albums,
    artists,
    byTrackId,
    byFile,
    byAlbumId,
    collectionAlbumCopies: collectionCopies,
    byArtistId: new Map(artists.map((artist) => [artist.id, artist])),
  };
}

export function browseAlbumId(catalog, albumId) {
  return catalog?.collectionAlbumCopies?.get(albumId) || albumId;
}

export function publicMobileTrack(record, { baseUrl = '' } = {}) {
  if (!record) return null;
  const root = String(baseUrl || '').replace(/\/+$/, '');
  return {
    id: record.id,
    title: record.title,
    artist: record.artist,
    albumArtist: record.albumArtist,
    album: record.album,
    year: record.year || null,
    albumId: record.albumId,
    artistId: record.artistId,
    trackNumber: record.trackNumber,
    ...(record.discNumber ? { discNumber: record.discNumber } : {}),
    genre: record.genre,
    durationSec: record.durationSec,
    ...(publicAudioQuality(record.audioQuality) ? { audioQuality: publicAudioQuality(record.audioQuality) } : {}),
    ...(record.sourceAudio ? { sourceAudio: record.sourceAudio } : {}),
    format: record.format,
    musicBrainz: record.musicBrainz,
    availability: { remote: true, local: false },
    artworkUrl: `${root}/v1/mobile/artwork/${encodeURIComponent(record.id)}`,
  };
}

export function publicMobileAlbum(album, catalog, { baseUrl = '' } = {}) {
  if (!album) return null;
  const firstTrack = catalog?.byTrackId?.get(album.trackIds?.[0]);
  return {
    id: album.id,
    album: album.album,
    year: album.preferredYear || album.trackIds?.map(id => catalog?.byTrackId?.get(id)?.year).find(Boolean) || null,
    artist: album.artist,
    artistId: album.artistId,
    genre: album.genre,
    durationSec: album.durationSec,
    trackCount: album.trackCount,
    ...(publicAlbumAudioQuality(album.audioQuality) ? { audioQuality: publicAlbumAudioQuality(album.audioQuality) } : {}),
    addedAt: Number.isFinite(Number(album.addedAt)) && Number(album.addedAt) > 0
      ? Number(album.addedAt)
      : null,
    artworkUrl: firstTrack
      ? `${String(baseUrl || '').replace(/\/+$/, '')}/v1/mobile/artwork/${encodeURIComponent(firstTrack.id)}`
      : '',
  };
}

export function publicMobileArtist(artist) {
  if (!artist) return null;
  return {
    id: artist.id,
    artist: artist.artist,
    albumCount: artist.albumIds?.length || 0,
    trackCount: artist.trackCount || 0,
  };
}

// Queue positions and MPD song IDs are mutable/server-side details. The
// native client gets an opaque handle for the current queue snapshot and
// sends that handle back for mutations; it never receives the MPD file path.
export function createMobileQueueItemId({ secret, file, songId, position } = {}) {
  const normalizedSongId = Number.isSafeInteger(Number(songId)) ? Number(songId) : 0;
  const normalizedPosition = Number.isSafeInteger(Number(position)) ? Number(position) : 0;
  const identity = `queue:${normalizedSongId}:${normalizedPosition}:${String(file || '')}`;
  return createMobileTrackId({ secret, trackIdentity: identity }).replace(/^trk_/, 'que_');
}
