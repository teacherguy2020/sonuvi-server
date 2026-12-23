import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = process.env.SONUVI_URL_TEST_SOURCE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artHelper = fs.readFileSync(path.join(root, 'scripts', 'now-playing-art.js'), 'utf8');
const runtimeAuth = fs.readFileSync(path.join(root, 'scripts', 'runtime-auth.js'), 'utf8');
const library = fs.readFileSync(path.join(root, 'scripts', 'library-health.js'), 'utf8');

function element(value = '') {
  return {
    value, style: {}, dataset: {}, classList: { add() {}, remove() {} },
    addEventListener() {}, setAttribute() {}, getAttribute() { return ''; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    prepend() {}, appendChild() {}, remove() {}, closest() { return null; }, scrollIntoView() {},
    innerHTML: '', textContent: '', disabled: false, open: false,
  };
}

function response(ok, body = {}) {
  const raw = JSON.stringify(body);
  return { ok, status: ok ? 200 : 503, json: async () => body, text: async () => raw };
}

async function startup({ href, storedKey = 'stored-key', apiBase = '', key = '', runtimeOk = true }) {
  const elements = new Map([
    ['apiBase', element(apiBase)], ['key', element(key)], ['status', element()],
  ]);
  const requests = [];
  const storage = { getItem: (name) => name === 'nowplaying.trackkey' ? storedKey : null };
  const context = {
    URL, location: new URL(href), console, AbortController, setTimeout, clearTimeout,
    setInterval, clearInterval, requestAnimationFrame: (fn) => fn(), Event: class Event { constructor(type) { this.type = type; } },
    localStorage: storage,
    document: {
      body: element(), documentElement: element(),
      getElementById: (id) => {
        if (!elements.has(id)) elements.set(id, element());
        return elements.get(id);
      },
      querySelector: () => null, querySelectorAll: () => [], createElement: () => element(),
    },
    fetch: async (url, options = {}) => {
      requests.push({ url: String(url), options });
      if (String(url).endsWith('/config/runtime')) {
        return runtimeOk
          ? response(true, { ok: true, config: { ports: { api: 3101, ui: 8101 }, features: {} } })
          : response(false, { ok: false, error: 'offline' });
      }
      return response(false, { ok: false, error: 'not needed for routing test' });
    },
  };
  context.window = context;
  context.addEventListener = () => {};
  context.dispatchEvent = () => {};
  vm.createContext(context);
  vm.runInContext(artHelper, context, { filename: 'now-playing-art.js' });
  vm.runInContext(runtimeAuth, context, { filename: 'runtime-auth.js' });
  vm.runInContext(library, context, { filename: 'library-health.js' });
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve));
  return { elements, requests };
}

for (const [href, apiBase] of [
  ['https://sonuvi.local/library-health.html', 'https://sonuvi.local'],
  ['https://sonuvi.local/app.html?page=library-health.html', 'https://sonuvi.local'],
  ['http://sonuvi.local:8101/library-health.html', 'http://sonuvi.local:3101'],
  ['http://localhost:8000/library-health.html', 'http://localhost:3000'],
]) test(`Library startup keeps ${href} on its canonical API origin`, async () => {
  const { requests, elements } = await startup({ href });
  assert.ok(requests.length >= 2, 'startup should retain the cache-only read with an operator key');
  assert.ok(requests.every(({ url }) => url.startsWith(apiBase + '/')), requests.map(({ url }) => url).join('\n'));
  assert.equal(elements.get('apiBase').value, apiBase);
  assert.equal(elements.get('key').value, 'stored-key');
  assert.ok(requests.some(({ url }) => url.includes('/config/library-health?') && url.includes('cacheOnly=1')));
  assert.ok(requests.filter(({ url }) => url.includes('/config/library-health')).every(({ options }) => options.headers?.['x-track-key'] === 'stored-key'));
});

test('Library startup preserves manual API/key values and does not use runtime ports or keys', async () => {
  const { requests, elements } = await startup({
    href: 'https://sonuvi.local/app.html?page=library-health.html',
    apiBase: 'https://operator-override.test/', key: 'manually-entered-key', storedKey: 'stored-key',
  });
  assert.ok(requests.every(({ url }) => url.startsWith('https://operator-override.test/')));
  assert.equal(elements.get('apiBase').value, 'https://operator-override.test/');
  assert.equal(elements.get('key').value, 'manually-entered-key');
  assert.ok(requests.filter(({ url }) => url.includes('/config/library-health')).every(({ options }) => options.headers?.['x-track-key'] === 'manually-entered-key'));
});

test('Library runtime failure keeps the canonical fallback and stored credential', async () => {
  const { requests, elements } = await startup({
    href: 'https://sonuvi.local/app.html?page=library-health.html', runtimeOk: false,
  });
  assert.ok(requests.every(({ url }) => url.startsWith('https://sonuvi.local/')));
  assert.equal(elements.get('apiBase').value, 'https://sonuvi.local');
  assert.equal(elements.get('key').value, 'stored-key');
});

test('Library runtime failure does not erase manual API or credential overrides', async () => {
  const { requests, elements } = await startup({
    href: 'https://sonuvi.local/app.html?page=library-health.html', runtimeOk: false,
    apiBase: 'https://operator-override.test/', key: 'manually-entered-key', storedKey: 'stored-key',
  });
  assert.ok(requests.every(({ url }) => url.startsWith('https://operator-override.test/')));
  assert.equal(elements.get('apiBase').value, 'https://operator-override.test/');
  assert.equal(elements.get('key').value, 'manually-entered-key');
});

test('Library reports a missing local credential instead of issuing blank-key library requests', async () => {
  const { requests, elements } = await startup({
    href: 'https://sonuvi.local/app.html?page=library-health.html', storedKey: '', runtimeOk: false,
  });
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /^https:\/\/sonuvi\.local\/config\/runtime$/);
  assert.match(elements.get('status').textContent, /stored operator key/i);
});

test('Library loads shared routing before its consumer and busts the consumer asset cache', () => {
  const page = fs.readFileSync(path.join(root, 'library-health.html'), 'utf8');
  assert.match(page, /scripts\/now-playing-art\.js\?v=20261219-radio-logo/);
  assert.match(page, /scripts\/library-health\.js\?v=20261208-https2/);
  assert.ok(page.indexOf('scripts/now-playing-art.js') < page.indexOf('scripts/library-health.js'));
  assert.ok(page.indexOf('scripts/runtime-auth.js') < page.indexOf('scripts/library-health.js'));
  assert.match(page, /globalThis\.NPArt\?\.apiBase\?\.\(\) \|\| location\.origin/);
  assert.match(page, /\/__controller\/config\.js/);
  assert.match(page, /scripts\/controller-browser-auth\.js/);
  assert.doesNotMatch(page, /const apiPort = \(location\.port === '8101'\)/);
});
