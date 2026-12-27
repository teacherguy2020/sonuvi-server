import assert from 'node:assert/strict';
import test from 'node:test';

import {
  OpenHomeDisplayObserver,
  configuredOpenHomeEndpoint,
  createDisplayPlaybackObserver,
} from '../src/lib/display-playback-observer.mjs';

const didl = ({ title, artist, album, duration }) => `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="fixture"><dc:title>${title}</dc:title><upnp:artist>${artist}</upnp:artist><upnp:album>${album}</upnp:album><res duration="${duration}">http://192.168.1.50/audio</res></item></DIDL-Lite>`;
const soap = (action, fields) => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="urn:fixture">${Object.entries(fields).map(([key, value]) => `<${key}><![CDATA[${value}]]></${key}>`).join('')}</u:${action}Response></s:Body></s:Envelope>`;
const response = (body) => {
  const bytes = Buffer.from(body);
  return { ok: true, status: 200, headers: { get: () => String(bytes.length) }, arrayBuffer: async () => bytes };
};

function fixtureFetch({ torn = false } = {}) {
  const calls = [];
  let idReads = 0;
  const fetchImpl = async (url, options) => {
    const action = String(options.headers.SOAPAction).match(/#([^"']+)/)?.[1];
    calls.push({ url, method: options.method, action, body: options.body });
    if (action === 'Id') return response(soap('Id', { Id: ++idReads === 2 && torn ? '8' : '7' }));
    if (action === 'IdArray') return response(soap('IdArray', { IdArray: '7 9' }));
    if (action === 'TransportState') return response(soap('TransportState', { State: 'Playing' }));
    if (action === 'Time') return response(soap('Time', { Seconds: '41' }));
    if (action === 'Read') {
      const id = String(options.body).match(/<Id>(\d+)<\/Id>/)?.[1];
      return response(soap('Read', { Metadata: didl(id === '7'
        ? { title: 'Current', artist: 'Artist', album: 'Album', duration: '00:03:20' }
        : { title: 'Next', artist: 'Other', album: 'Later', duration: '00:04:00' }) }));
    }
    throw new Error(`unexpected action ${action}`);
  };
  return { fetchImpl, calls };
}

test('OpenHome display observer accepts only an explicit private HTTP endpoint', () => {
  assert.equal(configuredOpenHomeEndpoint(''), null);
  assert.equal(configuredOpenHomeEndpoint('https://192.168.1.5/'), null);
  assert.equal(configuredOpenHomeEndpoint('http://localhost:8080/'), null);
  assert.equal(configuredOpenHomeEndpoint('http://example.com/'), null);
  assert.equal(configuredOpenHomeEndpoint('http://user:pass@192.168.1.5/'), null);
  assert.equal(configuredOpenHomeEndpoint('http://192.168.1.5:8080/proxy').toString(), 'http://192.168.1.5:8080/proxy/');
});

test('OpenHome display observer makes bounded read-only SOAP queries and projects current and next', async () => {
  const fixture = fixtureFetch();
  const observer = new OpenHomeDisplayObserver({ endpoint: 'http://192.168.1.50:58050/', fetchImpl: fixture.fetchImpl, now: () => 1000 });
  const [one, two] = await Promise.all([observer.sample(), observer.sample()]);
  assert.equal(one, two, 'concurrent displays share the single in-flight sample');
  assert.deepEqual({ title: one.title, artist: one.artist, album: one.album, nextTitle: one.nextTitle, elapsed: one.elapsed, duration: one.duration }, {
    title: 'Current', artist: 'Artist', album: 'Album', nextTitle: 'Next', elapsed: 41, duration: 200,
  });
  assert.equal(one.displayReadOnly, true);
  assert.equal(one.suppressArt, true, 'remote artwork is never proxied by this observer');
  assert.ok(fixture.calls.every((call) => call.method === 'POST'));
  assert.deepEqual(fixture.calls.map((call) => call.action).sort(), ['Id', 'Id', 'IdArray', 'Read', 'Read', 'Time', 'TransportState'].sort());
  await observer.sample();
  assert.equal(fixture.calls.length, 7, 'fresh cached observation prevents polling per display request');
});

test('OpenHome torn snapshots and stale local state never become current display data', async () => {
  const tornFixture = fixtureFetch({ torn: true });
  const torn = new OpenHomeDisplayObserver({ endpoint: 'http://192.168.1.50/', fetchImpl: tornFixture.fetchImpl });
  assert.equal(await torn.sample(), null);

  const external = { async sample() { return { source: 'openhome-observer', title: 'Remote', state: 'play', displayReadOnly: true }; }, enabled() { return true; } };
  let reads = 0;
  const shared = createDisplayPlaybackObserver({ readLocal: async () => { reads += 1; return { _stale: true, title: 'Old local' }; }, openHome: external });
  const [first, second] = await Promise.all([shared.sample(), shared.sample()]);
  assert.equal(reads, 1);
  assert.equal(first.source, 'openhome-observer');
  assert.equal(second.source, 'openhome-observer');
});

test('local playback remains deterministic default unless external preference is explicitly selected', async () => {
  const external = { async sample() { return { source: 'openhome-observer', title: 'Remote', state: 'play', displayReadOnly: true }; }, enabled() { return true; } };
  const local = { source: 'mpd', title: 'Local', state: 'play' };
  const normal = createDisplayPlaybackObserver({ readLocal: async () => local, openHome: external, preferOpenHome: false });
  const preferred = createDisplayPlaybackObserver({ readLocal: async () => local, openHome: external, preferOpenHome: true });
  assert.equal((await normal.sample()).title, 'Local');
  assert.equal((await normal.sample()).displayReadOnly, false);
  assert.equal((await preferred.sample()).title, 'Remote');
});
