import net from 'node:net';
import { createHash } from 'node:crypto';

import {
  buildSoapEnvelope,
  parseDeviceDescription,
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
const OPENHOME_HANDOFF_GRACE_MS = 10_000;
const REQUEST_TIMEOUT_MS = 1200;
const MAX_SOAP_BYTES = 256 * 1024;
const MAX_DESCRIPTION_BYTES = 256 * 1024;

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

/** An opt-in endpoint is a literal private-LAN HTTP device-description URL. */
export function configuredOpenHomeEndpoint(raw) {
  const value = String(raw || '').trim();
  if (!value || value.length > 2048) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash || !privateAddress(url.hostname) || url.port === '0') return null;
  return url;
}

export const OPENHOME_ART_ROUTE = '/display/openhome-cover.jpg';
const artSource = Symbol('OpenHome local cover');

function localCover(raw, origin) {
  if (!origin || typeof raw !== 'string' || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (url.origin !== origin || url.username || url.password || url.search || url.hash ||
        !/^\/dlna\/artwork\/track(?:%3a|:)[A-Za-z0-9_-]+$/i.test(url.pathname)) return null;
    return url;
  } catch { return null; }
}

export async function readOpenHomeCover(data, fetchImpl = fetch) {
  const url = data?.[artSource];
  if (!url || data.displayProvider !== 'openhome' || data.suppressArt) return null;
  const response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(2200) });
  const contentType = response.headers.get('content-type');
  if (!response.ok || !response.body || !['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    await response.body?.cancel();
    return null;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 5_000_000) return null;
    chunks.push(chunk);
  }
  return size ? { body: Buffer.concat(chunks), contentType } : null;
}

function parseIds(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 8192) return [];
  if (/^\d+(?:[\s,]+\d+)*$/.test(raw)) return raw.split(/[\s,]+/).map(Number).filter(Number.isSafeInteger).slice(0, 500);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return [];
  const bytes = Buffer.from(raw, 'base64');
  if (!bytes.length || bytes.length > 4096 || bytes.length % 4) return [];
  const ids = [];
  // OpenHome Playlist:1 IdArray is an array of UInt32 in network byte order.
  for (let offset = 0; offset < bytes.length && ids.length < 500; offset += 4) ids.push(bytes.readUInt32BE(offset));
  return ids;
}

function queueSnapshot(reply = {}) {
  const token = cleanText(reply.Token, 128);
  return { token, ids: parseIds(reply.Array ?? reply.IdArray) };
}

function validNumber(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 7 * 24 * 60 * 60 ? parsed : null;
}

function number(value) {
  return validNumber(value) ?? 0;
}

