import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const root = new URL('../', import.meta.url);
const alias = 'https://display.test';
const mediaPath = '/v1/mobile/animated-art/media/' + 'e'.repeat(40) + '.mp4';
const cover = digit => '/art/current.jpg?macMusic=' + digit.repeat(64);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aUREAAAAASUVORK5CYII=', 'base64');

test('an M1 album animates on a kiosk alias and keeps its video, cover and background through a track change', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    const playback = { source: 'mac-music', isMacMusic: true, state: 'play', isPlaying: true,
      album: 'First Album', artist: 'Soloist', albumArtist: 'Ensemble', title: 'First',
      duration: 200, elapsed: 4, displayArtUrl: cover('a') };
    const media = await readFile(new URL('test/fixtures/m1-display-motion.mp4', root));
    const requests = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== alias) return route.abort();
      const path = url.pathname;
      if (path.startsWith('/art/') || path === mediaPath) requests.push(url.href);
      if (path === '/__controller/config.js') return route.fulfill({contentType:'text/javascript', body:'globalThis.SonuviControllerWeb = true;'});
      if (path === '/__controller/session') return route.fulfill({json:{authenticated:true,role:'controller'}});
      if (path === '/display/playback' || path === '/now-playing') return route.fulfill({json:playback});
      if (path.startsWith('/art/')) return route.fulfill({contentType:'image/png',body:png});
      if (path === '/v1/mobile/animated-art') {
        const known = url.searchParams.get('album') === 'First Album';
        return route.fulfill({json:{hasMotion:known,mediaUrl:known ? 'https://canonical.test:8444' + mediaPath : null}});
      }
      if (path === mediaPath) return route.fulfill({contentType:'video/mp4',body:media});
      if (path === '/config/runtime') return route.fulfill({json:{config:{features:{}}}});
      if (path.endsWith('.html') || path.endsWith('.js') || path.endsWith('.css')) {
        return route.fulfill({path:new URL('.'+path, root).pathname});
      }
      return route.fulfill({json:{}});
    });
    await page.goto(alias + '/player-render.html?kiosk=1&size=1280x400');
    await page.waitForFunction(() => {
      const video = document.querySelector('#album-art-video');
      return video.currentTime > 0 && !video.paused && getComputedStyle(video).display !== 'none';
    });
    const snapshot = () => page.evaluate(() => ({
      fg:document.querySelector('#album-art').src,
      bg:['background-a','background-b'].map(id=>document.getElementById(id).style.backgroundImage),
      video:document.querySelector('#album-art-video').currentSrc,
    }));
    const first = await snapshot();
    assert.equal(first.video, alias + mediaPath);
    const count = requests.length;
    await page.evaluate(() => {
      window.videoRestarts = 0;
      document.querySelector('#album-art-video').addEventListener('loadstart', () => window.videoRestarts++);
    });
    Object.assign(playback,{title:'Second',artist:'Another soloist',displayArtUrl:cover('b')});
    await page.waitForFunction(() => document.querySelector('#track-title').textContent === 'Second');
    assert.deepEqual(await snapshot(),first);
    assert.deepEqual(requests.slice(count),[]);
    assert.equal(await page.evaluate(() => window.videoRestarts),0);
    Object.assign(playback,{title:'Third',album:'Second Album',displayArtUrl:cover('c')});
    await page.waitForFunction(() => {
      const art=document.querySelector('#album-art');
      return art.src.includes('c'.repeat(64)) && getComputedStyle(art).display !== 'none'
        && getComputedStyle(document.querySelector('#album-art-video')).display === 'none';
    });
  } finally { await browser.close(); }
});
