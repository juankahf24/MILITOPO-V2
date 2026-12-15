/* Informe del organizador. Solo lectura, sin reconstruir el resultado oficial. */
(function(){
"use strict";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const code=x=>String(x??"").trim().toUpperCase();
const controls=ids=>[...new Set((ids||[]).map(code).filter(id=>id&&!["START","FINISH","SALIDA","LLEGADA","META","S","L"].includes(id)))];
const order=(a,b)=>a.id.localeCompare(b.id,"es",{numeric:true});
const positive=v=>Number.isFinite(v)&&v>0;
const avg=a=>a.length?a.reduce((s,n)=>s+n,0)/a.length:null;
const pct=(n,total)=>total?Math.round(n*100/total):null;
const number=n=>n.toLocaleString("es-ES",{maximumFractionDigits:2});
const km=m=>positive(m)?number(m/1000)+" km":"—";
const time=ms=>{
  if(!positive(ms))return "—";
  const s=Math.floor(ms/1000);
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(v=>String(v).padStart(2,"0")).join(":");
};
const labels={hit:"Fichada",optional:"Opcional sin visitar",pending:"Pendiente",skip:"Descartada",absent:"Sin salida",withdrawn:"Sin visita confirmada",wrong:"Marca incorrecta",missing:"Sin perforación",unknown:"Sin verificar"};
function status(r){
  if(r.status==="not_started"||r.classicOutcome==="absent")return "absent";
  if(r.classicOutcome==="invalid")return "invalid";
  if(r.status==="finished"||(!r.status&&r.completed))return "finished";
  return r.classicOutcome==="withdrawn"||r.resultReason==="withdrawn"||r.finishReason==="runner_manual_incomplete"?"withdrawn":"incomplete";
}
function evidence(row,ids,paper,score,outcome){
  const marks=new Map(),times=new Map();
  if(paper){
    ids.forEach((id,i)=>{
      const m=row.classicMarks?.[i];
      marks.set(id,m==="ok"?"hit":m==="wrong"?"wrong":m==="missing"?(score?"optional":"missing"):"unknown");
    });
  }else{
    for(const pass of row.controlPasses||row.scans||[]){
      const id=code(pass.checkpointId||pass.controlId||pass.id);
      const state=pass.state||pass.st||pass.status;
      if(pass.discarded||pass.source==="discard"||["discarded","skipped"].includes(state))marks.set(id,"skip");
      else if(pass.detected||["validated","correct"].includes(state)){
        marks.set(id,"hit");
        const at=pass.passedAtMs??pass.timestamp;
        if(positive(at))times.set(id,at);
      }else if(state==="pending"||pass.pending)marks.set(id,"pending");
    }
    for(const d of row.discardedControls||[])marks.set(code(d.checkpointId),"skip");
    for(const id of row.missingControls||[])if(!marks.has(code(id)))marks.set(code(id),"pending");
  }
  for(const id of ids){
    const value=marks.get(id);
    if(outcome==="absent")marks.set(id,"absent");
    else if(!value||["pending","unknown"].includes(value)){
      if(outcome==="withdrawn"||outcome==="incomplete")marks.set(id,"withdrawn");
      else if(value==="pending"&&score)marks.set(id,"optional");
      else if(!value)marks.set(id,"unknown");
    }
  }
  return {marks,times};
}
function summary(people){
  const count=kind=>people.filter(p=>p.outcome===kind).length;
  const finished=people.filter(p=>p.outcome==="finished");
  const gps=finished.map(p=>p.distance).filter(positive), durations=finished.map(p=>p.duration).filter(positive);
  return {total:people.length,finished:finished.length,withdrawn:count("withdrawn"),incomplete:count("incomplete"),invalid:count("invalid"),absent:count("absent"),
    rate:pct(finished.length,people.length-count("absent")),distance:avg(gps),gps:gps.length,time:avg(durations),timed:durations.length};
}
function aggregate(rows,design,official,config){
  const paper=rows.some(r=>r.punchMethod==="classic"||r.classicOutcome)||config.paper;
  const format=rows.find(r=>r.courseFormat)?.courseFormat||config.format||"linear",score=format==="score";
  const checkpoints=new Map(),courses=new Map(),legs=new Map(),people=[];
  const point=id=>{
    if(!checkpoints.has(id))checkpoints.set(id,{id,routes:new Set(),list:[],counts:{},valid:0,issues:0});
    return checkpoints.get(id);
  };
  for(const id of controls(Object.keys(design.points||{})))point(id);
  const routes=new Map(),slots=new Map();
  (design.routes||[]).forEach((r,i)=>{
    if(r.discarded)return;
    const def={ids:controls(r.points),metrics:design.metrics?.[i]||{}};
    if(r.routeId)routes.set(String(r.routeId),def);
    if(r.participantId)slots.set(String(r.participantId),def);
  });
  const catalog=new Map((official?.routes||[]).map(r=>[r.routeId,r]));
  const byRouteOnly=!!official?.event?.byRouteOnly;
  const ranked=byRouteOnly?Object.values(official.byRoute||{}).flat():official?.general||[];
  const ranks=new Map((official?.event?.provisional?[]:ranked).filter(r=>r.runnerUid).map(r=>[r.runnerUid,r.rank]));
  for(const r of rows){
    const route=String(r.routeId||"Sin recorrido");
    const slot=slots.get(String(r.participantId));
    const def=routes.get(route)||slot;
    const ids=r.routePoints?.length?controls(r.routePoints):def?.ids||[];
    const meta=catalog.get(route);
    const outcome=status(r);
    const person={uid:r.runnerUid||r.id,pid:r.participantId,name:r.displayName||r.participantName||(r.username?"@"+r.username:r.participantId)||"Sin nombre",route,outcome,
      rank:ranks.get(r.runnerUid||r.id),duration:r.durationMs,official:r.officialDurationMs,score:r.score?.net,
      distance:paper?null:r.gpsEvidence?r.gpsEvidence.distanceM:r.trackDistanceM,partial:!!r.gpsEvidence?.missingMs};
    people.push(person);
    if(!courses.has(route))courses.set(route,{id:route,people:[],points:new Set(),issues:0,
      planned:format==="linear"?(meta?.routeDistanceKm??r.routeDistanceKm??def?.metrics.distanceKm):null,
      ascent:format==="linear"?(meta?.routePositiveM??r.routePositiveM??def?.metrics.positiveM):null});
    const course=courses.get(route);
    if(format==="mixed"&&!course.blocks&&r.mixedBlocks?.length)course.blocks=r.mixedBlocks;
    course.people.push(person);
    const {marks,times}=evidence(r,ids,paper,score,outcome);
    for(const id of ids){
      const p=point(id),kind=marks.get(id);
      p.routes.add(route);course.points.add(id);
      p.list.push({person,kind});p.counts[kind]=(p.counts[kind]||0)+1;
      if(!["absent","unknown","withdrawn"].includes(kind))p.valid++;
      if(["missing","wrong","skip","pending"].includes(kind)){p.issues++;course.issues++;}
    }
    person.splits=[];
    if(paper||outcome==="absent")continue;
    if(!person.partial&&outcome==="finished"&&course.planned>0&&person.distance>=course.planned*1000&&ids.length&&ids.every(id=>marks.get(id)==="hit"))
      person.efficiency=100000*course.planned/person.distance;
    // En orden libre el servidor guarda las visitas primero y las opcionales sin visitar al final.
    const path=format==="linear"?ids:ids.filter(id=>!["pending","optional","unknown","withdrawn"].includes(marks.get(id)));
    const start=r.startedAtMs??Date.parse(r.startTime),end=r.finishedAtMs??Date.parse(r.finishTime);
    let from=start,prev="Salida";
    for(const id of [...path,"Meta"]){
      const kind=id==="Meta"?(outcome==="finished"?"hit":"withdrawn"):marks.get(id);
      const at=id==="Meta"?end:times.get(id);
      const valid=kind==="hit"&&positive(at)&&(!positive(start)||at>=start)&&(!positive(end)||at<=end);
      const ms=valid&&positive(from)&&at>from?at-from:null;
      const key=prev+" → "+id;
      const split={key,kind,ms,from,to:at,origin:prev,destination:id};
      person.splits.push(split);
      if(ms){
        if(!legs.has(key))legs.set(key,[]);
        legs.get(key).push({ms,person,split});
      }
      from=valid?at:null;
      prev=id;
    }
  }
  const points=[...checkpoints.values()].sort(order);
  for(const p of points)p.rate=pct(p.counts.hit||0,p.valid);
  const routesList=[...courses.values()].sort(order);
  for(const c of routesList)Object.assign(c,summary(c.people));
  const segments=[...legs].map(([id,list])=>{
    list.sort((a,b)=>a.ms-b.ms);
    const n=list.length,low=list[0].ms;
    return {id,list,n,gap:list[n-1].ms-low};
  }).sort(order);
  const spread=segments.filter(x=>x.n>=3).sort((a,b)=>b.gap-a.gap)[0];
  return {paper,format,score,byRouteOnly,points,courses:routesList,people,spread,segments,...summary(people)};
}
const metric=(title,value,note="")=>`<div><span>${esc(title)}</span><b>${esc(value)}</b>${note?`<small>${esc(note)}</small>`:""}</div>`;
const percent=n=>n==null?"—":n+" %";
const note=s=>`<p class="a6-note">${esc(s)}</p>`;
function overview(d){
  const winners=d.people.filter(p=>p.rank===1&&p.outcome==="finished");
  const efficient=d.people.filter(p=>p.efficiency>0).sort((a,b)=>b.efficiency-a.efficiency)[0];
  const problem=d.points.filter(p=>p.issues).sort((a,b)=>b.issues-a.issues)[0];
  const longest=d.courses.filter(c=>c.timed>=3).sort((a,b)=>b.time-a.time);
  const best=winners.map(p=>(d.byRouteOnly?p.route+" · ":"")+p.name+(d.score?" · "+(p.score??"—")+" pts":" · "+time(p.official))).join(" / ");
  return `<div class="a6-grid">
  ${metric("Participantes",d.total)}${metric(d.paper?"Tarjetas válidas":"Finalizados",d.finished)}
  ${metric("Incompletos",d.withdrawn+d.incomplete,d.withdrawn+" abandonos confirmados")}${metric("Sin salida",d.absent)}
  ${d.paper?metric("Tarjetas incorrectas",d.invalid):metric("Distancia GPS media",km(d.distance),d.gps+" con GPS · "+d.people.filter(p=>p.partial&&p.outcome==="finished").length+" con huecos conocidos")}
  ${metric("Tiempo real medio",time(d.time),d.timed+" con tiempo")}
  </div><div class="a6-progress"><b>${percent(d.rate)}</b> de quienes salieron completaron la carrera con resultado válido</div>
  <h3>Claves de la carrera</h3><div class="a6-insights">
  ${best?metric(d.byRouteOnly?"🏆 Primeros por recorrido":"🏆 Primer puesto oficial",best):metric("🏆 Clasificación","Consulta 07 · Resultados","Puestos oficiales por recorrido")}
  ${efficient?metric("🧭 Mayor eficiencia estimada",efficient.name,number(efficient.efficiency)+" % · Distancia prevista / GPS"):""}
  ${problem?metric("🚩 Más incidencias",problem.id,problem.issues+" de "+problem.valid+" registros evaluables"):""}
  ${longest.length>1?metric("⛰ Mayor tiempo medio",longest[0].id+" · "+time(longest[0].time),longest[0].timed+" tiempos · Mínimo 3 por recorrido"):""}
  ${d.spread?metric("⏱ Mayor diferencia entre tiempos",d.spread.id,time(d.spread.gap)+" entre extremos · "+d.spread.n+" tiempos"):""}
  </div>${note("Las medias usan resultados válidos con datos disponibles. El tiempo real excluye penalizaciones.")}`;
}
function pointList(d){
  return note(d.score?"La popularidad indica cuántos visitaron la baliza. Dejarla sin visitar es opcional.":"Fichajes sobre registros evaluables. En gris si hay menos de tres. Verde desde el 85 %, ámbar desde el 65 % y rojo por debajo.")+
    note("Se excluyen las ausencias, las marcas sin verificar y los controles sin resolver de quienes abandonaron.")+
    d.points.map((p,i)=>{
      const color=d.score?"#86cce9":p.valid<3?"#aeb5ab":p.rate>=85?"#96da9b":p.rate>=65?"#efc465":"#ff9787";
      return `<details class="a6-card" data-point="${i}"><summary style="--ink:${color}"><span>${esc(p.id)}</span><small>${p.counts.hit||0} de ${p.valid} · ${p.routes.size} rec.</small><b>${percent(p.rate)}</b><i style="--rate:${p.rate||0}%"></i></summary></details>`;
    }).join("")||"";
}
function routeList(d){
  const timed=d.courses.filter(c=>c.timed>=3);
  const baseline=avg(timed.map(c=>c.time));
  return note("Medias de quienes finalizaron con resultado válido. Pulsa un recorrido para ver sus cifras y participantes.")+
    d.courses.map(c=>{
      const delta=timed.length>=2&&c.timed>=3?(c.time/baseline-1)*100:null;
      const diff=delta==null?"":note((delta>0?"+":"")+number(delta)+" % frente a la media de los recorridos con al menos 3 tiempos. "+(delta>=20?"Revisa este recorrido y la composición del grupo.":""));
      const scores=c.people.filter(p=>p.outcome==="finished"&&Number.isFinite(p.score)).map(p=>p.score);
      return `<details class="a6-card"><summary><span>${esc(c.id)}</span><small>${c.finished} de ${c.total} válidos</small><b>${time(c.time)}</b></summary>
      <div class="a6-body"><div class="a6-grid">
      ${metric("Finalización",percent(c.rate),"Sobre quienes salieron")}${metric("Tiempo medio",time(c.time),c.timed+" tiempos")}
      ${d.format==="linear"?metric("Prevista",km(c.planned*1000))+metric("Desnivel +",Number.isFinite(c.ascent)?number(c.ascent)+" m":"—"):""}
      ${!d.paper?metric("GPS medio",km(c.distance),c.gps+" con GPS"):metric("Tarjetas incorrectas",c.invalid)}
      ${d.score?metric("Puntos medios",scores.length?number(avg(scores)):"—"):""}
      ${metric("Incompletos",c.withdrawn+c.incomplete,c.withdrawn+" abandonos confirmados")}${metric("Sin salida",c.absent)}${metric("Incidencias",c.issues)}
      </div>${diff}${c.blocks?.length?c.blocks.map((b,k)=>note("Bloque "+(k+1)+(b.type==="linear"?" · Lineal · "+b.controls.join(" → "):" · Libre · "+b.controls.join(", ")))).join(""):note([...c.points].join(" · ")||"Sin balizas identificadas")}
      ${c.people.map(p=>line(p.name,({finished:"Finalizado",invalid:"Tarjeta incorrecta",...labels})[p.outcome])).join("")}</div></details>`;
    }).join("");
}
function line(name,val){return `<div class="a6-line"><span>${esc(name)}</span><b>${esc(val)}</b></div>`;}
function comparisons(d,tab){
  const splits=tab==="splits";
  return note(splits?"Tiempos sin penalizaciones. Abre un participante para ver sus tramos.":"Mismos controles y sentido. Se incluyen tramos válidos de quienes abandonaron.")+
    `<div class="a6-filter">
    <input type="search" aria-label="Buscar por nombre o baliza" placeholder="Nombre o baliza" autocomplete="off">
    <select aria-label="Recorrido"><option value="">Todos los recorridos</option>${d.courses.map(c=>`<option value="${esc(c.id)}">${esc(c.id)}</option>`).join("")}</select>
    <select aria-label="Ordenar por"><option value="label">${splits?"Nombre":"Tramo"}</option><option value="time">${splits?"Tiempo real":"Mejor tiempo"}</option>${splits?"":'<option value="gap">Diferencia</option><option value="size">Participantes</option>'}</select>
    <button type="button" aria-label="Cambiar orden">↑ Ascendente</button></div>
    <small role="status"></small><div class="a6-list"></div>`;
}
const clean=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
function bindComparisons(panel,d,tab,ctx){
  const splits=tab==="splits",box=panel.querySelector(".a6-filter");
  const search=box.querySelector("input"),[course,sort]=box.querySelectorAll("select"),orderButton=box.querySelector("button");
  const list=panel.querySelector(".a6-list"),counter=box.nextElementSibling;
  let direction=1;
  function refresh(){
    const term=clean(search.value.trim());
    const match=p=>(!course.value||course.value===p.route);
    const named=p=>clean(p.name+" "+(p.pid||"")).includes(term);
    const rows=[];
    if(splits){
      for(const p of d.people){
        if(!match(p))continue;
        const items=named(p)?p.splits:p.splits.filter(x=>clean(x.key).includes(term));
        if(!items.length&&!named(p))continue;
        rows.push({label:p.name,time:p.duration,detail:p.route,items:items.map(split=>({split,person:p,ms:split.ms}))});
      }
    }else{
      for(const seg of d.segments){
        const byCode=clean(seg.id).includes(term);
        const items=seg.list.filter(x=>match(x.person)&&(byCode||named(x.person)));
        const n=items.length;
        if(!n)continue;
        const mid=Math.floor(n/2);
        rows.push({label:seg.id,time:items[0].ms,size:n,gap:items[n-1].ms-items[0].ms,items,
          mean:avg(items.map(x=>x.ms)),median:(items[mid].ms+items[Math.floor((n-1)/2)].ms)/2,detail:n+(n===1?" tiempo":" tiempos")});
      }
    }
    const key=sort.value;
    rows.sort((a,b)=>{
      const labels=a.label.localeCompare(b.label,"es",{numeric:true});
      if(key==="label")return direction*labels;
      if(key==="time"&&positive(a.time)!==positive(b.time))return positive(a.time)?-1:1;
      return direction*(a[key]-b[key])||labels;
    });
    counter.textContent=rows.length?(splits?"Participantes":"Tramos")+" · "+rows.length+(splits?"":" · Mejor tiempo de la selección"):"Sin coincidencias para estos filtros.";
    list.innerHTML=rows.map((r,i)=>`<details class="a6-card" data-row="${i}"><summary><span>${esc(r.label)}</span><small>${esc(r.detail)}</small><b>${time(r.time)}</b></summary></details>`).join("");
    for(const card of list.children)card.ontoggle=()=>{
      if(!card.open||!list.contains(card))return;
      for(const other of list.querySelectorAll("details[open]"))if(other!==card)other.open=false;
      if(card.querySelector(".a6-body"))return;
      const row=rows[card.dataset.row],items=row.items;
      const body=document.createElement("div");body.className="a6-body";
      const selectable=!splits&&items.length>1;
      body.innerHTML=(splits?"":line("Media",time(row.mean))+line("Mediana",time(row.median))+line("Diferencia máxima",row.gap?time(row.gap):"00:00:00"))+
        (selectable?'<button class="a6-compare" type="button" disabled>Marca de 2 a 10 para comparar</button>':"")+
        (items.map(({split,person,ms},i)=>{
          const name=splits?split.key:person.name+" · "+person.route;
          const val=ms?time(ms)+(splits?"":ms===row.time?" · Mejor":" · +"+time(ms-row.time)):split.kind==="hit"?"Sin tiempo":labels[split.kind];
          return `<div class="a6-leg">${selectable?`<input type="checkbox" aria-label="Comparar ${esc(name)}" value="${i}">`:""}<span>${esc(name)}<b>${esc(val)}</b></span>${ms?`<button type="button" data-leg="${i}" aria-label="Ver tramo de ${esc(person.name)} · ${esc(split.key)}">▶ Ver tramo</button>`:""}</div>`;
        }).join("")||note("Sin salida"));
      const checked=()=>[...body.querySelectorAll("input:checked")];
      const compare=body.querySelector(".a6-compare");
      body.onchange=()=>{
        const n=checked().length;
        for(const c of body.querySelectorAll("input"))c.disabled=n>=10&&!c.checked;
        compare.disabled=n<2;
        compare.textContent=n<2?"Marca de 2 a 10 para comparar":"▶ Comparar "+n+" corredores";
      };
      body.onclick=e=>{
        const btn=e.target.closest("button");if(!btn)return;
        const chosen=btn===compare?checked().map(c=>items[c.value]):[items[btn.dataset.leg]];
        ctx.play(chosen);
      };
      card.append(body);
    };
  }
  search.oninput=refresh;course.onchange=sort.onchange=refresh;
  orderButton.onclick=()=>{direction*=-1;orderButton.textContent=direction===1?"↑ Ascendente":"↓ Descendente";refresh()};
  refresh();
}
let map;
function release(){map?.remove();map=null;}
function detail(el,p,ctx){
  const {design,config}=ctx;
  const id=p.id,pt=design.points?.[id],lat=pt?.lat,lon=pt?.lon??pt?.lng;
  const located=Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
  const points=config.values?.[id];
  const body=document.createElement("div");body.className="a6-body";
  body.innerHTML=note([...p.routes].sort().join(" · ")||"Sin participantes asignados")+
    (points!=null?line("Valor Score",points+" pts"):"")+line("Asignados",p.list.length)+
    Object.entries(p.counts).map(([k,n])=>line(labels[k],n)).join("")+
    note(ctx.iof(id)||"Sin descripción IOF")+
    (located?note(lat.toFixed(6)+" · "+lon.toFixed(6))+'<div class="a6-map" aria-label="Ubicación de la baliza"></div>':note("Sin ubicación disponible"))+
    (window.MILITOPO_R1_SHELL?.reviews&&ctx.rows[0]?.eventId?'<button type="button" class="a6-compare" data-a6-reviews>Ver revisiones de '+esc(id)+'</button>':"")+
    "<h3>Participantes</h3>"+p.list.map(({person,kind})=>line(person.name+" · "+person.route,labels[kind])).join("");
  el.append(body);
  const review=body.querySelector("[data-a6-reviews]");
  if(review)review.onclick=()=>window.MILITOPO_R1_SHELL.reviews(ctx.rows[0].eventId,id);
  if(located&&window.L){
    map=L.map(body.querySelector(".a6-map"),{scrollWheelZoom:false,dragging:false}).setView([lat,lon],16);
    L.tileLayer("https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{-y}.jpeg",{maxNativeZoom:19,maxZoom:23,attribution:"PNOA · IGN"}).addTo(map);
    L.circleMarker([lat,lon],{radius:10,color:"#fff",weight:3,fillColor:"#e13932",fillOpacity:1}).addTo(map);
  }
}
function draw(panel,tab,ctx){
  release();
  const d=aggregate(ctx.rows,ctx.design,ctx.official,ctx.config);
  const mode=({mixed:"Mixta",score:"Score",free:"Orden libre",linear:"Lineal"})[d.format]||"Orientación";
  const title=ctx.design.eventName||ctx.rows[0]?.eventName||"Carrera";
  panel.innerHTML=`<section class="a6"><header><small>${mode} · ${d.paper?"Pinzas":"Móvil"} · ${d.courses.length} recorridos</small><h2>${esc(title)}</h2></header>
  ${d.format==="mixed"?note(d.paper?"Las marcas de la tarjeta no acreditan el orden de paso.":"Los parciales siguen los fichajes registrados. En los bloques libres el orden puede variar."):""}
  ${!d.total?note(ctx.error||"Sin resultados disponibles. Comprueba la conexión y la carrera seleccionada."):
    tab==="summary"?overview(d):tab==="controls"?pointList(d):tab==="courses"?routeList(d):comparisons(d,tab)}</section>`;
  if(d.total&&(tab==="segments"||tab==="splits"))return bindComparisons(panel,d,tab,ctx);
  panel.querySelectorAll("details").forEach(el=>el.ontoggle=()=>{
    if(!el.isConnected||!panel.contains(el))return;
    if(el.open){
      for(const other of panel.querySelectorAll("details[open]"))if(other!==el)other.open=false;
      if(el.hasAttribute("data-point")){
        release();detail(el,d.points[Number(el.dataset.point)],ctx);
      }
    }else if(el.hasAttribute("data-point")){
      if(map&&el.contains(map.getContainer()))release();
      el.querySelector(".a6-body")?.remove();
    }
  });
}
window.MilitopoRaceReport=Object.freeze({draw,release,aggregate});
})();
