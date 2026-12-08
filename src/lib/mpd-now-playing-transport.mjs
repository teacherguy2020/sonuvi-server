const IDLE_STATES = new Set(['stop', 'stopped', 'idle']);
const PAUSED_STATES = new Set(['pause', 'paused']);

export function normalizedMpdTransportState(status = {}) {
  const state = String(status?.state || '').trim().toLowerCase();
  if (IDLE_STATES.has(state)) return state === 'stopped' ? 'stop' : state;
  if (PAUSED_STATES.has(state)) return 'pause';
  if (state === 'play' || state === 'playing') return 'play';
  return '';
}

export function isMpdMetadataPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const source = String(payload?.source || '').trim();
  return !source || source === 'mpd';
}

function freshTransportPayload(payload, state) {
  const { _stale, _staleAgeMs, _staleReason, _staleError, ...fresh } = payload;
  return { ...fresh, state };
}

export function neutralMpdIdlePayload({ state = 'stop', status = {} } = {}) {
  const playlistlength = Number(status?.playlistlength);
  const queueTotal = Number.isFinite(playlistlength) && playlistlength > 0 ? playlistlength : 0;
  return {
    artist: '', title: '', album: '', file: '', playbackUrl: '',
    songpos: '', songid: '', queueTrack: 0, queueTotal,
    queueLabel: '', albumArtUrl: '', aplArtUrl: '', altArtUrl: '',
    stationLogoUrl: '', stationName: '', radioStationName: '',
    displayMode: 'idle', displayArtist: '', displayTitle: '', displayLine3: '',
    displayStationName: '', displayArtUrl: '', displayConfidence: 'idle',
    state, elapsed: 0, duration: 0, percent: 0,
    isStream: false, isAirplay: false, isYoutube: false, isPodcast: false, isUpnp: false,
    isFavorite: false, rating: 0, ratingDisabled: true, ratingFile: '',
    aboutStatus: 'not-requested',
  };
}

// MPD deliberately returns a valid but empty `currentsong` after a natural
// completion or stop. That is metadata absence, not a transport outage.
export function resolveMpdMetadataAbsence({ status, cachedPayload } = {}) {
  const state = normalizedMpdTransportState(status);
  if (!state) return { kind: 'unavailable' };
  if (IDLE_STATES.has(state)) {
    return { kind: 'idle', payload: neutralMpdIdlePayload({ state, status }) };
  }
  if (state === 'pause') {
    if (isMpdMetadataPayload(cachedPayload)) {
      return {
        kind: 'paused-cache',
        payload: freshTransportPayload(cachedPayload, 'pause'),
      };
    }
    return { kind: 'paused-empty', payload: neutralMpdIdlePayload({ state: 'pause', status }) };
  }
  if (state === 'play' && isMpdMetadataPayload(cachedPayload)) {
    return { kind: 'playing-cache', payload: freshTransportPayload(cachedPayload, 'play') };
  }
  return { kind: 'metadata-missing' };
}
