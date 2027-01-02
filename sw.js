/* MILITOPO PWA · FASE I1 · caché/versionado seguro.
   Objetivo: una versión activa permanece inmutable mientras está controlando la app.
   Las nuevas versiones se instalan en segundo plano y solo sustituyen a la anterior
   cuando el navegador puede activar el nuevo Service Worker con seguridad. */
const BUILD_ID="2.1.95";
const CACHE_PREFIX="militopo-v2-pwa-";
const RUNTIME_PREFIX="militopo-v2-pwa-runtime-";
const CACHE_NAME=`${CACHE_PREFIX}${BUILD_ID}`;
const RUNTIME_CACHE=`${RUNTIME_PREFIX}${BUILD_ID}`;

/* I4 · Guardia de actualización durante carrera activa.
   runner-resilience-v2 escribe este lock en Cache Storage. Si un nuevo SW se
   descarga mientras una carrera está EN CARRERA, su instalación se rechaza
   de forma deliberada. Así, incluso si el corredor cierra completamente la PWA,
   la siguiente apertura conserva la versión que inició la carrera. */
/* Rutas EXACTAS que carga index.html o sus imports directos. No mezclar queries de otras fases. */
const APP_SHELL=[
  "./js/v2/maps/mapant-layer.js?v=2.0.78",
  "./js/v2/maps/runner-marker.js?v=2.0.78",
  "./css/tactical-gold.css?v=2.1.62",
  "./assets/tactical-gold/google-maps.png",
  "./js/v2/ui/tactical-gold.js?v=2.0.50",
  "./assets/tactical-gold/terrain-orienteer.webp",
  "./assets/tactical-gold/race-ridgeline.webp",
  "./assets/tactical-gold/field-contours.webp",
  "./orientacion/assets/militopo-logo.png",

  "./css/premium-transition.css?v=2.1.90",
  "./js/v2/ui/premium-transition.js?v=2.1.90",
  "./assets/transition/militopo-portrait.webp",
  "./assets/transition/militopo-landscape.webp",
  // P1.4: imports transitivos exactos; conservar variantes usadas por clientes actuales.
  "./js/v2/bootstrap.js?v=v2-f3b-recovery-signals-20260924",
  "./js/v2/bootstrap.js?v=v2-f3b-session-realtimefix-20260923",
  "./js/v2/profile/profile-photo-ui.js?v=v2-r8l-profile-photo-square-20261009",

  "./",
  "./index.html",
  "./js/v2/ui/pwa-update.js?v=2.1.58",
  "./styles.css?v=2.1.84",
  "./app.js?v=2.1.84",
  "./manifest.webmanifest",
  "./icons/militopo-192.png",
  "./icons/militopo-512.png",
  "./icons/militopo-startup-1536.png",
  "./icons/militopo-startup-circle-1536.png",
  "./icons/militopo-startup-premium-2048x3072.jpg",
  "./js/v2/firebase-config.js",
  "./js/v2/bootstrap.js",
  "./js/v2/ui/connectivity-status.js?v=v2-j1a-connectivity-no-spam-20261001",
  "./js/v2/ui/confirm-dialog.js?v=v2-r5a1-confirmaciones-20261005",
  "./js/v2/firebase/client.js?v=v2-f3a-runner-homefix2-20260923",
  "./js/v2/auth/roles.js",
  "./js/v2/auth/auth-ui.css?v=2.1.84",
  "./js/v2/data/classification-export.js?v=2.0.39",
  "./js/v2/auth/end-session.js?v=2.1.70",
  "./acceso.html",
  "./js/v2/auth/auth-ui.js?v=2.1.90",
  "./js/v2/data/invitation-inbox.js?v=v2-r5e4-rechazo-servidor-20261006",
  "./js/v2/maps/race-plan-history.js?v=v2-h4-1-runner-map-parity-20260925",
  "./js/v2/live/runner-dashboard.js?v=2.1.72",
  "./js/v2/live/runner-track-v2.js?v=2.1.95",
  "./js/v2/live/runner-gps-v2.js?v=2.1.95",
  "./js/v2/live/runner-resilience-v2.js?v=2.1.93",
  "./js/v2/live/runner-controls-v2.js?v=2.0.78",
  "./js/v2/live/start-authorization.js?v=2.1.93",
  "./js/v2/live/runner-race-v2.js?v=2.1.95"
];

