/* MILITOPO Participante · R9O cierre responsive/PWA + clasificación 20261011.
   No usamos skipWaiting automático: una carrera activa nunca debe cambiar de versión a mitad de ejecución. */
const BUILD_ID="2.1.47";
const CACHE_NAME=`militopo-v2-participante-${BUILD_ID}`;
const APP_SHELL=[
  "../js/mixed-course.js?v=2.1.36",
  "../../js/v2/data/punch-reviews.js?v=2.1.36",
  "../../js/v2/data/result-labels.js?v=2.1.36",
  "../css/plan-mask.css?v=2.1.6","../js/premium/plan-mask.js?v=2.1.2","./runner-plan.js?v=2.1.35",
  "../js/table-sort.js?v=2.0.95",
  "../../js/v2/maps/mapant-layer.js?v=2.0.78",
  "../../js/v2/maps/runner-marker.js?v=2.0.78",
  "../../css/tactical-gold.css?v=2.0.78",
  "../../js/v2/ui/tactical-gold.js?v=2.0.50",
  "../../assets/tactical-gold/terrain-orienteer.webp",
  "../../assets/tactical-gold/race-ridgeline.webp",
  "../../assets/tactical-gold/field-contours.webp",

  "../../css/premium-transition.css?v=2.1.43",
  "../../js/v2/ui/premium-transition.js?v=2.1.43",
  "../../js/v2/ui/power-menu.js?v=2.0.42",
  "../../js/v2/race/itinerary-analysis-ui.js?v=2.0.42",
  "../../assets/transition/militopo-portrait.webp",
  "../../assets/transition/militopo-landscape.webp",
  // URL dinámica exacta utilizada por runner-history-v2.js.
  "../../js/v2/maps/race-plan-history.js?v=v2-r9m-overzoom-persistente-20261011",
  "../css/orientation-modes.css?v=2.1.39",
  "../js/premium/experience-picker.js?v=2.1.39",
  "../js/premium/navigation-feedback.js?v=2.1.40",
  "../assets/militopo-logo.png",
  "../js/ui/private-support.js?v=2.1.8",
  "../css/private-support.css?v=2.1.9",
  "../js/core/race-facts.js?v=2.0.107",
  "../js/core/race-modes.js?v=2.1.47",
  "../css/race-facts.css?v=2.1.47",
  "./runner-home-v4.js?v=2.1.47","./race-link.js?v=2.1.35",
  // P1.4: imports transitivos exactos; conservar variantes usadas por clientes actuales.
  "../../js/v2/bootstrap.js?v=v2-f3b-recovery-signals-20260924",
  "../../js/v2/bootstrap.js?v=v2-f3b-session-realtimefix-20260923",
  "../../js/v2/bootstrap.js?v=v2-f3a-runner-sessionfix-20260923",
  "../../js/v2/auth/roles.js",

  "../../js/v2/ui/pwa-update.js?v=2.1.39",
  "./","./index.html","./acceso.html","./ramas.html","../../js/v2/auth/auth-ui.js?v=2.1.24","./runner.html","./styles.css","./app.js","./manifest.webmanifest",
  "./runner-r9o-final.css?v=2.1.28",
  "./runner-mode-switch.css?v=2.0.42",
  "../../icons/militopo-192.png?v=r6a1-runner-brand-20261006","../../icons/militopo-512.png?v=r6a1-runner-brand-20261006",
  "../js/results/gps-viewer.js?v=2.1.27","../js/results/race-report.js?v=2.1.36",
  "./runner-analysis.js?v=2.1.36","./runner-history-v2.js?v=2.1.36","./runner-live-loader.js?v=2.1.35","./runner-r9m-responsive.js?v=2.0.78",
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
  "../../js/v2/auth/auth-ui.css?v=2.1.24",
  "../../js/v2/auth/end-session.js",
  "../../js/v2/data/invitation-inbox.js?v=v2-f3a-runner-homefix2-20260923",
  "../../js/v2/live/runner-session-v2.js?v=v2-f210-close-presence-20261031",
  "../js/live/live-phase2.js?v=v2-f231-sin-archivado-20261102",
  "../../js/v2/maps/race-plan-history.js?v=v2-r7e-runner-coherence-20261008",
  "../../js/v2/live/runner-track-v2.js?v=2.0.92",
  "../../js/v2/live/runner-gps-v2.js?v=v2-lote2-gps-20261109",
  "../../js/v2/live/runner-resilience-v2.js?v=v2-i4-safe-update-guard-20260928",
  "./runner-controls-v2.js?v=2.1.35",
  "../../js/v2/live/start-authorization.js?v=2.1.23",
  "./runner-race-v2.js?v=2.1.35"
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
async function installShell(cache,paths){
  const pending=[...new Set(paths)];
  async function download(){
    while(pending.length){
      const path=pending.shift();
      for(let attempt=0;;attempt++){
        try{
          const url=new URL(path,self.registration.scope);
          const response=await fetch(url.href,{cache:"no-store"});
          if(!response.ok||response.status===206)throw Error(path);
          if(path==="./"||path==="./index.html"||path==="./runner.html"){
            if(!(await response.clone().text()).includes('data-release="'+BUILD_ID+'"'))throw Error("Versión incompleta "+path);
          }
          if(/\.(js|css)$/.test(url.pathname)&&/text\/html/i.test(response.headers.get("content-type")||""))throw Error(path);
          if(/\.(js|css)$/.test(url.pathname)&&url.searchParams.get("v")===BUILD_ID &&
             !(await response.clone().text()).trim())throw Error("Archivo vacío "+path);
          await cache.put(url.href,response);
          break;
        }catch(error){
          if(attempt>=2)throw error;
          await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
        }
      }
    }
  }
  await Promise.all(Array.from({length:6},download));
}

self.addEventListener("install",event=>{event.waitUntil((async()=>{
  if(!(await canActivateMilitopoUpdate()))throw new Error("MILITOPO_UPDATE_DEFERRED_ACTIVE_RACE");
  const cache=await caches.open(CACHE_NAME);
  // Si falla un archivo local, conserva el SW anterior en vez de instalar una PWA parcial.
  await installShell(cache,APP_SHELL);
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
  if (event.data?.type === "MILITOPO_GET_SW_VERSION") event.source?.postMessage?.({type:"MILITOPO_SW_VERSION",buildId:BUILD_ID,news:BUILD_ID==="2.1.47"?[
    "Busca por modalidad y fichaje en Mis carreras. Consulta tu rendimiento en Lineal, Orden libre, Score y Mixta.",
    "El asistente recuerda el zoom por recorrido y distingue el guardado local de la sincronización."
  ]:[],scope:"participante"});
  if (event.data?.type === "MILITOPO_ACTIVATE_UPDATE") {
    event.waitUntil(canActivateMilitopoUpdate().then(ok=>ok?self.skipWaiting():undefined));
  }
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
