import net from 'node:net';

import {
  buildSoapEnvelope,
  parseDidlLite,
  parseSoapResponse,
  requestTextBounded,
} from './upnp-control-point.mjs';

const SERVICE_TYPES = Object.freeze({
  playlist: 'urn:av-openhome-org:service:Playlist:1',
  transport: 'urn:av-openhome-org:service:Transport:1',
  time: 'urn:av-openhome-org:service:Time:1',
});
const MAX_METADATA_CHARS = 96;
const SAMPLE_TTL_MS = 1500;
const REQUEST_TIMEOUT_MS = 1200;
const MAX_SOAP_BYTES = 256 * 1024;

function cleanText(value, max = MAX_METADATA_CHARS) {
  return Array.from(String(value ?? '').replace(/[\x00-\x1f]/g, ' ').trim()).slice(0, max).join('');
}

function privateAddress(address) {
  const raw = String(address || '').trim().replace(/^\[|\]$/g, '');
  if (!net.isIP(raw)) return false;
  if (net.isIPv4(raw)) {
    const [a, b] = raw.split('.').map(Number);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  const normalized = raw.toLowerCase();
  return normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:');
}

/** An opt-in endpoint must be a literal LAN address; names avoid DNS rebinding ambiguity. */
export function configuredOpenHomeEndpoint(raw) {
  const value = String(raw || '').trim();
  if (!value || value.length > 2048) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash || !privateAddress(url.hostname)) return null;
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/`;
  return url;
}

function serviceUrl(endpoint, service) {
  return new URL(`openhome.org-${service[0].toUpperCase()}${service.slice(1)}-1/control`, endpoint).toString();
}

function parseIds(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 8192) return [];
  if (/^\d+(?:[\s,]+\d+)*$/.test(raw)) return raw.split(/[\s,]+/).map(Number).filter(Number.isSafeInteger).slice(0, 500);
  // OpenHome's IdArray is normally a base64 array of UInt32LE values.
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return [];
  const bytes = Buffer.from(raw, 'base64');
  if (!bytes.length || bytes.length > 4096 || bytes.length % 4) return [];
  const ids = [];
  for (let offset = 0; offset < bytes.length && ids.length < 500; offset += 4) ids.push(bytes.readUInt32LE(offset));
  return ids;
}

function number(value) {
  const parsed = Number(String(value ?? '').trim());
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 7 * 24 * 60 * 60 ? parsed : 0;
}

function state(value) {
  const normalized = String(value || '').trim().toUpperCase();
  if (normalized === 'PLAYING') return 'play';
  if (normalized === 'PAUSED' || normalized === 'PAUSED_PLAYBACK') return 'pause';
  if (normalized === 'STOPPED') return 'stop';
  return '';
}

export function openHomeDisplayPayload({ id, ids, transportState, time, current, next, observedAt = Date.now() } = {}) {
  const playbackState = state(transportState);
  if (!playbackState || !Number.isSafeInteger(id)) return null;
  const currentItem = current && typeof current === 'object' ? current : {};
  const nextItem = next && typeof next === 'object' ? next : {};
  const active = playbackState === 'play' || playbackState === 'pause';
  // A playing renderer without authoritative current metadata is not displayed
  // as a current item; torn/empty reads fall back to the local display source.
  if (active && !cleanText(currentItem.title)) return null;
  return {
    source: 'openhome-observer',
    displayProvider: 'openhome',
    displayReadOnly: true,
    suppressArt: true,
    state: playbackState,
    status: playbackState,
    title: cleanText(currentItem.title),
    artist: cleanText(currentItem.artist || currentItem.creator),
    album: cleanText(currentItem.album),
    file: `openhome:${id}`,
    isStream: true,
    isUpnp: true,
    streamKind: 'upnp',
    elapsed: number(time),
    duration: number(currentItem.durationSeconds),
    currentId: id,
    queueIds: Array.isArray(ids) ? ids.slice(0, 500) : [],
    nextTitle: cleanText(nextItem.title),
    nextArtist: cleanText(nextItem.artist || nextItem.creator),
    nextAlbum: cleanText(nextItem.album),
    observedAt,
  };
}

export class OpenHomeDisplayObserver {
  constructor({ endpoint = process.env.SONUVI_OPENHOME_DISPLAY_ENDPOINT, fetchImpl = globalThis.fetch, now = () => Date.now(), timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
    this.endpoint = configuredOpenHomeEndpoint(endpoint);
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.timeoutMs = Math.max(250, Math.min(3000, Number(timeoutMs) || REQUEST_TIMEOUT_MS));
    this.cached = null;
    this.inflight = null;
  }

  enabled() { return Boolean(this.endpoint); }

  async soap(service, action, args = {}) {
    const body = buildSoapEnvelope(SERVICE_TYPES[service], action, args);
    const response = await requestTextBounded(serviceUrl(this.endpoint, service), {
      fetchImpl: this.fetchImpl,
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${SERVICE_TYPES[service]}#${action}"` },
      body,
      timeoutMs: this.timeoutMs,
      maxBytes: MAX_SOAP_BYTES,
    });
    return parseSoapResponse(response, action);
  }

  async read() {
    if (!this.endpoint) return null;
    const [idReply, idsReply, transportReply, timeReply] = await Promise.all([
      this.soap('playlist', 'Id'),
      this.soap('playlist', 'IdArray'),
      this.soap('transport', 'TransportState'),
      this.soap('time', 'Time'),
    ]);
    const rawId = String(idReply.Id || '').trim();
    if (!/^\d+$/.test(rawId)) return null;
    const id = Number(rawId);
    const ids = parseIds(idsReply.IdArray);
    const index = ids.indexOf(id);
    if (!Number.isSafeInteger(id) || id <= 0 || index < 0) return null;
    const nextId = ids[index + 1];
    const [currentReply, nextReply, confirmation] = await Promise.all([
      this.soap('playlist', 'Read', { Id: id }).catch(() => null),
      Number.isSafeInteger(nextId) ? this.soap('playlist', 'Read', { Id: nextId }).catch(() => null) : Promise.resolve(null),
      this.soap('playlist', 'Id'),
    ]);
    // A changed current ID means these separately-read SOAP values are torn.
    if (Number(confirmation.Id) !== id) return null;
    const playbackState = state(transportReply.State);
    if (!playbackState) return null;
    let current = null;
    try {
      current = currentReply ? (parseDidlLite(String(currentReply.Metadata || '')).find((item) => item.kind === 'item') || null) : null;
    } catch {
      // A stopped renderer may legitimately clear its Playlist metadata. A
      // playing/paused renderer with malformed metadata is not displayable.
      if (playbackState !== 'stop') return null;
    }
    let next = null;
    try { next = nextReply ? (parseDidlLite(String(nextReply.Metadata || '')).find((item) => item.kind === 'item') || null) : null; } catch {}
    return openHomeDisplayPayload({ id, ids, transportState: transportReply.State, time: timeReply.Seconds, current, next, observedAt: this.now() });
  }

  async sample() {
    if (!this.enabled()) return null;
    const now = this.now();
    if (this.cached && now - this.cached.observedAt < SAMPLE_TTL_MS) return this.cached;
    if (!this.inflight) this.inflight = this.read().then((sample) => {
      this.cached = sample;
      return sample;
    }).catch(() => null).finally(() => { this.inflight = null; });
    return this.inflight;
  }
}

