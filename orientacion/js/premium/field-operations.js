import {fieldGPS,located,distance,direction} from "./field-gps.js?v=2.1.92";
import {allowed,localRecord,sync} from "./field-store.js?v=2.1.48";

const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const title=id=>id==="START"?"Salida":id==="FINISH"?"Meta":id;
const stageName={pending:"Pendiente",placed:"Colocada",collected:"Recogida"};
const phases={published:"Publicada",live:"En directo",finished:"Finalizada"};
const coord=p=>[p.lat,p.lon];
const date=t=>new Date(t).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"short"});
const empty={stage:"pending",issue:"",version:0};
const layerNames={ign:"IGN",pnoa:"Aéreo",mapant:"MapAnt",custom:"Mi plano"};
const issues=["Baliza desaparecida","Pinza deteriorada","Terreno inaccesible","Ubicación incorrecta","Otra incidencia"];
const order=p=>p.id==="START"?-1:p.id==="FINISH"?Infinity:Number(p.id.slice(1));
function coordinatesHtml(p){
  if(!located(p))return "<p>Sin coordenadas</p>";
  let utm="";
  try{utm=globalThis.MILITOPO_R2_BRIDGE?.coordinatesToUtm?.(p.lat,p.lon)||"";}catch(_){ /* Mantener la ficha disponible si falta la proyección. */ }
  const [zone,east,north]=String(utm).trim().split(/\s+/);
  const label=zone&&east&&north?esc(zone+" · "+east+" E · "+north+" N"):"No disponible";
  return `<dl class="fo-coords"><dt>UTM · WGS84</dt><dd>${label}</dd>
    <dt>Latitud · Longitud</dt><dd>${p.lat.toFixed(6)}° · ${p.lon.toFixed(6)}°</dd></dl>`;
}
function pinHtml(pin){
  const holes=pin?.holes?.filter(h=>Number.isFinite(h.x)&&Number.isFinite(h.y));
  if(!holes?.length)return "";
  const size=Math.max(6,...holes.flatMap(h=>[Math.abs(h.x)+1,Math.abs(h.y)+1]));
  return `<div class="fo-pin"><svg viewBox="-${size} -${size} ${2*size} ${2*size}" aria-label="Perforaciones">${holes.map(h=>`<circle cx="${h.x}" cy="${h.y}" r=".48"/>`).join("")}</svg>
    <div>Pinza ${esc(pin.id)}<small>${pin.sample?"Patrón de muestra":"Patrón asignado"}</small></div></div>`;
}
function style(){
  if(document.querySelector("link[data-fo-css]"))return;
  const link=document.createElement("link");
  link.dataset.foCss="";link.rel="stylesheet";
  link.href=new URL("../../css/field-operations.css?v=2.1.48",import.meta.url);
  return new Promise((resolve,reject)=>{
    link.onload=resolve;
    link.onerror=()=>{link.remove();reject(Error("No se pudo cargar el diseño de montaje. Vuelve a abrir con conexión."));};
    document.head.append(link);
  });
}
const button=(act,text,cls="")=>`<button type="button" class="${cls}" data-act="${act}">${text}</button>`;
export async function openField({uid,id,name,phase,valid}){
  if(!id||!["published","live","finished"].includes(phase)||!valid()||!allowed(uid)||document.querySelector("dialog.fo"))return;
  await style();
  if(!valid()||!allowed(uid)||document.querySelector("dialog.fo"))return;
  const builder=globalThis.MILITOPO_PREMIUM.get("event-builder");
  const disk=localRecord(uid,id);
  let data=disk.read();
  let tab="setup";
  // La consulta al servidor puede corregir una fase antigua, nunca elegir la pestaña.
  let confirmed=false;
  const differentPhase=()=>!confirmed&&data?.phase!==phase;
  let filter="all",mode="list",selected="",layer="",map,base,markers,pos;
  let gpsArrow,guideLine,goal="",follow=false,focusNext="",generation=data?.state.generation;
  let reviewing=null;
  let busy=0,notice="",gpsNote="",dead=false,editing=false,editVersion;
  const abort=new AbortController(),opts={signal:abort.signal};
  const dialog=document.createElement("dialog");
  dialog.className="fo";dialog.setAttribute("aria-label","Montaje y recogida");
  dialog.innerHTML=`<header><div><small>${esc(name||id)}</small><h2>Montaje y recogida</h2></div>
    <button data-act="exit" aria-label="Cerrar montaje">×</button></header>
    <div class="fo-status"><b data-phase></b><span role="status"></span>${button("sync","Sincronizar")}</div>
    <section class="fo-overview"></section>
    <div class="fo-tools"><nav>${button("list","Lista")}${button("map","Mapa")}</nav>
    <select aria-label="Filtrar puntos" data-filter></select>${button("gps","Activar GPS")}</div>
    <small class="fo-locate" role="status"></small>
    <main><div class="fo-list"></div><div class="fo-mapview" hidden><div class="fo-layers"></div><div class="fo-mapbox">
      <div class="fo-map" aria-label="Mapa de montaje y recogida"></div>
      <button type="button" class="fo-float" data-act="follow" aria-label="Seguir mi posición GPS" aria-pressed="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/></svg>
      </button>
      <button type="button" class="fo-float" data-act="expand" aria-label="Ampliar plano" aria-pressed="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path class="fo-out" d="M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7"/><path class="fo-in" d="M21 3l-7 7m0-6v6h6M3 21l7-7m0 6v-6H4"/></svg>
      </button>
      <div class="fo-guide" hidden><button type="button" data-act="target"></button><button type="button" data-act="endGuide" aria-label="Quitar destino">×</button></div>
      </div>
      <div class="fo-controls">${button("center","⌖ Mi ubicación")}</div></div></main>
    <dialog class="fo-sheet" aria-label="Ficha de material"></dialog>`;
  const $=s=>dialog.querySelector(s),sheet=$(".fo-sheet"),list=$(".fo-list"),mapView=$(".fo-mapview");
  const alive=()=>!dead&&valid()&&allowed(uid);
  const points=()=>[...(data?.design.points||[])].sort((a,b)=>order(a)-order(b));
  const point=key=>data?.design.points.find(p=>p.id===key);
  const row=key=>data?.pending[key]||data?.state.points[key]||empty;
  const tone=r=>r.issue?"issue":r.stage;
  const pickup=()=>tab==="pickup";
  const action=act=>$('[data-act="'+act+'"]');
  const gps=fieldGPS({
    geo:{watchPosition:(...args)=>navigator.geolocation.watchPosition(...args),clearWatch:id=>navigator.geolocation.clearWatch(id)},
    update(fix,message,on){
      if(dead)return;
      if(!alive()){close();return;}
      pos=fix;gpsNote=message;
      if(!on){follow=false;focusNext="";}
      dialog.querySelectorAll("[data-distance]").forEach(node=>{node.textContent=distance(pos,point(node.dataset.distance));});
      drawGPS();status();
    }
  });
  const done=r=>pickup()?r.stage==="collected":r.stage!=="pending";
  function fallback(){
    try{map?.remove();}catch(_){}
    map=base=markers=gpsArrow=guideLine=null;layer="";focusNext="";
    mode="list";follow=false;notice="Mapa no disponible · Lista operativa";
    expand(false);draw();
  }
  function matches(p){
    const r=row(p.id);
    return filter==="all"||filter==="todo"&&!done(r)||filter==="done"&&done(r)||
      filter==="issue"&&r.issue||filter==="queue"&&data.pending[p.id]||filter==="review"&&!!data.pending[p.id]?.conflict;
  }
  function status(){
    const q=Object.values(data?.pending||{}),conflicts=q.filter(x=>x.conflict).length;
    $("[data-phase]").textContent=phases[data?.phase]||phases[phase];
    $(".fo-status span").textContent=
      [notice||(differentPhase()&&data?"Fase sin confirmar · Sincroniza":!navigator.onLine?"Sin conexión":busy?"Sincronizando…":q.length?"Guardado en este móvil":data?.syncedAt?"Al día":data?"Copia local":"Sin datos"),
       q.length?q.length+" por sincronizar":"",conflicts?conflicts+" en revisión":"",data?.syncedAt?"Última sincronización "+date(data.syncedAt):""].filter(Boolean).join(" · ");
    action("sync").disabled=!!busy||!navigator.onLine;
    $(".fo-locate").textContent=gpsNote;
    action("gps").textContent=gps.active?"Parar GPS":"Activar GPS";
    action("gps").setAttribute("aria-pressed",String(gps.active));
    action("follow").setAttribute("aria-pressed",String(follow));
    action("follow").title=follow?"Dejar de seguir mi posición":"Seguir mi posición GPS";
  }
  function draw(){
    if(!alive()){close();return;}
    status();
    $(".fo-tools").hidden=!data;
    if(!data){list.textContent=busy?"Cargando material…":"Abre esta carrera con conexión una vez para guardar el listado en el teléfono.";return;}
    const all=points(),controls=all.filter(p=>!["START","FINISH"].includes(p.id));
    const n=controls.filter(p=>done(row(p.id))).length,total=controls.length;
    const percent=total?Math.round(n*100/total):0;
    const review=all.filter(p=>data.pending[p.id]?.conflict);
    const incidents=all.filter(p=>row(p.id).issue).length;
    const end=data.phase==="finished",cleared=!!data.state.clearance;
    const caption=pickup()?"Balizas recogidas":"Balizas colocadas";
    const hint=differentPhase()?"El estado guardado y la carrera no coinciden. Sincroniza antes de cambiar el material.":
      !pickup()&&end?"Montaje cerrado. Selecciona Recogida para retirar el material.":pickup()&&!end?"La recogida se habilita al finalizar la carrera.":
      pickup()&&!cleared?"Confirma que nadie sigue en el terreno.":data.phase==="live"?"En carrera · Solo se pueden cambiar incidencias.":"";
    const complete=end&&cleared&&all.length&&all.every(p=>row(p.id).stage==="collected");
    $(".fo-overview").innerHTML=`<nav><button data-act="setup" aria-pressed="${!pickup()}">Montaje</button>
      <button data-act="pickup" aria-pressed="${pickup()}">Recogida</button></nav>
      <div class="fo-count"><strong>${n} / ${total} · ${caption}</strong>
      <b>${percent} %</b></div>
      <progress value="${n}" max="${total||1}"></progress>
      <div class="fo-totals"><span>${total-n} pendientes</span><span>${incidents} incidencias</span></div>
      ${review.length?button("review","Revisar · "+review.length+" en conflicto","fo-review"):""}
      ${hint?`<p>${hint}</p>`:""}${pickup()&&end&&!cleared?button("clear","Habilitar recogida","gold"):""}
      ${pickup()&&complete?`<p class="fo-complete">✓ Material recogido al 100 %${Object.keys(data.pending).length?" · Por sincronizar":""}</p>`:""}`;
    const filters={all:"Todos",todo:"Pendientes",done:pickup()?"Recogidas":"Colocadas",issue:"Incidencias",queue:"Sin sincronizar",review:"Conflictos"};
    $("[data-filter]").innerHTML=Object.entries(filters).map(([v,t])=>`<option value="${v}">${t}</option>`).join("");
    $("[data-filter]").value=filter;
    for(const v of ["map","list"])action(v).setAttribute("aria-pressed",mode===v);
    if(mode!=="map")expand(false);
    list.hidden=mode!=="list";mapView.hidden=mode!=="map";
    const visible=all.filter(matches);
    list.innerHTML=visible.map(p=>{
      const r=row(p.id),queued=data.pending[p.id];
      const info=[p.routes.join(" · "),p.pin?.id,p.score!=null?p.score+" pts":"",!located(p)?"Sin coordenadas":""].filter(Boolean).join(" · ");
      return `<button data-id="${esc(p.id)}" data-tone="${tone(r)}" class="fo-row" data-queue="${queued?.conflict?"review":queued?"local":"ok"}"><b>${esc(title(p.id))}</b>
        <span>${stageName[r.stage]}${r.issue?" · "+esc(r.issue):""}
        <small>${esc(info)}${queued?(queued.conflict?" · Revisar conflicto":" · Por sincronizar"):""}</small></span>
        <em data-distance="${esc(p.id)}">${distance(pos,p)}</em></button>`;
    }).join("")||"<p>No hay puntos con este filtro.</p>";
    if(mode==="map")try{drawMap(visible);}catch(_){fallback();return;}
    if(sheet.open&&!editing&&selected)detail();
  }
  function drawMap(visible){
    const L=globalThis.L;
    if(!L){mode="list";notice="Mapa no disponible. Usa la lista.";draw();return;}
    if(!map){
      map=L.map($(".fo-map"),{maxZoom:22,zoomControl:false,attributionControl:true});
      markers=L.layerGroup().addTo(map);
      // El arrastre permite consultar el entorno. El siguiente cambio de posición vuelve a centrar el plano.
      const pane=map.createPane("foPosition");
      pane.style.zIndex="610";
      pane.style.pointerEvents="none";
      const custom=globalThis.MILITOPO_ORIENTATION_CUSTOM_MAP?.getActive?.();
      const layers=["ign","pnoa","mapant"];
      if(custom?.url&&custom.bounds&&custom.id===data.design.customId)layers.push("custom");
      else if(data.design.layer==="custom"){
        notice="Plano propio no disponible aquí. Se muestra IGN.";status();
      }
      $(".fo-layers").innerHTML=layers.map(key=>button(key,layerNames[key])).join("")+button("fit","Encuadrar");
      setLayer(layers.includes(data.design.layer)?data.design.layer:"ign");
      fit();
    }
    map.invalidateSize({pan:false});
    markers.clearLayers();
    const target=point(goal);
    if(goal&&!located(target))goal="";
    // El filtro sigue mostrando solo las balizas elegidas. El destino se mantiene como referencia.
    if(goal&&!visible.includes(target))visible.push(target);
    for(const p of visible.filter(located)){
      const r=row(p.id),name=title(p.id);
      const icon=L.divIcon({className:"fo-marker"+(data.pending[p.id]?.conflict?" fo-review-pin":data.pending[p.id]?" fo-pending-pin":"")+(p.id===goal?" fo-target":""),iconSize:[46,32],html:`<b data-tone="${tone(r)}">${esc(name)}${r.issue?"!":""}</b>`});
      L.marker(coord(p),{icon,title:name}).addTo(markers).on("click",()=>show(p.id));
    }
    drawGPS();
  }
  function fit(){
    const bounds=points().filter(located).map(coord);
    if(bounds.length)map.fitBounds(bounds,{padding:[32,30],maxZoom:18,animate:false});
    else map.setView([40,-3],5);
  }
  function setLayer(key){
    if(layer===key)return;
    const custom=globalThis.MILITOPO_ORIENTATION_CUSTOM_MAP?.getActive?.();
    const item=key==="custom"?L.imageOverlay(custom.url,custom.bounds):
      key==="mapant"?globalThis.MILITOPO_MAPANT.create(L,{maxZoom:22,limitMapZoom:false}):builder.createIgnPreview(key);
    if(base)map.removeLayer(base);
    base=item.addTo(map);layer=key;
    for(const b of $(".fo-layers").querySelectorAll("button"))b.setAttribute("aria-pressed",b.dataset.act===key);
  }
  function manual(){
    follow=false;focusNext="";status();
  }
  function expand(on){
    dialog.classList.toggle("fo-wide",on);
    action("expand").title=on?"Reducir plano":"Ampliar plano";
    action("expand").setAttribute("aria-label",action("expand").title);
    action("expand").setAttribute("aria-pressed",String(on));
    if(on)dialog.scrollTop=0;
  }
  function drawGPS(){
    const target=point(goal);
    $(".fo-guide").hidden=!located(target);
    if(located(target)){
      const bearing=direction(pos,target);
      const label=pos?distance(pos,target)+(bearing?" · "+bearing.degrees+"° "+bearing.cardinal:" · Dentro del margen GPS"):"Sin posición";
      const targetButton=action("target");
      targetButton.textContent=title(goal)+" · "+label;
      if(bearing){
        const arrow=document.createElement("span");
        arrow.className="fo-bearing";arrow.setAttribute("aria-hidden","true");
        arrow.style.transform="rotate("+bearing.degrees+"deg)";
        arrow.textContent="↑";targetButton.prepend(arrow);
      }
      action("target").setAttribute("aria-label","Abrir ficha de "+title(goal)+". "+label);
    }
    if(!map)return;
    if(guideLine&&(!pos||!located(target))){guideLine.remove();guideLine=null;}
    if(!pos){
      gpsArrow?.remove();gpsArrow=null;return;
    }
    const here=coord(pos);
    if(!gpsArrow){
      const icon=L.divIcon({
        className:"fo-gps-arrow",iconSize:[40,40],iconAnchor:[20,20],
        html:'<svg viewBox="0 0 40 40" width="40" height="40" style="display:block;filter:drop-shadow(0 1px 3px #001e38bb);transform-origin:center" aria-hidden="true"><path stroke="white" stroke-width="2.6" stroke-linejoin="round" fill="#087df1"/><path fill="#8bdcff"/></svg>'
      });
      gpsArrow=L.marker(here,{icon,pane:"foPosition",interactive:false,keyboard:false}).addTo(map);
    }else gpsArrow.setLatLng(here);
    // Rotate the internal SVG only. Leaflet translates the marker itself.
    const arrow=gpsArrow.getElement()?.querySelector("svg");
    if(arrow){
      const known=Number.isFinite(pos.course);
      arrow.style.transform="rotate("+(known?pos.course:0)+"deg)";
      const [body,light]=arrow.querySelectorAll("path");
      body.setAttribute("d",known?"M20 3 L35 35 L20 28 L5 35 Z":"M20 8 L32 20 L20 32 L8 20 Z");
      light.setAttribute("d",known?"M20 8 L20 26 L9 31 Z":"M20 13 L20 27 L13 20 Z");
    }
    if(located(target)){
      const path=[here,coord(target)];
      if(!guideLine)guideLine=L.polyline(path,{color:"#0860b8",weight:4,dashArray:"8 7",interactive:false}).addTo(map);
      else guideLine.setLatLngs(path);
    }
    if(mode!=="map")return;
    if(focusNext==="both"&&located(target)){
      map.fitBounds([here,coord(target)],{paddingTopLeft:[52,62],paddingBottomRight:[52,60],maxZoom:19,animate:false});
    }else if(focusNext==="center")map.setView(here,Math.max(17,map.getZoom()),{animate:false});
    else if(follow)map.panTo(here,{animate:false});
    focusNext="";
  }
  function locate(focus){
    focusNext=focus;
    if(!gps.active)gps.start();
    else if(pos)drawGPS();
    else if(focus==="center"){
      const keepFollowing=follow;
      gps.stop();follow=keepFollowing;focusNext=focus;gps.start();
    }
    status();
  }
  function show(key){
    selected=key;editing=false;detail();
    if(!sheet.open)sheet.showModal();
    sheet.scrollTop=0;
  }
  function detail(){
    const p=point(selected);
    if(!p){sheet.close();return;}
    const r=row(selected),server=data.state.points[selected]||empty,q=data.pending[selected];
    let info={};
    try{info=globalThis.MILITOPO_R2_BRIDGE?.fieldIof?.(selected,p.iof)||{};}catch{/* La ficha sigue siendo operativa sin la simbología. */}
    const pending=r.stage==="pending",collected=r.stage==="collected";
    reviewing=q?.conflict?{op:q.op,version:server.version,generation:data.state.generation}:null;
    const versionLabel=q?"Pendiente de sincronizar":server.by||"Organización";
    const describe=x=>esc(stageName[x.stage]+(x.issue?" · "+x.issue:""));
    const canPlace=!differentPhase()&&!pickup()&&data.phase==="published";
    const canPick=!differentPhase()&&pickup()&&data.phase==="finished"&&data.state.clearance;
    const hint=differentPhase()?"La fase guardada no coincide. Sincroniza antes de registrar el material.":
      data.phase==="live"?"Carrera en directo. Solo puedes registrar incidencias.":
      data.phase==="published"&&pickup()?"La carrera está publicada. Para colocar esta baliza, vuelve a Montaje.":
      data.phase==="finished"&&!pickup()?"El montaje ha terminado. Selecciona Recogida.":
      data.phase==="finished"&&!canPick?"Habilita la recogida tras confirmar que todos los corredores están localizados.":"";
    sheet.innerHTML=`<div class="fo-top"><h2>${esc(title(p.id))} <small data-distance="${esc(p.id)}">${distance(pos,p)}</small></h2>
      <button data-act="back" aria-label="Cerrar ficha">×</button></div>
      <div class="fo-detail" data-tone="${tone(r)}">${esc(phases[data.phase]||"Sin confirmar")} · ${pickup()?"Recogida":"Montaje"} · ${describe(r)}</div>
      <div class="fo-actions fo-primary">
      ${q?.conflict?`<p role="alert">${esc(q.conflict)}</p><p>En este móvil · ${describe(q)} · ${date(q.at)}</p><p>En el servidor · ${describe(server)}${server.at?" · "+date(server.at):""}</p>
        ${button("server","Usar la del servidor","gold")}${button("mine","Reintentar mi versión")}`:
        canPlace?button("move",pending?"✓ Marcar como colocada":"Deshacer colocación",pending?"gold":""):
        canPick?button("move",collected?"Deshacer recogida":"✓ Marcar como recogida",collected?"":"gold"):
        `<p>${esc(hint||"Consulta el estado de la carrera.")}</p>${differentPhase()?button("sync","Sincronizar"):
          pickup()&&data.phase==="published"?button("returnSetup","Volver a Montaje","gold"):
          !pickup()&&data.phase==="finished"?button("openPickup","Ir a Recogida"):""}`}
      ${located(p)?button("guide","Guiarme a "+esc(title(p.id))+" · GPS"):""}</div><p role="alert" data-warning></p>
      ${r.at?`<small>${esc(versionLabel)} · ${date(r.at)}</small>`:""}
      ${server.movement&&server.movement.at!==r.at?`<small>Último movimiento · ${esc(server.movement.by||"Organización")} · ${date(server.movement.at)}</small>`:""}
      <p>${esc(p.routes.join(" · ")||"Sin recorrido asignado")}${p.score!=null?" · "+esc(p.score)+" pts":""}</p>
      <div class="fo-iof">${info.cells||""}</div><p>${esc(info.text||p.iof?.text||p.desc||"Sin descripción adicional")}</p>
      ${pinHtml(p.pin)}
      ${coordinatesHtml(p)}
      <div class="fo-actions">
      ${q?.conflict?"":`${button("issue",r.issue?"Editar incidencia":"Registrar incidencia","danger")}
      ${r.issue?button("resolve","Resolver incidencia"):""}`}
      ${located(p)?button("focus","Centrar en el mapa"):""}</div>`;
  }
  function editIssue(){
    editing=true;
    const r=row(selected),issue=issues.find(x=>r.issue.startsWith(x));
    editVersion=r.version;
    sheet.innerHTML=`<h2>Incidencia · ${esc(title(selected))}</h2><label>Motivo<select data-reason>${issues.map(x=>`<option ${x===issue?"selected":""}>${x}</option>`).join("")}</select></label>
      <label>Observaciones<textarea maxlength="240" rows="3" placeholder="¿Qué hay que revisar?">${esc(issue?r.issue.slice(issue.length).replace(/^ · /,""):"")}</textarea></label>
      <div class="fo-actions">${button("report","Guardar incidencia","gold")}${button("cancel","Cancelar")}</div><p role="alert" data-warning></p>`;
  }
  function warn(message){
    const box=sheet.open&&$("[data-warning]");
    if(box)box.textContent=message;
    else{notice=message;status();}
  }
  async function refresh(command="read"){
    if(!alive())return;
    busy++;notice="";status();
    try{
      const online=navigator.onLine;
      await sync(uid,id,command);
      if(online&&navigator.onLine&&command==="read")confirmed=true;
    }
    catch(e){
      if(["functions/permission-denied","functions/unauthenticated","functions/not-found"].includes(e.code)){
        close();globalThis.alert("Ya no tienes acceso a esta carrera.");return;
      }
      notice=e.name==="QuotaExceededError"?"No hay espacio en el dispositivo.":e.code==="functions/failed-precondition"?e.message:"Sin confirmar · Reintenta con conexión.";
    }finally{busy--;if(alive())draw();}
  }
  function save(patch){
    if(!alive())return;
    if(editing&&editVersion!==row(selected).version){warn("El punto ha cambiado. Cancela y revisa la última versión.");return;}
    const old=row(selected),next={...old,...patch};
    if(old.stage===next.stage&&old.issue===next.issue){show(selected);return;}
    disk.queue(selected,patch);
    editing=false;sheet.close();void refresh("flush");
  }
  async function click(e){
    const target=e.target.closest("button[data-act],button[data-id]");
    if(!target||target.disabled||!alive())return;
    const act=target.dataset.act;
    if(target.dataset.id){show(target.dataset.id);return;}
    if(act==="exit"){close();return;}
    if(act==="back"){sheet.close();return;}
    if(act==="sync"){await refresh();return;}
    if(act==="review"){filter="review";mode="list";draw();list.scrollTop=0;return;}
    if(act==="setup"||act==="pickup"){tab=act;filter="all";draw();return;}
    if(act==="list"||act==="map"){mode=act;draw();return;}
    if(act==="fit"){manual();fit();return;}
    if(act==="expand"){expand(!dialog.classList.contains("fo-wide"));return;}
    if(act==="follow"){
      if(follow)manual();
      else{follow=true;locate("center");}
      return;
    }
    if(act==="center"){locate("center");return;}
    if(act==="target"&&goal){show(goal);return;}
    if(act==="endGuide"){goal="";focusNext="";draw();return;}
    if(act==="guide"){
      if(!located(point(selected)))return;
      goal=selected;sheet.close();filter="all";mode="map";focusNext="";draw();
      if(follow){locate("center");return;}
      if(map){map.setView(coord(point(goal)),Math.max(17,map.getZoom()),{animate:false});locate("both");}
      return;
    }
    if(act==="returnSetup"){tab="setup";filter="all";draw();sheet.scrollTop=0;return;}
    if(act==="openPickup"){sheet.close();tab="pickup";filter="all";expand(false);draw();return;}
    if(Object.hasOwn(layerNames,act)){try{setLayer(act);}catch(_){fallback();}return;}
    if(act==="gps"){
      if(gps.active){goal="";gps.stop();draw();}
      else locate(mode==="map"?"center":"");
      return;
    }
    if(act==="clear"){
      if(!navigator.onLine){warn("Necesitas conexión para confirmar que nadie sigue en el terreno.");return;}
      if(confirm("¿Confirmas que todos los corredores están localizados y que nadie sigue en el terreno?"))await refresh("clear");
      return;
    }
    const r=row(selected);
    if(act==="focus"){
      const p=point(selected);manual();sheet.close();filter="all";mode="map";draw();
      if(map)map.setView(coord(p),Math.max(map.getZoom(),17),{animate:false});
    }else if(act==="move"){
      if(differentPhase()||(!pickup()?data.phase!=="published":data.phase!=="finished"||!data.state.clearance)||data.pending[selected]?.conflict){
        warn("El estado ha cambiado. Sincroniza y revisa la ficha.");return;
      }
      if(pickup()&&r.stage==="pending"&&!confirm("El montaje de este punto no consta. ¿Has recogido físicamente el material?"))return;
      const stage=pickup()?(r.stage==="collected"?(data.state.points[selected]?.stage==="collected"?data.state.points[selected].beforePickup:data.state.points[selected]?.stage)||"pending":"collected"):
        r.stage==="pending"?"placed":"pending";
      save({stage});
    }else if(act==="issue")editIssue();
    else if(act==="cancel")show(selected);
    else if(act==="resolve")save({issue:""});
    else if(act==="report"){
      const note=$("textarea").value.trim(),reason=$("[data-reason]").value;
      if(reason===issues.at(-1)&&!note){warn("Escribe qué ha ocurrido.");return;}
      save({issue:reason+(note?" · "+note:"")});
    }else if(act==="server"||act==="mine"){
      if(!confirm(act==="server"?"¿Descartar tu cambio y conservar la versión del servidor?":"¿Aplicar tu estado y tu incidencia sobre la versión que acabas de revisar?"))return;
      if(!reviewing)return;
      disk.resolve(selected,act==="mine",reviewing);sheet.close();
      if(filter==="review"&&!Object.values(data.pending).some(r=>r.conflict)){filter="all";draw();}
      void refresh("flush");
    }
  }
  function close(){
    if(dead)return;dead=true;abort.abort();
    gps.stop();
    map?.remove();if(sheet.open)sheet.close();
    dialog.close();dialog.remove();
  }
  document.body.append(dialog);
  // Reajustar el mapa tras girar el móvil o cambiar la altura del resumen.
  const resize=globalThis.ResizeObserver?new ResizeObserver(()=>{if(map&&mode==="map")map.invalidateSize({pan:follow,animate:false});}):null;
  resize?.observe($(".fo-map"));
  abort.signal.addEventListener("abort",()=>resize?.disconnect(),{once:true});
  dialog.addEventListener("cancel",e=>{if(e.target===dialog){e.preventDefault();close();}},opts);
  dialog.addEventListener("click",e=>click(e).catch(err=>warn(err.name==="QuotaExceededError"?"Sin espacio. No se guardó el cambio.":err.message)),opts);
  sheet.addEventListener("close",()=>{if(!sheet.open){editing=false;selected="";}},opts);
  $("[data-filter]").onchange=e=>{filter=e.target.value;draw();};
  for(const event of ["militopo:v2-auth-ready","militopo:v2-cloud-event-applied","militopo:v2-event-status-changed"]){
    addEventListener(event,()=>{if(!alive()||event==="militopo:v2-cloud-event-applied")close();else void refresh();},opts);
  }
  addEventListener("pagehide",close,opts);
  addEventListener("offline",status,opts);
  addEventListener("online",()=>refresh(),opts);
  document.addEventListener("visibilitychange",()=>{gps.pause(document.hidden);if(!document.hidden)void refresh();},opts);
  addEventListener("militopo:v2-auth-signed-out",close,opts);
  disk.listen(()=>{
    const next=disk.read();
    if(!next){close();return;}
    if(next.state.generation!==generation&&generation){
      goal="";manual();filter="all";tab="setup";if(sheet.open)sheet.close();
      if(map){map.remove();map=null;layer="";base=markers=gpsArrow=guideLine=null;}
    }
    generation=next.state.generation;
    if(next.phase==="published"&&data?.phase!=="published")tab="setup";
    data=next;draw();
  },abort.signal);
  dialog.showModal();
  try{draw();await refresh();}catch(err){close();throw err;}
}
