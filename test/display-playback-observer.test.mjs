import assert from 'node:assert/strict';
import test from 'node:test';

import {
  OpenHomeDisplayObserver,
  configuredOpenHomeEndpoint,
  createDisplayPlaybackObserver,
} from '../src/lib/display-playback-observer.mjs';

const DESCRIPTION_URL = 'http://192.168.1.50:58050/dev/renderer/description.xml';
const didl = ({ title, artist, album, duration }) => `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="fixture"><dc:title>${title}</dc:title><upnp:artist>${artist}</upnp:artist><upnp:album>${album}</upnp:album><res${duration ? ` duration="${duration}"` : ''}>http://192.168.1.50/audio</res></item></DIDL-Lite>`;
const soap = (action, fields) => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="urn:fixture">${Object.entries(fields).map(([key, value]) => `<${key}><![CDATA[${value}]]></${key}>`).join('')}</u:${action}Response></s:Body></s:Envelope>`;
const response = (body, status = 200) => {
  const bytes = Buffer.from(body);
  return { ok: status >= 200 && status < 300, status, headers: { get: () => String(bytes.length) }, arrayBuffer: async () => bytes };
};
const description = ({ foreign = false } = {}) => `<root><URLBase>http://${foreign ? '192.168.1.99:58050' : '192.168.1.50:58050'}/</URLBase><device><UDN>uuid:fixture</UDN><serviceList>
  <service><serviceType>urn:av-openhome-org:service:Playlist:1</serviceType><controlURL>/dev/renderer/svc/av-openhome-org/Playlist/action</controlURL></service>
  <service><serviceType>urn:av-openhome-org:service:Transport:1</serviceType><controlURL>/dev/renderer/svc/av-openhome-org/Transport/action</controlURL></service>
  <service><serviceType>urn:av-openhome-org:service:Time:1</serviceType><controlURL>/dev/renderer/svc/av-openhome-org/Time/action</controlURL></service>
</serviceList></device></root>`;
const idArray = (ids = [7, 9]) => Buffer.concat(ids.map((id) => { const value = Buffer.alloc(4); value.writeUInt32BE(id); return value; })).toString('base64');

function fixtureFetch({ tornValue = false, tornToken = false, tornTransport = false, foreign = false, timeDuration = '388', didlDuration } = {}) {
  const calls = [];
  let idReads = 0;
  let arrayReads = 0;
  let transportReads = 0;
  const fetchImpl = async (url, options = {}) => {
    const action = String(options.headers?.SOAPAction || '').match(/#([^"']+)/)?.[1];
    calls.push({ url: String(url), method: options.method, action, body: options.body });
    if (!action) return response(description({ foreign }));
    if (action === 'Id') return response(soap('Id', { Value: ++idReads === 2 && tornValue ? '8' : '7' }));
    if (action === 'IdArray') return response(soap('IdArray', { Token: ++arrayReads === 2 && tornToken ? 'next-token' : 'queue-token', Array: idArray() }));
    if (action === 'TransportState') return response(soap('TransportState', { State: ++transportReads === 2 && tornTransport ? 'Stopped' : 'Playing' }));
    if (action === 'Time') return response(soap('Time', { TrackCount: '0', Duration: timeDuration, Seconds: '169' }));
    if (action === 'Read') {
      const id = String(options.body).match(/<Id>(\d+)<\/Id>/)?.[1];
      return response(soap('Read', { Uri: `http://192.168.1.50/audio/${id}`, Metadata: didl(id === '7'
        ? { title: 'Current', artist: 'Artist', album: 'Album', duration: didlDuration }
        : { title: 'Next', artist: 'Other', album: 'Later', duration: didlDuration }) }));
    }
    throw new Error(`unexpected action ${action}`);
  };
  return { fetchImpl, calls };
}

test('OpenHome display observer accepts only an explicit private HTTP description URL', () => {
  assert.equal(configuredOpenHomeEndpoint(''), null);
  assert.equal(configuredOpenHomeEndpoint('https://192.168.1.5/description.xml'), null);
  assert.equal(configuredOpenHomeEndpoint('http://localhost:8080/description.xml'), null);
  assert.equal(configuredOpenHomeEndpoint('http://example.com/description.xml'), null);
  assert.equal(configuredOpenHomeEndpoint('http://user:pass@192.168.1.5/description.xml'), null);
  assert.equal(configuredOpenHomeEndpoint('http://192.168.1.5:8080/dev/description.xml').toString(), 'http://192.168.1.5:8080/dev/description.xml');
});

