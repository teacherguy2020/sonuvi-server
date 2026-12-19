import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
const root=process.env.SONUVI_URL_TEST_SOURCE || path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const helper=fs.readFileSync(path.join(root,'scripts/now-playing-art.js'),'utf8');
function art(href){const context={window:{},location:new URL(href),URL,console};vm.runInNewContext(helper,context);return context.window.NPArt;}
for(const [href,expected] of [
 ['http://sonuvi.local:8101/index.html','http://sonuvi.local:3101'],
 ['http://10.0.0.4:8101/index.html','http://10.0.0.4:3101'],
 ['http://[::1]:8101/index.html','http://[::1]:3101'],
 ['http://localhost:8000/index.html','http://localhost:3000'],
 ['http://sonuvi.local/index.html','http://sonuvi.local'],
 ['http://sonuvi.local:3101/index.html','http://sonuvi.local:3101'],
 ['https://sonuvi.local/index.html','https://sonuvi.local'],
 ['https://example.test/index.html','https://example.test'],
 ['https://example.test:8443/index.html','https://example.test:8443'],
 ['https://nowplaying-pi.example.ts.net/index.html','https://nowplaying-pi.example.ts.net'],
 ['https://moode.brianwis.com/index.html','https://moode.brianwis.com'],
]) test('API origin: '+href,()=>assert.equal(art(href).apiBase(),expected));
test('explicit API override remains authoritative',()=>assert.equal(art('https://example.test').apiBase('https://api.example.test/'),'https://api.example.test'));
test('HTTPS next-track HTTP artwork uses existing track proxy',()=>assert.equal(art('https://sonuvi.local').trackUrl('http://moode.local/coverart.php/file','USB/Music/a b.flac'),'https://sonuvi.local/art/track_640.jpg?file=USB%2FMusic%2Fa%20b.flac'));
test('HTTP artwork and safe HTTPS artwork remain unchanged',()=>{
 assert.equal(art('http://sonuvi.local:8101').trackUrl('http://moode.local/image.jpg','song.flac'),'http://moode.local/image.jpg');
 assert.equal(art('https://sonuvi.local').trackUrl('https://cdn.example.test/image.jpg','song.flac'),'https://cdn.example.test/image.jpg');
 assert.equal(art('https://sonuvi.local').trackUrl('/art/track.jpg','song.flac'),'https://sonuvi.local/art/track.jpg');
});
const artworkHelperVersions={
 'app.html':'20261219-radio-logo',
 'index.html':'20261219-radio-logo',
 'player-render.html':'20261219-radio-logo',
 'player.html':'20261219-radio-logo',
 'peppy.html':'20261219-radio-logo',
 'controller-now-playing.html':'20261219-radio-logo',
 'controller-now-playing-grid.html':'20261219-radio-logo',
 'controller-now-playing-tablet.html':'20261219-radio-logo',
 'diagnostics.html':'20261219-radio-logo',
 'display.html':'20261219-radio-logo',
 'visualizer.html':'20261219-radio-logo',
 'mobile.html':'20261219-radio-logo',
 'kiosk-designer.html':'20261219-radio-logo',
};
const staleArtworkHelpers=['scripts/now-playing-art.js?v=20261014-upnp-motion2','scripts/now-playing-art.js?v=20261028-https1','scripts/now-playing-art.js?v=20261128-album-motion'];
test('all affected pages parse and load their expected shared helper before consumers',()=>{
 for(const [page,version] of Object.entries(artworkHelperVersions)){
  const s=fs.readFileSync(path.join(root,page),'utf8');
  const expectedArtworkHelper=`scripts/now-playing-art.js?v=${version}`;
  assert.ok(s.includes(expectedArtworkHelper),`${page} is missing ${expectedArtworkHelper}`);
  for(const stale of staleArtworkHelpers) assert.equal(s.includes(stale),false,`${page} must not retain ${stale}`);
  if(s.includes('scripts/index-ui.js'))assert(s.indexOf('scripts/now-playing-art.js')<s.indexOf('scripts/index-ui.js'),page);
  for(const [index,m] of [...s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].entries()){
   if(/\bsrc\s*=/.test(m[1])||/type=["'](?:application\/(?:ld\+)?json|importmap)/i.test(m[1]))continue;
   new vm.Script(m[2],{filename:page+':inline-'+index});
  }
 }
});
test('affected consumers use the shared API resolver',()=>{
 for(const file of ['config.html','player.html','peppy.html','scripts/index-ui.js','scripts/diagnostics.js','display.html','visualizer.html','mobile.html','kiosk-designer.html']){
  if(file==='config.html')continue;
  const s=fs.readFileSync(path.join(root,file),'utf8');
  assert.match(s,/globalThis\.NPArt\.apiBase\(\)/,file);
  assert.doesNotMatch(s,/const LAN_API_PORT|const LAN_STATIC_PORT/,file);
 }
});
test('Displays uses the authenticated same-origin administrator gateway',()=>{
 const s=fs.readFileSync(path.join(root,'displays.html'),'utf8');
 assert.match(s,/controller-browser-auth\.js/);
 assert.match(s,/fetch\('\/__controller\/configuration\/display'/);
 assert.doesNotMatch(s,/:3101|:8101|http:\/\//);
});
test('repository proxy example preserves browser gateway TLS and rejects foreign origins',()=>{
 const s=fs.readFileSync(path.join(root,'ops/caddy/sonuvi.Caddyfile.example'),'utf8');
 assert.match(s,/reverse_proxy https:\/\/127\.0\.0\.1:8444/);
 assert.match(s,/tls_trusted_ca_certs/);
 assert.match(s,/respond @foreign 403/);
 assert.doesNotMatch(s,/tls_insecure_skip_verify|reverse_proxy 127\.0\.0\.1:3101/);
});
test('embedded now-playing first-paint artwork uses the shared origin',()=>{
 for(const page of ['controller-now-playing.html','controller-now-playing-tablet.html','controller-now-playing-grid.html']){
  const s=fs.readFileSync(path.join(root,page),'utf8');
  assert.doesNotMatch(s, /http:\/\/sonuvi\.local:3101|\$\{host\}:3101/, page);
  assert(s.indexOf('scripts/now-playing-art.js')<s.indexOf('globalThis.NPArt.apiBase()'),page);
  assert.match(s,/globalThis\.NPArt\.apiBase\(\)\}\/art\/current/,page);
 }
});
test('Diagnostics fallback catalog has no retired mpdscribble calls', () => {
 const s=fs.readFileSync(path.join(root,'scripts/diagnostics.js'),'utf8');
 assert.doesNotMatch(s,/mpdscribble/i);
});

test('Diagnostics preserves entered credentials and reuses browser authorization',()=>{
 const s=fs.readFileSync(path.join(root,'scripts/diagnostics.js'),'utf8');
 assert.doesNotMatch(s,/cfg\?\.trackKey/);
 assert.match(s,/SonuviRuntimeAuth\?\.trackKey\?\.\(\)/);
 assert.match(s,/!String\(\$\('key'\)\.value \|\| ''\)\.trim\(\)/);
});

