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
.r7h-marker{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;border:2px solid #f2d28a;background:#16241a;color:#fff;font-size:7px;font-weight:950;box-shadow:0 3px 8px rgba(0,0,0,.45)}.r7h-marker.start{border-radius:5px;background:#2e7549;border-color:#e5ffe8}.r7h-marker.finish{background:#502d29;border-color:#f0b4aa}.r7h-marker.skip{border-color:#f0a45d;box-shadow:0 0 0 3px rgba(240,164,93,.14),0 3px 8px rgba(0,0,0,.45)}.r7h-marker.pending{border-color:#d66d60}.r7h-runner-icon{width:34px;height:34px;display:block;background:transparent;border:0;box-shadow:none}.r7h-runner-arrow{display:block;width:34px;height:34px;transform-origin:50% 50%;transition:transform .13s linear;will-change:transform}.r7h-objective-icon{width:28px;height:28px;border:3px solid #fff16c;border-radius:50%;box-shadow:0 0 0 5px rgba(255,225,88,.20),0 0 17px rgba(255,213,55,.86);animation:r7hPulse 1.55s ease-out infinite}@keyframes r7hPulse{0%{transform:scale(.75);opacity:1}80%,100%{transform:scale(1.35);opacity:.12}}.r7h .leaflet-control-attribution{font-size:7px;background:rgba(8,15,10,.64);color:#b6c0b6}.r7h .leaflet-control-attribution a{color:#e2ca8a}
#r7RunnerHistory{
 position:fixed;inset:0;z-index:520000;display:none;isolation:isolate;overflow:hidden;
 box-sizing:border-box;font:500 14px/1.2 system-ui,sans-serif;font-variant-numeric:tabular-nums;
 padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);
 -webkit-text-size-adjust:100%;color-scheme:dark;--edge:clamp(10px,3.8vw,22px);--gold:#ffda8b
}
#r7RunnerHistory.open{display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;grid-template-columns:minmax(0,1fr)}
#r7RunnerHistory *{box-sizing:border-box}
#r7RunnerHistory .r7h-art{display:block;width:21px;height:21px;flex:none;pointer-events:none}
#r7RunnerHistory .r7h-head{display:grid;grid-template-columns:minmax(0,1fr) 44px;gap:8px;align-items:center;padding:8px var(--edge)}
#r7RunnerHistory .r7h-head small{display:block;font:750 10px/1.4 system-ui;text-transform:uppercase;letter-spacing:.16em}
#r7RunnerHistory .r7h-head strong{display:block;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:760 17px/1.25 system-ui}
#r7RunnerHistory .r7h-head p:not([hidden]){display:block;max-height:2.55em;overflow:auto;white-space:normal;font:500 12px/1.26 system-ui;color:#c1d6c9}
#r7RunnerHistory .r7h-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));align-items:stretch;padding:9px 3px}
#r7RunnerHistory .r7h-kpi{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;justify-items:center;gap:3px;text-align:center;padding:0 2px;min-width:0;--accent:var(--gold)}
#r7RunnerHistory .r7h-kpi:nth-child(2){--accent:#80e7bd}
#r7RunnerHistory .r7h-kpi:nth-child(3){--accent:#cdb6ff}
#r7RunnerHistory .r7h-kpi:nth-child(4){--accent:#9acbff}
#r7RunnerHistory .r7h-kpi svg{width:17px;height:17px;color:var(--accent)}
#r7RunnerHistory .r7h-kpi b{grid-row:2;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
#r7RunnerHistory.open .r7h-main{min-width:0;min-height:0;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(100px,1fr) auto;overflow:auto;overscroll-behavior:contain}
#r7RunnerHistory .r7h-mapwrap{position:relative;isolation:isolate;min-height:0;min-width:0;overflow:hidden}
#r7RunnerHistory .r7h-map{position:absolute;inset:0;z-index:0}
#r7RunnerHistory .r7h-layerbox,#r7RunnerHistory .r7h-fit{position:absolute;z-index:2;top:10px;left:10px}
#r7RunnerHistory .r7h-fit{right:10px;left:auto;z-index:1}
#r7RunnerHistory .r7h-layers{position:absolute;display:none;top:49px;left:0;gap:4px;padding:5px;width:min(224px,100vw - 20px);border-radius:16px;grid-template-columns:1fr 1fr}
#r7RunnerHistory .r7h-layers.open{display:grid}
#r7hNotice:not([hidden]){position:absolute;bottom:24px;left:50%;transform:translateX(-50%);width:max-content;max-width:95%;padding:8px 12px;background:#10221ef5;color:#ffdea4;border-radius:12px;pointer-events:none;font-size:12px;text-align:center}
#r7RunnerHistory .r7h-player{min-width:0;padding:12px var(--edge) 10px;display:grid;align-content:center;gap:4px;grid-template-columns:minmax(0,1fr)}
#r7RunnerHistory .r7h-objective{display:flex;align-items:center;gap:7px;min-width:0;padding:0 0 3px}
#r7RunnerHistory .r7h-objective svg{color:var(--gold);width:18px;height:18px}
#r7RunnerHistory .r7h-objective small{font:600 12px/1.25 system-ui}
#r7RunnerHistory .r7h-objective strong{font:740 15px/1.25 system-ui;overflow-wrap:anywhere;flex:1}
#r7RunnerHistory .r7h-seq:not(:empty){display:flex;align-items:center;min-width:0;overflow:auto;gap:6px;scrollbar-width:none;overscroll-behavior-x:contain;padding:2px 0}
#r7RunnerHistory .r7h-seq::-webkit-scrollbar{display:none}
#r7RunnerHistory .r7h-timeline{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;font:650 12px/1.1 system-ui;font-variant-numeric:tabular-nums;color:#c0d3ca}
#r7hObjectiveMeta{color:var(--gold)}
#r7RunnerHistory .r7h-controls{display:grid;grid-template-columns:1fr 1fr 62px 1fr 1fr;align-items:center;justify-items:center;max-width:460px;margin:auto;width:100%}
#r7RunnerHistory .r7h-rate{position:relative;width:57px}
#r7RunnerHistory .r7h-rate svg{position:absolute;width:14px;right:4px;top:50%;transform:translateY(-50%);color:var(--gold)}
#r7RunnerHistory .r7h-foot{display:flex;gap:9px;justify-content:center;align-items:center;padding:11px var(--edge)}
#r7RunnerHistory .r7h-foot svg{color:var(--gold);width:18px;height:18px}
#r7RunnerHistory .r7h-rank{min-width:0;display:flex;align-items:center;gap:12px}
#r7RunnerHistory .r7h-rank span{min-width:0;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:3px 7px;text-align:center;overflow-wrap:anywhere}
#r7RunnerHistory .r7h-rank small{font:650 10px/1.25 system-ui;letter-spacing:.04em}
#r7RunnerHistory .r7h-rank b{font-size:13px}
@layer fieldFinish{
 #r7RunnerHistory{background:#091a15!important;color:#faf7e9!important}
 #r7RunnerHistory .r7h-head{background:linear-gradient(112deg,#18352c,#0b211b)!important;border-bottom:1px solid #dfeccd20!important}
 #r7RunnerHistory .r7h-head small{color:var(--gold)!important}
 #r7RunnerHistory .r7h-kpis{background:#10241f!important;border-bottom:1px solid #bdd9c844!important}
 #r7RunnerHistory .r7h-kpi,#r7RunnerHistory .r7h-objective,#r7RunnerHistory .r7h-rank span{
  border:none!important;border-radius:0!important;box-shadow:none!important;background:transparent!important
 }
 #r7RunnerHistory .r7h-kpi+.r7h-kpi,#r7RunnerHistory .r7h-rank span+span{border-left:1px solid #cee2ce2b!important}
 #r7RunnerHistory .r7h-rank span+span{padding-left:12px}
 #r7RunnerHistory .r7h-kpi b{font-size:clamp(13px,3.8vw,16px)!important;color:#fffbef!important}
 #r7RunnerHistory .r7h-kpi small{font:550 clamp(10px,2.85vw,12px)/1.22 system-ui!important;letter-spacing:0!important;color:#bed3c9!important}
 #r7RunnerHistory :is(.r7h-head,.r7h-layerbox,.r7h-player) button,
 #r7RunnerHistory button.r7h-fit{
  display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:6px!important;
  min-height:44px!important;min-width:44px!important;width:auto!important;margin:0!important;padding:0!important;
  border:1px solid #9fc2ad50!important;border-radius:14px!important;
  font:650 13px/1.2 system-ui!important;letter-spacing:0!important;text-transform:none!important;
  background:#19332b!important;color:#e3f2e7!important;-webkit-text-fill-color:currentColor!important;
  box-shadow:none!important;touch-action:manipulation;cursor:pointer;transition:transform .14s ease
 }
 #r7RunnerHistory :is(.r7h-head,.r7h-layerbox,.r7h-player) button:active,#r7RunnerHistory .r7h-fit:active{transform:scale(.94)!important}
 #r7RunnerHistory :is(button,input,select):focus-visible{outline:2px solid #ffdb91!important;outline-offset:-3px!important}
 #r7RunnerHistory button.r7h-close{background:#faf1ce0c!important;color:var(--gold)!important}
 #r7RunnerHistory .r7h-mapwrap :is(.r7h-layer-toggle,.r7h-fit,.r7h-layers){
  box-shadow:0 3px 12px #03130e48!important;color:#ffdf9d!important;background:#0a201cf7!important;border:1px solid #f6e5ad80!important
 }
 #r7RunnerHistory button.r7h-layer-toggle{padding:0 12px!important}
 #r7RunnerHistory .r7h-layers button[data-r7-layer]{font-size:12px!important;border-radius:10px!important}
 #r7RunnerHistory .r7h-layers button.active{background:#f8d68b!important;color:#192419!important}
 #r7RunnerHistory .r7h-player{border-top:1px solid #b7d0bc4d!important;background:linear-gradient(168deg,#18362f,#0a1c18 87%)!important}
 #r7RunnerHistory .r7h-objective small,#r7RunnerHistory .r7h-rank small{color:#c3d8cd!important}
 #r7RunnerHistory .r7h-objective strong,#r7RunnerHistory .r7h-rank b{color:#ffdc91!important}
 #r7RunnerHistory .r7h-player button.r7h-node{
  flex:0 0 auto;min-height:40px!important;padding:0 10px!important;border-radius:12px!important;font-size:12px!important
 }
 #r7RunnerHistory .r7h-seq button.r7h-node.ok{color:#a1f0cc!important;background:#153e33!important;border-color:#70ddb954!important}
 #r7RunnerHistory .r7h-seq button.r7h-node.ok::before{content:"✓"!important}
 #r7RunnerHistory .r7h-seq button.r7h-node.skip{color:#ffca91!important;background:#452e1e!important;border-color:#f59b5580!important}
 #r7RunnerHistory .r7h-seq button.r7h-node.skip::before{content:"!"!important}
 #r7RunnerHistory .r7h-seq button.r7h-node.pending{color:#ffc0b6!important;background:#402822!important}
 #r7RunnerHistory .r7h-seq button.r7h-node[aria-current=step]{box-shadow:inset 0 0 0 1px var(--gold)!important;border-color:var(--gold)!important}
 #r7RunnerHistory #r7hSlider{
  appearance:none!important;-webkit-appearance:none!important;height:34px!important;min-height:0!important;min-width:0!important;
  width:100%!important;padding:0!important;border:none!important;border-radius:0!important;margin:0!important;box-shadow:none!important;
  background:linear-gradient(to right,#ffe19b var(--progress,0%),#77918577 var(--progress,0%)) center/100% 5px no-repeat!important;
  accent-color:var(--gold)!important;cursor:pointer
 }
 #r7hSlider::-webkit-slider-thumb{-webkit-appearance:none;width:17px;height:17px;background:#ffe5a7;border:2px solid #ffeab0;border-radius:50%;box-shadow:0 0 0 5px #f4cb6925}
 #r7hSlider::-moz-range-thumb{width:15px;height:15px;background:#ffe5a7;border:1px solid #ffeab0;border-radius:50%}
 #r7RunnerHistory #r7hPlay{
  width:58px!important;height:58px!important;border-radius:50%!important;color:#172414!important;
  background:linear-gradient(140deg,#ffeab1,#e8b44f)!important;border:1px solid #ffe9ab!important;
  box-shadow:0 0 0 4px #f5ca7015,0 6px 16px #01160e55!important
 }
 #r7RunnerHistory #r7hPlay .r7h-art{width:26px;height:26px}
 #r7RunnerHistory #r7hPlay:not(.is-playing) svg:last-child,#r7RunnerHistory #r7hPlay.is-playing svg:first-child{display:none!important}
 #r7RunnerHistory :is(#r7hBack,#r7hNext,#r7hReset){background:none!important;border:0!important;width:48px!important;height:48px!important}
 #r7RunnerHistory :is(#r7hBack,#r7hNext) svg{width:32px;height:32px}
 #r7RunnerHistory #r7hReset{flex-direction:column!important;gap:3px!important;font:550 10px/1.2 system-ui!important;color:#c0dace!important}
 #r7RunnerHistory #r7hSpeed{
  width:100%!important;min-width:0!important;height:44px!important;min-height:44px!important;margin:0!important;
  font:680 16px/1.2 system-ui!important;background:#1a372f!important;border:1px solid #a7ccb352!important;
  border-radius:14px!important;color:var(--gold)!important;-webkit-text-fill-color:currentColor!important;
  -webkit-appearance:none!important;appearance:none!important;padding:0 14px 0 2px!important;text-align:center!important;text-align-last:center
 }
 #r7RunnerHistory .r7h-foot{background:#091a15!important;border-top:1px solid #b8d7ba21!important}
}
@media (max-height:660px){
 #r7RunnerHistory .r7h-kpi svg{display:none}
 #r7RunnerHistory .r7h-kpi b{grid-row:1}
 #r7RunnerHistory .r7h-kpis,#r7RunnerHistory .r7h-head,#r7RunnerHistory .r7h-foot{padding-block:5px}
 #r7RunnerHistory .r7h-player{padding-block:6px;gap:1px}
}
@media (orientation:landscape) and (max-height:550px),(min-width:960px){
 #r7RunnerHistory.open .r7h-main{grid-template-columns:minmax(0,1fr) clamp(282px,41%,416px);grid-template-rows:minmax(0,1fr)}
 #r7RunnerHistory.open .r7h-player{display:flex;flex-direction:column;justify-content:flex-start;overflow:auto;padding:8px 10px;gap:4px}
 #r7RunnerHistory.open .r7h-player>*{flex:none;width:100%}
 #r7RunnerHistory.open .r7h-objective{margin-top:auto}
 #r7RunnerHistory.open .r7h-controls{margin:0 auto auto}
 #r7RunnerHistory.open .r7h-head p:not([hidden]){display:block;max-height:1.3em}
}
@media (prefers-reduced-motion:reduce){
 #r7RunnerHistory button,#r7RunnerHistory .r7h-runner-arrow,#r7RunnerHistory .r7h-objective-icon{transition:none!important;animation:none!important}
}
#r7RunnerHistory .r7h-layerbox{max-width:calc(100% - 20px)}
#r7RunnerHistory .r7h-mapwrap{container:replayMap / size}
@container replayMap (max-width:245px){
 #r7RunnerHistory .r7h-layers{width:calc(100cqw - 20px)}
}
@container replayMap (max-height:172px){
 #r7RunnerHistory .r7h-layers{max-height:calc(100cqh - 62px);overflow:auto}
}
  `;document.head.appendChild(s);}
  function ensureRoot(){
    injectStyle();if(state.root)return state.root;
    const root=document.createElement("section");root.className="r7h";root.id="r7RunnerHistory";root.setAttribute("role","dialog");root.setAttribute("aria-labelledby","r7hTitle");root.innerHTML=`
