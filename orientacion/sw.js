/* MILITOPO Orientación · FASE I1 · caché/versionado seguro. */
const BUILD_ID="2.1.53";
const CACHE_PREFIX="militopo-v2-orientacion--r2b";
const RUNTIME_PREFIX="militopo-v2-orientacion-runtime-";
const MILITOPO_CACHE=`${CACHE_PREFIX}${BUILD_ID}`;
const RUNTIME_CACHE=`${RUNTIME_PREFIX}${BUILD_ID}`;

/* Rutas EXACTAS cargadas por orientacion/index.html y js/app.js. */
const CORE_ASSETS=[
  "./js/mixed-course.js?v=2.1.36",
  "../js/v2/data/punch-reviews.js?v=2.1.53",
  "../js/v2/data/result-labels.js?v=2.1.36",
  "./css/plan-mask.css?v=2.1.6",
  "./js/premium/plan-mask.js?v=2.1.2",
  "./js/premium/plan-mask-editor.js?v=2.1.6",
  "./js/table-sort.js?v=2.0.95",
  "../js/v2/maps/mapant-layer.js?v=2.1.5",
  "../js/v2/maps/runner-marker.js?v=2.0.78",
  "../css/tactical-gold.css?v=2.0.78",
  "../js/v2/ui/tactical-gold.js?v=2.0.50",
  "../assets/tactical-gold/terrain-orienteer.webp",
  "../assets/tactical-gold/race-ridgeline.webp",
  "../assets/tactical-gold/field-contours.webp",
  "../css/premium-transition.css?v=2.1.43",
  "../js/v2/ui/premium-transition.js?v=2.1.43",
  "../js/v2/ui/power-menu.js?v=2.0.42",
  "../assets/transition/militopo-portrait.webp",
  "../assets/transition/militopo-landscape.webp",
  // P1.4: imports transitivos exactos; conservar variantes usadas por clientes actuales.
  "../js/v2/bootstrap.js?v=v2-f3b-recovery-signals-20260924",
  "../js/v2/race/race-info-ui.js?v=2.0.78",
  "../assets/tactical-gold/google-maps.png",
  "../js/v2/profile/personal-profile-ui.js?v=2.1.26",
  "../js/v2/profile/profile-photo-ui.js?v=v2-r8l-profile-photo-square-20261009",
  "../js/v2/profile/profile-photo-ui.js?v=v2-r8l-profile-lines-20261009",

  "./",
  "./index.html",
  "./centro.html?v=2.1.53&militopo_mode=organizer",
  "../js/v2/ui/pwa-update.js?v=2.1.52",
  "../js/v2/ui/confirm-dialog.js?v=v2-r5a1-confirmaciones-20261005",
  "./css/styles.css?v=v2-r8e-help-center-20261009",
  "./css/r1-shell.css?v=2.1.27",
  "./css/r2-map-workspace.css?v=2.1.42",
  "./css/r9o-final-polish.css?v=r9o-final-20261011",
  "./css/premium-base.css?v=premium-p0a-20261011",
  "./css/premium-home.css?v=2.1.48",
  "./css/orientation-modes.css?v=2.1.52",
  "./css/premium-builder.css?v=2.1.53",
  "./js/results/gps-viewer.js?v=2.1.27",
  "./js/results/race-report.js?v=2.1.36",
  "./js/app.js?v=2.1.52",
  "./js/premium/package-flow.js?v=2.1.46",
  "./js/ui/r1-shell.js?v=2.1.42",
  "./js/ui/r8-super-admin.js?v=2.1.8",
  "./js/ui/r2-map-workspace.js?v=2.1.42",
  "./js/premium/premium-core.js?v=premium-p0a-20261011",
  "./js/premium/premium-bridge.js?v=militopo-r5a-analisis-comparativo-20261019",
  "./js/premium/mixed-editor.js?v=2.1.34",
  "./js/premium/premium-builder.js?v=2.1.53",
  "./js/premium/punch-workshop.js?v=2.1.10",
  "./js/premium/classic-finish.js?v=2.1.36",
  "./css/classic-finish.css?v=2.1.11",
  "./js/pdf/runner-print.js?v=2.1.52",
  "./js/premium/classic-cards.js?v=2.1.52",
  "./js/premium/punch-catalog.js?v=2.1.10",
  "./js/ui/private-support.js?v=2.1.8",
  "./css/private-support.css?v=2.1.9",
  "./js/core/race-facts.js?v=2.0.107",
  "./js/core/race-modes.js?v=2.1.53",
  "./css/race-facts.css?v=2.1.53",
  "./js/premium/premium-home.js?v=2.1.53",
  "./js/premium/start-grid.js?v=2.1.48",
  "./js/premium/organizer-profile-data.js?v=2.1.53",
  "./js/premium/experience-picker.js?v=2.1.39",
  "./js/premium/navigation-feedback.js?v=2.1.40",
  "./assets/militopo-logo.png",
  "./js/premium/orientation-modes.js?v=2.1.52",
  "./js/config/iof-symbols-baked.js?v=2.0.103",
  "./js/config/iof-catalogue-published.js?v=2.0.103",
  "./js/config/iof-g-editor.js?v=2.1.52",
  "./js/core/app-main.js?v=2.1.52",
  "./js/premium/field-gps.js?v=2.1.33",
  "./js/premium/field-operations.js?v=2.1.48",
  "./js/premium/field-store.js?v=2.1.48",
  "./css/field-operations.css?v=2.1.48",
  "./js/pdf/pdf-professional.js?v=2.1.36",
  "./js/results/results-v16.js?v=militopo-r5b-utm-atak-20261019",
  "./js/results/results-classification-fix.js?v=2.0.26",
  "./js/config/plan-assets.js?v=v77-reset-seguro-wakelock-20260919",
  "./js/vendor/qr.js?v=modular-fase2",
  "./maps/index.json",
  "../manifest.webmanifest",
  "../icons/militopo-192.png",
  "../icons/militopo-512.png",
  "../icons/militopo-startup-premium-2048x3072.jpg",
  "../js/v2/firebase-config.js",
  "../js/v2/bootstrap.js",
  "../js/v2/ui/connectivity-status.js?v=v2-j1a-connectivity-no-spam-20261001",
  "../js/v2/firebase/client.js?v=v2-f3a-runner-homefix2-20260923",
  "../js/v2/auth/roles.js",
  "../js/v2/auth/auth-ui.css?v=2.1.24",
  "../js/v2/data/classification-export.js?v=2.1.36",
  "../js/v2/auth/end-session.js",
  "../js/v2/auth/auth-ui.js?v=2.1.24",
  "../js/v2/auth/organizer-guard.js?v=v2-r5a1-runner-routing-20261005",
  "../js/v2/data/invitations.js?v=2.1.35",
  "../js/v2/data/participants-admin.js?v=militopo-f231-sin-archivado-20261102",
  "../js/v2/data/events.js?v=militopo-f246-recuperacion-20261103",
  "../js/v2/data/orientation-structure.js?v=v2-f246-recuperacion-20261103",
  "../js/v2/data/cloud-recovery.js?v=2.1.53",
  "./js/ui/event-lifecycle.js?v=2.0.8",
  "../js/v2/data/event-edit-lock.js?v=militopo-f231-sin-archivado-20261102",
  "../js/v2/live/realtime-foundation.js?v=militopo-f231-sin-archivado-20261102",
  "../js/v2/ui/observe-visible.js?v=2.0.86",
  "../js/v2/live/organizer-monitor.js?v=2.1.48",
  "../js/v2/live/organizer-live-map.js?v=2.1.18",
  "../js/v2/data/event-results.js?v=2.1.53"
];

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
  "https://cdnjs.cloudflare.com/ajax/libs/proj4js/2.9.2/proj4.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/FileSaver.js/2.0.5/FileSaver.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
  "https://cdn.jsdelivr.net/npm/geotiff@2.1.4/dist-browser/geotiff.min.js",
  "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js"
];
const TRUSTED_RUNTIME_ORIGINS=new Set([
  "https://www.gstatic.com","https://unpkg.com","https://cdnjs.cloudflare.com","https://cdn.jsdelivr.net",
  "https://raster.trailmap.fi","https://www.ign.es","https://tms-mapa-raster.ign.es","https://tms-pnoa-ma.idee.es","https://tile.openstreetmap.org"
]);

