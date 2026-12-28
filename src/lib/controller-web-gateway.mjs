import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import QRCode from 'qrcode';
import { reversePairingProofMessage } from './mobile-pairing.mjs';
import { controllerDispatchHeader, isControllerDispatchable, validControllerTarget, validControllerBody, isLoopbackAddress } from './controller-browser-dispatch.mjs';
const LEGACY_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const ACCESS_RENEW_WINDOW_MS = 5 * 60 * 1000;
// Browsers impose their own persistent-cookie cap (Safari currently caps this
// class of cookie). Reissue it during ordinary use instead of inventing a
// server-side expiry for an approved controller.
const CONTROLLER_COOKIE_MAX_AGE_SECONDS = 345 * 24 * 60 * 60;
const random = () => crypto.randomBytes(32).toString('base64url');
const cookie = (req,name) => String(req.headers.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1) || '';
const equal = (a,b) => {const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&crypto.timingSafeEqual(x,y);};
const setCookie = (name,value,secure,age) => `${name}=${value}; Path=/; HttpOnly; SameSite=Strict${secure?'; Secure':''}; Max-Age=${age}`;
const send = (res,status,body,headers={}) => {res.writeHead(status,{'content-type':'application/json','cache-control':'no-store',...headers});res.end(JSON.stringify(body));};
function browserDeviceLabel(userAgent) {
  const ua = String(userAgent || '');
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrom(e|ium)\//.test(ua) ? 'Chrome / Chromium' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const platform = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : '';
  return platform ? `${browser} on ${platform}` : browser;
}

async function readJson(req, maxBytes = 65536) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw new Error('JSON body required');
  const chunks=[];let size=0;for await (const chunk of req) {size+=chunk.length;if(size>maxBytes)throw new Error('body too large');chunks.push(chunk);}
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('JSON object required');
  return body;
}
const mobileRead = path => path === '/v1/mobile/playlists' || /^\/v1\/mobile\/playlists\/pl_[\w-]{32}\/artwork$/.test(path) || path === '/v1/mobile/animated-art' || /^\/v1\/mobile\/animated-art\/media\/[a-f0-9]{40}\.mp4$/.test(path);

// Settings keeps the existing Track Key as its operator credential. These
// routes therefore use the browser session only as the transport/CSRF gate;
// they must not be folded into the ordinary paired-controller dispatch list,
// which intentionally excludes administration.
const browserKeyRoutes = new Map([
  ['/config/runtime/admin', new Set(['GET'])],
  ['/config/runtime', new Set(['POST'])],
]);
const isBrowserKeyRoute = (method, pathname, hasQuery = false) => !hasQuery
  && browserKeyRoutes.get(pathname)?.has(String(method || 'GET').toUpperCase()) === true;

