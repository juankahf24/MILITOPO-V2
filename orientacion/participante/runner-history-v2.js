/* MILITOPO V2 · R7E · Reproductor GPS: limpieza entre carreras + estados coherentes. */
(function(){
  "use strict";
  const VERSION="v2-r9m-overzoom-persistente-20261011";
  const state={root:null,map:null,base:null,baseKey:"mapant",layers:{},trackLayer:null,routeLayer:null,checkpointLayer:null,playLayer:null,detail:null,points:[],duration:0,current:0,speed:1,playing:false,raf:0,lastFrame:0,marker:null,trail:null,objectiveMarker:null,checkpointMarkers:new Map(),racePlan:null,racePlanUrl:"",layerMenuOpen:false,heading:null};
  let viewGeneration = 0, layerGeneration = 0, layoutTimer = 0;
  const q=id=>document.getElementById(id);
  const esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
  const fmtDuration=ms=>{const n=Number(ms);if(!Number.isFinite(n)||n<0)return "—";const total=Math.floor(n/1000),h=Math.floor(total/3600),m=Math.floor((total%3600)/60),s=total%60;return h?`${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`:`${m}:${String(s).padStart(2,"0")}`;};
  const fmtDistance=m=>{const n=Math.max(0,Number(m||0));return n>=1000?`${(n/1000).toFixed(n>=10000?1:2)} km`:`${Math.round(n)} m`;};
  const pendingScripts = new Map();
  function loadScript(src, available) {
    if (available()) return Promise.resolve();
    const url = new URL(src, location.href).href;
    if (pendingScripts.has(url)) return pendingScripts.get(url);
    const existing = [...document.scripts].find(script => script.src === url);
    const script = existing || document.createElement("script");
    const task = new Promise((resolve, reject) => {
      function finish() {
        clearTimeout(timer);
        script.removeEventListener("load", finish);
        script.removeEventListener("error", finish);
        if (available()) resolve();
        else {
          if (!existing) script.remove();
          reject(new Error("No se pudo cargar la librería."));
        }
      }
      const timer = setTimeout(finish, 9000);
      script.addEventListener("load", finish);
      script.addEventListener("error", finish);
      if (!existing) {
        script.src = url;
        script.async = true;
        document.head.appendChild(script);
      }
    }).finally(() => pendingScripts.delete(url));
    pendingScripts.set(url, task);
    return task;
  }
  async function ensureLeaflet(){
    if(!document.querySelector('link[data-militopo-leaflet]')){const l=document.createElement("link");l.rel="stylesheet";l.href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";l.dataset.militopoLeaflet="1";document.head.appendChild(l);}
    await loadScript("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",()=>!!globalThis.L);
  }
  async function ensureRacePlan(){
    try{await loadScript("https://cdn.jsdelivr.net/npm/proj4@2.11.0/dist/proj4.js",()=>!!globalThis.proj4);}catch(_){}
    if(globalThis.MILITOPO_RACE_PLAN_HISTORY)return;
    await loadScript("../../js/v2/maps/race-plan-history.js?v="+VERSION,()=>!!globalThis.MILITOPO_RACE_PLAN_HISTORY);
  }
  function createHistoryMapant(L) {
    const wms = L.TileLayer.WMS.prototype;
    const raster = "https://mapant.es/wms";
    // MapAnt's viewer switches to vector rendering below 5 projected metres per pixel.
    const vectorStartZoom = 15;
    const HistoryMapant = L.TileLayer.WMS.extend({
      getTileUrl(coords) {
        const rasterUrl = wms.getTileUrl.call(this, coords);
        if (coords.z < vectorStartZoom) return rasterUrl;
        const url = new URL(rasterUrl);
        url.pathname = "/mapserver";
        url.searchParams.set("map", "/mapas/vector.map");
        url.searchParams.set("LAYERS", "vector");
        url.searchParams.set("FORMAT", "png_visor");
        return url.href;
      },
      createTile(coords, done) {
        let canRetry = coords.z >= vectorStartZoom;
        return wms.createTile.call(this, coords, (error, tile) => {
          if (error && canRetry && this._map) {
            canRetry = false;
            tile.src = wms.getTileUrl.call(this, coords);
            return;
          }
          done(error, tile);
        });
      }
    });
    return new HistoryMapant(raster, {
      layers: "mapant", format: "image/png", version: "1.3.0", uppercase: true,
      crs: L.CRS.EPSG3857, detectRetina: true, maxZoom: 25, keepBuffer: 2,
      updateWhenIdle: true, updateWhenZooming: false, attribution: "© MapAnt España"
    });
  }
  function createIgnStableLayer(L,kind){
    const aerial=String(kind||"").toLowerCase()==="aerial",nativeMax=aerial?19:17,maxZoom=25,minSourceZoom=5;
    const template=aerial?"https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{-y}.jpeg":"https://tms-mapa-raster.ign.es/1.0.0/mapa-raster/{z}/{x}/{-y}.jpeg";
    const attribution=aerial?"© PNOA Máxima Actualidad · IGN":"© Instituto Geográfico Nacional";
    const Persistent=L.GridLayer.extend({
      initialize(opts={}){L.GridLayer.prototype.initialize.call(this,opts);this._src=new Map()},
      _url(z,x,y){const n=2**z,wx=((x%n)+n)%n;return template.replace("{z}",z).replace("{x}",wx).replace("{-y}",n-1-y)},
      _img(url){if(this._src.has(url))return this._src.get(url);const p=new Promise((res,rej)=>{const i=new Image();i.decoding="async";i.onload=()=>res(i);i.onerror=()=>rej(new Error("tile"));i.src=url});this._src.set(url,p);if(this._src.size>96){const k=this._src.keys().next().value;if(k)this._src.delete(k)}p.catch(()=>{if(this._src.get(url)===p)this._src.delete(url)});return p},
      createTile(c,done){const size=this.getTileSize(),tile=document.createElement("canvas"),ctx=tile.getContext("2d",{alpha:false});tile.width=size.x;tile.height=size.y;ctx.fillStyle=aerial?"#c9c9c1":"#e9e5d8";ctx.fillRect(0,0,size.x,size.y);const rz=c.z;const draw=async z0=>{const z=Math.max(minSourceZoom,Math.min(z0,nativeMax,rz)),scale=2**(rz-z),px=Math.floor(c.x/scale),py=Math.floor(c.y/scale),n=2**z;if(py<0||py>=n){done(null,tile);return}try{const img=await this._img(this._url(z,px,py)),ox=((c.x%scale)+scale)%scale,oy=((c.y%scale)+scale)%scale,sw=img.naturalWidth/scale,sh=img.naturalHeight/scale;ctx.imageSmoothingEnabled=true;try{ctx.imageSmoothingQuality="high"}catch(_){ }ctx.drawImage(img,ox*sw,oy*sh,sw,sh,0,0,size.x,size.y);done(null,tile)}catch(_){if(z>minSourceZoom)return draw(z-1);done(null,tile)}};draw(Math.min(rz,nativeMax));return tile}
    });
    return new Persistent({attribution,maxNativeZoom:nativeMax,minZoom:0,maxZoom,tileSize:256,keepBuffer:aerial?10:8,updateWhenIdle:false,updateWhenZooming:true});
  }
  function injectStyle(){if(document.getElementById("m2RunnerHistoryR7EStyle"))return;document.getElementById("m2RunnerHistoryR7AStyle")?.remove();document.getElementById("m2RunnerHistoryR7A1Style")?.remove();document.getElementById("m2RunnerHistoryR7BStyle")?.remove();const s=document.createElement("style");s.id="m2RunnerHistoryR7EStyle";s.textContent=`
    .r7h{position:fixed;inset:0;z-index:520000;display:none;background:#071009;color:#f6f4e7;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow:hidden}.r7h.open{display:grid;grid-template-rows:auto auto minmax(0,1fr) auto}.r7h *{box-sizing:border-box}.r7h-head{padding:max(10px,env(safe-area-inset-top)) 10px 9px;display:grid;grid-template-columns:minmax(0,1fr) 42px;gap:8px;align-items:center;border-bottom:1px solid rgba(255,255,255,.09);background:linear-gradient(135deg,#1c3221,#101b13)}.r7h-head small{display:block;color:#a6b3a8;font-size:.48rem;font-weight:950;letter-spacing:.11em}.r7h-head strong{display:block;margin-top:3px;font-size:.88rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.r7h-close{width:42px;height:42px;border:1px solid rgba(255,255,255,.12);border-radius:13px;background:#eef0df;color:#132016;font-size:1.35rem}.r7h-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;padding:7px 8px;background:#0a130c;border-bottom:1px solid rgba(255,255,255,.07)}.r7h-kpi{min-width:0;padding:7px;border:1px solid rgba(255,255,255,.07);border-radius:11px;background:rgba(255,255,255,.035)}.r7h-kpi small{display:block;color:#819087;font-size:.41rem;font-weight:950;letter-spacing:.06em;white-space:nowrap}.r7h-kpi b{display:block;margin-top:3px;font-size:.69rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.r7h-main{min-height:0;display:grid;grid-template-rows:minmax(235px,1fr) auto;background:#08110a}.r7h-mapwrap{position:relative;min-height:0}.r7h-map{position:absolute;inset:0;background:#101a12}.r7h-layerbox{position:absolute;z-index:700;left:8px;top:8px}.r7h-layer-toggle{width:52px;height:52px;padding:0;border:1px solid rgba(255,255,255,.82);border-radius:17px;background:#eef0df;color:#111b14;box-shadow:0 8px 22px rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.9);display:grid;place-items:center}.r7h-layer-toggle svg{width:27px;height:27px;fill:none;stroke:currentColor;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round}.r7h-layer-toggle:active{transform:scale(.97)}.r7h-layers{display:none;min-width:148px;margin-top:6px;padding:5px;border:1px solid rgba(255,255,255,.14);border-radius:13px;background:rgba(7,16,10,.96);box-shadow:0 9px 25px rgba(0,0,0,.42)}.r7h-layers.open{display:grid;gap:3px}.r7h-layers button{min-height:34px;border:0;border-radius:9px;padding:0 10px;background:transparent;color:#c8d1c7;text-align:left;font-size:.48rem;font-weight:950;letter-spacing:.04em}.r7h-layers button.active{background:#e7ead8;color:#142017}.r7h-layers button.active:before{content:"✓ ";font-weight:1000}.r7h-player{padding:8px;border-top:1px solid rgba(255,255,255,.08);background:linear-gradient(180deg,#132018,#0b150e)}.r7h-objective{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;padding:7px 9px;border:1px solid rgba(221,186,99,.23);border-radius:12px;background:rgba(215,180,91,.06)}.r7h-objective small{font-size:.43rem;color:#8e9b91;font-weight:950;letter-spacing:.08em}.r7h-objective strong{font-size:.76rem;color:#ffe3a1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.r7h-objective b{font-size:.58rem;color:#c8d3c7}.r7h-seq{display:flex;gap:5px;overflow-x:auto;padding:7px 1px 4px;scrollbar-width:none}.r7h-seq::-webkit-scrollbar{display:none}.r7h-node{cursor:pointer;font-family:inherit;flex:0 0 auto;min-width:31px;height:24px;padding:0 7px;border-radius:999px;border:1px solid rgba(255,255,255,.09);display:inline-flex;align-items:center;justify-content:center;gap:3px;background:rgba(255,255,255,.025);color:#79877d;font-size:.46rem;font-weight:950}.r7h-node.ok{background:rgba(80,168,101,.15);border-color:rgba(101,207,127,.28);color:#d4eed8}.r7h-node.ok:before{content:"✓"}.r7h-node.skip{background:rgba(217,135,63,.17);border-color:rgba(237,157,78,.33);color:#ffd4a8}.r7h-node.skip:before{content:"!"}.r7h-node.pending{background:rgba(171,72,62,.10);border-color:rgba(219,101,88,.22);color:#dba59d}
    .r7h-controls{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;align-items:stretch;margin-top:6px}
    .r7h-controls :is(button,select){box-sizing:border-box;width:100%;min-width:0;min-height:38px;padding:0 5px;border:1px solid #92783f;border-radius:10px;font:800 clamp(.64rem,2.5vw,.82rem)/1.1 system-ui;text-align:center;white-space:nowrap}
    .r7h-play{background:linear-gradient(130deg,#f3d787,#d8b45f);color:#241b0b}
    .r7h-btn,.r7h-speed{background:#283525;color:#f3d787}
    .r7h-timeline{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;margin-top:4px}
    .r7h-clock{font-size:.65rem;font-weight:850;font-variant-numeric:tabular-nums;color:#d7ddd6;white-space:nowrap}
    .r7h-slider{width:100%;min-width:0;margin:0;accent-color:#e3bf66}
    .r7h-foot{padding:7px 8px max(8px,env(safe-area-inset-bottom));display:grid;grid-template-columns:minmax(0,1fr) auto;gap:7px;border-top:1px solid rgba(255,255,255,.08);background:#0a130c}.r7h-rank{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;min-width:0}.r7h-rank span{min-width:0;padding:7px 9px;border:1px solid rgba(216,189,112,.16);border-radius:10px;background:rgba(216,189,112,.055);display:grid;gap:2px}.r7h-rank small{color:#a7b3a8;font-size:.47rem;font-weight:950;letter-spacing:.08em;white-space:nowrap}.r7h-rank b{color:#f5dda0;font-size:.75rem;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.r7h-fit{min-height:42px;border:1px solid rgba(255,255,255,.12);border-radius:10px;background:#1b2b20;color:#eef3e9;font-size:.49rem;font-weight:950;padding:0 11px}.r7h-marker{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;border:2px solid #f2d28a;background:#16241a;color:#fff;font-size:7px;font-weight:950;box-shadow:0 3px 8px rgba(0,0,0,.45)}.r7h-marker.start{border-radius:5px;background:#2e7549;border-color:#e5ffe8}.r7h-marker.finish{background:#502d29;border-color:#f0b4aa}.r7h-marker.skip{border-color:#f0a45d;box-shadow:0 0 0 3px rgba(240,164,93,.14),0 3px 8px rgba(0,0,0,.45)}.r7h-marker.pending{border-color:#d66d60}.r7h-runner-icon{width:34px;height:34px;display:block;background:transparent;border:0;box-shadow:none}.r7h-runner-arrow{display:block;width:34px;height:34px;transform-origin:50% 50%;transition:transform .13s linear;will-change:transform}.r7h-objective-icon{width:28px;height:28px;border:3px solid #fff16c;border-radius:50%;box-shadow:0 0 0 5px rgba(255,225,88,.20),0 0 17px rgba(255,213,55,.86);animation:r7hPulse 1.55s ease-out infinite}@keyframes r7hPulse{0%{transform:scale(.75);opacity:1}80%,100%{transform:scale(1.35);opacity:.12}}.r7h .leaflet-control-attribution{font-size:7px;background:rgba(8,15,10,.64);color:#b6c0b6}.r7h .leaflet-control-attribution a{color:#e2ca8a}
    @media(max-width:430px){.r7h-kpis{grid-template-columns:repeat(4,minmax(0,1fr));padding:5px 6px}.r7h-kpi{padding:6px 5px}.r7h-kpi small{font-size:.37rem}.r7h-kpi b{font-size:.62rem}.r7h-main{grid-template-rows:minmax(230px,1fr) auto}.r7h-player{padding:6px}.r7h-objective{padding:6px 7px}.r7h-layer-toggle{width:48px;height:48px;border-radius:16px}.r7h-rank span{padding:6px 7px}.r7h-rank small{font-size:.43rem}.r7h-rank b{font-size:.69rem}.r7h-fit{min-height:40px}}
    @media (orientation:landscape) and (max-height:500px) {
      .r7h-main{grid-template-rows:minmax(0,1fr) auto}
      .r7h-player{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr);gap:4px 8px}
      .r7h-player .r7h-seq{min-width:0;margin:0;align-self:center}
      .r7h-controls,.r7h-timeline{grid-column:1/-1;margin-top:0}
    }
  `;document.head.appendChild(s);}
  function ensureRoot(){
    injectStyle();if(state.root)return state.root;
    const root=document.createElement("section");root.className="r7h";root.id="r7RunnerHistory";root.innerHTML=`
      <header class="r7h-head"><div><small>MI HISTÓRICO · ANÁLISIS GPS</small><strong id="r7hTitle">Carrera</strong><p id="r7hDescription" class="race-description" hidden></p></div><button class="r7h-close" id="r7hClose" type="button" aria-label="Cerrar">×</button></header>
      <div class="r7h-kpis"><div class="r7h-kpi"><small>TIEMPO OFICIAL</small><b id="r7hOfficial">—</b></div><div class="r7h-kpi"><small>DISTANCIA GPS</small><b id="r7hDistance">—</b></div><div class="r7h-kpi"><small>CONTROLES</small><b id="r7hControls">—</b></div><div class="r7h-kpi"><small>PRECISIÓN GPS</small><b id="r7hAccuracy">—</b></div></div>
      <main class="r7h-main"><div class="r7h-mapwrap"><div id="r7hMap" class="r7h-map"></div><div class="r7h-layerbox"><button id="r7hLayerToggle" class="r7h-layer-toggle" type="button" aria-expanded="false" aria-label="Capas" title="Capas"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg></button><nav class="r7h-layers" id="r7hLayers"><button data-r7-layer="mapant" class="active">MAPANT</button><button data-r7-layer="ign">IGN</button><button data-r7-layer="aerial">AÉREO</button><button data-r7-layer="custom">PLANO CARRERA</button></nav></div></div><div class="r7h-player"><div class="r7h-objective"><small>OBJETIVO</small><strong id="r7hObjective">—</strong><b id="r7hObjectiveMeta">00:00</b></div><div id="r7hSeq" class="r7h-seq"></div><div class="r7h-controls"><button id="r7hPlay" class="r7h-play" type="button">▶ Reproducir</button><button id="r7hReset" class="r7h-btn" type="button">↺ Reiniciar</button><select id="r7hSpeed" class="r7h-speed" aria-label="Velocidad de reproducción"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option><option value="10">10×</option><option value="20">20×</option></select></div><div class="r7h-timeline"><input id="r7hSlider" class="r7h-slider" type="range" min="0" max="1000" value="0" step="1" aria-label="Línea temporal"><span class="r7h-clock" id="r7hClock">00:00 / 00:00</span></div></div></main>
      <footer class="r7h-foot"><div class="r7h-rank" id="r7hRank"><span><small>GENERAL</small><b>—</b></span><span><small>RECORRIDO</small><b>—</b></span></div><button id="r7hFit" class="r7h-fit" type="button">ENCUADRAR</button></footer>`;
    document.body.appendChild(root);state.root=root;
    q("r7hClose")?.addEventListener("click",close);q("r7hPlay")?.addEventListener("click",toggle);q("r7hReset")?.addEventListener("click",()=>{stop(false);state.current=0;state.heading=null;draw();});q("r7hSpeed")?.addEventListener("change",e=>{state.speed=[1,2,4,10,20].includes(Number(e.target.value))?Number(e.target.value):1;});q("r7hSlider")?.addEventListener("input",e=>{stop(false);state.current=state.duration*(Math.max(0,Math.min(1000,Number(e.target.value)||0))/1000);state.heading=null;draw();});q("r7hFit")?.addEventListener("click",fit);
    q("r7hLayerToggle")?.addEventListener("click",()=>setLayerMenu(!state.layerMenuOpen));q("r7hMap")?.addEventListener("click",()=>setLayerMenu(false));
    root.querySelectorAll("[data-r7-layer]").forEach(btn=>btn.addEventListener("click",()=>switchLayer(btn.dataset.r7Layer)));
    return root;
  }
  function setLayerMenu(open){state.layerMenuOpen=!!open;q("r7hLayers")?.classList.toggle("open",state.layerMenuOpen);q("r7hLayerToggle")?.setAttribute("aria-expanded",state.layerMenuOpen?"true":"false");}
  function statusFor(id){const key=String(id||"").toUpperCase();const rows=Array.isArray(state.detail?.controlPasses)?state.detail.controlPasses:[];const row=rows.find(r=>String(r?.checkpointId||"").toUpperCase()===key);if(!row)return "pending";const src=String(row.source||"").toLowerCase(),st=String(row.state||"").toLowerCase();if(row.discarded||src==="discard"||st==="discarded")return "skip";if(row.detected||st==="validated"||["gps","qr","gps_track_recovery"].includes(src))return "ok";return "pending";}
  function markerHtml(cp){const type=String(cp.type||"BALIZA").toUpperCase(),id=type==="SALIDA"?"S":type==="LLEGADA"?"L":String(cp.checkpointId||"B").toUpperCase(),klass=type==="SALIDA"?"start":type==="LLEGADA"?"finish":statusFor(id);return `<div class="r7h-marker ${klass}">${esc(id.length>4?id.slice(-4):id)}</div>`;}
  function ensureMap(){const L=globalThis.L;if(state.map||!L)return state.map;state.map=L.map(q("r7hMap"),{zoomControl:false,preferCanvas:true,maxZoom:25,zoomSnap:.25,...(state.detail?.event?.planMask ? {zoomAnimation:false,fadeAnimation:false,maxBounds:[[-85,-180],[85,180]],maxBoundsViscosity:1} : {})}).setView([40.2,-3.7],5);
    if(state.detail?.event?.planMask) MilitopoRunnerPlan.coverMap(state.map,state.detail.event.planMask);
    state.layers={mapant:createHistoryMapant(L),ign:createIgnStableLayer(L,"ign"),aerial:createIgnStableLayer(L,"aerial")};
    if(state.detail?.event?.planMask) for(const layer of Object.values(state.layers)) layer.options.noWrap=true;
    state.base=state.layers[state.baseKey].addTo(state.map);state.root.querySelectorAll("[data-r7-layer]").forEach(button=>button.classList.toggle("active",button.dataset.r7Layer===state.baseKey));state.trackLayer=L.layerGroup().addTo(state.map);state.routeLayer=L.layerGroup().addTo(state.map);state.checkpointLayer=L.layerGroup().addTo(state.map);state.playLayer=L.layerGroup().addTo(state.map);return state.map;}
  function matchesCustomPlan(plan, id) {
    return !!id && [id, "builtin:" + id].includes(plan?.id);
  }
  async function createLiveBase(plan,eventId) {
    if (plan.mapLayer === "custom") {
      await ensureRacePlan();
      const raster = await globalThis.MILITOPO_RACE_PLAN_HISTORY.getForEvent({eventId});
      if (!matchesCustomPlan(raster,plan.customMapId) || !Array.isArray(raster.bounds))
        throw Error("El plano propio de esta carrera no está disponible en este dispositivo. Usa el PDF del recorrido.");
      const url = raster.url ? null : URL.createObjectURL(raster.blob);
      return {url,layer:L.imageOverlay(raster.url || url,raster.bounds,{pane:"tilePane",interactive:false})};
    }
    const layer = plan.mapLayer === "mapant" ? createHistoryMapant(L) :
      createIgnStableLayer(L,plan.mapLayer === "pnoa" ? "aerial" : "ign");
    layer.options.noWrap = true;
    return {layer};
  }
  function cleanupRacePlan(){if(state.racePlanUrl){try{URL.revokeObjectURL(state.racePlanUrl);}catch(_){}state.racePlanUrl="";}state.racePlan=null;}
  async function switchLayer(key) {
    const map = state.map;
    if (!map || !state.root?.classList.contains("open")) return;
    const generation = ++layerGeneration;
    const wanted = ["mapant","ign","aerial","custom"].includes(key) ? key : "mapant";
    setLayerMenu(false);
    try {
      let layer = state.layers[wanted], ownedUrl = "";
      if (wanted === "custom") {
        const eventId = state.detail?.event?.eventId;
        await ensureRacePlan();
        if (generation !== layerGeneration) return;
        const plan = await globalThis.MILITOPO_RACE_PLAN_HISTORY.getForEvent({eventId});
        if (generation !== layerGeneration) return;
        if (state.detail?.event?.planMask && !matchesCustomPlan(plan,state.detail.event.customMapId)) throw Error("Plano propio no disponible.");
        if (!(plan?.url || plan?.blob) || !Array.isArray(plan.bounds)) throw new Error("Plano no disponible");
        if (!plan.url) ownedUrl = URL.createObjectURL(plan.blob);
        try {
          layer = globalThis.L.imageOverlay(plan.url || ownedUrl, plan.bounds, {opacity:1, interactive:false,pane:"tilePane"});
          layer.addTo(map);
        } catch (error) {
          if (ownedUrl) URL.revokeObjectURL(ownedUrl);
          throw error;
        }
      } else {
        layer.addTo(map);
      }
      if (state.base && state.base !== layer) map.removeLayer(state.base);
      removeRacePlanLayer();
      state.base = wanted === "custom" ? null : layer;
      state.racePlan = wanted === "custom" ? layer : null;
      state.racePlanUrl = ownedUrl;
      state.baseKey = wanted;
      for (const group of [state.routeLayer,state.trackLayer,state.checkpointLayer,state.playLayer]) {
        if (map.hasLayer(group)) map.removeLayer(group);
        group.addTo(map);
      }
      state.root.querySelectorAll("[data-r7-layer]").forEach(button => button.classList.toggle("active", button.dataset.r7Layer === wanted));
    } catch (error) {
      if (generation === layerGeneration) console.warn("[MILITOPO R7B layer]", error);
    }
  }
  function renderMap(){const map=ensureMap(),L=globalThis.L,d=state.detail;if(!map||!L||!d)return;state.trackLayer.clearLayers();state.routeLayer.clearLayers();state.checkpointLayer.clearLayers();state.playLayer.clearLayers();state.checkpointMarkers.clear();resetTrail();state.marker=state.objectiveMarker=null;state.heading=null;const track=paths(d.track);if(track.length)L.polyline(track,{color:"#e6e4d7",weight:3,opacity:.58,lineCap:"round",lineJoin:"round"}).addTo(state.trackLayer);const cpMap=new Map((d.checkpoints||[]).map(cp=>[String(cp.checkpointId||"").toUpperCase(),cp]));const course=(d.courses||[]).find(c=>String(c.courseId||"")===String(d.result?.courseId||""));const routeCoords=[];if(course){(course.points||[]).forEach(id=>{const cp=cpMap.get(String(id||"").toUpperCase());if(cp)routeCoords.push([Number(cp.lat),Number(cp.lon)]);});}if(!["free","score","mixed"].includes(d.result?.courseFormat)&&routeCoords.length>1)L.polyline(routeCoords,{color:"#c9a94f",weight:2,opacity:.55,dashArray:"5 7"}).addTo(state.routeLayer);(d.checkpoints||[]).forEach(cp=>{const icon=L.divIcon({className:"",html:markerHtml(cp),iconSize:[22,22],iconAnchor:[11,11]});const m=L.marker([Number(cp.lat),Number(cp.lon)],{icon,zIndexOffset:900}).addTo(state.checkpointLayer);m.on("click",()=>seekObjective(String(cp.type||"").toUpperCase()==="SALIDA"?"START":String(cp.type||"").toUpperCase()==="LLEGADA"?"FINISH":String(cp.checkpointId||"").toUpperCase()));state.checkpointMarkers.set(String(cp.type||"").toUpperCase()==="SALIDA"?"START":String(cp.type||"").toUpperCase()==="LLEGADA"?"FINISH":String(cp.checkpointId||"").toUpperCase(),{m,cp});});clearTimeout(layoutTimer);layoutTimer=setTimeout(()=>{layoutTimer=0;map.invalidateSize();fit();draw();},100);}
  function fit(){const map=state.map,L=globalThis.L,d=state.detail;if(!map||!L||!d)return;const coords=[];(d.track||[]).forEach(p=>{coords.push([Number(p.lat),Number(p.lng)]);});(d.checkpoints||[]).forEach(cp=>{coords.push([Number(cp.lat),Number(cp.lon)]);});if(coords.length===1)map.setView(coords[0],16);else if(coords.length>1)map.fitBounds(L.latLngBounds(coords),{padding:[20,20],maxZoom:17});}
  function paths(list){
    const lines=[];
    for(const p of list){
      if(!lines.length||p.breakBefore)lines.push([]);
      lines.at(-1).push([p.lat,p.lng]);
    }
    return lines;
  }
  function prepare(){
    const d=state.detail;
    state.points=d.track.map(p=>({...p,playMs:p.at-d.playback.from}));
    state.duration=d.playback.to-d.playback.from;
    state.current=0;
    state.heading=null;
    state.objectives=d.controlPasses.filter(p=>p.kind==="hit"&&p.passedAtMs>d.playback.from);
  }
  function pointAt(t){
    const pts=state.points;
    if(!pts.length||t<pts[0].playMs||t>pts.at(-1).playMs)return null;
    let lo=0,hi=pts.length;
    while(lo+1<hi){
      const mid=(lo+hi)>>1;
      if(pts[mid].playMs<=t)lo=mid;else hi=mid;
    }
    const a=pts[lo],b=pts[hi];
    if(a.playMs===t||!b)return {...a,index:lo};
    if(b.breakBefore)return null;
    const k=(t-a.playMs)/(b.playMs-a.playMs);
    return {lat:a.lat+(b.lat-a.lat)*k,lng:a.lng+(b.lng-a.lng)*k,playMs:t,index:lo};
  }
  function metersBetween(a,b){if(!a||!b)return 0;const R=6371000,toRad=x=>Number(x)*Math.PI/180,lat1=toRad(a.lat),lat2=toRad(b.lat),dLat=lat2-lat1,dLng=toRad(Number(b.lng)-Number(a.lng));const h=Math.sin(dLat/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(h)));}
  function bearingBetween(a,b){if(!a||!b)return null;const toRad=x=>Number(x)*Math.PI/180,toDeg=x=>x*180/Math.PI,p1=toRad(a.lat),p2=toRad(b.lat),dl=toRad(Number(b.lng)-Number(a.lng)),y=Math.sin(dl)*Math.cos(p2),x=Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(dl);if(Math.abs(x)<1e-12&&Math.abs(y)<1e-12)return null;return (toDeg(Math.atan2(y,x))+360)%360;}
  function headingAt(pos){
    const pts=state.points;
    for(let i=pos.index+1;i<Math.min(pts.length,pos.index+16);i++){
      if(pts[i].breakBefore)break;
      if(metersBetween(pos,pts[i])>=2)return bearingBetween(pos,pts[i]);
    }
    for(let i=pos.index;i>=Math.max(0,pos.index-15);i--){
      if(metersBetween(pts[i],pos)>=2)return bearingBetween(pts[i],pos);
      if(pts[i].breakBefore)break;
    }
    return null;
  }
  function applyHeading(pos){const target=headingAt(pos);if(!Number.isFinite(target)||!state.marker)return;if(!Number.isFinite(state.heading))state.heading=target;else{const normalized=((state.heading%360)+360)%360,delta=((target-normalized+540)%360)-180;state.heading+=delta;}const arrow=state.marker.getElement()?.querySelector(".r7h-runner-arrow");if(arrow)arrow.style.transform=`rotate(${state.heading}deg)`;}
  function objectiveAt(ms){
    const d=state.detail,leg=d.playback;
    if(leg.title)return {key:leg.target,label:leg.destination};
    const t=leg.from+ms;
    let lo=0,hi=state.objectives.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(state.objectives[mid].passedAtMs<=t)lo=mid+1;else hi=mid;
    }
    if(!Number.isFinite(d.result.startedAtMs))return {key:"",label:"GPS"};
    const row=state.objectives[lo];
    if(row)return {key:String(row.checkpointId).toUpperCase(),label:row.checkpointId};
    return d.result.status==="finished"?{key:"FINISH",label:"LLEGADA"}:{key:"",label:"Fin del registro"};
  }
  function objectiveRows(){
    const d=state.detail;
    return ["free","score","mixed"].includes(d.result.courseFormat)?d.controlPasses.filter(p=>p.kind==="hit"):d.controlPasses;
  }
  function objectiveStart(key){if(key==='START')return 0;const rows=objectiveRows(),start=Number(state.detail?.result?.startedAtMs||state.detail?.track?.[0]?.at||0);let at=0;for(const row of rows){if(String(row.checkpointId).toUpperCase()===key)return at;const passed=Number(row.passedAtMs||0);if(passed&&start)at=Math.max(at,passed-start);}return key==='FINISH'?at:null;}
  function seekObjective(key){if(state.detail.playback.title)return;const at=objectiveStart(key);if(at===null)return;stop(false);state.current=Math.max(0,Math.min(state.duration,at));state.heading=null;draw();}
  function renderSeq(){const box=q('r7hSeq'),d=state.detail;if(!box||!d)return;
    box.scrollLeft=0;
    if(d.playback.title){box.replaceChildren();return;}
    const button=(key,label,cls)=>'<button type="button" class="r7h-node '+cls+'" data-r7-seek="'+esc(key)+'" aria-label="Ir al inicio del tramo '+esc(label)+'">'+esc(label)+'</button>';box.innerHTML=button('START','S','ok')+objectiveRows().map(row=>{const id=String(row.checkpointId||'').toUpperCase();return button(id,id,statusFor(id));}).join('')+(d.result?.status==='finished'?button('FINISH','L','ok'):'');box.querySelectorAll('[data-r7-seek]').forEach(btn=>btn.addEventListener('click',()=>seekObjective(btn.dataset.r7Seek)));}
  // Each completed section keeps its Leaflet geometry. Adjacent sections share
  // their endpoint so the trail stays continuous, including after a seek.
  const trailSectionSize = 128;
  const trailStyle = {color:"#e3bf66", weight:5, opacity:.95, lineCap:"round", interactive:false};
  const trailSections = [];
  let trailIndex = -1;
  let trailTip = null;

  function resetTrail() {
    trailSections.length = 0;
    trailIndex = -1;
    trailTip = null;
    state.trail = null;
  }

  function updateTrail(pos) {
    const L = globalThis.L;
    if (trailIndex !== pos.index) {
      const complete = Math.floor(pos.index / trailSectionSize);
      while (trailSections.length > complete) {
        state.playLayer.removeLayer(trailSections.pop());
      }
      while (trailSections.length < complete) {
        const start = trailSections.length * trailSectionSize;
        const points = state.points.slice(start, start + trailSectionSize + 1);
        trailSections.push(L.polyline(paths(points), trailStyle).addTo(state.playLayer));
      }
      const partial = paths(state.points.slice(complete * trailSectionSize, pos.index + 1));
      if (state.trail) state.trail.setLatLngs(partial);
      else state.trail = L.polyline(partial, trailStyle).addTo(state.playLayer);
      trailIndex = pos.index;
    }

    const tip = pos.gap?[]:[state.points[pos.index], pos];
    if (trailTip) trailTip.setLatLngs(tip);
    else trailTip = L.polyline(tip, trailStyle).addTo(state.playLayer);
  }

  function draw(){const L=globalThis.L,map=state.map;if(!L||!map)return;const pos=pointAt(state.current),obj=objectiveAt(state.current);if(pos){if(!state.marker){const icon=L.divIcon({className:"",html:`<div class="r7h-runner-icon"><span class="r7h-runner-arrow">${globalThis.MILITOPO_RUNNER_MARKER.arrow(globalThis.MILITOPO_RUNNER_MARKER.color(state.detail?.result?.runnerUid||globalThis.MILITOPO_V2_AUTH?.uid))}</span></div>`,iconSize:[34,34],iconAnchor:[17,17]});state.marker=L.marker([pos.lat,pos.lng],{icon,zIndexOffset:1800,interactive:false}).addTo(state.playLayer);}else state.marker.setLatLng([pos.lat,pos.lng]);state.marker.setOpacity(1);applyHeading(pos);updateTrail(pos);}
    else{
      state.marker?.setOpacity(0);state.heading=null;
      let lo=0,hi=state.points.length;
      while(lo<hi){const mid=(lo+hi)>>1;if(state.points[mid].playMs<=state.current)lo=mid+1;else hi=mid}
      if(lo>0)updateTrail({index:lo-1,gap:true});
      else if(trailIndex>=0){for(const line of [...trailSections,state.trail,trailTip])if(line)state.playLayer.removeLayer(line);resetTrail()}
    }
    const entry=state.checkpointMarkers.get(obj.key);if(entry){const latlng=[Number(entry.cp.lat),Number(entry.cp.lon)];if(!state.objectiveMarker){const icon=L.divIcon({className:"",html:'<div class="r7h-objective-icon"></div>',iconSize:[28,28],iconAnchor:[14,14]});state.objectiveMarker=L.marker(latlng,{icon,zIndexOffset:2200,interactive:false}).addTo(state.playLayer);}else state.objectiveMarker.setLatLng(latlng);}else if(state.objectiveMarker){state.playLayer.removeLayer(state.objectiveMarker);state.objectiveMarker=null;}q("r7hObjective").textContent=pos?obj.label:"Sin señal GPS";q("r7hObjectiveMeta").textContent=fmtDuration(state.current);q("r7hClock").textContent=`${fmtDuration(state.current)} / ${fmtDuration(state.duration)}`;q("r7hSlider").value=state.duration?String(Math.round((state.current/state.duration)*1000)):"0";q("r7hPlay").textContent=state.playing?"⏸ Pausa":"▶ Reproducir";}
  function loop(now){if(!state.playing)return;if(!state.lastFrame)state.lastFrame=now;const dt=Math.min(350,Math.max(0,now-state.lastFrame));if(dt<32){state.raf=requestAnimationFrame(loop);return}state.lastFrame=now;state.current=Math.min(state.duration,state.current+dt*state.speed);draw();if(state.current>=state.duration){stop(true);return;}state.raf=requestAnimationFrame(loop);}
  function toggle(){if(!state.duration||!state.points.length)return;if(state.playing){stop(true);return;}if(state.current>=state.duration)state.current=0;state.playing=true;state.lastFrame=0;draw();state.raf=requestAnimationFrame(loop);}
  function stop(redraw=true){state.playing=false;state.lastFrame=0;if(state.raf){cancelAnimationFrame(state.raf);state.raf=0;}if(redraw)draw();}
  function removeRacePlanLayer(){if(state.map&&state.racePlan){try{if(state.map.hasLayer(state.racePlan))state.map.removeLayer(state.racePlan);}catch(_){}}cleanupRacePlan();}
  function normalizeBaseLayer(){const map=state.map;if(!map||!state.layers?.mapant)return;removeRacePlanLayer();if(state.base&&map.hasLayer(state.base))return;state.base=state.layers.mapant.addTo(map);state.baseKey="mapant";state.root?.querySelectorAll("[data-r7-layer]").forEach(b=>b.classList.toggle("active",b.dataset.r7Layer==="mapant"));}
  function close() {
    viewGeneration++;
    layerGeneration++;
    clearTimeout(layoutTimer);
    stop(false);
    if(!state.root)return;
    setLayerMenu(false);
    removeRacePlanLayer();
    if (state.baseKey === "custom") state.baseKey = "mapant";
    state.map?.remove();
    resetTrail();
    Object.assign(state, {
      map:null, base:null, layers:{}, trackLayer:null, routeLayer:null, checkpointLayer:null, playLayer:null,
      marker:null, objectiveMarker:null, detail:null,  points:[], objectives:[]
    });
    state.checkpointMarkers.clear();
    state.resize?.disconnect();state.resize=null;
    state.root.remove();state.root=null;
    document.body.style.overflow=state.previousOverflow;
    state.returnFocus?.focus?.({preventScroll:true});state.returnFocus=null;
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&state.playing)stop(true)});
  async function open(payload = {}) {
    const detail=payload.detail||null;
    if(!detail?.result)throw new Error("No hay datos históricos para analizar.");
    if(state.root)close();
    const generation=++viewGeneration;
    layerGeneration++;
    clearTimeout(layoutTimer);
    stop(false);
    await Promise.all([
      loadScript("../../js/v2/maps/runner-marker.js?v=2.0.78",()=>!!globalThis.MILITOPO_RUNNER_MARKER),
      ensureLeaflet()
    ]);
    if(generation!==viewGeneration||!payload.active?.())return;
    state.detail=detail;
    state.previousOverflow=document.body.style.overflow;
    state.returnFocus=document.activeElement;
    try{
      ensureRoot().classList.add("open");
      q("r7hSpeed").value=String(state.speed);
      const leg=detail.playback;
      q("r7hClose").focus({preventScroll:true});
      q("r7hObjective").previousElementSibling.textContent=leg.title?"Tramo":detail.result.courseFormat==="linear"?"Objetivo":"Siguiente visita";
      document.body.style.overflow="hidden";
      q("r7hTitle").textContent=leg.title||payload.eventName||detail.event?.eventName||"Carrera";
      const score=detail.result.score;
      q("r7hDescription").textContent=(score?"Score · "+score.gross+" − "+score.deduction+" = "+score.net+" pts · ":"")+String(detail.event?.description||"").trim().slice(0,500);
      if(leg.title)q("r7hDescription").textContent=payload.eventName||detail.event.eventName;
      if(leg.missing||detail.trackMeta?.downsampled)q("r7hDescription").textContent=[leg.missing?(leg.missing<1000?"<1 s":fmtDuration(leg.missing))+" sin trazado":"",detail.trackMeta?.downsampled?"GPS reducido":""].filter(Boolean).join(" · ");
      q("r7hDescription").hidden=!q("r7hDescription").textContent;
      const kpi=(id,title,value)=>{
        const el=q(id);el.previousElementSibling.textContent=title;el.textContent=value;
      };
      const r=detail.result;
      if(leg.title){
        kpi("r7hOfficial","Parcial",fmtDuration(leg.to-leg.from));
        kpi("r7hDistance",leg.missing?"GPS parcial":"Distancia GPS",fmtDistance(leg.metres));
        kpi("r7hControls","Desde",fmtDuration(leg.from-r.startedAtMs));
        kpi("r7hAccuracy","Hasta",fmtDuration(leg.to-r.startedAtMs));
      }else{
        kpi("r7hOfficial",r.status==="finished"?"Tiempo oficial":"Tiempo real",fmtDuration((r.status==="finished"?r.officialDurationMs:r.durationMs)??-1));
        kpi("r7hDistance",r.gpsEvidence?.missingMs?"GPS parcial":"Distancia GPS",r.gpsEvidence?(r.gpsEvidence.distanceM==null?"—":fmtDistance(r.gpsEvidence.distanceM)):r.trackDistanceM>0?fmtDistance(r.trackDistanceM):"—");
        kpi("r7hControls","Controles",(r.controlDetectedCount??0)+"/"+(r.controlExpectedCount??"—"));
        kpi("r7hAccuracy","Precisión GPS",r.gpsAccuracy?.averageM>0?Number(r.gpsAccuracy.averageM).toFixed(1)+" m":"—");
      }
      const my=payload.classification?.my||{};
      q("r7hRank").innerHTML=`<span><small>GENERAL</small><b>${my.generalRank?`${esc(my.generalRank)}º de ${esc(my.generalRankedCount||my.generalCount||"—")}`:"—"}</b></span><span><small>${esc(my.routeId||detail.result.courseId||"RECORRIDO")}</small><b>${my.routeRank?`${esc(my.routeRank)}º de ${esc(my.routeRankedCount||my.routeCount||"—")}`:"—"}</b></span>`;
      renderSeq();
      prepare();
      ensureMap();
      normalizeBaseLayer();
      if(window.ResizeObserver){
        state.resize=new ResizeObserver(()=>{
          if(generation!==viewGeneration||!state.map)return;
          state.map.invalidateSize({pan:false});fit();
        });
        state.resize.observe(q("r7hMap"));
      }
      renderMap();
      draw();
    }catch(error){close();throw error}
  }
  globalThis.MILITOPO_RUNNER_HISTORY_V2={open,close,version:VERSION,
    openLivePlan(options){MilitopoRunnerPlan.open({...options,ensureLeaflet,createBase:createLiveBase});}
  };
})();
