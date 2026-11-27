import fs from 'node:fs';
import { createHash } from 'node:crypto';

const freshForMs = 8000;
const snapshotLimit = 600 * 1024;
const label = value => typeof value === 'string' ? value.trim().slice(0, 256) : '';
const seconds = value => Number.isFinite(value) && value >= 0 ? value : null;

// The operator relay writes this fixed private file over authenticated SSH.
// It attests both Music's state and Cavalli ALSA ownership.
export function createMacMusicNowPlaying(file, { now = Date.now } = {}) {
  let previousMtime = null;
  let cached = null;
  return () => {
    try {
      const stat = fs.lstatSync(file);
      const age = now() - stat.mtimeMs;
      if (!stat.isFile() || stat.size > snapshotLimit || age < 0 || age > freshForMs) return null;
      if (stat.mtimeMs === previousMtime) return cached;
      previousMtime = stat.mtimeMs;
      cached = null;
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (value.version !== 1 || value.ownsCavalli !== true || value.outputSampleRateHz !== 192000 ||
          value.outputFormat !== 'S32_LE' || value.channels !== 2) return null;

      const state = label(value.state);
      const title = label(value.title);
      const id = label(value.persistentId);
      if (!['play', 'pause'].includes(state) || !title || !/^[a-f0-9]{16}$/i.test(id)) return null;
      const artist = label(value.artist);
      const album = label(value.album);
      const trackIdentity = createHash('sha256').update('mac-music:').update(id).digest('hex');
      let cover = null;
      if (typeof value.coverBase64 === 'string' && /^[a-zA-Z0-9+/]+={0,2}$/.test(value.coverBase64)) {
        const candidate = Buffer.from(value.coverBase64, 'base64');
        if (candidate.length >= 4 && candidate[0] === 255 && candidate[1] === 216 &&
            candidate.at(-2) === 255 && candidate.at(-1) === 217) cover = candidate;
      }
      const coverId = cover ? createHash('sha256').update(cover).digest('hex') : '';
      const artwork = cover ? `/art/current.jpg?macMusic=${coverId}` : '';
      cached = {
        cover, coverId,
        payload: {
          source: 'mac-music', isMacMusic: true, transport: 'audiolaz-link',
          state, isPlaying: state === 'play', title, artist, album, trackIdentity,
          displayMode: 'track', displayTitle: title, displayArtist: artist,
          displayLine3: album, displayConfidence: 'track',
          displayArtUrl: artwork, albumArtUrl: artwork,
          elapsedSec: seconds(value.elapsedSec), durationSec: seconds(value.durationSec),
          isAirplay: false, isQobuz: false, isUpnp: false, isStream: false, isRadio: false,
          sourceFormat: '', outputFormat: 'S32_LE', outputSampleRateHz: 192000,
          outputChannels: 2, outputDevice: 'Cavalli USB DAC',
          ratingDisabled: true, controls: { allowed: [] },
        },
      };
      return cached;
    } catch {
      cached = null;
      previousMtime = null;
      return null;
    }
  };
}

export function requestedMacMusicCover(query) {
  const value = label(query?.macMusic);
  if (/^[a-f0-9]{64}$/.test(value)) return value;
  const ref = label(query?.v);
  return /^(?:https?:\/\/[^/]+)?\/art\/current\.jpg\?macMusic=([a-f0-9]{64})$/.exec(ref)?.[1] || '';
}
