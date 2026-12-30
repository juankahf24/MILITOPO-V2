/* Vista ampliada de análisis. El reloj siempre usa horas de fichaje o muestras reales. */
(function(){
"use strict";
const GAP_MS=30000;
function broken(a,b,metres){
  return b.breakBefore||a.estimatedTime||b.estimatedTime||b.timestamp<=a.timestamp||
    b.timestamp-a.timestamp>GAP_MS||!Number.isFinite(metres)||metres>=500;
}
function between(a,b,t){
  const k=(t-a.timestamp)/(b.timestamp-a.timestamp);
  return {lat:a.lat+(b.lat-a.lat)*k,lng:a.lng+(b.lng-a.lng)*k,timestamp:t};
}
// Recortar aristas, no elegir la muestra más cercana ni completar huecos en línea recta.
function clip(points,start,end,distance){
  const paths=[];
  let metres=0,covered=0,part=null;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(a.timestamp>=end)break;
    if(b.timestamp<=start)continue;
    const length=distance(a,b);
    if(broken(a,b,length)){part=null;continue}
    const left=Math.max(a.timestamp,start),right=Math.min(b.timestamp,end);
    if(right<=left)continue;
    const first=left===a.timestamp?a:between(a,b,left),last=right===b.timestamp?b:between(a,b,right);
    if(!part){part=[first];paths.push(part)}
    part.push(last);
    metres+=length*(right-left)/(b.timestamp-a.timestamp);
    covered+=right-left;
  }
  return {paths,metres,covered,missing:Math.max(0,end-start-covered)};
}
function locate(paths,t){
  let lo=0,hi=paths.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(paths[mid][0].timestamp<=t)lo=mid+1;else hi=mid;
  }
  const part=paths[lo-1];
  if(!part||t>part[part.length-1].timestamp)return null;
  lo=0;hi=part.length-1;
  while(lo+1<hi){
    const mid=(lo+hi)>>1;
    if(part[mid].timestamp<=t)lo=mid;else hi=mid;
  }
  return between(part[lo],part[hi],t);
}
const metres=n=>Math.round(n).toLocaleString("es-ES")+" m";
const clock=new Intl.DateTimeFormat("es-ES",{hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
let active;
function close(){active?.dispose()}
async function open(entries,options){
  if(!entries.length||entries.length>10)return;
  close();
  const dialog=document.createElement("dialog");
  dialog.className="gps6";
  dialog.setAttribute("aria-label","Reproductor GPS ampliado");
  dialog.innerHTML=`<header><div><small>ANÁLISIS GPS</small><strong></strong></div><button type="button" aria-label="Cerrar mapa" autofocus>✕</button></header>
    <p role="status">Cargando trazados…</p>
    <div class="gps6-main" hidden>
      <div class="gps6-geo"><div class="gps6-map"></div>
        <div class="gps6-layers"><select aria-label="Capa del mapa"><option value="pnoa">Aéreo</option><option value="ign">IGN</option><option value="mapant">MapAnt</option></select><button type="button" data-fit aria-label="Encuadrar trazados"><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0"/></svg> Encuadrar</button></div>
      </div>
      <div class="gps6-info"><div class="gps6-list"></div>
        <label class="mt78-sync">Sincronización <select aria-label="Sincronización"><option value="relative">Desde 0</option><option value="real">Hora real</option></select></label><div class="gps6-range"><time></time><input type="range" min="0" step="1" value="0" aria-label="Posición en la reproducción"><time></time></div>
        <div class="gps6-controls mt78-deck"><button type="button" class="mt78-reset" data-reset aria-label="Reiniciar" title="Reiniciar"><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v6h6M4 10a8.4 8.4 0 1 1 1 7"/></svg></button>
<button type="button" class="mt78-back" data-back aria-label="Retroceder 10 segundos" title="Retroceder 10 segundos"><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M11 1 8 4l3 3M8 4h4a9 9 0 1 1-8 5"/><text x="12" y="16" stroke="none" fill="currentColor" text-anchor="middle" font-size="8" font-weight="750">10</text></svg></button>
<button type="button" class="mt78-start" data-play aria-label="Reproducir" title="Reproducir"><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4 20 12 7 20z"/></svg><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg></button>
<button type="button" class="mt78-next" data-next aria-label="Avanzar 10 segundos" title="Avanzar 10 segundos"><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M13 1l3 3-3 3m3-3h-4a9 9 0 1 0 8 5"/><text x="12" y="16" stroke="none" fill="currentColor" text-anchor="middle" font-size="8" font-weight="750">10</text></svg></button><select aria-label="Velocidad"><option>1×</option><option>2×</option><option>4×</option><option>10×</option><option>20×</option></select></div>
      </div>
    </div>`;
  const q=s=>dialog.querySelector(s),notice=q('p'),play=q('[data-play]'),range=q('input'),mode=q('[aria-label="Sincronización"]'),speed=q('[aria-label="Velocidad"]'),layer=q('.gps6-layers select');
  const times=dialog.querySelectorAll('time');
  const segment=entries[0].split;
  q('strong').textContent=segment?segment.key:"Carrera completa";
  let map,raf=0,playing=false,previous=0,elapsed=0,duration=0,origin=0;
  const session={dispose(){
    if(session!==active)return;
    active=null;
    pause();
    document.removeEventListener('visibilitychange',visibility);
    observer?.disconnect();
    map?.remove();
    dialog.close();
    dialog.remove();
  }};
  function setPlayIcon(on){
    play.classList.toggle("is-playing",on);
    play.title=on?"Pausa":"Reproducir";
    play.setAttribute("aria-label",play.title);
  }
  function pause(){playing=false;cancelAnimationFrame(raf);setPlayIcon(false);previous=0}
  function visibility(){if(document.hidden)pause()}
  const observer=window.ResizeObserver?new ResizeObserver(()=>{if(active===session)map?.invalidateSize({pan:false})}):null;
  active=session;
  document.body.append(dialog);
  dialog.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();session.dispose()}});
  dialog.oncancel=e=>{e.preventDefault();session.dispose()};
  q("header button").onclick=session.dispose;
  dialog.showModal();
  document.addEventListener("visibilitychange",visibility);
  try{
    if(!window.L){notice.textContent="Mapa no disponible. Revisa la conexión y vuelve a abrir el tramo.";return}
    const results=await Promise.all(entries.map(async(entry,i)=>{
      try{
        const pts=await options.points(entry.person);
        if(active!==session)return null;
        const start=entry.split?.from??pts[0]?.timestamp,end=entry.split?.to??pts[pts.length-1]?.timestamp;
        if(!start||end<=start||!end)return null;
        const trace=clip(pts,start,end,options.distance);
        return trace.covered?{...trace,start,end,color:options.color(entry.person,i)}:null;
      }catch{return {failed:true}}
    }));
    if(active!==session)return;
    const tracks=results.filter(t=>t&&!t.failed);
    if(!tracks.length){
      notice.textContent=results.some(t=>t?.failed)?"No se pudo cargar el GPS. Comprueba la conexión e inténtalo de nuevo.":"Sin muestras GPS consecutivas para este intervalo. Los tiempos se conservan.";
      return;
    }
    const a=segment&&options.point(segment.origin),b=segment&&options.point(segment.destination);
    const direct=a&&b?options.distance(a,b):null;
    const details=[];
    if(Number.isFinite(direct))details.push(metres(direct)+" en línea recta");
    if(tracks.some(t=>t.missing))details.push("GPS parcial · los cortes no suman distancia");
    if(tracks.length<entries.length)details.push(tracks.length+" de "+entries.length+" con trazado");
    notice.hidden=!details.length;notice.textContent=details.join(" · ");
    q(".gps6-main").hidden=false;
    map=L.map(q(".gps6-map"),{zoomControl:false,zoomSnap:.25,maxZoom:25});
    observer?.observe(q(".gps6-map"));
    let tiles;
    if(options.custom)layer.add(new Option("Mi plano","custom"));
    layer.value=options.layer==="custom"&&!options.custom?"pnoa":options.layer;
    layer.onchange=()=>{
      const next=options.tiles(layer.value);
      if(tiles)map.removeLayer(tiles);
      tiles=next.addTo(map);
    };
    const bounds=L.latLngBounds([]);
    for(const [i,t] of results.entries()){
      const row=document.createElement("div"),name=document.createElement("b"),text=document.createElement("span");
      name.textContent=entries[i].person.name;
      row.append(name,text);q(".gps6-list").append(row);
      if(!t||t.failed){text.textContent=t?.failed?"No se pudo cargar":"Sin GPS en el intervalo";continue}
      row.style.setProperty("--track",t.color);
      t.status=document.createElement("small");row.append(t.status);
      const extra=Number.isFinite(direct)&&!t.missing&&t.metres>direct? " · +"+metres(t.metres-direct):"";
      text.textContent=options.time(t.end-t.start)+" · "+metres(t.metres)+(t.missing?" parciales · "+options.time(t.missing)+" sin GPS":extra);
      const coords=t.paths.map(path=>path.map(p=>[p.lat,p.lng]));
      const route=L.polyline(coords,{color:t.color,weight:4,opacity:.9,interactive:false}).addTo(map);
      bounds.extend(route.getBounds());
      t.marker=L.marker(coords[0][0],{interactive:false,icon:L.divIcon({className:"gps6-dot",iconSize:[18,18],html:'<i style="background:'+t.color+'"></i>'})}).addTo(map);
    }
    for(const [pt,title] of [[a,segment?.origin],[b,segment?.destination]]){
      if(!pt)continue;
      bounds.extend(pt);
      const label=document.createElement('span');label.textContent=title;
      L.circleMarker(pt,{radius:9,color:"#ffe392",fillColor:"#112318",fillOpacity:.9,weight:3}).addTo(map).bindTooltip(label,{permanent:true,direction:"top"});
    }
    const fit=()=>map.fitBounds(bounds,{animate:false,paddingTopLeft:[28,70],paddingBottomRight:[28,30],maxZoom:19});
    fit();layer.onchange();q("[data-fit]").onclick=fit;
    origin=Math.min(...tracks.map(t=>t.start));
    function paint(){
      range.value=elapsed;
      range.style.setProperty("--played",(duration?elapsed*100/duration:0)+"%");
      const real=mode.value==="real";
      const current=real?clock.format(origin+elapsed):options.time(elapsed);
      if(times[0].textContent!==current)times[0].textContent=current;
      const label=current+" de "+times[1].textContent;
      if(range.getAttribute("aria-valuetext")!==label)range.setAttribute("aria-valuetext",label);
      for(const t of tracks){
        const at=(real?origin:t.start)+elapsed;
        const p=locate(t.paths,at);
        if(p)t.marker.setLatLng(p);
        if(t.shown!==!!p){t.shown=!!p;t.marker.setOpacity(p?1:0)}
        const status=at<t.start?"En espera":at>=t.end?"Fin":!p?"Sin señal":"En curso";
        if(status!==t.status.textContent)t.status.textContent=status;
      }
    }
    function sync(offset=0){
      pause();
      duration=Math.max(...tracks.map(t=>t.end-(mode.value==="real"?origin:t.start)));
      range.max=duration;elapsed=Math.min(duration,offset);
      times[1].textContent=mode.value==="real"?clock.format(origin+duration):options.time(duration);
      paint();
    }
    function frame(now){
      if(!playing||active!==session)return;
      if(!previous)previous=now;
      const delta=now-previous;
      if(delta>=32){
        elapsed=Math.min(duration,elapsed+Math.min(delta,250)*parseFloat(speed.value));
        previous=now;paint();
      }
      if(elapsed>=duration)pause();else raf=requestAnimationFrame(frame);
    }
    mode.value=options.mode;speed.value=options.speed+"×";
    mode.onchange=()=>sync();
    range.oninput=()=>{pause();elapsed=Number(range.value);paint()};
    q("[data-reset]").onclick=()=>sync();
    function jump(delta){
      if(active!==session)return;
      elapsed=Math.max(0,Math.min(duration,elapsed+delta));
      previous=0;
      if(elapsed>=duration)pause();
      paint();
    }
    q("[data-back]").onclick=()=>jump(-10000);
    q("[data-next]").onclick=()=>jump(10000);
    play.onclick=()=>{
      if(playing){pause();return}
      if(elapsed>=duration){elapsed=0;paint()}
      playing=true;setPlayIcon(true);raf=requestAnimationFrame(frame);
    };
    sync(options.offset);
  }catch(error){
    if(active===session){
      pause();notice.hidden=false;
      notice.textContent="No se pudo mostrar el mapa. Cierra la vista y vuelve a intentarlo.";
      console.warn("MILITOPO · reproductor GPS",error);
    }
  }
}
window.MilitopoGpsViewer=Object.freeze({open,close,clip,locate,broken});
})();