/* Librerías externas útiles offline. Son opcionales durante install: si un CDN falla,
   no impedimos instalar la versión local, pero se intentarán cachear de nuevo al usarlas. */
const FIREBASE_SDK_ASSETS=[
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-app-check.js"
];
const REMOTE_ASSETS=[
  ...FIREBASE_SDK_ASSETS,
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  "https://cdnjs.cloudflare.com/ajax/libs/proj4js/2.9.0/proj4.js",
  "https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js",
  "https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/FileSaver.js/2.0.5/FileSaver.min.js",
  "https://cdn.jsdelivr.net/npm/qrcode@1.5.1/build/qrcode.min.js",
  "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"
];
/* El SW raíz NO debe responder por la subapp /orientacion/.
   En la primera visita debe llegar a red para obtener orientacion/index.html;
   después orientacion/sw.js, con scope más específico, será su único controlador. */
const ORIENTATION_SCOPE_PATH=new URL("./orientacion/", self.registration.scope).pathname;

const TRUSTED_RUNTIME_ORIGINS=new Set([
  "https://www.gstatic.com","https://unpkg.com","https://cdnjs.cloudflare.com","https://cdn.sheetjs.com","https://cdn.jsdelivr.net",
  "https://tile.openstreetmap.org","https://www.ign.es","https://mapant.es","https://raster.trailmap.fi"
]);

async function cacheRemote(cache,url){
  try{
    const target=new URL(url);
    const firebase=target.origin==="https://www.gstatic.com";
    let r;
    try{r=await fetch(new Request(url,{mode:"cors",cache:"reload"}));}
    catch(_){
      /* Un módulo ESM de Firebase no puede recuperarse offline desde una respuesta opaque. */
      if(firebase)return;
      r=await fetch(new Request(url,{mode:"no-cors",cache:"reload"}));
    }
    if(cacheableResponse(r)&&(!firebase||(r.ok&&r.type!=="opaque")))await cache.put(url,r.clone());
  }catch(_){}
}
async function trimCache(name,max=450){
  try{const c=await caches.open(name),keys=await c.keys();await Promise.all(keys.slice(0,Math.max(0,keys.length-max)).map(k=>c.delete(k)));}catch(_){}
}
async function matchIn(name,req){try{return await (await caches.open(name)).match(req,{ignoreSearch:false});}catch(_){return undefined;}}
function isAppCode(url,req){
  if(req.mode==="navigate")return true;
  if(url.origin!==self.location.origin)return false;
  return /\.(?:js|css|html?)$/i.test(url.pathname)||url.pathname.endsWith("/MILITOPO-V2/");
}