// Library Health is a privileged operator surface. It remains behind its
// existing Track Key at the API boundary, while this narrow list also requires
// a same-origin administrator browser session. Do not turn this into a prefix
// match: each route is an existing Library Health page capability.
const browserLibraryRoutes = new Map([
  ['/config/library-health', new Set(['GET'])],
  ['/config/library-health/refresh', new Set(['POST'])],
  ['/config/library-health/job', new Set(['GET'])],
  ['/config/library-health/genres', new Set(['GET'])],
  ['/config/library-health/missing-artwork', new Set(['GET'])],
  ['/config/library-health/albums', new Set(['GET'])],
  ['/config/library-health/album-thumb', new Set(['GET'])],
  ['/config/library-health/album-tracks', new Set(['GET'])],
  ['/config/library-health/album-art', new Set(['GET','POST'])],
  ['/config/library-health/album-art-search', new Set(['GET'])],
  ['/config/library-health/album-art-fetch', new Set(['GET'])],
  ['/config/library-health/album-genre', new Set(['GET','POST'])],
  ['/config/library-health/genre-folders', new Set(['GET'])],
  ['/config/library-health/genre-batch', new Set(['POST'])],
  ['/config/library-health/rating-batch', new Set(['POST'])],
  ['/config/library-health/album-performers-suggest', new Set(['GET'])],
  ['/config/library-health/album-performers-apply', new Set(['POST'])],
  ['/config/library-health/album-tags-overwrite', new Set(['POST'])],
  ['/config/library-health/album-artist-cleanup', new Set(['POST'])],
  ['/config/library-health/animated-art/cache', new Set(['GET'])],
  ['/config/library-health/animated-art/lookup', new Set(['GET'])],
  ['/config/library-health/animated-art/suppress', new Set(['POST'])],
  ['/config/library-health/animated-art/clear', new Set(['POST'])],
  ['/config/moode/library-update', new Set(['POST'])],
  ['/mpd/add-album-folder', new Set(['POST'])],
  ['/mpd/play-album-folder', new Set(['POST'])],
]);
const libraryQueryKeys = new Map([
  ['/config/library-health', new Set(['sampleLimit','refresh','cacheOnly','scanLimit'])],
  ['/config/library-health/album-thumb', new Set(['folder','file'])],
  ['/config/library-health/album-tracks', new Set(['folder'])],
  ['/config/library-health/album-art', new Set(['folder'])],
  ['/config/library-health/album-art-search', new Set(['folder'])],
  ['/config/library-health/album-art-fetch', new Set(['url'])],
  ['/config/library-health/album-genre', new Set(['folder'])],
  ['/config/library-health/genre-folders', new Set(['genre'])],
  ['/config/library-health/album-performers-suggest', new Set(['folder'])],
  ['/config/library-health/animated-art/lookup', new Set(['artist','album'])],
]);
function validLibraryQuery(url) {
  const allowed = libraryQueryKeys.get(url.pathname) || new Set();
  const seen = new Set();
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key) || seen.has(key) || value.length > 4096 || /[\x00-\x1f]/.test(value)) return false;
    seen.add(key);
    if ((key === 'sampleLimit' || key === 'scanLimit') && !/^\d+$/.test(value)) return false;
    if ((key === 'refresh' || key === 'cacheOnly') && !/^(?:0|1|true|false|yes|no)$/i.test(value)) return false;
  }
  return true;
}
const isBrowserLibraryRoute = (method, pathname) => browserLibraryRoutes.get(pathname)?.has(String(method || 'GET').toUpperCase()) === true;
const podcastMaintenanceRoutes = new Set(['/podcasts/nightly-retention', '/podcasts/cleanup-older-than']);

