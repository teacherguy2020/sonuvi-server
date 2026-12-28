import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script = readFileSync(process.env.PLAYER_SCRIPT || new URL('../scripts/index-ui.js', import.meta.url), 'utf8');
function section(start, end) {
  const first = script.indexOf(start);
  const last = script.indexOf(end, first);
  assert.ok(first >= 0 && last > first);
  return script.slice(first, last);
}

// Exercise the served player's polling decision and artwork selection in one persistent display.
function display() {
  const state = vm.createContext({
    URL, API_BASE: 'http://display.test', ENABLE_BACKGROUND_ART: true, IS_PUBLIC: false,
    currentTrackKey: '', currentAlexaMode: false, isAirplay: false, isStream: false, isRadio: false,
    currentIsPodcast: false, justResumedFromPause: false, lastAlbumContinuityKey: '',
    lastAlbumArtKey: '', lastAlbumArtUrl: '', fgLoadingKey: '', paintedMacAlbum: '', artEl: null,
    isYouTubeStreamMode: () => false, paints: [],
  });
  vm.runInContext(section('function observedDisplaySource', 'function syncDisplayReadOnly'), state);
  vm.runInContext(section('function normalizeArtKey', 'function normalizeDashSpacing'), state);
  const run = new vm.Script(`{
    function updateUI(data) {
      ${section('  const alt     = String(data.altArtUrl', '  setAlbumArtAppleLink((isRadio')}
      if (effectiveArtKey !== lastAlbumArtKey) paints.push([effectiveArtKey, effectiveFgUrl, effectiveBgArtUrl]);
      paintedMacAlbum = effectiveArtKey ? macAlbum : '';
      lastAlbumArtKey = effectiveArtKey;
      lastAlbumArtUrl = effectiveFgUrl;
      lastAlbumContinuityKey = continuityKey;
    }
    ${section("      let baseKey = '';", '      /* =========================')}
    ${section('        if (currentAlexaMode) {\n          currentTrackKey = baseKey;', '        if (ENABLE_NEXT_UP')}
  }`);
  return {
    poll(title, album, art, mac = true) {
      state.data = { title, album, artist: 'Artist', isMacMusic: mac, displayArtUrl: art };
      run.runInContext(state);
    },
    paints: state.paints,
    key: state.normalizeArtKey,
  };
}

const cover = digit => '/art/current.jpg?macMusic=' + digit.repeat(64);
test('successive M1 albums repaint foreground and background without reloading', () => {
  const d = display();
  d.poll('First', 'Album A', cover('a'));
  d.poll('Second', 'Album B', cover('b'));
  assert.equal(d.paints.length, 2);
  assert.ok(d.paints[1].every(value => value.includes('b'.repeat(64))));
});
test('M1 holds a painted cover within the album and accepts late art for the next album', () => {
  const d = display();
  d.poll('First', 'Album A', cover('a'));
  d.poll('Second', 'Album A', cover('a'));
  d.poll('Second', 'Album A', cover('b'));
  d.poll('Second', 'Album A', cover('b') + '&t=123#fragment');
  assert.deepEqual(d.paints.map(p => p[0]), [cover('a')]);
  d.poll('Third', 'Album B', '');
  d.poll('Third', 'Album B', cover('c'));
  assert.equal(d.paints.at(-1)[0], cover('c'));
});
test('other player artwork retires Qobuz identity and retains generic, MacMusic, and radio continuity rules', () => {
  const d = display();
  assert.doesNotMatch(script, /qobuz/i);
  assert.equal(d.key('/art/current.jpg?t=123'), '/art/current.jpg');
  assert.equal(d.key('/art/current.jpg?macMusic=invalid'), '/art/current.jpg');
  assert.equal(d.key(cover('a') + '&t=123#fragment'), cover('a'));
  assert.equal(d.key('/art/radio-logo.jpg?file=station'), '/art/radio-logo.jpg?file=station');
  d.poll('First', 'Album A', '/first.jpg', false);
  d.poll('Second', 'Album A', '/second.jpg', false);
  assert.deepEqual(d.paints.map(p => p[0]), ['/first.jpg']);
});
