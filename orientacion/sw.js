/* MILITOPO Orientación · FASE I1 · caché/versionado seguro. */
const BUILD_ID="2.1.93";
const CACHE_PREFIX="militopo-v2-orientacion--r2b";
const RUNTIME_PREFIX="militopo-v2-orientacion-runtime-";
const MILITOPO_CACHE=`${CACHE_PREFIX}${BUILD_ID}`;
const RUNTIME_CACHE=`${RUNTIME_PREFIX}${BUILD_ID}`;

/* Rutas EXACTAS cargadas por orientacion/index.html y js/app.js. */
const CORE_ASSETS=[
  "./js/mixed-course.js?v=2.1.36",
  "../js/v2/data/punch-reviews.js?v=2.1.53",
  "../js/v2/data/result-labels.js?v=2.1.36",
  "./css/plan-mask.css?v=2.1.90",
  "./js/premium/plan-mask.js?v=2.1.2",
  "./js/premium/plan-mask-editor.js?v=2.1.90",
  "./js/table-sort.js?v=2.1.84",
  "../js/v2/maps/mapant-layer.js?v=2.1.5",
  "../js/v2/maps/runner-marker.js?v=2.0.78",
  "../css/tactical-gold.css?v=2.1.62",
  "../js/v2/ui/tactical-gold.js?v=2.0.50",
  "../assets/tactical-gold/terrain-orienteer.webp",
  "../assets/tactical-gold/race-ridgeline.webp",
  "../assets/tactical-gold/field-contours.webp",
  "../css/premium-transition.css?v=2.1.90",
  "../js/v2/ui/premium-transition.js?v=2.1.90",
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
  "./centro.html?v=2.1.93&militopo_mode=organizer",
  "../js/v2/ui/pwa-update.js?v=2.1.58",
  "../js/v2/ui/confirm-dialog.js?v=v2-r5a1-confirmaciones-20261005",
  "./css/styles.css?v=v2-r8e-help-center-20261009",
  "./css/r1-shell.css?v=2.1.92",
  "./css/r2-map-workspace.css?v=2.1.42",
  "./css/r9o-final-polish.css?v=r9o-final-20261011",
  "./css/premium-base.css?v=premium-p0a-20261011",
  "./css/premium-home.css?v=2.1.90",
  "./css/orientation-modes.css?v=2.1.84",
  "./css/premium-builder.css?v=2.1.92",
  "./js/results/gps-viewer.js?v=2.1.84",
  "./js/results/race-report.js?v=2.1.36",
  "./js/app.js?v=2.1.90",
  "./js/premium/package-flow.js?v=2.1.93",
  "./js/ui/r1-shell.js?v=2.1.93",
  "./js/ui/r8-super-admin.js?v=2.1.93",
  "./js/ui/r2-map-workspace.js?v=2.1.42",
  "./js/premium/premium-core.js?v=premium-p0a-20261011",
  "./js/premium/premium-bridge.js?v=militopo-r5a-analisis-comparativo-20261019",
  "./js/premium/mixed-editor.js?v=2.1.34",
  "./js/premium/premium-builder.js?v=2.1.93",
  "./js/premium/punch-workshop.js?v=2.1.10",
  "./js/premium/classic-finish.js?v=2.1.36",
  "./css/classic-finish.css?v=2.1.11",
  "./js/pdf/runner-print.js?v=2.1.93",
  "./js/premium/classic-cards.js?v=2.1.93",
  "./js/premium/punch-catalog.js?v=2.1.10",
  "./js/ui/private-support.js?v=2.1.93",
  "./css/private-support.css?v=2.1.84",
  "./js/core/race-facts.js?v=2.0.107",
  "./js/core/race-modes.js?v=2.1.53",
  "./css/race-facts.css?v=2.1.53",
  "./js/premium/premium-home.js?v=2.1.93",
  "./js/premium/start-grid.js?v=2.1.93",
  "./js/premium/organizer-profile-data.js?v=2.1.53",
  "./js/premium/experience-picker.js?v=2.1.84",
  "./js/premium/navigation-feedback.js?v=2.1.84",
  "./assets/militopo-logo.png",
  "./js/premium/orientation-modes.js?v=2.1.52",
  "./js/config/iof-symbols-baked.js?v=2.0.103",
  "./js/config/iof-catalogue-published.js?v=2.0.103",
  "./js/config/iof-g-editor.js?v=2.1.52",
  "./js/core/app-main.js?v=2.1.93",
  "./js/premium/field-gps.js?v=2.1.92",
  "./js/premium/field-operations.js?v=2.1.92",
  "./js/premium/field-store.js?v=2.1.48",
  "./css/field-operations.css?v=2.1.48",
  "./js/pdf/pdf-professional.js?v=2.1.60",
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
  "../js/v2/auth/auth-ui.css?v=2.1.84",
  "../js/v2/data/classification-export.js?v=2.1.36",
  "../js/v2/auth/end-session.js?v=2.1.70",
  "../js/v2/auth/auth-ui.js?v=2.1.90",
  "../js/v2/auth/organizer-guard.js?v=v2-r5a1-runner-routing-20261005",
  "../js/v2/data/invitations.js?v=2.1.66",
  "../js/v2/data/participants-admin.js?v=militopo-f231-sin-archivado-20261102",
  "../js/v2/data/events.js?v=2.1.90",
  "../js/v2/data/orientation-structure.js?v=2.1.90",
  "../js/v2/data/cloud-recovery.js?v=2.1.61",
  "./js/ui/event-lifecycle.js?v=2.1.93",
  "../js/v2/data/event-edit-lock.js?v=militopo-f231-sin-archivado-20261102",
  "../js/v2/live/realtime-foundation.js?v=militopo-f231-sin-archivado-20261102",
  "../js/v2/ui/observe-visible.js?v=2.0.86",
  "../js/v2/live/organizer-monitor.js?v=2.1.93",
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
// Cada ámbito trabaja solo con los recursos de su versión. Las rutas de esta
// lista son públicas y se resuelven sin parámetros de usuario ni de carrera.
const shellName=MILITOPO_CACHE, shellUrls=[...new Set(CORE_ASSETS.map(p=>new URL(p,self.registration.scope).href))];
const pinned=new Map(Object.entries({
  "./js/premium/navigation-feedback.js?v=2.1.84": "t8K/VlrhjXQWkBxxZjtFsYlnN3NGUU/KKQoIC58PPXE=",
  "./css/premium-home.css?v=2.1.90": "b/AuD7cuZ4u7Mp1Wf0xkY+QknuKBfm0d8KO1p83XudU=",
  "../js/v2/data/punch-reviews.js?v=2.1.53": "brBEDIPsecMONchhIc5+/tInngU8VyzXOkkLcC8LIyc=",
  "./": "rR1/mHhK0VZNzqz5rQz6DBqhGmg7gBbWeQzLyrj2wNI=",
  "./index.html": "rR1/mHhK0VZNzqz5rQz6DBqhGmg7gBbWeQzLyrj2wNI=",
  "./centro.html?v=2.1.93&militopo_mode=organizer": "rR1/mHhK0VZNzqz5rQz6DBqhGmg7gBbWeQzLyrj2wNI=",
  "../js/v2/ui/pwa-update.js?v=2.1.58": "EGua4WSxWMtgBwCysyMwmr5+Rx7GMYkm1YbcJENlWVU=",
  "./css/premium-builder.css?v=2.1.92": "ezik6/Qagitus8+lpGRt+oBAGtOukw31AiU3COMUGR8=",
  "./js/app.js?v=2.1.90": "vLpLI3aN/XG4eHV5hZsEzbX7f/x675Q90yp1QS8dOWY=",
  "./js/premium/premium-builder.js?v=2.1.93": "cAGxyG6RWSUqLtCeLBbnctWAzZjM4YyXPkEL0K/Fsag=",
  "./js/pdf/runner-print.js?v=2.1.93": "bpMd8iFdFWBmm7UW9Tm84y5lNza5BE3OPJIYz0WgEAE=",
  "./js/premium/classic-cards.js?v=2.1.93": "d029nhlSFB5pynSdspTSMqARfS25o53TB7G36zvRgp0=",
  "./js/core/race-modes.js?v=2.1.53": "9Lnsaw9QVGZGItEFbbRnDxN+FZ8x/Ekxz6dYY08ilus=",
  "./css/race-facts.css?v=2.1.53": "uk++JnShMqAFF6xJmp9fifWyZmf9qwqgUlQSRpGUvxo=",
  "./js/premium/premium-home.js?v=2.1.93": "81So5mV64HGEr07bKqQ7WUEXX9K+B+WkwBJ5oV4H560=",
  "./js/premium/organizer-profile-data.js?v=2.1.53": "48wBG5OaaSxG2hMq7n/ZZgbT2+7OXu7kFgJina8rByU=",
  "./js/premium/orientation-modes.js?v=2.1.52": "guHtGF+kUY4EypKzk2K0X/g7AzhYdJ8VR7cAyCmehds=",
  "./js/config/iof-g-editor.js?v=2.1.52": "k8kmOd0ljfTkAYwpx7dhyuOuhA0KyQc1xSUeIE0H9qI=",
  "./js/core/app-main.js?v=2.1.93": "sIw6jMCoKFFE6lliaxtBVW7UpKeWIXjaSOiES4xpFnc=",
  "../js/v2/data/orientation-structure.js?v=2.1.90": "RgNRBemhbG3Mw/KzZTH87UjVF4A3t6WR28n2c5uUKCA=",
  "../js/v2/data/cloud-recovery.js?v=2.1.61": "Yu3d6loLylCYiyVtG/JkAEvYo8i/8OkVwzFtQfLUGuk=",
  "../js/v2/data/event-results.js?v=2.1.53": "Ak/N4yS5oJ4dHKseqsgw/talr2i9GeLRUH6PnJi6JW0=",
  "./js/pdf/pdf-professional.js?v=2.1.60": "BiplHHbMnU+oX9eViAFRuVnsSt5SNk2NCSkSDQXTNDc=",
  "../css/tactical-gold.css?v=2.1.62": "RHbPwK1+qh4U/cU1NRoVa/WddrYxKhgX+7Myj6DPfmA=",
  "./js/ui/r8-super-admin.js?v=2.1.93": "lPB+FgWRlPmvXEYQye92MYx0o/h4gA854D0Hd3Q8djg=",
  "./js/ui/private-support.js?v=2.1.93": "8nqGSmqwSvqZW8N4wLP4tg99MvgYyC18fiMlgRO1zIg=",
  "./css/private-support.css?v=2.1.84": "A7zRJk4a84nPYfPjA+aOlxHPKC0HHPq0jjQcvqPxygc=",
  "../js/v2/data/invitations.js?v=2.1.66": "elY4PsE4N6PEA+C4yn2TwNueayr/FczkRv6/5lN5aWc=",
  "./js/premium/package-flow.js?v=2.1.93": "hxC35ewqFAVlI7KMCXEeinkLVWY2ufzsPSqwWyYW0EQ=",
  "./js/ui/r1-shell.js?v=2.1.93": "K6BET+a2Rq+9XrQtLvqtGYBjA0GR/RX4vo+urPxx3/A=",
  "../css/premium-transition.css?v=2.1.90": "jxCRGof4a1v2NarXMI9rmTqJovoGXjTOOpAJ8eQNOhs=",
  "../js/v2/ui/premium-transition.js?v=2.1.90": "eDcaw9GkfhepkoUwuWAeaCYsD78EpX0UmaQcwJiwdVQ=",
  "../js/v2/auth/end-session.js?v=2.1.70": "mVm9i6HA3RGDrciT9HX1y13JhkHGWgh4xAJhpFvfRsU=",
  "../js/v2/auth/auth-ui.js?v=2.1.90": "B9jFMI7F0t94+8wZE6azGT9PrO8ZC74mY3dKJpZ7WNM=",
  "./js/table-sort.js?v=2.1.84": "Ur/0MXkrTb4agN6hQ0spZ1XIwAgBM6BBAEowPUekotY=",
  "./css/orientation-modes.css?v=2.1.84": "qb1KeSwGRzDWUhIm1ypDtjqKIO6kwtM8VlgSx5MJO7k=",
  "./js/results/gps-viewer.js?v=2.1.84": "jlHeIEJoPSPqm8fCA7KVGelMM/DlmqrLMBlGZ0rikgk=",
  "./js/premium/experience-picker.js?v=2.1.84": "6qFoVNXuVTjRs6w+dViwIWq/NrZancZ2Zpa64/6PzZw=",
  "../js/v2/auth/auth-ui.css?v=2.1.84": "NKoQDWe3c1c/YoN57H+llC76XyrwhRLRBzPlQp3W8ac=",
  "../js/v2/live/organizer-monitor.js?v=2.1.93": "FTCq1uXi77u4l0p74JgP+DB7Gt00Ef+0YQ6cCWfPWCM=",
  "./css/plan-mask.css?v=2.1.90": "SJGj0Uw+iVia4UEEXjzgAqjM7Mnq0I5nONDPvFnKd0Q=",
  "./js/premium/plan-mask-editor.js?v=2.1.90": "29azulsgaPxrReZ4Cdg7y3eolsx1+URm8tC+LQEZtAA=",
  "../js/v2/data/events.js?v=2.1.90": "vH5ANmSvkdL2dWhsPCuMCs60pVHKK7ngKN/BsiiQffk=",
  "./css/r1-shell.css?v=2.1.92": "NlDwtWKaGFX8ChNxfPF+PD8PEuWMmacjpXxNrQZ4q+c=",
  "./js/premium/field-gps.js?v=2.1.92": "DJaRdMAdb6ASrZXwHOqmtrO69vmZI+gSZm3N5Go/3aU=",
  "./js/premium/field-operations.js?v=2.1.92": "VjG8XchIgymp9N3gVb3D9NihvvYg7kI6isYWmPNNy2g=",
  "./js/premium/start-grid.js?v=2.1.93": "XeuMZ/twggk0j+rw+DL3JMoKeApjaUpPPR1nR7AWZro=",
  "./js/ui/event-lifecycle.js?v=2.1.93": "4PjK1mfbEHi0YUdkSL9tg096nsE7KOSuwu9J61DloxY="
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
  /* La página actual no se recarga sola; el SW nuevo queda listo para la siguiente
     navegación, evitando tener que borrar manualmente la caché del navegador. */
  event.waitUntil((async()=>{
    // Igual que raíz y participante: no instalar otro build con una carrera protegida.
    if(!(await canActivateMilitopoUpdate()))throw new Error("MILITOPO_UPDATE_DEFERRED_ACTIVE_RACE");
    const cache=await caches.open(MILITOPO_CACHE);
    const runtime=await caches.open(RUNTIME_CACHE);
    await installShell(cache);
    /* I2: Firebase y librerías remotas se precachean en el mismo runtime cache
       que consulta el fetch handler. */
    await Promise.allSettled(REMOTE_ASSETS.map(u=>cacheRemote(runtime,u)));
    /* La versión queda instalada y esperará al cierre/reapertura normal de la PWA.
       No se fuerza activación durante una carrera activa. */
  if(!(await canActivateMilitopoUpdate()))throw new Error("MILITOPO_UPDATE_DEFERRED_ACTIVE_RACE");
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
  if(event.data?.type==="MILITOPO_ACTIVATE_UPDATE")event.waitUntil(handleMaintenance(event,true));
  if(event.data?.type==="MILITOPO_VERIFY_SHELL")event.waitUntil(handleMaintenance(event,false));
  if(data.type==="MILITOPO_GET_SW_VERSION")event.source?.postMessage?.({type:"MILITOPO_SW_VERSION",buildId:BUILD_ID,news:BUILD_ID==="2.1.93"?[
    "Meta sin cobertura. El resultado se confirma por separado del envío de la ruta GPS.",
    "Reinicia turnos o amplía el horario antes de iniciar. Una autorización basta para salir.",
    "Inicio en directo con resumen por filas y símbolos más pequeños en los planos."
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
    const key=url.origin===self.location.origin&&localCode(url);
    if(key)return serveCode(cache,key,req);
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