test('observer reads Denon OpenHome wire fields, network-order IdArray, and Time duration', async () => {
  const fixture = fixtureFetch();
  const observer = new OpenHomeDisplayObserver({ endpoint: DESCRIPTION_URL, fetchImpl: fixture.fetchImpl, now: () => 1000 });
  const [one, two] = await Promise.all([observer.sample(), observer.sample()]);
  assert.equal(one, two, 'concurrent displays share the single in-flight sample');
  assert.deepEqual({ state: one.state, title: one.title, artist: one.artist, album: one.album, nextTitle: one.nextTitle, elapsed: one.elapsed, duration: one.duration, queueIds: one.queueIds }, {
    state: 'play', title: 'Current', artist: 'Artist', album: 'Album', nextTitle: 'Next', elapsed: 169, duration: 388, queueIds: [7, 9],
  });
  assert.equal(one.displayReadOnly, true);
  assert.equal(one.suppressArt, true, 'remote artwork is never proxied by this observer');
  assert.equal(fixture.calls.filter((call) => call.method === 'GET').length, 1, 'description is fetched once and bounded');
  const controls = fixture.calls.filter((call) => call.method === 'POST').map((call) => call.url);
  assert.ok(controls.every((url) => url.startsWith('http://192.168.1.50:58050/dev/renderer/svc/av-openhome-org/')));
  assert.ok(controls.some((url) => url.endsWith('/Playlist/action')));
  assert.ok(controls.some((url) => url.endsWith('/Transport/action')));
  assert.ok(controls.some((url) => url.endsWith('/Time/action')));
  assert.ok(fixture.calls.every((call) => call.method === 'GET' || call.method === 'POST'));
  assert.deepEqual(fixture.calls.filter((call) => call.method === 'POST').map((call) => call.action).sort(), ['Id', 'Id', 'IdArray', 'IdArray', 'Read', 'Read', 'Time', 'TransportState', 'TransportState'].sort());
});

test('observer rejects changed Value, queue token, transport state, or foreign advertised controls', async () => {
  for (const options of [{ tornValue: true }, { tornToken: true }, { tornTransport: true }, { foreign: true }]) {
    const fixture = fixtureFetch(options);
    const observer = new OpenHomeDisplayObserver({ endpoint: DESCRIPTION_URL, fetchImpl: fixture.fetchImpl });
    assert.equal(await observer.sample(), null, JSON.stringify(options));
  }
});

test('observer falls back to DIDL duration when Time.Duration is invalid', async () => {
  const fixture = fixtureFetch({ timeDuration: 'not-a-duration', didlDuration: '00:03:20' });
  const observer = new OpenHomeDisplayObserver({ endpoint: DESCRIPTION_URL, fetchImpl: fixture.fetchImpl });
  assert.equal((await observer.sample()).duration, 200);
});

test('selection switches to the sole playing renderer and never lets stopped external hide local playback', async () => {
  const activeExternal = { async sample() { return { source: 'openhome-observer', title: 'Remote', state: 'play', displayReadOnly: true, displayProvider: 'openhome' }; }, enabled() { return true; } };
  const stoppedExternal = { async sample() { return { source: 'openhome-observer', title: '', state: 'stop', displayReadOnly: true, displayProvider: 'openhome' }; }, enabled() { return true; } };
  const localPlaying = { source: 'mpd', title: 'Local', state: 'play' };
  const localPaused = { source: 'mpd', title: 'Local pause', state: 'pause' };
  assert.equal((await createDisplayPlaybackObserver({ readLocal: async () => localPaused, openHome: activeExternal }).sample()).title, 'Remote');
  assert.equal((await createDisplayPlaybackObserver({ readLocal: async () => localPlaying, openHome: stoppedExternal, preferOpenHome: true }).sample()).title, 'Local');
  assert.equal((await createDisplayPlaybackObserver({ readLocal: async () => localPlaying, openHome: activeExternal, preferOpenHome: false }).sample()).title, 'Local');
  assert.equal((await createDisplayPlaybackObserver({ readLocal: async () => localPlaying, openHome: activeExternal, preferOpenHome: true }).sample()).title, 'Remote');
  assert.equal((await createDisplayPlaybackObserver({ readLocal: async () => ({ _stale: true }), openHome: activeExternal }).sample()).title, 'Remote');
});

test('observed cover is limited to the local Sonuvi DLNA artwork route', async () => {
  const {openHomeDisplayPayload, readOpenHomeCover} = await import('../src/lib/display-playback-observer.mjs');
  const origin = 'http://10.0.0.4:3102';
  const good = origin + '/dlna/artwork/track%3AZmlsZQ';
  const payload = (artworkUrl, transportState = 'Playing') => openHomeDisplayPayload({
    id: 7, ids: [7], transportState, current: {title:'Current', artworkUrl}, localArtworkOrigin: origin,
  });
  const current = payload(good);
  assert.match(current.displayArtUrl, /^\/display\/openhome-cover\.jpg\?v=[a-f0-9]{64}$/);
  assert.equal(current.suppressArt, false);
  assert.ok(!JSON.stringify(current).includes(origin));
  const cover = await readOpenHomeCover(current, async (url, opts) => {
    assert.equal(url, good);
    assert.equal(opts.redirect, 'error');
    return new Response('cover fixture', {headers:{'content-type':'image/jpeg'}});
  });
  assert.equal(String(cover.body), 'cover fixture');
  for (const raw of [good+'?x=1',good+'#x',good.replace('/artwork/','/media/'),
    good.replace('10.0.0.4','10.0.0.5'),good.replace('://','://user@'),good.replace('http:','https:')]) {
    const invalid = payload(raw);
    assert.equal(invalid.suppressArt, true);
    assert.equal(invalid.displayArtUrl, undefined);
    assert.equal(await readOpenHomeCover(invalid, () => assert.fail('Unexpected request')), null);
  }
  assert.equal(payload(good, 'Stopped').suppressArt, true);
});
