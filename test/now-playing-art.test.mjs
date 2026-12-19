import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = process.env.SONUVI_URL_TEST_SOURCE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const helper = fs.readFileSync(path.join(root, 'scripts/now-playing-art.js'), 'utf8');
const station = 'https://knkx-live-a.edge.audiocdn.com/6285_256k';

function art(href = 'https://moode.brianwis.com/index.html') {
  const context = { window: {}, location: new URL(href), URL, console };
  vm.runInNewContext(helper, context, { filename: 'scripts/now-playing-art.js' });
  return context.window.NPArt;
}

function logoUrl(base, file = station) {
  return `${base}/art/radio-logo.jpg?file=${encodeURIComponent(file)}&v=20260924-radio-art2`;
}

const malformedNoArt = {
  streamKind: 'radio', displayMode: 'radio', file: station,
  artist: 'Jesse Davis', title: 'Brother Roj', radioLookupReason: 'no-art', radioItunesUrl: '',
  displayArtUrl: 'https://https://moode.brianwis.com/art/radio-logo.jpg?file=bad',
  albumArtUrl: 'https://https://moode.brianwis.com/art/radio-logo.jpg?file=bad',
  altArtUrl: 'https://https://moode.brianwis.com/art/radio-logo.jpg?file=bad',
  stationLogoUrl: 'https://https://moode.brianwis.com/art/radio-logo.jpg?file=bad',
};

test('radio no-art ignores malformed presentation URLs and uses the file-aware station logo for foreground and blur', () => {
  const np = art();
  const logo = logoUrl('https://moode.brianwis.com');
  assert.equal(np.source(malformedNoArt), logo);
  assert.equal(np.foreground(malformedNoArt), logo);
  assert.equal(np.background(malformedNoArt), `https://moode.brianwis.com/art/current_bg_640_blur.jpg?v=${encodeURIComponent(logo)}`);
});

test('radio no-art handles missing fields, preserves stream file cache identity, and honors explicit API bases', () => {
  const np = art('http://display.test:8101/index.html');
  const first = { streamKind: 'radio', displayMode: 'radio', file: station, radioLookupReason: 'no-art' };
  const second = { ...first, file: 'https://example.test/other-stream' };
  const explicit = 'https://api.display.test';
  assert.equal(np.foreground(first, { base: explicit }), logoUrl(explicit, first.file));
  assert.equal(np.foreground(second, { base: explicit }), logoUrl(explicit, second.file));
  assert.notEqual(np.foreground(first, { base: explicit }), np.foreground(second, { base: explicit }));
});

test('radio no-art prefers the canonical file-aware logo over a valid station field', () => {
  const np = art();
  const data = { isRadio: true, file: station, radioLookupReason: 'no-art', stationLogoUrl: 'https://cdn.example.test/jazz24.jpg' };
  assert.equal(np.source(data), logoUrl('https://moode.brianwis.com'));
  assert.equal(np.foreground(data), logoUrl('https://moode.brianwis.com'));
});

test('radio no-art uses a valid legacy station-logo field when no stream file is available', () => {
  const np = art();
  const legacy = { isRadio: true, radioLookupReason: 'no-art', stationLogoUrl: '/art/stations/jazz24.jpg' };
  assert.equal(np.source(legacy), 'https://moode.brianwis.com/art/stations/jazz24.jpg');
  assert.equal(np.foreground(legacy), 'https://moode.brianwis.com/art/stations/jazz24.jpg');
  assert.equal(np.background(legacy), 'https://moode.brianwis.com/art/current_bg_640_blur.jpg?v=https%3A%2F%2Fmoode.brianwis.com%2Fart%2Fstations%2Fjazz24.jpg');
});

test('a verified radio match retains Apple song art and its Apple action URL', () => {
  const np = art();
  const image = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/cover.jpg/640x640bb.jpg';
  const apple = 'https://music.apple.com/us/album/next-time/123';
  const matched = {
    streamKind: 'radio', displayMode: 'radio', file: station, radioLookupReason: 'ok:bestMatch',
    displayArtUrl: image, albumArtUrl: image, stationLogoUrl: 'https://https://moode.brianwis.com/bad',
    radioItunesUrl: apple,
  };
  assert.equal(np.source(matched), image);
  assert.equal(np.foreground(matched), `https://moode.brianwis.com/art/current.jpg?v=${encodeURIComponent(image)}`);
  assert.equal(np.appleMusicUrl(matched), apple);
});

test('match -> no-art -> match changes source without leaving a stale song-art selection', () => {
  const np = art();
  const image = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/cover.jpg/640x640bb.jpg';
  const matched = { streamKind: 'radio', file: station, radioLookupReason: 'ok:bestMatch', displayArtUrl: image };
  const unmatched = { ...malformedNoArt };
  assert.equal(np.foreground(matched), `https://moode.brianwis.com/art/current.jpg?v=${encodeURIComponent(image)}`);
  assert.equal(np.foreground(unmatched), logoUrl('https://moode.brianwis.com'));
  assert.equal(np.foreground(matched), `https://moode.brianwis.com/art/current.jpg?v=${encodeURIComponent(image)}`);
});

test('non-radio artwork behavior remains unchanged, including an upstream malformed URL', () => {
  const np = art();
  const value = 'https://https://upstream.example.test/cover.jpg';
  const local = { streamKind: 'local', displayArtUrl: value };
  assert.equal(np.source(local), value);
  assert.equal(np.foreground(local), `https://moode.brianwis.com/art/current.jpg?v=${encodeURIComponent(value)}`);
});