async function cacheRemote(cache,url){
  try{const target=new URL(url),firebase=target.origin==="https://www.gstatic.com";let r;try{r=await fetch(new Request(url,{mode:"cors",cache:"reload"}));}catch(_){if(firebase)return;r=await fetch(new Request(url,{mode:"no-cors",cache:"reload"}));}if(cacheableResponse(r)&&(!firebase||(r.ok&&r.type!=="opaque")))await cache.put(url,r.clone());}catch(_){}
}
async function trimCache(name,max=500){try{const c=await caches.open(name),keys=await c.keys();await Promise.all(keys.slice(0,Math.max(0,keys.length-max)).map(k=>c.delete(k)));}catch(_){}}
async function matchIn(name,req){try{return await (await caches.open(name)).match(req,{ignoreSearch:false});}catch(_){return undefined;}}
function isAppCode(url,req){
  if(req.mode==="navigate")return true;
  if(url.origin!==self.location.origin)return false;
  return /\.(?:js|css|html?)$/i.test(url.pathname)||url.pathname.endsWith("/orientacion/")||url.pathname.endsWith("/MILITOPO-V2/");
}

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
          if(path==="./"||path==="./index.html"||path.startsWith("./centro.html?")||path==="./runner.html"){
            if(!(await response.clone().text()).includes('data-release="'+BUILD_ID+'"'))throw Error("Versión incompleta "+path);
          }
          if(/\.(js|css)$/.test(url.pathname)&&/text\/html/i.test(response.headers.get("content-type")||""))throw Error(path);
          if(/\.(js|css)$/.test(url.pathname)&&!(await response.clone().text()).trim())throw Error("Archivo vacío "+path);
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