function playlistId(reply = {}) {
  // OpenHome Playlist.Id names its UInt32 output Value. Keep Id for older
  // renderers that used the non-standard field name.
  const raw = String(reply.Value ?? reply.Id ?? '').trim();
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function state(value) {
  const normalized = String(value || '').trim().toUpperCase();
  if (normalized === 'PLAYING' || normalized === 'PLAY') return 'play';
  if (normalized === 'PAUSED' || normalized === 'PAUSED_PLAYBACK' || normalized === 'PAUSE') return 'pause';
  if (normalized === 'STOPPED' || normalized === 'STOP') return 'stop';
  return '';
}

function safeControlUrl(raw, endpoint) {
  try {
    const url = new URL(String(raw || ''));
    if (url.protocol !== 'http:' || url.username || url.password || url.origin !== endpoint.origin) return null;
    return url;
  } catch { return null; }
}

function selectOpenHomeServices(description, endpoint) {
  for (const device of description?.devices || []) {
    const selected = {};
    for (const [name, serviceType] of Object.entries(SERVICE_TYPES)) {
      const service = (device.services || []).find((candidate) => candidate?.serviceType === serviceType);
      const controlUrl = safeControlUrl(service?.controlUrl, endpoint);
      if (!controlUrl) break;
      selected[name] = { serviceType, controlUrl };
    }
    if (Object.keys(selected).length === Object.keys(SERVICE_TYPES).length) return selected;
  }
  return null;
}

export function openHomeDisplayPayload({ id, ids, transportState, time, current, next, localArtworkOrigin, observedAt = Date.now() } = {}) {
  const playbackState = state(transportState);
  if (!playbackState || !Number.isSafeInteger(id)) return null;
  const currentItem = current && typeof current === 'object' ? current : {};
  const nextItem = next && typeof next === 'object' ? next : {};
  const active = playbackState === 'play' || playbackState === 'pause';
  // A playing renderer without authoritative current metadata is not displayed
  // as a current item; the shared display selector handles gaps between samples.
  if (active && !cleanText(currentItem.title)) return null;
  const timeValues = time && typeof time === 'object' ? time : { Seconds: time };
  const duration = validNumber(timeValues.Duration) ?? validNumber(currentItem.durationSeconds) ?? 0;
  const cover = active ? localCover(currentItem.artworkUrl, localArtworkOrigin) : null;
  return {
    source: 'openhome-observer', displayProvider: 'openhome', displayReadOnly: true, suppressArt: !cover,
    ...(cover ? {
      [artSource]: cover.href,
      displayArtUrl: OPENHOME_ART_ROUTE + '?v=' + createHash('sha256').update(cover.href).digest('hex'),
    } : {}),
    state: playbackState, status: playbackState, title: cleanText(currentItem.title),
    artist: cleanText(currentItem.artist || currentItem.creator), album: cleanText(currentItem.album),
    file: `openhome:${id}`, isStream: true, isUpnp: true, streamKind: 'upnp',
    elapsed: number(timeValues.Seconds), duration, currentId: id,
    queueIds: Array.isArray(ids) ? ids.slice(0, 500) : [],
    nextTitle: cleanText(nextItem.title), nextArtist: cleanText(nextItem.artist || nextItem.creator),
    nextAlbum: cleanText(nextItem.album), observedAt,
  };
}

export class OpenHomeDisplayObserver {
  constructor({ endpoint = process.env.SONUVI_OPENHOME_DISPLAY_ENDPOINT, fetchImpl = globalThis.fetch, now = () => Date.now(), timeoutMs = REQUEST_TIMEOUT_MS, localArtworkOrigin } = {}) {
    this.endpoint = configuredOpenHomeEndpoint(endpoint);
    this.fetchImpl = fetchImpl;
    this.localArtworkOrigin = localArtworkOrigin;
    this.now = now;
    this.timeoutMs = Math.max(250, Math.min(3000, Number(timeoutMs) || REQUEST_TIMEOUT_MS));
    this.cached = null;
    this.inflight = null;
    this.services = null;
    this.servicesInflight = null;
  }

  enabled() { return Boolean(this.endpoint); }

  async validatePinnedUrl(raw) {
    const url = new URL(String(raw || ''));
    if (!this.endpoint || url.protocol !== 'http:' || url.username || url.password || url.origin !== this.endpoint.origin) {
      throw new Error('OpenHome URL is outside the pinned renderer origin');
    }
    return url;
  }

  async resolveServices() {
    if (this.services) return this.services;
    if (!this.servicesInflight) this.servicesInflight = (async () => {
      const xml = await requestTextBounded(this.endpoint.toString(), {
        fetchImpl: this.fetchImpl, validateUrl: (url) => this.validatePinnedUrl(url), method: 'GET',
        timeoutMs: this.timeoutMs, maxBytes: MAX_DESCRIPTION_BYTES,
      });
      const services = selectOpenHomeServices(parseDeviceDescription(xml, { location: this.endpoint.toString() }), this.endpoint);
      if (!services) throw new Error('Pinned renderer does not expose required OpenHome services');
      this.services = services;
      return services;
    })().finally(() => { this.servicesInflight = null; });
    return this.servicesInflight;
  }

  async soap(service, action, args = {}) {
    const services = await this.resolveServices();
    const selected = services?.[service];
    if (!selected) throw new Error('OpenHome service is unavailable');
    const body = buildSoapEnvelope(selected.serviceType, action, args);
    const response = await requestTextBounded(selected.controlUrl.toString(), {
      fetchImpl: this.fetchImpl, validateUrl: (url) => this.validatePinnedUrl(url), method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${selected.serviceType}#${action}"` },
      body, timeoutMs: this.timeoutMs, maxBytes: MAX_SOAP_BYTES,
    });
    return parseSoapResponse(response, action);
  }

  async read() {
    if (!this.endpoint) return null;
    const [idReply, idsReply, transportReply, timeReply] = await Promise.all([
      this.soap('playlist', 'Id'), this.soap('playlist', 'IdArray'),
      this.soap('transport', 'TransportState'), this.soap('time', 'Time'),
    ]);
    const id = playlistId(idReply);
    const queue = queueSnapshot(idsReply);
    const index = queue.ids.indexOf(id);
    if (id === null || index < 0 || !queue.token) return null;
    const transportState = state(transportReply.State);
    if (!transportState) return null;
    const nextId = queue.ids[index + 1];
    const [currentReply, nextReply, idConfirmation, queueConfirmation, transportConfirmation] = await Promise.all([
      this.soap('playlist', 'Read', { Id: id }).catch(() => null),
      Number.isSafeInteger(nextId) ? this.soap('playlist', 'Read', { Id: nextId }).catch(() => null) : Promise.resolve(null),
      this.soap('playlist', 'Id'), this.soap('playlist', 'IdArray'), this.soap('transport', 'TransportState'),
    ]);
    const confirmedQueue = queueSnapshot(queueConfirmation);
    // These services are individually read. Do not project a mixed track, transport,
    // or queue snapshot when any of their consistency tokens changed mid-read.
    if (playlistId(idConfirmation) !== id || confirmedQueue.token !== queue.token || state(transportConfirmation.State) !== transportState) return null;
    let current = null;
    try { current = currentReply ? (parseDidlLite(String(currentReply.Metadata || '')).find((item) => item.kind === 'item') || null) : null; } catch {
      if (transportState !== 'stop') return null;
    }
    let next = null;
    try { next = nextReply ? (parseDidlLite(String(nextReply.Metadata || '')).find((item) => item.kind === 'item') || null) : null; } catch {}
    return openHomeDisplayPayload({ id, ids: queue.ids, transportState, time: timeReply, current, next, localArtworkOrigin: this.localArtworkOrigin, observedAt: this.now() });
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

function localIsCurrent(payload) { return Boolean(payload && typeof payload === 'object' && payload._stale !== true); }
function playing(payload) { return String(payload?.state || payload?.status || '').toLowerCase() === 'play'; }
function localProjection(payload) { return { ...payload, displayProvider: 'local', displayReadOnly: false }; }

/** Shared display-only projection; neither source can mutate playback. */
export function createDisplayPlaybackObserver({
  readLocal,
  readAppleTv = () => null,
  openHome = new OpenHomeDisplayObserver(),
  preferOpenHome = process.env.SONUVI_OPENHOME_DISPLAY_PREFER === 'external',
  now = () => performance.now(),
} = {}) {
  if (typeof readLocal !== 'function') throw new Error('A local display reader is required');
  let cached = null;
  let inflight = null;
  let lastOpenHome = null;
  async function read() {
    const [local, external] = await Promise.all([Promise.resolve().then(readLocal).catch(() => null), openHome.sample()]);
    const localCurrent = localIsCurrent(local);
    const localPlaying = localCurrent && playing(local);
    const externalPlaying = playing(external);
    const at = now();
    // Actual playback wins. Preference only breaks a tie between playing sources.
    if (externalPlaying && (!localPlaying || preferOpenHome)) {
      lastOpenHome = { value: external, until: at + OPENHOME_HANDOFF_GRACE_MS };
      return { value: external, until: at + SAMPLE_TTL_MS };
    }
    // OpenHome can briefly report Stopped, Buffering or an incomplete sample
    // between tracks. Keep the whole last frame (including its scoped cover)
    // instead of showing an unrelated paused moOde queue. A confirmed pause or
    // actual local playback ends the hold; missing samples never extend it.
    if (!localPlaying && external?.state !== 'pause' && lastOpenHome && at < lastOpenHome.until) {
      return { value: lastOpenHome.value, until: Math.min(at + SAMPLE_TTL_MS, lastOpenHome.until) };
    }
    lastOpenHome = null;
    const value = localCurrent ? localProjection(local) : external || {
      state: 'stop', status: 'stop', title: '', artist: '', album: '', source: 'display-fallback', displayProvider: 'fallback', displayReadOnly: true, suppressArt: true,
    };
    return { value, until: at + SAMPLE_TTL_MS };
  }
  return {
    async sample() {
      // Recheck the TV on every read: a new publish, pause, expiry or pairing
      // revocation must not be masked by the local/Denon poll cache.
      const tv = readAppleTv();
      if (playing(tv)) return tv;
      if (cached && now() < cached.until) return cached.value;
      if (!inflight) inflight = read().then((result) => {
        cached = result;
        return result.value;
      }).finally(() => { inflight = null; });
      const value = await inflight;
      const latestTv = readAppleTv();
      return playing(latestTv) ? latestTv : value;
    },
    enabled: () => openHome.enabled(),
  };
}