/** Browser cookies grant only the explicitly listed ordinary controller operations. */
export function createControllerWebGateway({ secret=process.env.SONUVI_CONTROLLER_WEB_SECRET, origin=process.env.SONUVI_CONTROLLER_WEB_ORIGIN, apiPort=Number(process.env.SONUVI_CONTROLLER_API_PORT||3101), allowLoopbackFixture=false, trustLoopbackProxy=process.env.SONUVI_CONTROLLER_TRUST_LOOPBACK_PROXY==='1', sessionFile=process.env.SONUVI_CONTROLLER_SESSION_FILE, now=()=>Date.now() }={}) {
  let configured='';
  if(origin) {const u=new URL(origin);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw new Error('controller origin must be an HTTPS origin');configured=u.origin;}
  if(!Number.isInteger(apiPort)||apiPort<1||apiPort>65535)throw new Error('invalid loopback API port');
  if(typeof now!=='function')throw new Error('controller clock must be a function');
  const sessions=new Map(),pairings=new Map(),renewals=new Map();
  if(sessionFile){
    if(!path.isAbsolute(sessionFile))throw new Error('browser session path must be absolute');
    const parent=fs.lstatSync(path.dirname(sessionFile));
    if(!parent.isDirectory()||parent.isSymbolicLink()||(parent.mode&0o077)||parent.uid!==process.getuid?.())throw new Error('browser sessions require a private service-owned directory');
    if(fs.existsSync(sessionFile)){
      const stat=fs.lstatSync(sessionFile);if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)||stat.uid!==process.getuid?.()||stat.size>2*1024*1024)throw new Error('unsafe browser session file');
      const saved=JSON.parse(fs.readFileSync(sessionFile,'utf8'));
      if(saved.origin!==configured||!Array.isArray(saved.sessions)||saved.sessions.length>512)throw new Error('browser session identity mismatch');
      for(const [id,entry] of saved.sessions) {
        if(!/^[\w-]{43}$/.test(id)||typeof entry?.accessToken!=='string'||typeof entry?.csrf!=='string')continue;
        if(typeof entry.refreshToken==='string'&&entry.refreshToken) {
          sessions.set(id,{csrf:entry.csrf,accessToken:entry.accessToken,accessExpiresAt:Number(entry.accessExpiresAt)||Number(entry.expiresAt)||0,refreshToken:entry.refreshToken,role:entry.role==='administrator'?'administrator':'controller',deviceId:entry.deviceId||null});
          continue;
        }
        // Version-one files are accepted only while their original bounded
        // session is valid; the signed access token must then pass the existing
        // migration endpoint before it becomes durable.
        if(entry.expiresAt>now()&&entry.expiresAt<=now()+LEGACY_SESSION_TTL_MS)sessions.set(id,{csrf:entry.csrf,accessToken:entry.accessToken,accessExpiresAt:entry.expiresAt,legacy:true});
      }
    }
  }
  const persist=()=>{
    if(!sessionFile)return;
    const temporary=sessionFile+'.'+random()+'.tmp';
    try{fs.writeFileSync(temporary,JSON.stringify({version:2,origin:configured,sessions:[...sessions]}),{mode:0o600,flag:'wx'});fs.renameSync(temporary,sessionFile);}finally{if(fs.existsSync(temporary))fs.unlinkSync(temporary);}
  };
  const prune=()=>{let changed=false;for(const [id,s] of pairings)if(s.expiresAt<=now()){pairings.delete(id);changed=true;}for(const [id,s] of sessions)if(s.legacy&&s.accessExpiresAt<=now()){sessions.delete(id);changed=true;}if(changed)persist();};
  const api=async(method,target,{headers={},body,dispatch=false}={})=>fetch(`http://127.0.0.1:${apiPort}${target}`,{method,headers:{...(dispatch?{'x-sonuvi-controller-dispatch':controllerDispatchHeader({secret,method,target})}:{}),...(body?{'content-type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(target==='/v1/admin/configuration/master/display'?65000:30000)});
  const controllerCookie=(id,secure)=>setCookie('sonuvi_controller',id,secure,CONTROLLER_COOKIE_MAX_AGE_SECONDS);
  const expiresAt=value=>Number(value)||Date.parse(value);
  const installRefresh=(session,body)=>{
    const expiry=expiresAt(body?.expiresAt);
    if(typeof body?.accessToken!=='string'||!body.accessToken||typeof body?.refreshToken!=='string'||!body.refreshToken||!Number.isFinite(expiry)||expiry<=now())throw new Error('invalid controller renewal');
    session.accessToken=body.accessToken;session.accessExpiresAt=expiry;session.refreshToken=body.refreshToken;delete session.legacy;persist();
  };
  const renew=async(id,session)=>{
    const headers={'x-mobile-persistent-controller-refresh':'1'};
    if(session.refreshToken)headers['x-mobile-refresh-token']=session.refreshToken;
    else {headers.authorization=`Bearer ${session.accessToken}`;headers['x-mobile-session-migration']='1';}
    const up=await api('POST','/v1/mobile/session/refresh',{headers});
    let body={};try{body=await up.json();}catch{}
    // Logout may have removed this grant while its renewal was in flight. A
    // late renewal must not restore it, authenticate the pending request, or
    // cause a fresh controller cookie to be emitted.
    if(sessions.get(id)!==session)return null;
    if(up.status===401){sessions.delete(id);persist();return null;}
    if(!up.ok)throw new Error('controller renewal unavailable');
    installRefresh(session,body);return session;
  };
  const ensureAccess=async(id,session,{force=false}={})=>{
    if(!session)return null;
    if(!force&&!session.legacy&&session.accessExpiresAt>now()+ACCESS_RENEW_WINDOW_MS)return session;
    if(!renewals.has(id))renewals.set(id,renew(id,session).finally(()=>renewals.delete(id)));
    return renewals.get(id);
  };
  return async(req,res)=>{
    let url;try{url=new URL(req.url,'http://web.invalid');}catch{send(res,400,{ok:false});return true;}
    const legacy=isControllerDispatchable({method:req.method,pathname:url.pathname});
    const mobile=req.method==='GET'&&mobileRead(url.pathname);
    const browserKey=isBrowserKeyRoute(req.method,url.pathname,url.search.length>0);
    const library=isBrowserLibraryRoute(req.method,url.pathname);
    const podcastMaintenance=req.method==='POST'&&!url.search&&podcastMaintenanceRoutes.has(url.pathname);
      const mobilePairingDisplay = !url.search && (
        (url.pathname === '/v1/mobile/pairing/challenges' && req.method === 'POST') ||
        (url.pathname === '/v1/mobile/pairing/challenges/cancel' && req.method === 'POST') ||
        (url.pathname === '/v1/mobile/pairing/requests' && req.method === 'GET') ||
        (/^\/v1\/mobile\/pairing\/requests\/[\w-]{16,160}\/(approve|reject)$/.test(url.pathname) && req.method === 'POST')
      );
    if(!url.pathname.startsWith('/__controller/')&&!legacy&&!mobile&&!browserKey&&!library&&!podcastMaintenance&&!mobilePairingDisplay)return false;
    prune();
    const local=isLoopbackAddress(req.socket.remoteAddress);
    const fixture=allowLoopbackFixture&&local&&/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(req.headers.host||'');
    const secure=req.socket.encrypted===true||(trustLoopbackProxy&&local&&req.headers['x-forwarded-proto']==='https');
    const expected=configured||(fixture?`http://${req.headers.host}`:'');
    if(!expected||(!secure&&!fixture)){send(res,503,{ok:false,error:'Browser pairing requires configured HTTPS transport.'});return true;}
    if(new URL(expected).host!==req.headers.host||(req.headers.origin&&req.headers.origin!==expected)||(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==expected)||req.headers['sec-fetch-site']==='cross-site'){send(res,403,{ok:false,error:'Controller origin or Host rejected.'});return true;}
    const id=cookie(req,'sonuvi_controller');let session=sessions.get(id);
    try {
      if(url.pathname==='/__controller/login-status'&&req.method==='GET'){
        const up=await api('GET','/v1/auth/status');const body=await up.json();
        send(res,up.status,{ok:up.ok,loginConfigured:body.loginConfigured===true,ownershipEstablished:body.ownershipEstablished===true});return true;
      }
      if(url.pathname==='/__controller/login'&&req.method==='POST'){
        if(session){send(res,409,{ok:false,error:'Sign out before signing in as another account.'});return true;}
        if(sessions.size>=512){send(res,429,{ok:false,error:'Browser capacity reached.'});return true;}
        let body;try{body=await readJson(req);}catch{send(res,400,{ok:false,error:'Invalid sign-in request.'});return true;}
        if(Object.keys(body).sort().join(',')!=='password,username'||typeof body.username!=='string'||typeof body.password!=='string'||body.username.length>128||Buffer.byteLength(body.password)>1024){send(res,400,{ok:false,error:'Invalid sign-in request.'});return true;}
        const up=await api('POST','/v1/auth/login',{body:{username:body.username,password:body.password,deviceName:browserDeviceLabel(req.headers['user-agent'])}});
        const grant=await up.json();
        if(!up.ok){send(res,up.status,{ok:false,error:up.status===429?'Too many sign-in attempts. Try again shortly.':'Sign-in was not accepted.'});return true;}
        const expiry=expiresAt(grant.expiresAt);
        if(typeof grant.accessToken!=='string'||!grant.accessToken||typeof grant.refreshToken!=='string'||!grant.refreshToken||typeof grant.deviceId!=='string'||!['administrator','controller'].includes(grant.role)||!Number.isFinite(expiry)||expiry<=now())throw new Error('invalid login grant');
        const sessionId=random(),csrf=random();
        sessions.set(sessionId,{csrf,accessToken:grant.accessToken,refreshToken:grant.refreshToken,accessExpiresAt:expiry,role:grant.role,deviceId:grant.deviceId});persist();
        send(res,200,{ok:true,authenticated:true,csrfToken:csrf,role:grant.role},{'set-cookie':controllerCookie(sessionId,secure)});return true;
      }
      if(url.pathname==='/__controller/session'&&req.method==='GET'){
        if(session){session=await ensureAccess(id,session);if(!session){send(res,401,{ok:false,error:'Controller authorization was revoked; pair again.'},{'set-cookie':setCookie('sonuvi_controller','',secure,0)});return true;}}
        send(res,200,{ok:true,authenticated:!!session,csrfToken:session?.csrf||null,role:session?.role||'controller',expiresAt:session?.accessExpiresAt||null,persistent:!!session?.refreshToken},session?{'set-cookie':controllerCookie(id,secure)}:{});return true;
      }
      // Trusted browser displaying a native-device QR: use the same paired
      // bearer internally, with cookie+CSRF at the browser boundary. No Track
      // Key or session token is returned to JavaScript.
      if (mobilePairingDisplay) {
        if (session) session = await ensureAccess(id, session);
        if (!session) { send(res,401,{ok:false,error:'Sign in before adding a device.'}); return true; }
        if (req.method !== 'GET' && !equal(session.csrf, req.headers['x-csrf-token'])) { send(res,403,{ok:false,error:'CSRF validation failed.'}); return true; }
        const headers = {authorization:`Bearer ${session.accessToken}`};
        const displayToken = req.headers['x-mobile-pairing-display-token'];
        if (typeof displayToken === 'string' && displayToken.length <= 256) headers['x-mobile-pairing-display-token'] = displayToken;
        const decision = /\/(approve|reject)$/.test(url.pathname);
        const body = decision ? await readJson(req) : req.method === 'POST' ? {} : undefined;
        if (decision && (Object.keys(body).some(key => key !== 'verificationCode') || typeof body.verificationCode !== 'string' || body.verificationCode.length > 32)) { send(res,400,{ok:false,error:'Enter the matching verification code.'}); return true; }
        const up = await api(req.method,url.pathname,{headers,...(body ? {body} : {})});
        send(res,up.status,await up.json()); return true;
      }
      const deviceRemoval=url.pathname.match(/^\/__controller\/devices\/([A-Za-z0-9._:-]{1,200})$/);
      const displayAction = url.pathname === '/__controller/configuration/display' && req.method === 'POST';
      const alexaCheck = url.pathname === '/__controller/configuration/plugins/alexa/check' && req.method === 'POST';
      const qobuzStatus = url.pathname === '/__controller/configuration/plugins/qobuz/account/status' && req.method === 'GET';
      const qobuzRelease = url.pathname === '/__controller/configuration/plugins/qobuz/session/release' && req.method === 'POST';
      const restartStatus = url.pathname === '/__controller/configuration/restart/status' && req.method === 'GET';
      const restartAction = url.pathname === '/__controller/configuration/restart' && req.method === 'POST';
      const masterRead = (url.pathname === '/__controller/configuration' && req.method === 'GET') || qobuzStatus || restartStatus;
      const masterSave = url.pathname === '/__controller/configuration' && req.method === 'PUT';
      const masterValidate = url.pathname === '/__controller/configuration/validate' && req.method === 'POST';
      const masterAction = req.method === 'POST' && url.pathname.match(/^\/__controller\/configuration\/plugins\/lastfm\/(credentials|authorize\/start|authorize\/complete|disconnect)$/);
      const credentialAction = req.method === 'POST' && url.pathname.match(/^\/__controller\/configuration\/plugins\/(apns|notifications|alexa)\/credentials$/);
      if ((masterRead || masterSave || masterValidate || masterAction || qobuzRelease || credentialAction || restartAction || alexaCheck || displayAction) && !url.search) {
        if (session) session = await ensureAccess(id, session);
        if (!session) { send(res,401,{ok:false,error:'Sign in as an administrator to configure Sonuvi.'}); return true; }
        if (!masterRead && !equal(session.csrf,req.headers['x-csrf-token'])) { send(res,403,{ok:false,error:'CSRF validation failed.'}); return true; }
        const target = '/v1/admin/configuration/master' + (displayAction ? '/display' : alexaCheck ? '/plugins/alexa/check' : restartStatus ? '/restart/status' : restartAction ? '/restart' : credentialAction ? '/plugins/'+credentialAction[1]+'/credentials' : qobuzStatus ? '/plugins/qobuz/account/status' : qobuzRelease ? '/plugins/qobuz/session/release' : masterValidate ? '/validate' : masterAction ? '/plugins/lastfm/'+masterAction[1] : '');
        const body = masterRead ? undefined : await readJson(req);
        // API authorization checks current ownership/revocation, not cached UI role.
        const up = await api(req.method,target,{headers:{authorization:`Bearer ${session.accessToken}`},body});
        send(res,up.status,await up.json()); return true;
      }
      if((url.pathname==='/__controller/devices'&&req.method==='GET')||(deviceRemoval&&req.method==='DELETE')){
        if(session)session=await ensureAccess(id,session);
        if(!session){send(res,401,{ok:false,error:'Sign in to manage devices.'});return true;}
        if(deviceRemoval&&!equal(session.csrf,req.headers['x-csrf-token'])){send(res,403,{ok:false,error:'CSRF validation failed.'});return true;}
        // Saved role is UI information only. The Server checks current admin
        // authority on every request, including after recovery/revocation.
        const target='/v1/admin/devices'+(deviceRemoval?'/'+encodeURIComponent(deviceRemoval[1]):'');
        const up=await api(req.method,target,{headers:{authorization:`Bearer ${session.accessToken}`}});
        const body=await up.json();send(res,up.status,up.ok?body:{ok:false,error:'Administrator authorization is required.'});return true;
      }
      if(url.pathname==='/__controller/local-trust'&&req.method==='GET'){
        if(session)session=await ensureAccess(id,session);
        if(!session){send(res,401,{ok:false,error:'Sign in as the owner before exporting trust.'});return true;}
        const up=await api('GET','/v1/auth/local-trust',{headers:{authorization:`Bearer ${session.accessToken}`}});
        send(res,up.status,up.ok?await up.json():{ok:false,error:'Local trust export requires administrator access and an installed local TLS identity.'});return true;
      }
      if(url.pathname==='/__controller/pairings'&&req.method==='POST'){
        // Browser-originated presentations retain their existing private poll handle.
        if(pairings.size>=128||sessions.size>=512){send(res,429,{ok:false,error:'Controller capacity reached.'});return true;}
        const up=await api('POST','/v1/mobile/pairing/presentations');const p=await up.json();
        if(!up.ok||!p.presentationId||!p.pollToken)throw new Error('pairing unavailable');
        const device={deviceId:'browser-'+crypto.randomUUID(),deviceName:browserDeviceLabel(req.headers['user-agent']),deviceModel:'Web browser'};
        const keys=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
        const message=reversePairingProofMessage({...device,presentationId:p.presentationId,challenge:p.challenge});
        const attestation=await api('POST',`/v1/mobile/pairing/presentations/${encodeURIComponent(p.presentationId)}/attest`,{body:{...device,publicKey:keys.publicKey.export({format:'der',type:'spki'}).toString('base64url'),signature:crypto.sign('sha256',Buffer.from(message),keys.privateKey).toString('base64url'),signatureAlgorithm:'ecdsa-p256-sha256'}});
        const proof=await attestation.json();if(!attestation.ok||proof.status!=='waiting')throw new Error('pairing attestation failed');
        const nonce=random();const expiresAt=Number(p.expiresAt)||Date.parse(p.expiresAt);
        if(!Number.isFinite(expiresAt)||expiresAt<=now())throw new Error('invalid pairing expiry');
        pairings.set(p.presentationId,{pollToken:p.pollToken,nonce,expiresAt,deviceId:device.deviceId,label:String(req.headers['user-agent']||'New browser').replace(/[\x00-\x1f]/g,'').slice(0,160),createdAt:now()});
        const qrPayload={protocol:'now-playing-mobile-reverse-pairing',version:1,baseUrl:p.baseUrl,presentationId:p.presentationId,challenge:p.challenge};
        send(res,201,{ok:true,presentationId:p.presentationId,expiresAt,verificationCode:proof.verificationCode,qrPayload,qrDataUrl:await QRCode.toDataURL(JSON.stringify(qrPayload),{margin:1,width:360})},{'set-cookie':setCookie('sonuvi_controller_pairing',nonce,secure,120)});return true;
      }
      const devicePairing=url.pathname.match(/^\/__controller\/device-pairings\/([\w-]{16,160})(?:\/(approve|reject))?$/);
      if(devicePairing&&((!devicePairing[2]&&req.method==='GET')||(devicePairing[2]&&req.method==='POST'))){
        if(session)session=await ensureAccess(id,session);
        if(!session){send(res,401,{ok:false,error:'Sign in before approving Apple TV.'});return true;}
        let body;
        if(devicePairing[2]){
          if(!equal(session.csrf,req.headers['x-csrf-token'])){send(res,403,{ok:false,error:'CSRF validation failed.'});return true;}
          try{body=await readJson(req);}catch{send(res,400,{ok:false,error:'Invalid device approval.'});return true;}
          if(Object.keys(body).join(',')!=='verificationCode'||typeof body.verificationCode!=='string'||body.verificationCode.length>32){send(res,400,{ok:false,error:'Enter the code displayed by Apple TV.'});return true;}
        }
        const target='/v1/mobile/pairing/presentations/'+devicePairing[1]+(devicePairing[2]?'/'+devicePairing[2]:'');
        const up=await api(req.method,target,{headers:{authorization:`Bearer ${session.accessToken}`},...(body?{body}:{})});
        const result=await up.json();
        send(res,up.status,up.ok?result:{ok:false,error:'Device request expired, was rejected, or the code did not match.'});return true;
      }
      if(url.pathname==='/__controller/pairings/pending'&&req.method==='GET'){
        if(session)session=await ensureAccess(id,session);
        if(!session){send(res,401,{ok:false,error:'Controller pairing required.'});return true;}
        send(res,200,{ok:true,items:[...pairings].map(([presentationId,p])=>({presentationId,label:p.label,createdAt:p.createdAt,expiresAt:p.expiresAt}))},{'set-cookie':controllerCookie(id,secure)});return true;
      }
      const approval=url.pathname.match(/^\/__controller\/pairings\/([\w-]+)\/approve$/);
      if(approval&&req.method==='POST'){
        if(session)session=await ensureAccess(id,session);
        if(!session||!equal(session.csrf,req.headers['x-csrf-token'])){send(res,403,{ok:false,error:'CSRF validation failed.'});return true;}
        if(!pairings.has(approval[1])){send(res,404,{ok:false,error:'Pairing expired.'});return true;}
        let body;try{body=await readJson(req);}catch{send(res,400,{ok:false,error:'Invalid approval.'});return true;}
        if(typeof body.verificationCode!=='string'||body.verificationCode.length>32||Object.keys(body).some(k=>k!=='verificationCode')){send(res,400,{ok:false,error:'Invalid verification code.'});return true;}
        const up=await api('POST',`/v1/mobile/pairing/presentations/${approval[1]}/approve`,{headers:{authorization:`Bearer ${session.accessToken}`},body:{verificationCode:body.verificationCode}});
        send(res,up.status,{ok:up.ok,...(!up.ok?{error:'Code did not match or approval expired.'}:{})},{'set-cookie':controllerCookie(id,secure)});return true;
      }
      const match=url.pathname.match(/^\/__controller\/pairings\/([\w-]+)\/complete$/);
      if(match&&req.method==='GET'){
        const p=pairings.get(match[1]);if(!p||!equal(p.nonce,cookie(req,'sonuvi_controller_pairing'))){send(res,401,{ok:false,error:'Pairing expired.'});return true;}
        const up=await api('GET',`/v1/mobile/pairing/presentations/${match[1]}/complete`,{headers:{'x-mobile-pairing-poll-token':p.pollToken}});const body=await up.json();
        if(!up.ok||body.status!=='approved'){send(res,up.status,{ok:up.ok,status:body.status||'waiting'});return true;}
        if(body.deviceId!==p.deviceId||!body.accessToken||!body.refreshToken)throw new Error('pairing grant mismatch');
        const tokenExpiry=expiresAt(body.expiresAt);
        if(!Number.isFinite(tokenExpiry)||tokenExpiry<=now())throw new Error('invalid session expiry');
        const sessionId=random(),csrf=random();const established={csrf,accessToken:body.accessToken,accessExpiresAt:tokenExpiry,refreshToken:body.refreshToken};sessions.set(sessionId,established);
        // The pairing completion grant already carries a valid durable mobile
        // refresh credential. Do not convert it immediately: an upstream
        // outage during that redundant call must not discard an approved
        // browser grant. Normal lazy renewal handles later access expiry.
        pairings.delete(match[1]);persist();
        send(res,200,{ok:true,status:'approved',csrfToken:csrf,expiresAt:established.accessExpiresAt},{'set-cookie':[controllerCookie(sessionId,secure),setCookie('sonuvi_controller_pairing','',secure,0)]});return true;
      }
      if(['/__controller/logout','/__controller/refresh'].includes(url.pathname)&&req.method==='POST'){
        if(!session||!equal(session.csrf,req.headers['x-csrf-token'])){send(res,403,{ok:false,error:'CSRF validation failed.'});return true;}
        if(url.pathname.endsWith('/logout')){
          // Remove locally before awaiting revocation so concurrent renewal
          // cannot resurrect the browser. Refresh proof works after access expiry.
          sessions.delete(id);persist();let revoked=false;
          try{const up=await api('POST','/v1/mobile/session/logout',{headers:{authorization:`Bearer ${session.accessToken}`,...(session.refreshToken?{'x-mobile-refresh-token':session.refreshToken}:{})}});revoked=up.ok||up.status===401;}catch{}
          send(res,200,{ok:true,revocationConfirmed:revoked,...(!revoked?{warning:'Signed out here; Server-side revocation could not be confirmed.'}:{})},{'set-cookie':setCookie('sonuvi_controller','',secure,0)});
        }
        else {session=await ensureAccess(id,session,{force:true});if(!session){send(res,401,{ok:false,error:'Controller authorization was revoked; pair again.'},{'set-cookie':setCookie('sonuvi_controller','',secure,0)});return true;}send(res,200,{ok:true,expiresAt:session.accessExpiresAt},{'set-cookie':controllerCookie(id,secure)});}return true;
      }
      if(legacy||mobile||browserKey||library||podcastMaintenance){
        if(session)session=await ensureAccess(id,session);
        if(!session){send(res,401,{ok:false,error:'Controller pairing required.'});return true;}
        if(library||podcastMaintenance) {
          if(library&&!validLibraryQuery(url)){send(res,400,{ok:false,error:'Library Health query rejected.'});return true;}
          // The durable administrator verifier, rather than the session's
          // cached UI role, decides whether this browser still has operator
          // authority. A Track Key alone deliberately cannot satisfy this.
          const authority=await api('GET','/v1/admin/devices',{headers:{authorization:`Bearer ${session.accessToken}`}});
          if(!authority.ok){send(res,authority.status===401?401:403,{ok:false,error:'Administrator authorization is required.'});return true;}
        }
        if(mobile && url.pathname.startsWith('/v1/mobile/playlists')) {
          const allowed = url.pathname === '/v1/mobile/playlists' ? ['limit','cursor'] : [];
          const seen = new Set();
          for(const [key,value] of url.searchParams) {
            if(!allowed.includes(key)||seen.has(key)||value.length>2048||/[\x00-\x1f]/.test(value)||(key==='limit'&&(!/^\d+$/.test(value)||Number(value)<1||Number(value)>200))) {send(res,400,{ok:false,error:'Controller query rejected.'});return true;}
            seen.add(key);
          }
        }
        if(legacy&&!validControllerTarget(url.pathname+url.search,req.method)){send(res,400,{ok:false,error:'Controller query rejected.'});return true;}
        let body;
        if(req.method==='POST'){
          if(!equal(session.csrf,req.headers['x-csrf-token'])){send(res,403,{ok:false,error:'CSRF validation failed.'});return true;}
          try{body=await readJson(req,library?20*1024*1024:65536);}catch{send(res,400,{ok:false,error:library?'Invalid Library Health body.':'Invalid controller body.'});return true;}
          if(legacy&&!validControllerBody({method:req.method,pathname:url.pathname,body})){send(res,400,{ok:false,error:'Controller body rejected.'});return true;}
        }
        const headers={authorization:`Bearer ${session.accessToken}`, ...(legacy?{'x-sonuvi-controller-dispatch':'mobile-session'}:{})};
        if(req.headers.range)headers.range=req.headers.range;
        if(url.pathname==='/display/hyperpixel.png' && /^"[a-f0-9]{64}-png"$/.test(req.headers['if-none-match']||''))headers['if-none-match']=req.headers['if-none-match'];
        if((browserKey||library||podcastMaintenance)&&typeof req.headers['x-track-key']==='string')headers['x-track-key']=req.headers['x-track-key'];
        let up=await api(req.method,url.pathname+url.search,{headers,body});
        // An access bearer can expire between the preflight and the upstream
        // request. Renew once; never turn an upstream outage into a logout.
        if(up.status===401){const renewed=await ensureAccess(id,session,{force:true});if(!renewed){send(res,401,{ok:false,error:'Controller authorization was revoked; pair again.'},{'set-cookie':setCookie('sonuvi_controller','',secure,0)});return true;}session=renewed;headers.authorization=`Bearer ${session.accessToken}`;up=await api(req.method,url.pathname+url.search,{headers,body});}
        const out={'cache-control':'private, no-store','x-content-type-options':'nosniff','set-cookie':controllerCookie(id,secure)};
        for(const h of ['content-type','content-length','content-range','accept-ranges'])if(up.headers.has(h))out[h]=up.headers.get(h);
        if(url.pathname==='/display/hyperpixel.png' && up.headers.has('etag'))out.etag=up.headers.get('etag');
        // Re-home authenticated animation URLs to the cookie-protected web origin.
        if(url.pathname==='/v1/mobile/animated-art'&&up.ok){const body=await up.json();if(body.mediaUrl){const media=new URL(body.mediaUrl);if(/^\/v1\/mobile\/animated-art\/media\//.test(media.pathname))body.mediaUrl=expected+media.pathname; }send(res,up.status,body);return true;}
        res.writeHead(up.status,out);if(up.body)await pipeline(Readable.fromWeb(up.body),res);else res.end();return true;
      }
      send(res,404,{ok:false,error:'Unknown controller route.'});return true;
    }catch(error){if(!res.headersSent)send(res,502,{ok:false,error:'Controller upstream request failed.'});else res.destroy();return true;}
  };
}