// Cada ámbito trabaja solo con los recursos de su versión. Las rutas de esta
// lista son públicas y se resuelven sin parámetros de usuario ni de carrera.
const shellName=CACHE_NAME, shellUrls=[...new Set(APP_SHELL.map(p=>new URL(p,self.registration.scope).href))];
const pinned=new Map(Object.entries({
  "./js/v2/live/runner-dashboard.js?v=2.1.72": "yFRDeh0lmi2U2+dF4snIxQ1vAS2Ml69btY1a34bDP9U=",
  "./": "09HjW52nV0NkImf0yp+fPMXoWCTMu7msjiDP5dW6xLc=",
  "./index.html": "09HjW52nV0NkImf0yp+fPMXoWCTMu7msjiDP5dW6xLc=",
  "./js/v2/ui/pwa-update.js?v=2.1.58": "EGua4WSxWMtgBwCysyMwmr5+Rx7GMYkm1YbcJENlWVU=",
  "./css/tactical-gold.css?v=2.1.62": "RHbPwK1+qh4U/cU1NRoVa/WddrYxKhgX+7Myj6DPfmA=",
  "./css/premium-transition.css?v=2.1.90": "jxCRGof4a1v2NarXMI9rmTqJovoGXjTOOpAJ8eQNOhs=",
  "./js/v2/ui/premium-transition.js?v=2.1.90": "eDcaw9GkfhepkoUwuWAeaCYsD78EpX0UmaQcwJiwdVQ=",
  "./js/v2/auth/end-session.js?v=2.1.70": "mVm9i6HA3RGDrciT9HX1y13JhkHGWgh4xAJhpFvfRsU=",
  "./js/v2/auth/auth-ui.js?v=2.1.90": "B9jFMI7F0t94+8wZE6azGT9PrO8ZC74mY3dKJpZ7WNM=",
  "./styles.css?v=2.1.84": "r9PSZfUzJvloPa/txhxjj+GxPuj/DFrPZg3ARnFQ++4=",
  "./app.js?v=2.1.84": "XwEmTcBdGUfOQOAcZYokrIY7mA5Hz4s4rUuT5NGZoss=",
  "./js/v2/auth/auth-ui.css?v=2.1.84": "NKoQDWe3c1c/YoN57H+llC76XyrwhRLRBzPlQp3W8ac=",
  "./js/v2/live/runner-track-v2.js?v=2.1.95": "v4cahRagJx1gtlYv/5GqXweGjWRO+5tTp5JJO2Mte34=",
  "./js/v2/live/runner-resilience-v2.js?v=2.1.93": "3R+SHrfuV8VsoiU+9hMl6vnRK7I14Z2Ear7ghXg8DBQ=",
  "./js/v2/live/start-authorization.js?v=2.1.93": "fjOETfCi3z36ANpQc6xQQ+AL5K/mzN7Zs0ES6avuLlY=",
  "./js/v2/live/runner-race-v2.js?v=2.1.95": "Zf9I4gGQcDdCzOCm+ujENAvK0GbXfj/MRSlRhNjwWPQ=",
  "./js/v2/live/runner-gps-v2.js?v=2.1.95": "J9mn5Bycgqw9cIRBVIJxS/MyvqgvFaJRLbSSfUxHCEk="
}).map(([p,h])=>[new URL(p,self.registration.scope).href,h]));
const codeUrls=shellUrls.filter(u=>/\.(?:js|css|html?)$|\/$/.test(new URL(u).pathname));
const canonicalCode=new Map(codeUrls.map(u=>[new URL(u).pathname,u]));
const receiptUrl=new URL("./__shell_checks__/"+BUILD_ID,self.registration.scope).href;
let receiptTask;
async function receipt(cache){
  if(!cache)return {};
  if(!receiptTask)receiptTask=cache.match(receiptUrl).then(r=>r?r.json():{}).catch(()=>({}));
  return receiptTask;
}
async function fingerprint(response,url,expected){
  if(!response?.ok||response.status===206)throw Error("Respuesta incompleta");
  const path=new URL(url).pathname,type=response.headers.get("content-type")||"";
  const code=/\.(?:js|css)$/.test(path);
  const text=await response.clone().text();
  if(!text.trim()||(code&&(/text\/html/i.test(type)||/^\s*<(?:!doctype|html)/i.test(text))))throw Error("Recurso no válido");
  if((path.endsWith("/")||/\/(?:index|centro|runner)\.html$/.test(path))&&!text.includes('data-release="'+BUILD_ID+'"'))
    throw Error("Entrada de otra versión");
  const bytes=new TextEncoder().encode(text.replace(/\r\n?/g,"\n"));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  const actual=btoa(String.fromCharCode(...new Uint8Array(hash)));
  if(expected&&expected!==actual)throw Error("Archivo de otra versión");
  return actual;
}
async function shellDownload(url){
  const control=new AbortController(),timer=setTimeout(()=>control.abort(),16000);
  try{
    const response=await fetch(url,{cache:"no-store",signal:control.signal});
    if(!response.ok||response.status===206||response.redirected)throw Error("Descarga incompleta");
    return response;
  }finally{clearTimeout(timer)}
}
async function inGroups(items,job){
  const queue=items.slice();
  let failed;
  async function next(){
    while(queue.length&&!failed){
      try{await job(queue.shift())}catch(e){failed=e}
    }
  }
  await Promise.all(Array.from({length:6},next));
  if(failed)throw failed;
}
async function installShell(cache){
  const hashes={};
  await inGroups(shellUrls,async url=>{
    for(let i=0;;i++){
      try{
        const res=await shellDownload(url);
        if(codeUrls.includes(url))hashes[url]=await fingerprint(res,url,pinned.get(url));
        else if((await res.clone().blob()).size===0)throw Error("Recurso vacío");
        await cache.put(url,res);
        return;
      }catch(err){
        if(i===2)throw err;
        await new Promise(ok=>setTimeout(ok,500*(i+1)));
      }
    }
  });
  await cache.put(receiptUrl,new Response(JSON.stringify(hashes),{headers:{"Content-Type":"application/json"}}));
  receiptTask=Promise.resolve(hashes);
}
function localCode(url){
  const canonical=canonicalCode.get(url.pathname);
  return canonical&&(codeUrls.includes(url.href)?url.href:canonical);
}
async function verifiedCode(cache,url,stats){
  const expected=pinned.get(url)||(await receipt(cache))[url];
  async function read(key){
    if(!cache)return null;
    try{
      const hit=await cache.match(key);
      if(hit){await fingerprint(hit,url,expected);return hit}
    }catch(_){}
    return null;
  }
  const hit=await read(url);
  if(hit)return hit;
  // Si faltan los datos de validación, no mezclar con una publicación posterior.
  if(!expected)throw Error("Falta la referencia de esta versión");
  let restored;
  if(pinned.has(url)){
    for(const [key,hash] of pinned){
      if(key!==url&&hash===expected&&(restored=await read(key)))break;
    }
  }
  if(!restored){
    restored=await shellDownload(url);
    await fingerprint(restored,url,expected);
  }
  if(cache){
    try{await cache.put(url,restored.clone())}catch(e){if(stats)throw e}
  }
  if(stats)stats.repaired++;
  return restored;
}
async function serveCode(cache,key,req){
  try{return await verifiedCode(cache,key)}
  catch(_){
    if(req.mode!=="navigate")return new Response("",{status:503,headers:{"Cache-Control":"no-store"}});
    return new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MILITOPO</title><body style="background:#07110b;color:#f5f1e6;font:17px/1.5 system-ui;margin:12vh 8vw"><small style="color:#f3d787">MILITOPO · ORIENTACIÓN</small><h2>No se pudo verificar esta pantalla</h2><p>Comprueba la conexión y vuelve a intentarlo. Conserva la aplicación y sus datos.</p><button style="background:#f3d787;padding:14px 22px;border:none;border-radius:12px;font:inherit" onclick="location.reload()">Reintentar</button></body></html>`,{status:503,headers:{"Content-Type":"text/html;charset=UTF-8","Cache-Control":"no-store"}});
  }
}
let auditTask;
function auditShell(){
  if(!auditTask)auditTask=(async()=>{
    const cache=await caches.open(shellName),stats={repaired:0};
    await inGroups(codeUrls,url=>verifiedCode(cache,url,stats));
    return stats;
  })().finally(()=>{auditTask=null});
  return auditTask;
}
async function handleMaintenance(event,activate){
  const send=(status,extra={})=>event.ports?.[0]?.postMessage({status,buildId:BUILD_ID,...extra});
  try{
    if(!(await canActivateMilitopoUpdate()))return send("race");
    const stats=await auditShell();
    if(!(await canActivateMilitopoUpdate()))return send("race");
    if(activate)await self.skipWaiting();
    send("ok",stats);
  }catch(_){send("incomplete")}
}

self.addEventListener("install",event=>{
  /* I4: si existe una carrera activa, ni siquiera instalamos la nueva versión.
     Si no existe, la nueva versión se instala y queda en espera hasta que el
     navegador pueda activarla de forma segura o el cliente lo solicite manualmente. */
  event.waitUntil((async()=>{
    if(!(await canActivateMilitopoUpdate()))throw new Error("MILITOPO_UPDATE_DEFERRED_ACTIVE_RACE");
    const cache=await caches.open(CACHE_NAME);
    const runtime=await caches.open(RUNTIME_CACHE);
    /* El núcleo local sí es obligatorio. Si falta un archivo, no activamos una shell incompleta. */
    await installShell(cache);
    /* I2: dependencias remotas (incluido Firebase SDK) viven en el cache runtime que
       realmente consulta el fetch handler. Así un dispositivo que ya abrió MILITOPO
       online puede volver a arrancar el núcleo V2 sin descargar gstatic de nuevo. */
    await Promise.allSettled(REMOTE_ASSETS.map(u=>cacheRemote(runtime,u)));
    /* No se usa skipWaiting() automáticamente. Esto evita sustituir al SW activo
       durante una sesión abierta. La activación manual compatible se conserva abajo. */
  if(!(await canActivateMilitopoUpdate()))throw new Error("MILITOPO_UPDATE_DEFERRED_ACTIVE_RACE");
  })());
});

self.addEventListener("activate",event=>event.waitUntil((async()=>{
  if(self.registration.navigationPreload)try{await self.registration.navigationPreload.disable();}catch(_){}
  const keys=await caches.keys();
  await Promise.all(keys.filter(k=>(k.startsWith(CACHE_PREFIX)||k.startsWith(RUNTIME_PREFIX))&&k!==CACHE_NAME&&k!==RUNTIME_CACHE).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));

/* Se conserva el mensaje de activación manual por compatibilidad con clientes antiguos. */

// F2.11: la activación solo responde a una orden explícita y si ninguna carrera
// activa conserva su bloqueo en Cache Storage. No se elimina ningún dato offline.
async function canActivateMilitopoUpdate() {
  try {
    const cache = await caches.open("militopo-v2-update-guard");
    const scope = self.registration.scope;
    const root = scope.includes("/orientacion/") ? scope.slice(0,scope.indexOf("orientacion/")) : scope;
    for (const path of ["__militopo_active_race_lock__", "orientacion/participante/__militopo_active_race_lock__"]) {
      const response = await cache.match(new URL(path,root).href);
      if (!response) continue;
      const lock = await response.json();
      const age = Date.now() - Number(lock?.updatedAt || 0);
      if (age >= 0 && age <= 36*3600000 &&
          ["racing","started"].includes(String(lock?.status || "").toLowerCase()) && lock.eventId && lock.runId) return false;
    }
    return true;
  } catch (_) { return false; }
}
self.addEventListener("message",event=>{
  const data=event.data||{};
  if(event.data?.type==="MILITOPO_ACTIVATE_UPDATE")event.waitUntil(handleMaintenance(event,true));
  if(event.data?.type==="MILITOPO_VERIFY_SHELL")event.waitUntil(handleMaintenance(event,false));
  if(data.type==="MILITOPO_GET_SW_VERSION")event.source?.postMessage?.({type:"MILITOPO_SW_VERSION",buildId:BUILD_ID,news:BUILD_ID==="2.1.95"?[
    "Los fichajes y el trazado se envían automáticamente al volver la conexión.",
    "Los reintentos continúan al abrir MILITOPO con la misma cuenta.",
    "El histórico muestra directamente tus resultados y los tramos GPS disponibles."
  ]:[],scope:"root"});
});

// Lote 1: el almacenamiento es opcional al servir red; nunca cachear errores HTTP.
function cacheableResponse(response) {
  return !!response && ((response.ok && response.status !== 206) || response.type === "opaque");
}
async function openServingCache(name) {
  try { return await caches.open(name); } catch (_) { return null; }
}
async function storeResponse(cache, request, response) {
  if (!cache || !cacheableResponse(response)) return false;
  try { await cache.put(request, response.clone()); return true; } catch (_) { return false; }
}

self.addEventListener("fetch",event=>{
  const req=event.request;if(req.method!=="GET")return;
  const url=new URL(req.url);
  if(url.origin===self.location.origin&&url.pathname.endsWith("/orientacion/recorridos.json"))return;
  /* I2: Firebase SDK 12.19.0 se cachea como dependencia versionada. */
  const same=url.origin===self.location.origin,isRemote=TRUSTED_RUNTIME_ORIGINS.has(url.origin);
  if(!same&&!isRemote)return;

  /* CRÍTICO I1.3: no servir nunca la shell raíz dentro de /orientacion/.
     Si no hay todavía SW específico de Orientación, la petición irá a red.
     Cuando lo haya, el navegador elegirá automáticamente ese scope más específico. */
  if(same&&url.pathname.startsWith(ORIENTATION_SCOPE_PATH)){
    // El logo también pertenece a la transición de la raíz. No interceptar
    // páginas, scripts ni otros recursos de los ámbitos de Orientación.
    if(req.mode!=="navigate" && url.pathname===ORIENTATION_SCOPE_PATH+"assets/militopo-logo.png" && !url.search)
      event.respondWith(matchIn(CACHE_NAME,req).then(hit=>hit||fetch(req)));
    return;
  }

  event.respondWith((async()=>{
    const cacheName=same?CACHE_NAME:RUNTIME_CACHE;
    const cache=await openServingCache(cacheName);
    const key=url.origin===self.location.origin&&localCode(url);
    if(key)return serveCode(cache,key,req);
    const isNav=same&&req.mode==="navigate";

    /* I1: el código de una versión activa es INMUTABLE. Cache-first sin revalidar.
       La siguiente versión vive en otro cache y no se mezcla con esta. */
    if(same&&isAppCode(url,req)){
      const hit=await matchIn(CACHE_NAME,req);
      if(hit)return hit;
      const shellRoot=new URL("./",self.registration.scope).pathname;
      const shellIndex=new URL("./index.html",self.registration.scope).pathname;
      if(isNav&&(url.pathname===shellRoot||url.pathname===shellIndex)){
        const shell=(await matchIn(CACHE_NAME,new Request("./index.html")))||(await matchIn(CACHE_NAME,new Request("./")));
        if(shell)return shell;
      }
      try{
        const r=await fetch(new Request(req,{cache:"no-store"}));
        if(r&&r.ok&&r.status!==206)await storeResponse(cache,req,r);
        return r;
      }catch(_){
        if(isNav)return new Response("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>MILITOPO offline</title><body style='background:#0a0e0a;color:#f5e6c8;font-family:monospace;padding:24px'><h1>MILITOPO sin cobertura</h1><p>La aplicación no pudo cargar su shell local. Vuelve a conectar una vez para completar la instalación offline.</p></body>",{headers:{"Content-Type":"text/html;charset=utf-8"}});
        return new Response("",{status:503,statusText:"Offline"});
      }
    }

    /* Assets no ejecutables y recursos remotos: cache-first + refresco no bloqueante. */
    const hit=await matchIn(cacheName,req);
    if(hit){
      event.waitUntil(fetch(req).then(r=>storeResponse(cache,req,r)).catch(()=>{}));
      return hit;
    }
    try{
      const r=await fetch(req);
      if(cacheableResponse(r))event.waitUntil(storeResponse(cache,req,r).then(saved=>saved&&!same?trimCache(RUNTIME_CACHE):undefined));
      return r;
    }catch(_){return new Response("",{status:503,statusText:"Offline"});}
  })());
});
