/* MILITOPO Participante · R9O cierre responsive/PWA + clasificación 20261011.
   No usamos skipWaiting automático: una carrera activa nunca debe cambiar de versión a mitad de ejecución. */
const BUILD_ID="2.1.95";
const CACHE_NAME=`militopo-v2-participante-${BUILD_ID}`;
const APP_SHELL=[
  "../js/mixed-course.js?v=2.1.36",
  "../../js/v2/data/punch-reviews.js?v=2.1.95",
  "../../js/v2/data/result-labels.js?v=2.1.36",
  "../css/plan-mask.css?v=2.1.90","../js/premium/plan-mask.js?v=2.1.2","./runner-plan.js?v=2.1.35",
  "../js/table-sort.js?v=2.1.84",
  "../../js/v2/maps/mapant-layer.js?v=2.0.78",
  "../../js/v2/maps/runner-marker.js?v=2.0.78",
  "../../css/tactical-gold.css?v=2.1.62",
  "../../js/v2/ui/tactical-gold.js?v=2.0.50",
  "../../assets/tactical-gold/terrain-orienteer.webp",
  "../../assets/tactical-gold/race-ridgeline.webp",
  "../../assets/tactical-gold/field-contours.webp",

  "../../css/premium-transition.css?v=2.1.90",
  "../../js/v2/ui/premium-transition.js?v=2.1.90",
  "../../js/v2/ui/power-menu.js?v=2.0.42",
  "../../js/v2/race/itinerary-analysis-ui.js?v=2.0.42",
  "../../assets/transition/militopo-portrait.webp",
  "../../assets/transition/militopo-landscape.webp",
  // URL dinámica exacta utilizada por runner-history-v2.js.
  "../../js/v2/maps/race-plan-history.js?v=v2-r9m-overzoom-persistente-20261011",
  "../css/orientation-modes.css?v=2.1.84",
  "../js/premium/experience-picker.js?v=2.1.84",
  "../js/premium/navigation-feedback.js?v=2.1.84",
  "../assets/militopo-logo.png",
  "../js/ui/private-support.js?v=2.1.95",
  "../css/private-support.css?v=2.1.95",
  "../js/core/race-facts.js?v=2.0.107",
  "../js/core/race-modes.js?v=2.1.95",
  "../css/race-facts.css?v=2.1.53",
  "./runner-home-v4.js?v=2.1.95","./race-link.js?v=2.1.35",
  // P1.4: imports transitivos exactos; conservar variantes usadas por clientes actuales.
  "../../js/v2/bootstrap.js?v=v2-f3b-recovery-signals-20260924",
  "../../js/v2/bootstrap.js?v=v2-f3b-session-realtimefix-20260923",
  "../../js/v2/bootstrap.js?v=v2-f3a-runner-sessionfix-20260923",
  "../../js/v2/auth/roles.js",

  "../../js/v2/ui/pwa-update.js?v=2.1.58",
  "./","./index.html","./acceso.html","./ramas.html","../../js/v2/auth/auth-ui.js?v=2.1.90","./runner.html","./styles.css","./app.js","./manifest.webmanifest",
  "./runner-r9o-final.css?v=2.1.72",
  "./runner-mode-switch.css?v=2.0.42",
  "../../icons/militopo-192.png?v=r6a1-runner-brand-20261006","../../icons/militopo-512.png?v=r6a1-runner-brand-20261006",
  "../js/results/gps-viewer.js?v=2.1.84","../js/results/race-report.js?v=2.1.36",
  "./runner-analysis.js?v=2.1.95","./runner-history-v2.js?v=2.1.84","./runner-live-loader.js?v=2.1.95","./runner-r9m-responsive.js?v=2.0.78",
  "../../js/v2/firebase-config.js","../../js/v2/firebase-config.js?v=v2-f3a-runner-homefix2-20260923",
  "../../js/v2/bootstrap.js?v=v2-r6b-competicion-one-screen-20261006",
  "../../js/v2/firebase/client.js?v=v2-f3a-runner-homefix2-20260923",
  "../../js/v2/ui/confirm-dialog.js?v=v2-r5e-runner-confirmaciones-20261006",
  "../../js/v2/ui/confirm-dialog.js?v=v2-r6a-carrera-activa-20261006",
  "../../js/v2/race/race-info-ui.js?v=2.0.78",
  "../../assets/tactical-gold/google-maps.png",
  "../../js/v2/profile/personal-profile-ui.js?v=2.1.26",
  "../../js/v2/profile/profile-photo-ui.js?v=v2-r8l-profile-photo-square-20261009",
  // Dependencias exactas de runner.html para iniciar y reanudar offline.
  "../../js/v2/auth/auth-ui.css?v=2.1.84",
  "../../js/v2/auth/end-session.js?v=2.1.70",
  "../../js/v2/data/invitation-inbox.js?v=v2-f3a-runner-homefix2-20260923",
  "../../js/v2/live/runner-session-v2.js?v=v2-f210-close-presence-20261031",
  "../js/live/live-phase2.js?v=v2-f231-sin-archivado-20261102",
  "../../js/v2/maps/race-plan-history.js?v=v2-r7e-runner-coherence-20261008",
  "../../js/v2/live/runner-track-v2.js?v=2.1.95",
  "../../js/v2/live/runner-gps-v2.js?v=2.1.95",
  "../../js/v2/live/runner-resilience-v2.js?v=2.1.93",
  "./runner-controls-v2.js?v=2.1.60",
  "../../js/v2/live/start-authorization.js?v=2.1.93",
  "./runner-race-v2.js?v=2.1.95"
];
/* P1.5: dependencias ESM exactas del corredor. La instalación solo termina
   si también está disponible este grafo del SDK; nunca cachear APIs ni datos.
   Las siete entradas auditadas importan únicamente firebase-app.js entre sí. */