<header class="r7h-head">
 <div><small>Reproductor GPS</small><strong id="r7hTitle">Carrera</strong><p id="r7hDescription" class="race-description" hidden></p></div>
 <button class="r7h-close" id="r7hClose" type="button" aria-label="Cerrar reproductor"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6"/></svg></button>
</header>
<div class="r7h-kpis">
 <div class="r7h-kpi"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2h6m-3 0v3m6 2 2-2M12 9v5l3 2M21 14a9 9 0 1 1-18 0 9 9 0 1 1 18 0"/></svg><small>Tiempo oficial</small><b id="r7hOfficial">—</b></div>
 <div class="r7h-kpi"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 6h9a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h9M7 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0m14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0"/></svg><small>Distancia GPS</small><b id="r7hDistance">—</b></div>
 <div class="r7h-kpi"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 22V4c5-5 9 4 15-1v11c-6 5-10-4-15 1"/></svg><small>Controles</small><b id="r7hControls">—</b></div>
 <div class="r7h-kpi"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 2v5m0 10v5M2 12h5m10 0h5M12 12h.01"/></svg><small>Precisión GPS</small><b id="r7hAccuracy">—</b></div>
</div>
<main class="r7h-main">
 <div class="r7h-mapwrap">
  <div id="r7hMap" class="r7h-map"></div>
  <div class="r7h-layerbox">
   <button id="r7hLayerToggle" class="r7h-layer-toggle" type="button" aria-expanded="false" aria-controls="r7hLayers"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5"/></svg>Capas</button>
   <nav class="r7h-layers" id="r7hLayers" aria-label="Mapa base">
    <button type="button" data-r7-layer="mapant" class="active">MapAnt</button><button type="button" data-r7-layer="ign">IGN</button>
    <button type="button" data-r7-layer="aerial">Aéreo</button><button type="button" data-r7-layer="custom">Plano de carrera</button>
   </nav>
  </div>
  <button id="r7hFit" class="r7h-fit" type="button" title="Encuadrar recorrido" aria-label="Encuadrar recorrido"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0"/></svg></button>
  <span id="r7hNotice" role="status" hidden></span>
 </div>
 <div class="r7h-player">
  <div class="r7h-objective"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0"/></svg><small>Objetivo</small><strong id="r7hObjective">—</strong></div>
  <div id="r7hSeq" class="r7h-seq" role="group" aria-label="Ir a un tramo"></div>
  <div class="r7h-timeline">
   <b id="r7hObjectiveMeta">0:00</b>
   <input id="r7hSlider" class="r7h-slider" type="range" min="0" max="1000" value="0" step="1" aria-label="Línea temporal">
   <span class="r7h-clock" id="r7hClock">0:00</span>
  </div>
  <div class="r7h-controls">
   <button id="r7hReset" type="button" title="Reiniciar" aria-label="Reiniciar"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4v6h6M4 10a8.4 8.4 0 1 1 1 7"/></svg><span>Reiniciar</span></button>
   <button id="r7hBack" type="button" aria-label="Retroceder 10 segundos" title="Retroceder 10 segundos"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 1 8 4l3 3M8 4h4a9 9 0 1 1-8 5"/><text x="12" y="16" stroke="none" fill="currentColor" text-anchor="middle" font-size="8" font-weight="750">10</text></svg></button>
   <button id="r7hPlay" type="button" aria-label="Reproducir" title="Reproducir"><svg class="r7h-art" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4 20 12 7 20z"/></svg><svg class="r7h-art" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg></button>
   <button id="r7hNext" type="button" aria-label="Avanzar 10 segundos" title="Avanzar 10 segundos"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 1l3 3-3 3m3-3h-4a9 9 0 1 0 8 5"/><text x="12" y="16" stroke="none" fill="currentColor" text-anchor="middle" font-size="8" font-weight="750">10</text></svg></button>
   <div class="r7h-rate"><select id="r7hSpeed" class="r7h-speed" aria-label="Velocidad de reproducción"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option><option value="10">10×</option><option value="20">20×</option></select><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></div>
  </div>
 </div>