self.addEventListener("install",event=>{
  /* La página actual no se recarga sola; el SW nuevo queda listo para la siguiente
     navegación, evitando tener que borrar manualmente la caché del navegador. */
  event.waitUntil((async()=>{
    // Igual que raíz y participante: no instalar otro build con una carrera protegida.
    if(!(await canActivateMilitopoUpdate()))throw new Error("MILITOPO_UPDATE_DEFERRED_ACTIVE_RACE");
    const cache=await caches.open(MILITOPO_CACHE);
    const runtime=await caches.open(RUNTIME_CACHE);
    await installShell(cache,CORE_ASSETS);
    /* I2: Firebase y librerías remotas se precachean en el mismo runtime cache
       que consulta el fetch handler. */
    await Promise.allSettled(REMOTE_ASSETS.map(u=>cacheRemote(runtime,u)));
    /* La versión queda instalada y esperará al cierre/reapertura normal de la PWA.
       No se fuerza activación durante una carrera activa. */
  })());
});

self.addEventListener("activate",event=>event.waitUntil((async()=>{
  if(self.registration.navigationPreload)try{await self.registration.navigationPreload.disable();}catch(_){}
  const keys=await caches.keys();
  await Promise.all(keys.filter(k=>{
    const oldMain=(k.startsWith(CACHE_PREFIX)||k.startsWith(RUNTIME_PREFIX))&&k!==MILITOPO_CACHE&&k!==RUNTIME_CACHE;
    return oldMain;
  }).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));


// F2.11: la activación solo responde a una orden explícita y si ninguna carrera
// activa conserva su bloqueo en Cache Storage. No se elimina ningún dato offline.
async function canActivateMilitopoUpdate() {
  try {
    const cache = await caches.open("militopo-v2-update-guard");
    const scope = self.registration.scope;
    const root = new URL("../",scope);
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
  if (data.type === "MILITOPO_ACTIVATE_UPDATE") event.waitUntil(canActivateMilitopoUpdate().then(ok=>ok?self.skipWaiting():undefined));
  if(data.type==="MILITOPO_GET_SW_VERSION")event.source?.postMessage?.({type:"MILITOPO_SW_VERSION",buildId:BUILD_ID,news:BUILD_ID==="2.1.53"?[
    "Paso 6 con vista previa y progreso de las fichas IOF.",
    "Confirma cada punto o déjalo pendiente para revisarlo después.",
    "Resultados por modalidad y fichaje, con revisiones agrupadas por baliza."
  ]:[],scope:"orientacion"});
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
  const same=url.origin===self.location.origin,isRemote=TRUSTED_RUNTIME_ORIGINS.has(url.origin);
  if(!same&&!isRemote)return;

  // El SW del organizador no debe congelar archivos del corredor en su propia versión.
  if(same&&url.pathname.startsWith(new URL("./participante/",self.registration.scope).pathname))return;

  event.respondWith((async()=>{
    const cacheName=same?MILITOPO_CACHE:RUNTIME_CACHE;
    const cache=await openServingCache(cacheName);
    const isNav=same&&req.mode==="navigate";

    /* P1.3: código de la versión activa INMUTABLE (cache-first).
       Nunca sobreescribir JS/CSS/HTML ya precargados con respuestas nuevas.
       Consultar solo ESTA caché y respetar exactamente los parámetros ?v=. */
    if(same&&isAppCode(url,req)){
      const hit=await matchIn(MILITOPO_CACHE,req);
      if(hit)return hit;
      /* Las URL de entrada pueden añadir ?event=... u otros parámetros;
         esos parámetros no identifican un build diferente de la shell HTML.
         Evitar guardarlos como copias personales en Cache Storage. */
      if(isNav){
        const shellRoot=new URL("./",self.registration.scope).pathname;
        const shellIndex=new URL("./index.html",self.registration.scope).pathname;
        if(url.pathname===shellRoot||url.pathname===shellIndex||url.pathname===new URL("./centro.html",self.registration.scope).pathname){
          const shell=(await matchIn(MILITOPO_CACHE,new Request("./index.html")))||(await matchIn(MILITOPO_CACHE,new Request("./")));
          if(shell)return shell;
        }
      }
      try{
        const r=await fetch(new Request(req,{cache:"no-store"}));
        if(r&&r.ok&&r.status!==206&&(!isNav||!url.search))await storeResponse(cache,req,r);
        return r;
      }catch(_){
        if(isNav){
          return new Response("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>MILITOPO offline</title><body style='font-family:monospace;background:#10190b;color:#f5e6c8;padding:24px'><h1>MILITOPO sin cobertura</h1><p>La shell de Orientación no está completa en este dispositivo. Conecta una vez para completar la instalación.</p></body>",{status:503,headers:{"Content-Type":"text/html;charset=utf-8"}});
        }
        return new Response("",{status:503,statusText:"Offline"});
      }
    }

    const hit=await matchIn(cacheName,req);
    if(hit){event.waitUntil(fetch(req).then(r=>storeResponse(cache,req,r)).catch(()=>{}));return hit;}
    try{
      const r=await fetch(req);
      if(cacheableResponse(r))event.waitUntil(storeResponse(cache,req,r).then(saved=>saved&&!same?trimCache(RUNTIME_CACHE):undefined));
      return r;
    }catch(_){return new Response("",{status:503,statusText:"Offline"});}
  })());
});