const FIREBASE_SDK_ASSETS=[
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-app-check.js",
  "https://www.gstatic.com/firebasejs/12.19.0/firebase-storage.js"
];
/* P1.8: librerías estáticas del historial, planos y QR; no incluye teselas,
   carreras ni documentos de usuarios. Se mantienen las versiones ya utilizadas. */
const OFFLINE_UI_ASSETS=[
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
  "https://cdn.jsdelivr.net/npm/proj4@2.11.0/dist/proj4.js",
  "https://cdn.jsdelivr.net/npm/geotiff@2.1.4/dist-browser/geotiff.min.js",
  "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js",
  "https://unpkg.com/leaflet@1.9.4/dist/images/layers.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/layers-2x.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png"
];
const VERSIONED_ASSETS=[...FIREBASE_SDK_ASSETS,...OFFLINE_UI_ASSETS];
const VERSIONED_ASSET_URLS=new Set(VERSIONED_ASSETS);
function usableVersionedAsset(response,url){
  if(!response||response.status!==200||response.type==="opaque")return false;
  const mime=(response.headers.get("Content-Type")||"").split(";")[0].trim().toLowerCase();
  if(url.pathname.endsWith(".css"))return mime==="text/css";
  if(url.pathname.endsWith(".png"))return mime==="image/png";
  return /^(?:text|application)\/(?:x-)?(?:javascript|ecmascript)$/.test(mime);
}
// No instalar actualizaciones nuevas durante una carrera activa, incluso con
// la PWA cerrada: runner-resilience-v2 guarda un lock en Cache Storage.
// Descargas limitadas con reintento para no saturar conexiones móviles.
// Una instalación incompleta nunca sustituye a la caché activa.
// Cada ámbito trabaja solo con los recursos de su versión. Las rutas de esta
// lista son públicas y se resuelven sin parámetros de usuario ni de carrera.
const shellName=CACHE_NAME, shellUrls=[...new Set(APP_SHELL.map(p=>new URL(p,self.registration.scope).href))];
const pinned=new Map(Object.entries({
  "../js/premium/navigation-feedback.js?v=2.1.84": "t8K/VlrhjXQWkBxxZjtFsYlnN3NGUU/KKQoIC58PPXE=",
  "./runner-history-v2.js?v=2.1.84": "92EPBXK91ycJRGPgTAmyL6YErndlJ+s5dIHdqbpF/qM=",
  "./runner-r9o-final.css?v=2.1.72": "uFs289/2WZNvu0ozlm7JpUEbUOnnjtOaTffwXZsxuEs=",
  "../../js/v2/data/punch-reviews.js?v=2.1.95": "E9UJcU5v5UhLqZYhFMRE7PXKC+vjlqG/DWfWwPGDcLY=",
  "../js/core/race-modes.js?v=2.1.95": "0CMV2g718XcK7jNvItHH6lu6+X0F7LdyOjqcv8q2lvE=",
  "../css/race-facts.css?v=2.1.53": "uk++JnShMqAFF6xJmp9fifWyZmf9qwqgUlQSRpGUvxo=",
  "./runner-home-v4.js?v=2.1.95": "Phaha8b5wbHmaEUdhQ4zrHKmYMnThL+xRmIca8QS25s=",
  "../../js/v2/ui/pwa-update.js?v=2.1.58": "EGua4WSxWMtgBwCysyMwmr5+Rx7GMYkm1YbcJENlWVU=",
  "./": "fMLunOt3MUzq9ygBS3UlYCMBKqfD3/hpgoWHVGKwwOI=",
  "./index.html": "fMLunOt3MUzq9ygBS3UlYCMBKqfD3/hpgoWHVGKwwOI=",
  "./runner.html": "IFml7xaUXnl6su5GtfdKEJv0JKOij3YqkJjJ5vUT62k=",
  "./runner-analysis.js?v=2.1.95": "ul+RlBQLPWlxyCwE9NH6xMFQibNij+MGDwKXsZ17KKU=",
  "./runner-controls-v2.js?v=2.1.60": "CoegsFph8jFvbrApiqNc7NWUCFABJoqMVPYnG38G0s4=",
  "./runner-live-loader.js?v=2.1.95": "xvb5PgPewxL88a4wGfvbr3lI/qr44CYrN0D275Yd+PM=",
  "../../css/tactical-gold.css?v=2.1.62": "RHbPwK1+qh4U/cU1NRoVa/WddrYxKhgX+7Myj6DPfmA=",
  "../js/ui/private-support.js?v=2.1.95": "nULMW3XPMBy33PPdhDGxUIZabtplZigCSXjId+D8XRY=",
  "../css/private-support.css?v=2.1.95": "0QPinee+xhelgG3UT1b2qf21XFV/TvewMkOp3Vp1caA=",
  "../../css/premium-transition.css?v=2.1.90": "jxCRGof4a1v2NarXMI9rmTqJovoGXjTOOpAJ8eQNOhs=",
  "../../js/v2/ui/premium-transition.js?v=2.1.90": "eDcaw9GkfhepkoUwuWAeaCYsD78EpX0UmaQcwJiwdVQ=",
  "../../js/v2/auth/auth-ui.js?v=2.1.90": "B9jFMI7F0t94+8wZE6azGT9PrO8ZC74mY3dKJpZ7WNM=",
  "../../js/v2/auth/end-session.js?v=2.1.70": "mVm9i6HA3RGDrciT9HX1y13JhkHGWgh4xAJhpFvfRsU=",
  "../js/table-sort.js?v=2.1.84": "Ur/0MXkrTb4agN6hQ0spZ1XIwAgBM6BBAEowPUekotY=",
  "../css/orientation-modes.css?v=2.1.84": "qb1KeSwGRzDWUhIm1ypDtjqKIO6kwtM8VlgSx5MJO7k=",
  "../js/premium/experience-picker.js?v=2.1.84": "6qFoVNXuVTjRs6w+dViwIWq/NrZancZ2Zpa64/6PzZw=",
  "../../js/v2/auth/auth-ui.css?v=2.1.84": "NKoQDWe3c1c/YoN57H+llC76XyrwhRLRBzPlQp3W8ac=",
  "../css/plan-mask.css?v=2.1.90": "SJGj0Uw+iVia4UEEXjzgAqjM7Mnq0I5nONDPvFnKd0Q=",
  "../../js/v2/live/runner-track-v2.js?v=2.1.95": "v4cahRagJx1gtlYv/5GqXweGjWRO+5tTp5JJO2Mte34=",
  "../../js/v2/live/runner-resilience-v2.js?v=2.1.93": "3R+SHrfuV8VsoiU+9hMl6vnRK7I14Z2Ear7ghXg8DBQ=",
  "../../js/v2/live/start-authorization.js?v=2.1.93": "fjOETfCi3z36ANpQc6xQQ+AL5K/mzN7Zs0ES6avuLlY=",
  "./runner-race-v2.js?v=2.1.95": "QEtecxOxb27n45QjOaRIq22DSB4yVLzLIyREm8gIvwY=",
  "../../js/v2/live/runner-gps-v2.js?v=2.1.95": "J9mn5Bycgqw9cIRBVIJxS/MyvqgvFaJRLbSSfUxHCEk="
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

self.addEventListener("install",event=>{event.waitUntil((async()=>{
  if(!(await canActivateMilitopoUpdate()))throw new Error("MILITOPO_UPDATE_DEFERRED_ACTIVE_RACE");
  const cache=await caches.open(CACHE_NAME);
  // Si falla un archivo local, conserva el SW anterior en vez de instalar una PWA parcial.
  await installShell(cache);
  // Pages puede responder 200 con un HTML vacío si la subida fue incompleta.
  // Comprueba las dos entradas del manifiesto antes de activar esta caché.
  for (const path of ["./","./index.html"]) {
    const entry=await cache.match(new URL(path,self.registration.scope).href);
    if (!entry || !(await entry.text()).trim()) {
      throw new Error("MILITOPO_EMPTY_ENTRY:"+path);
    }
  }
  // Si falla una dependencia o su tipo no es válido, queda el SW anterior.
  // Las URL externas llevan versión. Reutiliza una copia válida del corredor si el CDN falla.
  const older=(await caches.keys()).filter(name=>
    /^militopo-v2-participante-\d/.test(name) && name!==CACHE_NAME);
  await Promise.all(VERSIONED_ASSETS.map(async url=>{
    const address=new URL(url);
    for(const name of older){
      const saved=await (await caches.open(name)).match(url);
      if(usableVersionedAsset(saved,address)){await cache.put(url,saved);return;}
    }
    try{
      const response=await fetch(new Request(url,{mode:"cors",credentials:"omit",cache:"reload"}));
      if(!usableVersionedAsset(response,address))throw new Error("Dependencia no disponible: "+url);
      await cache.put(url,response);
    }catch(error){
      if(FIREBASE_SDK_ASSETS.includes(url))throw error;
      // Historial, QR y planos pueden completar su caché al abrir esa función.
    }
  }));
  if(!(await canActivateMilitopoUpdate()))throw new Error("MILITOPO_UPDATE_DEFERRED_ACTIVE_RACE");
  })());});
self.addEventListener("activate",event=>{event.waitUntil((async()=>{
  const names=await caches.keys();
  /* El runner guarda rescates offline en militopo-v2-participante-page-...
     Eso NO es una versión del SW y nunca debe eliminarse en una actualización. */
  await Promise.all(names.filter(name=>
    name.startsWith("militopo-v2-participante-")&&
    !name.startsWith("militopo-v2-participante-page-")&&
    name!==CACHE_NAME
  ).map(name=>caches.delete(name)));
  await self.clients.claim();
})());});
/* P1.2 · El código y la shell de una carrera pertenecen a una misma versión.
   Cache-first SOLO en la caché de ESTE SW: jamás usar CacheStorage.match()
   global ni ignorar ?v= para scripts/CSS. Evita mezclar versiones mientras
   una carrera mantiene bloqueada la actualización del Service Worker. */
const PARTICIPANT_URL=new URL("./",self.registration.scope);
const OFFLINE_PAGES=new Set([
  PARTICIPANT_URL.pathname,
  new URL("./index.html",PARTICIPANT_URL).pathname,
  new URL("./runner.html",PARTICIPANT_URL).pathname
]);
function isParticipantCode(req,url){
  return req.mode==="navigate"||/\.(?:js|css|html?)$/i.test(url.pathname);
}
async function getCurrentBuild(cache,req,url){
  /* Un ?event=... o ?c=... no altera la shell HTML. Se consulta su ruta
     conocida, sin la query, manteniendo intacta la URL real del navegador. */
  if(req.mode==="navigate"&&OFFLINE_PAGES.has(url.pathname)){
    const pathname=new URL(url.href);
    pathname.search="";pathname.hash="";
    return (await cache?.match(req))||(await cache?.match(pathname.href));
  }
  return cache?.match(req,{ignoreSearch:false});
}
function offlineResponse(){
  return new Response("<!doctype html><html lang=es><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>MILITOPO sin conexión</title><body style='background:#0e1912;color:#f4edd9;font:16px system-ui;padding:24px'><h1>Sin conexión</h1><p>No se ha podido recuperar esta página de MILITOPO sin Internet. Conserva los datos de la carrera y vuelve a intentarlo cuando haya conexión.</p></body></html>",{
    status:503,headers:{"Content-Type":"text/html;charset=utf-8"}
  });
}

// F2.11: la activación solo responde a una orden explícita y si ninguna carrera
// activa conserva su bloqueo en Cache Storage. No se elimina ningún dato offline.
async function canActivateMilitopoUpdate() {
  try {
    const cache = await caches.open("militopo-v2-update-guard");
    const scope = self.registration.scope;
    const root = new URL("../../",scope);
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
  if (event.data?.type === "MILITOPO_GET_SW_VERSION") event.source?.postMessage?.({type:"MILITOPO_SW_VERSION",buildId:BUILD_ID,news:BUILD_ID==="2.1.95"?[
    "Los fichajes y el trazado se envían automáticamente al volver la conexión.",
    "Los reintentos continúan al abrir MILITOPO con la misma cuenta.",
    "El histórico muestra directamente tus resultados y los tramos GPS disponibles."
  ]:[],scope:"participante"});
  if(event.data?.type==="MILITOPO_ACTIVATE_UPDATE")event.waitUntil(handleMaintenance(event,true));
  if(event.data?.type==="MILITOPO_VERIFY_SHELL")event.waitUntil(handleMaintenance(event,false));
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
  const req=event.request;
  if(req.method!=="GET")return;
  const url=new URL(req.url);
  const versionedAsset=VERSIONED_ASSET_URLS.has(url.href);
  if(url.origin!==self.location.origin&&!versionedAsset)return;
  event.respondWith((async()=>{
    const cache=await openServingCache(CACHE_NAME);
    const key=url.origin===self.location.origin&&localCode(url);
    if(key)return serveCode(cache,key,req);
    if(isParticipantCode(req,url)||versionedAsset){
      const current=await getCurrentBuild(cache,req,url).catch(()=>undefined);
      if(current)return current;
      try{
        const response=await fetch(new Request(req,versionedAsset?{cache:"no-store",mode:"cors",credentials:"omit"}:{cache:"no-store"}));
        if(response&&response.ok&&response.status!==206&&(!versionedAsset||usableVersionedAsset(response,url))){
          // No guardamos URLs de navegación con parámetros de evento/participante.
          if(req.mode!=="navigate"||!url.search){
            event.waitUntil(storeResponse(cache,req,response));
          }
        }
        return response;
      }catch(_){
        return req.mode==="navigate"?offlineResponse():new Response("",{status:503,statusText:"Offline"});
      }
    }
    /* Imágenes y otros recursos: también limitados a ESTA caché.
       No recuperar assets obsoletos de SW raíz, antiguo o de organizador. */
    const hit=await cache?.match(req).catch(()=>undefined);
    if(hit)return hit;
    try{
      const response=await fetch(req);
      if(response&&response.ok&&response.status!==206){
        event.waitUntil(storeResponse(cache,req,response));
      }
      return response;
    }catch(_){return new Response("",{status:503,statusText:"Offline"});}
  })());
});
