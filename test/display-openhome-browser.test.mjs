import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));

test('dedicated browser projection labels Denon and Apple TV without fetching local queue or artwork', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const requests = [];
    let tv = false;
    let tvArt = true;
    const tvCoverPath = '/display/apple-tv-cover.jpg';
    const tvCoverUrl = tvCoverPath + '?v=' + 'b'.repeat(64);
    const coverPath = '/display/openhome-cover.jpg';
    const coverUrl = coverPath + '?v=' + 'a'.repeat(64);
    const cover = await sharp({create:{width:24,height:24,channels:3,background:'red'}}).jpeg().toBuffer();
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://display.test') return route.abort();
      requests.push(url.pathname);
      const json = (value) => route.fulfill({ json: value });
      if (url.pathname === '/__controller/config.js') return route.fulfill({ contentType: 'text/javascript', body: 'globalThis.SonuviControllerWeb=true;' });
      if (url.pathname === '/__controller/session') return json({ authenticated: true, role: 'controller', csrfToken: 'fixture' });
      if (url.pathname === '/now-playing') return json({ state: 'play', title: 'Local track', artist: 'moOde artist', file: 'local.flac' });
      if (url.pathname === '/display/playback' && tv) return json({
        state: 'play', title: 'TV song', artist: 'TV artist', file: 'apple-tv:1', isStream: true,
        streamKind: 'apple-tv', displayProvider: 'apple-tv', displayReadOnly: true, suppressArt: !tvArt, nextTitle: 'TV next', ...(tvArt ? { displayArtUrl: tvCoverUrl } : {}),
      });
      if (url.pathname === '/display/playback') return json({ state: 'play', title: 'Current', artist: 'Artist', file: 'openhome:7', isStream: true, isUpnp: true, streamKind: 'upnp', displayProvider: 'openhome', displayReadOnly: true, displayArtUrl: coverUrl, nextTitle: 'Observed next', nextArtist: 'Next artist' });
      if (url.pathname === coverPath || url.pathname === tvCoverPath) return route.fulfill({contentType:'image/jpeg',body:cover});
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
    await page.waitForFunction(() => document.getElementById('album-art')?.naturalWidth === 24);
    assert.ok(requests.includes(coverPath));
    assert.equal(await page.locator('#display-source').isVisible(), true);
    assert.equal(requests.includes('/next-up'), false);
    assert.equal(requests.some((pathname) => pathname.startsWith('/art/')), false, JSON.stringify(requests.filter((p) => p.startsWith('/art/'))));
    tv = true;
    requests.length = 0;
    await page.waitForFunction(() => document.getElementById('track-title')?.textContent.includes('TV song'));
    await page.waitForFunction(() => document.getElementById('next-up-text')?.textContent.includes('TV next'));
    assert.equal(await page.locator('#display-source').textContent(), 'Apple TV');
    assert.equal(await page.locator('#btn-play').isDisabled(), true);
    assert.equal(await page.locator('#fav-heart').isDisabled(), true);
    assert.ok(!requests.includes('/next-up'));
    assert.ok(!requests.some(path => path.startsWith('/art/')));
    await page.waitForFunction(url => document.getElementById('album-art')?.getAttribute('src')?.endsWith(url), tvCoverUrl);
    assert.ok(requests.includes(tvCoverPath));
    tvArt = false;
    await page.waitForFunction(() => !document.getElementById('album-art')?.getAttribute('src'));
    for (const surface of ['player-render.html', 'controller-now-playing.html', 'controller-now-playing-tablet.html', 'controller-now-playing-grid.html']) {
      requests.length = 0;
      await page.goto('http://display.test/' + surface + '?kiosk=1&alexa=0');
      await page.waitForFunction(() => document.getElementById('track-title')?.textContent.includes('Local track'));
      assert.equal(await page.locator('#btn-play').isDisabled(), false, surface);
      assert.ok(requests.includes('/now-playing'), surface);
      assert.ok(!requests.includes('/display/playback'), surface);
    }
  } finally {
    await browser.close();
  }
});
