import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { APPLE_TV_ART_ROUTE } from '../lib/apple-tv-display-observer.mjs';
import { OPENHOME_ART_ROUTE, readOpenHomeCover } from '../lib/display-playback-observer.mjs';

const zip = promisify(gzip);
export const FRAME_ROUTE = '/v1/displays/hyperpixel/frame';
const displayText = (value,limit=44) => {
  const text=Array.from(String(value ?? '').replace(/[\x00-\x1f]/g,' ').trim());
  return (text.length>limit ? [...text.slice(0,limit-1),'…'] : text).join('');
};
const xml = (value,limit) => displayText(value,limit)
  .replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));
export function displayState(data, branding = {}) {
  const state = String(data.state || data.status || '').toLowerCase();
  const mills = data.millsMode === true || data.displayMode === 'mills';
  if (!mills && (['stop','stopped','idle'].includes(state) || (!data.title && ['pause','paused'].includes(state)))) {
    return {title:branding.idleBrandLine || 'Sonuvi', artist:branding.idleMessageLine || 'Ready to play', idle:true, paused:false};
  }
  return { title:data.title || data.track || 'Sonuvi', artist:data.artist || '', album:data.album || '', idle:false,
    paused: ['pause','paused'].includes(state),
    art:[data.displayArtUrl,data.albumArtUrl,data.altArtUrl,data.stationLogoUrl].find(value=>typeof value==='string' && value.length<=2048 && !/^https?:\/\/https?:\/\//i.test(value)) || '',
    identity:[data.source,data.file,data.album] };
}
export function rgb565(rgb) {
  const result=Buffer.allocUnsafe(rgb.length/3*2);
  for(let i=0,j=0;i<rgb.length;i+=3,j+=2) result.writeUInt16LE((rgb[i]>>3)*2048+(rgb[i+1]>>2)*32+(rgb[i+2]>>3),j);
  return result;
}
export function validDisplayBearer(header,key) {
  return /^[a-f0-9]{64}$/.test(key) && /^Bearer [a-f0-9]{64}$/.test(header)
    && timingSafeEqual(Buffer.from(header.slice(7)),Buffer.from(key));
}
// Match the stroke to the crop: a single rounded edge, not a padded inner square.
const coverMask=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="576" height="576"><rect width="576" height="576" rx="24" fill="white"/></svg>');
export function registerHyperPixelRoutes(app,{port,keyFile,authorizeControllerDispatch,getPlayback = null, getOpenHomeCover = readOpenHomeCover, getAppleTvCover = async () => null}) {
  const local= 'http://127.0.0.1:'+port;
  const get = route => fetch(local+route,{redirect:'error',signal:AbortSignal.timeout(2600)});
  let cached, inflight, nextPoll=0;
  async function update() {
    const data=getPlayback ? await getPlayback() : await (async()=>{
      const resp=await get('/now-playing');
      if (!resp.ok) throw Error('Now playing unavailable');
      return resp.json();
    })();
    if (!data || data._stale) throw Error('Stale now playing');
    let branding;
    try { const r=await get('/config/runtime'); if(r.ok) branding=(await r.json()).config?.display; } catch {}
    const scene=displayState(data,branding);
    const key=JSON.stringify(scene);
    const now=Date.now();
    if (key===cached?.key && (cached.hasArt || scene.idle || now<cached.retryArtAt)) return cached;
    let art;
    if (!scene.idle && data.suppressArt !== true) {
      try {
        // Reuse the canonical current-art resolver; caller input is never
        // forwarded and the destination cannot leave this API.
        if (data.displayProvider === 'openhome' || data.displayProvider === 'apple-tv') {
          const cover = data.displayProvider === 'apple-tv' ? await getAppleTvCover(data) : await getOpenHomeCover(data);
          if (cover) art = await sharp(cover.body, {limitInputPixels:16_000_000})
            .resize(576,576,{fit:'cover'}).png().toBuffer();
        } else {
          const r=await get('/art/current.jpg');
          if (!r.ok || !r.body) throw Error('Artwork unavailable');
          let length=0;
          const chunks=[];
          for await(const chunk of r.body) {
            length+=chunk.length;
            if(length>5_000_000) throw Error('Artwork too large');
            chunks.push(chunk);
          }
          art=await sharp(Buffer.concat(chunks),{limitInputPixels:16_000_000})
            .resize(576,576,{fit:'cover'}).png().toBuffer();
        }
      } catch {}
    }
    // Blur at half resolution to save server work, then upscale. The Zero
    // still receives a finished frame and never runs a blur itself.
    const blurred=art ? await sharp(art).resize(360,360).blur(12).png().toBuffer() : null;
    const backdrop=blurred ? await sharp(blurred).resize(720,720).png().toBuffer() : null;
    const shade=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="720">
      <defs><linearGradient id="shade" x2="0%" y2="100%">
        <stop offset="0" stop-color="#081019" stop-opacity=".28"/>
        <stop offset=".72" stop-color="#081019" stop-opacity=".32"/>
        <stop offset=".87" stop-color="#081019" stop-opacity=".70"/>
        <stop offset="1" stop-color="#081019" stop-opacity=".80"/>
      </linearGradient></defs>
      <rect width="720" height="720" fill="url(#shade)"/></svg>`);
    const cover=art ? await sharp(art).ensureAlpha()
      .composite([{input:coverMask,blend:'dest-in'}]).png().toBuffer() : null;
    const y=scene.idle?345:636;
    const chrome=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="720">
      <defs><linearGradient id="frame" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f5f8ff" stop-opacity=".72"/><stop offset=".45" stop-color="#8496b5" stop-opacity=".38"/><stop offset="1" stop-color="#182131" stop-opacity=".82"/></linearGradient></defs>
      ${art?'<rect x="72" y="16" width="576" height="576" rx="24" fill="none" stroke="url(#frame)" stroke-width="4"/>':'<circle cx="360" cy="300" r="126" fill="#101a27" stroke="url(#frame)" stroke-width="3"/>'}
      <g text-anchor="middle" font-family="DejaVu Sans,sans-serif">
        <text x="360" y="${y}" font-size="${scene.idle?34:29}" font-weight="bold" fill="#f5f5fa">${xml(scene.title,scene.idle?30:38)}</text>
        <text x="360" y="${y+(scene.idle?42:37)}" font-size="${scene.idle?24:22}" fill="#c0ccdc">${xml(scene.artist,44)}${scene.paused?' · Paused':''}</text>
        ${!scene.idle && scene.album?'<text x="360" y="710" font-size="17" fill="#8fa2ba">'+xml(scene.album,52)+'</text>':''}
      </g></svg>`);
    const base=sharp({create:{width:720,height:720,channels:3,background:'#10131b'}})
      .composite([...(backdrop?[{input:backdrop,top:0,left:0},{input:shade,top:0,left:0}]:[]),...(cover?[{input:cover,top:16,left:72}]:[]),{input:chrome,top:0,left:0}])
      .removeAlpha();
    const raw=await base.raw().toBuffer();
    const png=await sharp(raw,{raw:{width:720,height:720,channels:3}}).png().toBuffer();
    const packed=rgb565(raw);
    return {key, png, compressed:await zip(packed), tag:'"'+createHash('sha256').update(packed).digest('hex')+'"',
      hasArt:Boolean(art), retryArtAt:now+15000};
  }
  async function frame() {
    if(Date.now()<nextPoll && cached) return cached;
    if(!inflight) inflight=update().then(value=>{cached=value;nextPoll=Date.now()+1500;return value;})
      .finally(()=>{inflight=null;});
    return inflight;
  }
  async function respond(req,res,raw) {
    if(req.method!=='GET' || Object.keys(req.query).length) return res.status(404).end();
    if(raw) {
      const key=(await readFile(keyFile,'utf8').catch(()=> '')).trim();
      if(!validDisplayBearer(String(req.headers.authorization||''),key)) return res.status(401).end();
    } else if (!await authorizeControllerDispatch(req)) return res.status(403).end();
    try {
      const f=await frame();
      const tag=raw?f.tag:f.tag.replace(/"$/,'-png"');
      res.set({'ETag':tag,'Cache-Control':'private, no-cache','X-Content-Type-Options':'nosniff'});
      if(req.headers['if-none-match']===tag) return res.status(304).end();
      res.set('Content-Type',raw?'application/vnd.sonuvi.rgb565':'image/png');
      if(raw) res.set('Content-Encoding','gzip');
      res.end(raw?f.compressed:f.png);
    } catch { res.status(503).set('Cache-Control','no-store').end(); }
  }
  const scopedCover = (path, provider, getCover) => async (req,res) => {
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    if (req.method !== 'GET' || Object.keys(req.query).length !== 1 ||
        typeof req.query.v !== 'string' || !/^[a-f0-9]{64}$/.test(req.query.v)) return res.status(404).end();
    if (!await authorizeControllerDispatch(req)) return res.status(403).end();
    try {
      const data = await getPlayback?.();
      if (data?.displayProvider !== provider || data.displayArtUrl !== path + '?v=' + req.query.v) return res.status(404).end();
      const cover = await getCover(data);
      return cover ? res.type(cover.contentType).send(cover.body) : res.status(404).end();
    } catch { return res.status(503).end(); }
  };
  app.get(OPENHOME_ART_ROUTE, scopedCover(OPENHOME_ART_ROUTE, 'openhome', getOpenHomeCover));
  app.get(APPLE_TV_ART_ROUTE, scopedCover(APPLE_TV_ART_ROUTE, 'apple-tv', getAppleTvCover));
  app.get(FRAME_ROUTE,(req,res)=>respond(req,res,true));
  app.get('/display/hyperpixel.png',(req,res)=>respond(req,res,false));
}
