import {allowed,localRecord,sync} from "./field-store.js?v=2.1.19";

const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const title=id=>id==="START"?"Salida":id==="FINISH"?"Meta":id;
const stageName={pending:"Pendiente",placed:"Colocada",collected:"Recogida"};
const located=p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon);
const coord=p=>[p.lat,p.lon];
const date=t=>new Date(t).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"short"});
const empty={stage:"pending",issue:"",version:0};
const layerNames={ign:"IGN",pnoa:"Aéreo",mapant:"MapAnt",custom:"Mi plano"};
const issues=["Baliza desaparecida","Pinza deteriorada","Terreno inaccesible","Ubicación incorrecta","Otra incidencia"];
const order=p=>p.id==="START"?-1:p.id==="FINISH"?Infinity:Number(p.id.slice(1));
function preview(id,builder){
  const api=globalThis.MILITOPO_R2_BRIDGE,s=api?.getSnapshot();
  if(!s||s.eventId!==id||!s.points.length)throw Error("Abre el borrador y guarda los puntos del paso 6 para ver el montaje.");
  const draft=builder?.fieldDraft(id)||{};
  const routes=s.routeIds.map(r=>api.getRouteDetails(r)).filter(Boolean);
  return {phase:"draft",pending:{},state:{points:{}},design:{layer:draft.mapLayer,customId:draft.customMapId,
    points:s.points.map(p=>({...p,routes:routes.filter(r=>r.points.some(x=>x.id===p.id)).map(r=>r.routeId),
      score:draft.courseFormat==="score"?draft.scoreRules?.points?.[p.id]:null,
      pin:draft.punchMethod==="classic"?draft.classicPunches?.[p.id]:null}))}};
}
function pinHtml(pin){
  const holes=pin?.holes?.filter(h=>Number.isFinite(h.x)&&Number.isFinite(h.y));
  if(!holes?.length)return "";
  const size=Math.max(6,...holes.flatMap(h=>[Math.abs(h.x)+1,Math.abs(h.y)+1]));
  return `<div class="fo-pin"><svg viewBox="-${size} -${size} ${2*size} ${2*size}" aria-label="Perforaciones">${holes.map(h=>`<circle cx="${h.x}" cy="${h.y}" r=".48"/>`).join("")}</svg>
    <div>Pinza ${esc(pin.id)}<small>${pin.sample?"Patrón de muestra":"Patrón asignado"}</small></div></div>`;
}
function distance(pos,p){
  if(!pos||!located(p))return "";
  const rad=Math.PI/180;
  const h=Math.sin((p.lat-pos.lat)*rad/2)**2+Math.cos(pos.lat*rad)*Math.cos(p.lat*rad)*Math.sin((p.lon-pos.lon)*rad/2)**2;
  const m=12742000*Math.asin(Math.sqrt(Math.min(1,h)));
  return m>=1000?(m/1000).toFixed(2)+" km":Math.round(m)+" m";
}
function style(){
  if(document.querySelector("link[data-fo-css]"))return;
  const link=document.createElement("link");
  link.dataset.foCss="";link.rel="stylesheet";
  link.href=new URL("../../css/field-operations.css?v=2.1.19",import.meta.url);
  return new Promise((resolve,reject)=>{
    link.onload=resolve;
    link.onerror=()=>{link.remove();reject(Error("No se pudo cargar el diseño de montaje. Vuelve a abrir con conexión."));};
    document.head.append(link);
  });
}
const button=(act,text,cls="")=>`<button type="button" class="${cls}" data-act="${act}">${text}</button>`;
export async function openField({uid,id,name,phase,valid}){
  if(!id||!valid()||!allowed(uid)||document.querySelector("dialog.fo"))return;
  await style();
  if(!valid()||!allowed(uid)||document.querySelector("dialog.fo"))return;
  const builder=globalThis.MILITOPO_PREMIUM.get("event-builder");
  const draft=["draft","prepared"].includes(phase);
  const disk=localRecord(uid,id);
  let data=draft?preview(id,builder):disk.read();
  let tab=(data?.phase||phase)==="finished"?"pickup":"setup";
  let filter="all",mode="list",selected="",layer="",map,base,markers,gpsDot,watch,pos;
  let busy=0,notice="",gpsNote="",dead=false,editing=false,editVersion;
  const abort=new AbortController(),opts={signal:abort.signal};
  const dialog=document.createElement("dialog");
  dialog.className="fo";dialog.setAttribute("aria-label","Montaje y recogida");
  dialog.innerHTML=`<header><div><small>${esc(name||id)}</small><h2>Montaje y recogida</h2></div>
    <button data-act="exit" aria-label="Cerrar montaje">×</button></header>
    <div class="fo-status"><span role="status"></span>${draft?"":button("sync","Sincronizar")}</div>
    <section class="fo-overview"></section>
    <div class="fo-tools"><nav>${button("list","Lista")}${button("map","Mapa")}</nav>
    <select aria-label="Filtrar puntos" data-filter></select>${button("gps","⌖ GPS")}</div>
    <small class="fo-locate" role="status"></small>
    <main><div class="fo-list"></div><div class="fo-mapview" hidden><div class="fo-layers"></div><div class="fo-map"></div></div></main>
    <dialog class="fo-sheet" aria-label="Ficha de material"></dialog>`;
  const $=s=>dialog.querySelector(s),sheet=$(".fo-sheet"),list=$(".fo-list"),mapView=$(".fo-mapview");
  const alive=()=>!dead&&valid()&&allowed(uid);
  const points=()=>[...(data?.design.points||[])].sort((a,b)=>order(a)-order(b));
  const point=key=>data?.design.points.find(p=>p.id===key);
  const row=key=>data?.pending[key]||data?.state.points[key]||empty;
  const tone=r=>r.issue?"issue":r.stage;
  const pickup=()=>tab==="pickup";
  const action=act=>$('[data-act="'+act+'"]');
  const done=r=>pickup()?r.stage==="collected":r.stage!=="pending";
  function matches(p){
    const r=row(p.id);
    return filter==="all"||filter==="todo"&&!done(r)||filter==="done"&&done(r)||
      filter==="issue"&&r.issue||filter==="queue"&&data.pending[p.id];
  }
  function status(){
    const q=Object.values(data?.pending||{}),conflicts=q.filter(x=>x.conflict).length;
    $(".fo-status span").textContent=draft?"Vista previa · Guarda el diseño y publica para registrar el montaje.":
      [notice||(!navigator.onLine?"Sin conexión":busy?"Sincronizando…":q.length?"Guardado en este móvil":data?"Sincronizado":"Sin datos"),
       q.length?q.length+" por sincronizar":"",conflicts?conflicts+" en revisión":""].filter(Boolean).join(" · ");
    if(!draft)action("sync").disabled=!!busy||!navigator.onLine;
    $(".fo-locate").textContent=gpsNote;
  }
  function draw(){
    if(!alive()){close();return;}
    status();
    $(".fo-tools").hidden=!data;
    if(!data){list.textContent=busy?"Cargando material…":"Abre esta carrera con conexión una vez para guardar el listado en el teléfono.";return;}
    const all=points(),controls=all.filter(p=>!["START","FINISH"].includes(p.id));
    const n=controls.filter(p=>done(row(p.id))).length,total=controls.length;
    const percent=total?Math.round(n*100/total):0;
    const incidents=all.filter(p=>row(p.id).issue).length;
    const end=data.phase==="finished",cleared=!!data.state.clearance;
    const caption=draft?"Puntos del diseño":pickup()?"Balizas recogidas":"Balizas colocadas";
    const hint=draft?"":pickup()&&!end?"La recogida se habilita al finalizar la carrera.":
      pickup()&&!cleared?"Confirma que nadie sigue en el terreno.":data.phase==="live"?"En carrera · Solo se pueden cambiar incidencias.":"";
    const complete=end&&cleared&&all.length&&all.every(p=>row(p.id).stage==="collected");
    $(".fo-overview").innerHTML=`<nav><button data-act="setup" aria-pressed="${!pickup()}">Montaje</button>
      <button data-act="pickup" ${draft?"disabled":""} aria-pressed="${pickup()}">Recogida</button></nav>
      <div class="fo-count"><strong>${draft?controls.filter(located).length+" con posición":n+" / "+total} · ${caption}</strong>
      <b>${draft?total+" balizas":percent+" %"}</b></div>
      ${draft?"":`<progress value="${n}" max="${total||1}"></progress><div class="fo-totals"><span>${total-n} pendientes</span><span>${incidents} incidencias</span></div>`}
      <div class="fo-ends">${all.filter(p=>["START","FINISH"].includes(p.id)).map(p=>`<button data-id="${p.id}" data-tone="${tone(row(p.id))}">${title(p.id)} · ${draft?(located(p)?"En plano":"Sin posición"):stageName[row(p.id).stage]}${row(p.id).issue?" !":""}</button>`).join("")}</div>
      ${hint?`<p>${hint}</p>`:""}${pickup()&&end&&!cleared?button("clear","Habilitar recogida","gold"):""}
      ${pickup()&&complete?`<p class="fo-complete">✓ Material recogido al 100 %${Object.keys(data.pending).length?" · Por sincronizar":""}</p>`:""}`;
    const filters=draft?{all:"Todos los puntos"}:{all:"Todos",todo:"Pendientes",done:pickup()?"Recogidas":"Colocadas",issue:"Incidencias",queue:"Sin sincronizar"};
    $("[data-filter]").innerHTML=Object.entries(filters).map(([v,t])=>`<option value="${v}">${t}</option>`).join("");
    $("[data-filter]").value=filter;
    for(const v of ["map","list"])action(v).setAttribute("aria-pressed",mode===v);
    list.hidden=mode!=="list";mapView.hidden=mode!=="map";
    const visible=all.filter(matches);
    list.innerHTML=visible.map(p=>{
      const r=row(p.id),queued=data.pending[p.id];
      const info=[p.routes.join(" · "),p.pin?.id,p.score!=null?p.score+" pts":"",!located(p)?"Sin coordenadas":""].filter(Boolean).join(" · ");
      return `<button data-id="${esc(p.id)}" data-tone="${tone(r)}" class="fo-row"><b>${esc(title(p.id))}</b>
        <span>${draft?esc(p.desc||"Vista previa"):stageName[r.stage]}${r.issue?" · "+esc(r.issue):""}
        <small>${esc(info)}${queued?(queued.conflict?" · Revisar conflicto":" · Por sincronizar"):""}</small></span>
        <em data-distance="${esc(p.id)}">${distance(pos,p)}</em></button>`;
    }).join("")||"<p>No hay puntos con este filtro.</p>";
    if(mode==="map")drawMap(visible);
    if(sheet.open&&!editing&&selected)detail();
  }
  function drawMap(visible){
    const L=globalThis.L;
    if(!L){mode="list";notice="Mapa no disponible. Usa la lista.";draw();return;}
    if(!map){
      map=L.map($(".fo-map"),{maxZoom:22,zoomControl:false,attributionControl:true});
      markers=L.layerGroup().addTo(map);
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
    for(const p of visible.filter(located)){
      const r=row(p.id),name=title(p.id);
      const icon=L.divIcon({className:"fo-marker",iconSize:[46,32],html:`<b data-tone="${tone(r)}">${esc(name)}${r.issue?"!":""}</b>`});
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
  function drawGPS(){
    if(!pos||!map)return;
    if(!gpsDot)gpsDot=L.circleMarker(coord(pos),{radius:8,color:"white",fillColor:"#147ae2",fillOpacity:1,interactive:false}).addTo(map);
    else gpsDot.setLatLng(coord(pos));
  }
  function locate(){
    if(pos&&mode==="map")map.setView(coord(pos),Math.max(16,map.getZoom()));
    if(watch!=null)return;
    if(!navigator.geolocation){gpsNote="GPS no disponible";status();return;}
    gpsNote="Buscando tu posición…";status();let first=true;
    watch=navigator.geolocation.watchPosition(({coords})=>{
      if(!alive()){close();return;}
      pos={lat:coords.latitude,lon:coords.longitude};gpsNote="Distancia en línea recta · GPS ±"+Math.round(coords.accuracy)+" m";
      dialog.querySelectorAll("[data-distance]").forEach(node=>{const p=point(node.dataset.distance);if(p)node.textContent=distance(pos,p);});
      drawGPS();if(first&&mode==="map")map.setView(coord(pos),Math.max(16,map.getZoom()));first=false;status();
    },error=>{
      gpsNote=error.code===1?"Permite la ubicación para ver distancias.":"GPS sin señal. Puedes seguir utilizando la lista.";
      if(error.code===1){navigator.geolocation.clearWatch(watch);watch=null;}status();
    },{enableHighAccuracy:true,maximumAge:5000,timeout:14000});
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
    const info=globalThis.MILITOPO_R2_BRIDGE?.fieldIof?.(selected,p.iof)||{};
    const pending=r.stage==="pending",collected=r.stage==="collected";
    const versionLabel=q?"Pendiente de sincronizar":server.by||"Organización";
    const describe=x=>esc(stageName[x.stage]+(x.issue?" · "+x.issue:""));
    const canPlace=!pickup()&&data.phase==="published";
    const canPick=pickup()&&data.phase==="finished"&&data.state.clearance;
    sheet.innerHTML=`<div class="fo-top"><h2>${esc(title(p.id))} <small data-distance="${esc(p.id)}">${distance(pos,p)}</small></h2>
      <button data-act="back" aria-label="Cerrar ficha">×</button></div>
      <div class="fo-detail" data-tone="${tone(r)}">${draft?"Vista previa":describe(r)}</div>
      ${r.at?`<small>${esc(versionLabel)} · ${date(r.at)}</small>`:""}
      ${server.movement&&server.movement.at!==r.at?`<small>Último movimiento · ${esc(server.movement.by||"Organización")} · ${date(server.movement.at)}</small>`:""}
      <p>${esc(p.routes.join(" · ")||"Sin recorrido asignado")}${p.score!=null?" · "+esc(p.score)+" pts":""}</p>
      <div class="fo-iof">${info.cells||""}</div><p>${esc(info.text||p.iof?.text||p.desc||"Sin descripción adicional")}</p>
      ${pinHtml(p.pin)}
      <p>${located(p)?p.lat.toFixed(6)+" · "+p.lon.toFixed(6):"Sin coordenadas"}</p>
      <div class="fo-actions">
      ${q?.conflict?`<p role="alert">${esc(q.conflict)}</p><p>En el servidor · ${describe(server)}${server.at?" · "+date(server.at):""}</p>
        ${button("server","Usar la del servidor","gold")}${button("mine","Reintentar mi versión")}`:`
      ${canPlace?button("move",pending?"✓ Marcar como colocada":"Deshacer colocación",pending?"gold":""):""}
      ${canPick?button("move",collected?"Deshacer recogida":"✓ Marcar como recogida",collected?"":"gold"):""}
      ${draft?"":button("issue",r.issue?"Editar incidencia":"Registrar incidencia","danger")}
      ${r.issue?button("resolve","Resolver incidencia"):""}`}
      ${located(p)?button("focus","Centrar en el mapa"):""}</div><p role="alert" data-warning></p>`;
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
    if(!alive()||draft)return;
    busy++;notice="";status();
    try{await sync(uid,id,command);}
    catch(e){
      if(["functions/permission-denied","functions/unauthenticated","functions/not-found"].includes(e.code)){
        close();globalThis.alert("Ya no tienes acceso a esta carrera.");return;
      }
      notice=e.name==="QuotaExceededError"?"No hay espacio en el dispositivo.":e.code==="functions/failed-precondition"?e.message:"Sin confirmar · Reintenta con conexión.";
    }finally{busy--;if(alive())draw();}
  }
  function save(patch){
    if(draft||!alive())return;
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
    if(act==="setup"||act==="pickup"){tab=act;filter="all";draw();return;}
    if(act==="list"||act==="map"){mode=act;draw();return;}
    if(act==="fit"){fit();return;}
    if(Object.hasOwn(layerNames,act)){setLayer(act);return;}
    if(act==="gps"){locate();return;}
    if(act==="clear"){
      if(!navigator.onLine){warn("Necesitas conexión para confirmar que nadie sigue en el terreno.");return;}
      if(confirm("¿Confirmas que todos los corredores están localizados y que nadie sigue en el terreno?"))await refresh("clear");
      return;
    }
    const r=row(selected);
    if(act==="focus"){
      const p=point(selected);sheet.close();filter="all";mode="map";draw();
      if(map)map.setView(coord(p),Math.max(map.getZoom(),17),{animate:false});
    }else if(act==="move"){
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
      disk.resolve(selected,act==="mine");sheet.close();void refresh("flush");
    }
  }
  function close(){
    if(dead)return;dead=true;abort.abort();
    if(watch!=null)navigator.geolocation.clearWatch(watch);
    map?.remove();if(sheet.open)sheet.close();
    dialog.close();dialog.remove();
  }
  document.body.append(dialog);
  // Reajustar el mapa tras girar el móvil o cambiar la altura del resumen.
  const resize=new ResizeObserver(()=>{if(map&&mode==="map")map.invalidateSize({pan:false});});
  resize.observe($(".fo-map"));
  abort.signal.addEventListener("abort",()=>resize.disconnect(),{once:true});
  dialog.addEventListener("cancel",e=>{if(e.target===dialog){e.preventDefault();close();}},opts);
  dialog.addEventListener("click",e=>click(e).catch(err=>warn(err.name==="QuotaExceededError"?"Sin espacio. No se guardó el cambio.":err.message)),opts);
  sheet.addEventListener("close",()=>{editing=false;selected="";},opts);
  $("[data-filter]").onchange=e=>{filter=e.target.value;draw();};
  for(const event of ["militopo:v2-auth-ready","militopo:v2-cloud-event-applied","militopo:v2-event-status-changed"]){
    addEventListener(event,()=>{if(!alive()||event==="militopo:v2-cloud-event-applied")close();else void refresh();},opts);
  }
  addEventListener("pagehide",close,opts);
  addEventListener("offline",status,opts);
  addEventListener("online",()=>refresh(),opts);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refresh();},opts);
  if(!draft)disk.listen(()=>{
    const next=disk.read();
    if(!next){close();return;}
    if(data?.phase!=="finished"&&next.phase==="finished")tab="pickup";
    data=next;draw();
  },abort.signal);
  dialog.showModal();
  try{draw();await refresh();}catch(err){close();throw err;}
}
