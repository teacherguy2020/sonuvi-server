import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));

test('OpenHome browser projection uses observed next-up and never requests local next-up or artwork', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const requests = [];
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://display.test') return route.abort();
      requests.push(url.pathname);
      const json = (value) => route.fulfill({ json: value });
      if (url.pathname === '/__controller/config.js') return route.fulfill({ contentType: 'text/javascript', body: 'globalThis.SonuviControllerWeb=true;' });
      if (url.pathname === '/__controller/session') return json({ authenticated: true, role: 'controller', csrfToken: 'fixture' });
      if (url.pathname === '/display/playback') return json({ state: 'play', title: 'Current', artist: 'Artist', file: 'openhome:7', isStream: true, isUpnp: true, streamKind: 'upnp', displayProvider: 'openhome', displayReadOnly: true, suppressArt: true, nextTitle: 'Observed next', nextArtist: 'Next artist' });
      if (url.pathname === '/config/runtime') return json({ ok: true, config: { display: {}, features: { ratings: false, albumPersonnel: false } } });
      if (url.pathname === '/config/diagnostics/queue') return json({ ok: true, items: [] });
      const file = path.resolve(root, `.${url.pathname}`);
      if (file.startsWith(root) && /\.(html|js|mjs|css|json|svg|png|jpg|woff2?)$/.test(file)) {
        try { return route.fulfill({ body: await fs.readFile(file), contentType: file.endsWith('.html') ? 'text/html' : /\.m?js$/.test(file) ? 'text/javascript' : undefined }); } catch {}
      }
      return json({ ok: true });
    });
    await page.goto('http://display.test/index.html?kiosk=1&alexa=0');
    await page.waitForFunction(() => document.getElementById('next-up-text')?.textContent.includes('Observed next'));
    assert.equal(await page.locator('#fav-heart').isDisabled(), true);
    assert.equal(await page.locator('#btn-play').isDisabled(), true);
    assert.equal(requests.includes('/next-up'), false);
    assert.equal(requests.some((pathname) => pathname.startsWith('/art/')), false);
  } finally {
    await browser.close();
  }
});