</main>
<footer class="r7h-foot"><svg class="r7h-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7m11-7h4q0 7-5 7m-5 3v6m-5 0h10"/></svg><div class="r7h-rank" id="r7hRank"></div></footer>
`;
    document.body.appendChild(root);state.root=root;
    q("r7hClose")?.addEventListener("click",close);q("r7hPlay")?.addEventListener("click",toggle);q("r7hReset")?.addEventListener("click",()=>{stop(false);state.current=0;state.heading=null;draw();});q("r7hSpeed")?.addEventListener("change",e=>{state.speed=[1,2,4,10,20].includes(Number(e.target.value))?Number(e.target.value):1;});q("r7hSlider")?.addEventListener("input",e=>{stop(false);state.current=state.duration*(Math.max(0,Math.min(1000,Number(e.target.value)||0))/1000);state.heading=null;draw();});q("r7hFit")?.addEventListener("click",fit);
    q("r7hBack").addEventListener("click",()=>jump(-10000));
    q("r7hNext").addEventListener("click",()=>jump(10000));
    q("r7hLayerToggle")?.addEventListener("click",()=>setLayerMenu(!state.layerMenuOpen));q("r7hMap")?.addEventListener("click",()=>setLayerMenu(false));
    root.querySelectorAll("[data-r7-layer]").forEach(btn=>btn.addEventListener("click",()=>switchLayer(btn.dataset.r7Layer)));
    return root;
  }
  // Saltos en tiempo de carrera, independientes del multiplicador.
  function jump(delta){
    if(!state.detail||!state.duration)return;
    state.current=Math.min(state.duration,Math.max(0,state.current+delta));
    if(state.current===state.duration)stop(false);
    state.lastFrame=0;
    state.heading=null;
    draw();
  }
  function setLayerMenu(open){state.layerMenuOpen=!!open;q("r7hLayers")?.classList.toggle("open",state.layerMenuOpen);q("r7hLayerToggle")?.setAttribute("aria-expanded",state.layerMenuOpen?"true":"false");}
  function statusFor(id){const key=String(id||"").toUpperCase();const rows=Array.isArray(state.detail?.controlPasses)?state.detail.controlPasses:[];const row=rows.find(r=>String(r?.checkpointId||"").toUpperCase()===key);if(!row)return "pending";const src=String(row.source||"").toLowerCase(),st=String(row.state||"").toLowerCase();if(row.discarded||src==="discard"||st==="discarded")return "skip";if(row.detected||st==="validated"||["gps","qr","gps_track_recovery"].includes(src))return "ok";return "pending";}
  function markerHtml(cp){const type=String(cp.type||"BALIZA").toUpperCase(),id=type==="SALIDA"?"S":type==="LLEGADA"?"L":String(cp.checkpointId||"B").toUpperCase(),klass=type==="SALIDA"?"start":type==="LLEGADA"?"finish":statusFor(id);return `<div class="r7h-marker ${klass}">${esc(id.length>4?id.slice(-4):id)}</div>`;}
  function markLayer(button,key){
    const selected=button.dataset.r7Layer===key;
    button.classList.toggle("active",selected);
    button.setAttribute("aria-pressed",String(selected));
  }
  function ensureMap(){const L=globalThis.L;if(state.map||!L)return state.map;state.map=L.map(q("r7hMap"),{zoomControl:false,preferCanvas:true,maxZoom:25,zoomSnap:.25,...(state.detail?.event?.planMask ? {zoomAnimation:false,fadeAnimation:false,maxBounds:[[-85,-180],[85,180]],maxBoundsViscosity:1} : {})}).setView([40.2,-3.7],5);
    if(state.detail?.event?.planMask) MilitopoRunnerPlan.coverMap(state.map,state.detail.event.planMask);
    state.layers={mapant:createHistoryMapant(L),ign:createIgnStableLayer(L,"ign"),aerial:createIgnStableLayer(L,"aerial")};
    if(state.detail?.event?.planMask) for(const layer of Object.values(state.layers)) layer.options.noWrap=true;
    state.base=state.layers[state.baseKey].addTo(state.map);state.root.querySelectorAll("[data-r7-layer]").forEach(button=>markLayer(button,state.baseKey));state.trackLayer=L.layerGroup().addTo(state.map);state.routeLayer=L.layerGroup().addTo(state.map);state.checkpointLayer=L.layerGroup().addTo(state.map);state.playLayer=L.layerGroup().addTo(state.map);return state.map;}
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
    q("r7hNotice").hidden=true;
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
      state.root.querySelectorAll("[data-r7-layer]").forEach(button => markLayer(button,wanted));
    } catch (error) {
      if (generation === layerGeneration){
        const note=q("r7hNotice");
        note.textContent=wanted==="custom"?"Plano de carrera no disponible.":"No se pudo cambiar de mapa.";
        note.hidden=false;
        setTimeout(()=>{if(generation===layerGeneration)note.hidden=true},3500);
      }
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
    const entry=state.checkpointMarkers.get(obj.key);if(entry){const latlng=[Number(entry.cp.lat),Number(entry.cp.lon)];if(!state.objectiveMarker){const icon=L.divIcon({className:"",html:'<div class="r7h-objective-icon"></div>',iconSize:[28,28],iconAnchor:[14,14]});state.objectiveMarker=L.marker(latlng,{icon,zIndexOffset:2200,interactive:false}).addTo(state.playLayer);}else state.objectiveMarker.setLatLng(latlng);}else if(state.objectiveMarker){state.playLayer.removeLayer(state.objectiveMarker);state.objectiveMarker=null;}
    updateControls(pos,obj);
  }
  function updateControls(pos,obj){
    const objective=q("r7hObjective"),seq=q("r7hSeq");
    const text=pos?obj.label:"Sin señal GPS";
    if(objective.textContent!==text)objective.textContent=text;
    const key=pos?obj.key:"";
    if(!state.detail.playback.title&&seq.dataset.target!==key){
      seq.dataset.target=key;
      seq.querySelector("[aria-current]")?.removeAttribute("aria-current");
      const next=key&&Array.from(seq.children).find(b=>b.dataset.r7Seek===key);
      if(next){
        next.setAttribute("aria-current","step");
        const bounds=seq.getBoundingClientRect(),item=next.getBoundingClientRect();
        if(item.left<bounds.left||item.right>bounds.right)
          seq.scrollLeft+=item.left-bounds.left-(bounds.width-item.width)/2;
      }
    }
    const now=fmtDuration(state.current),total=fmtDuration(state.duration);
    const slider=q("r7hSlider"),elapsed=q("r7hObjectiveMeta"),clock=q("r7hClock");
    if(now!==elapsed.textContent||!slider.hasAttribute("aria-valuetext")){
      elapsed.textContent=now;
      slider.setAttribute("aria-valuetext",now+" de "+total);
    }
    if(clock.textContent!==total)clock.textContent=total;
    const step=state.duration?Math.round(state.current/state.duration*1000):0;
    if(slider.dataset.step!==String(step)){
      slider.dataset.step=String(step);
      slider.value=String(step);
      slider.style.setProperty("--progress",step/10+"%");
    }
    const play=q("r7hPlay"),action=state.playing?"Pausa":"Reproducir";
    if(play.title!==action){
      play.classList.toggle("is-playing",state.playing);
      play.setAttribute("aria-label",action);
      play.title=action;
    }
  }
  function loop(now){if(!state.playing)return;if(!state.lastFrame)state.lastFrame=now;const dt=Math.min(350,Math.max(0,now-state.lastFrame));if(dt<32){state.raf=requestAnimationFrame(loop);return}state.lastFrame=now;state.current=Math.min(state.duration,state.current+dt*state.speed);draw();if(state.current>=state.duration){stop(true);return;}state.raf=requestAnimationFrame(loop);}
  function toggle(){if(!state.duration||!state.points.length)return;if(state.playing){stop(true);return;}if(state.current>=state.duration)state.current=0;state.playing=true;state.lastFrame=0;draw();state.raf=requestAnimationFrame(loop);}
  function stop(redraw=true){state.playing=false;state.lastFrame=0;if(state.raf){cancelAnimationFrame(state.raf);state.raf=0;}if(redraw)draw();}
  function removeRacePlanLayer(){if(state.map&&state.racePlan){try{if(state.map.hasLayer(state.racePlan))state.map.removeLayer(state.racePlan);}catch(_){}}cleanupRacePlan();}
  function normalizeBaseLayer(){const map=state.map;if(!map||!state.layers?.mapant)return;removeRacePlanLayer();if(state.base&&map.hasLayer(state.base))return;state.base=state.layers.mapant.addTo(map);state.baseKey="mapant";state.root?.querySelectorAll("[data-r7-layer]").forEach(b=>markLayer(b,"mapant"));}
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