function localIsCurrent(payload) {
  return Boolean(payload && typeof payload === 'object' && payload._stale !== true);
}

/**
 * Shared display-only projection. Existing local playback wins unless the
 * administrator explicitly opts into the configured OpenHome observer.
 */
export function createDisplayPlaybackObserver({ readLocal, openHome = new OpenHomeDisplayObserver(), preferOpenHome = process.env.SONUVI_OPENHOME_DISPLAY_PREFER === 'external' } = {}) {
  if (typeof readLocal !== 'function') throw new Error('A local display reader is required');
  let cached = null;
  let inflight = null;
  async function read() {
    const localPromise = Promise.resolve().then(readLocal).catch(() => null);
    const externalPromise = openHome.sample();
    const [local, external] = await Promise.all([localPromise, externalPromise]);
    if (preferOpenHome && external) return external;
    if (localIsCurrent(local)) return { ...local, displayProvider: 'local', displayReadOnly: false };
    if (external) return external;
    return { state: 'stop', status: 'stop', title: '', artist: '', album: '', source: 'display-fallback', displayProvider: 'fallback', displayReadOnly: true, suppressArt: true };
  }
  return {
    async sample() {
      if (cached && Date.now() - cached.at < SAMPLE_TTL_MS) return cached.value;
      if (!inflight) inflight = read().then((value) => {
        cached = { at: Date.now(), value };
        return value;
      }).finally(() => { inflight = null; });
      return inflight;
    },
    enabled: () => openHome.enabled(),
  };
}
