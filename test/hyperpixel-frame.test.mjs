import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';
import sharp from 'sharp';
import { displayState, registerHyperPixelRoutes, rgb565, validDisplayBearer, FRAME_ROUTE } from '../src/routes/hyperpixel.routes.mjs';
import { validControllerTarget } from '../src/lib/controller-browser-dispatch.mjs';
test('source-neutral pause and idle, scope, and exact pixel channel ordering', () => {
  assert.equal(displayState({state:'stop',title:'Finished'}).idle,true);
  assert.equal(displayState({state:'pause',title:'A',source:'airplay'}).paused,true);
  assert.equal(displayState({state:'stop',millsMode:true}).idle,false);
  assert.equal(validDisplayBearer('Bearer '+'a'.repeat(64),'a'.repeat(64)),true);
  assert.equal(validDisplayBearer('Bearer '+'a'.repeat(64),'b'.repeat(64)),false);
  assert.equal(validControllerTarget('/display/hyperpixel.png'),true);
  assert.equal(validControllerTarget('/display/hyperpixel.png?url=evil'),false);
  assert.equal(validControllerTarget(FRAME_ROUTE),false);
  assert.equal(rgb565(Buffer.from([255,0,0,0,255,0,0,0,255])).toString('hex'),'00f8e0071f00');
});
test('protected HTTP frame, rendered art and metadata, PNG, conditional updates and stale rejection',async t=>{
  const key='a'.repeat(64), headers={authorization:'Bearer '+key};
  const keyFile=join(await mkdtemp(join(tmpdir(),'hyperpixel-')),'key');
  await writeFile(keyFile,key,{mode:0o600});
  const art=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="20" height="20" fill="red"/><rect x="20" width="20" height="20" fill="blue"/></svg>')).png().toBuffer();
  let track={state:'play',title:'Title < &',artist:'Artist',album:'Album title',file:'one'};
  let artRequests=0;
  const upstream=createServer((req,res)=>{
    if(req.url==='/art/current.jpg'){artRequests+=1;return res.end(art);}
    res.end(JSON.stringify(req.url==='/now-playing'?track:{config:{}}));
  }).listen(0,'127.0.0.1');
  await once(upstream,'listening'); t.after(()=>upstream.close());
  const app=express();
  registerHyperPixelRoutes(app,{port:upstream.address().port,keyFile,authorizeControllerDispatch:r=>r.headers['x-fixture']==='yes',getPlayback:()=>track});
  const server=app.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const get=(path=FRAME_ROUTE,options)=>fetch(origin+path,options);
  assert.equal((await get()).status,401);
  assert.equal((await get('/display/hyperpixel.png')).status,403);
  const r=await get(FRAME_ROUTE,{headers}); assert.equal(r.status,200);
  const first=Buffer.from(await r.arrayBuffer());
  assert.equal(first.length,720*720*2);
  const pixelAt=(x,y)=>first.readUInt16LE((y*720+x)*2);
  assert.equal(pixelAt(76,300),0xf800,'cover meets the left frame without an inner gutter');
  assert.equal(pixelAt(643,300),0x001f,'wide cover also meets the right frame');
  assert.notEqual(pixelAt(75,18),0xf800,'cover is clipped to the rounded corner');
  assert.ok(((pixelAt(75,18)>>11)&31)<26,'clipped corner shows the shaded backdrop, not the red cover');
  const red=value=>(value>>11)&31, blue=value=>value&31;
  const warm=pixelAt(5,8), cool=pixelAt(714,8), blended=pixelAt(360,8);
  assert.ok(red(warm)>=20 && blue(cool)>=20,'art stays visible behind the cover');
  assert.ok(red(blended)>=6 && blue(blended)>=6,'blur softens the sharp boundary in the art');
  assert.ok(red(pixelAt(5,697))<red(warm)/2 && blue(pixelAt(714,697))<blue(cool)/2,
    'metadata area retains stronger shading for legibility');
  assert.notEqual(first.subarray(600*720*2,690*720*2).indexOf(Buffer.from('bff7','hex')),-1,'text pixels rendered');
  for(let y=599;y<=612;y++){
    for(let x=240;x<480;x++){
      const pixel=first.readUInt16LE((y*720+x)*2);
      assert.ok((pixel & 0x07e0) < 0x03e0,'breathing room above the track title stays clear of a status heading');
    }
  }
  const tag=r.headers.get('etag');
  assert.equal((await get(FRAME_ROUTE,{headers:{...headers,'if-none-match':tag}})).status,304);
  const p=await get('/display/hyperpixel.png',{headers:{'x-fixture':'yes'}});
  assert.equal(p.headers.get('content-type'),'image/png');
  assert.equal((await sharp(Buffer.from(await p.arrayBuffer())).metadata()).width,720);
  track={state:'play',title:'Second',artist:'Artist',file:'two'};
  await new Promise(r=>setTimeout(r,1550));
  const second=await get(FRAME_ROUTE,{headers}); assert.notEqual(second.headers.get('etag'),tag); await second.arrayBuffer();
  const artBeforeExternal=artRequests;
  track={state:'play',title:'Observed',artist:'Remote',file:'openhome:7',displayProvider:'openhome',displayReadOnly:true,suppressArt:true};
  await new Promise(r=>setTimeout(r,1550));
  assert.equal((await get(FRAME_ROUTE,{headers})).status,200,'HyperPixel projects the external observation');
  assert.equal(artRequests,artBeforeExternal,'HyperPixel never resolves local artwork for an external observation');
  const denonFrame=await get(FRAME_ROUTE,{headers});
  const denonTag=denonFrame.headers.get('etag');
  await denonFrame.arrayBuffer();
  track={state:'play',title:'Apple TV track',artist:'TV artist',file:'apple-tv:1',displayProvider:'apple-tv',displayReadOnly:true,suppressArt:true};
  await new Promise(r=>setTimeout(r,1550));
  const tvFrame=await get(FRAME_ROUTE,{headers:{...headers,'if-none-match':denonTag}});
  assert.equal(tvFrame.status,200,'Apple TV track replaces the Denon frame');
  assert.equal((await tvFrame.arrayBuffer()).byteLength,720*720*2);
  assert.equal(artRequests,artBeforeExternal,'Apple TV never falls through to moOde cover');
  track={_stale:true};
  await new Promise(r=>setTimeout(r,1550));
  assert.equal((await get(FRAME_ROUTE,{headers})).status,503);
});
