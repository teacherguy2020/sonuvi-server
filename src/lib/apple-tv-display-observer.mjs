import { randomBytes } from 'node:crypto';
import { readBearerToken, verifyMobileToken } from './mobile-auth.mjs';

export const APPLE_TV_DISPLAY_PATH = '/v1/mobile/display/apple-tv';
export const APPLE_TV_ART_ROUTE = '/display/apple-tv-cover.jpg';
const ART_CAPABILITY = 'catalog-id-v1';
const CATALOG_ID = /^trk_[A-Za-z0-9_-]{32}$/;
const FRESH_MS = 12_000;
const DEVICE_ID = /^[A-Za-z0-9._:-]{1,160}$/;
const ITEM_ID = /^[A-Za-z0-9._:-]{1,160}$/;
const TEXT_FIELDS = ['title', 'artist', 'album', 'nextTitle', 'nextArtist'];
const PLAY_FIELDS = new Set(['state', 'itemId', 'elapsed', 'duration', ...TEXT_FIELDS]);
const clean = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();

function decode(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  if (['pause', 'stop'].includes(body.state)) return Object.keys(body).length === 1 ? { state: body.state } : null;
  if (body.state !== 'play' || Object.keys(body).some(key => !PLAY_FIELDS.has(key)) ||
      typeof body.itemId !== 'string' || !ITEM_ID.test(body.itemId)) return null;
  const data = { itemId: body.itemId };
  for (const key of TEXT_FIELDS) {
    const value = body[key];
    if (value !== undefined && (typeof value !== 'string' || value.length > 192)) return null;
    data[key] = clean(value);
  }
  if (!data.title) return null;
  for (const key of ['elapsed', 'duration']) {
    const value = body[key] ?? 0;
    if (!Number.isFinite(value) || value < 0 || value > 604800) return null;
    data[key] = value;
  }
  if (data.duration) data.elapsed = Math.min(data.elapsed, data.duration);
  return {
    source: 'apple-tv-observer', displayProvider: 'apple-tv', displayReadOnly: true,
    state: 'play', status: 'play', isStream: true, streamKind: 'apple-tv',
    suppressArt: true, file: 'apple-tv:' + data.itemId, title: data.title,
    artist: data.artist, album: data.album, elapsed: data.elapsed, duration: data.duration,
    nextTitle: data.nextTitle, nextArtist: data.nextArtist,
  };
}

// A single explicitly enrolled publisher, no network fetches, no persistence,
// and nothing passed to transport, listening history, or scrobbling.
export function createAppleTvDisplayObserver({
  deviceId = process.env.SONUVI_APPLE_TV_DISPLAY_DEVICE_ID,
  sessionRegistry, resolveCover, now = () => performance.now(),
} = {}) {
  const enabled = Boolean(sessionRegistry && typeof deviceId === 'string' && DEVICE_ID.test(deviceId));
  let last = null;
  const sample = () => {
    if (!last) return null;
    if (now() >= last.until || !sessionRegistry.accepts(last.claims)) {
      last = null;
      return null;
    }
    return last.data;
  };
  // One outstanding lookup, even if a track changes mid-read. The lease and
  // per-item version are checked again after I/O before serving any bytes.
  let pending = null;
  return {
    enabled: () => enabled,
    artworkEnabled: () => typeof resolveCover === 'function',
    authorized: (claims) => Boolean(enabled && claims?.sid && claims.deviceId === deviceId),
    accept(claims, body, header) {
      const data = decode(body);
      if (!data) return false;
      if (data.state !== 'play') {
        last = null;
        return true;
      }
      const id = typeof resolveCover === 'function' && typeof header === 'string' && CATALOG_ID.test(header) ? header : null;
      let artwork = null;
      if (id) {
        artwork = sample() && last.claims.sid === claims.sid && last.data.file === data.file && last.artwork?.id === id
          ? last.artwork
          : { id, url: APPLE_TV_ART_ROUTE + '?v=' + randomBytes(32).toString('hex'), cover: null, retryAfter: 0 };
        data.displayArtUrl = artwork.url;
        data.suppressArt = false;
      }
      last = { claims, data, artwork, until: now() + FRESH_MS };
      return true;
    },
    sample,
    async readCover(data) {
      if (!data?.displayArtUrl || !sample() || last.artwork?.url !== data.displayArtUrl) return null;
      const artwork = last.artwork;
      if (artwork.cover || now() < artwork.retryAfter) return artwork.cover;
      if (!pending) {
        const task = Promise.resolve().then(() => resolveCover(artwork.id)).then(cover => {
          if (cover?.contentType === 'image/jpeg' && Buffer.isBuffer(cover.body) &&
              cover.body.length > 0 && cover.body.length <= 5_000_000) artwork.cover = cover;
        }).catch(() => {}).finally(() => {
          artwork.retryAfter = now() + 5000;
          pending = null;
        });
        pending = { artwork, task };
      }
      if (pending.artwork !== artwork) return null;
      await pending.task;
      return sample() && last.artwork === artwork ? artwork.cover : null;
    },
  };
}

export function registerAppleTvDisplayPublisher(app, { observer, enabled, secret, sessionRegistry }) {
  app.post(APPLE_TV_DISPLAY_PATH, (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!enabled || !observer.enabled()) return res.status(404).end();
    const claims = verifyMobileToken(readBearerToken(req), { secret, scope: 'mobile-api', sessionRegistry });
    if (!claims) return res.status(401).end();
    if (!observer.authorized(claims)) return res.status(403).end();
    if (Object.keys(req.query).length || !observer.accept(claims, req.body, req.get('Sonuvi-Display-Catalog-Id'))) return res.status(400).end();
    if (observer.artworkEnabled()) res.set('Sonuvi-Display-Artwork', ART_CAPABILITY);
    return res.status(204).end();
  });
}
