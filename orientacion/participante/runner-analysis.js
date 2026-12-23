// Histórico personal. Se usan exclusivamente los datos del resultado devuelto al titular.
import {runnerReviews} from "../../js/v2/data/punch-reviews.js?v=2.1.53";
import "../js/results/race-report.js?v=2.1.36";
import "../js/results/gps-viewer.js?v=2.1.80";

const code=v=>String(v||"").trim().toUpperCase();
const aliases={START:"START",SALIDA:"START",S:"START",FINISH:"FINISH",META:"FINISH",LLEGADA:"FINISH",L:"FINISH"};
const key=id=>Object.hasOwn(aliases,code(id))?aliases[code(id)]:code(id);
const checkpointKey=p=>["SALIDA","LLEGADA"].includes(p.type)?key(p.type):key(p.checkpointId);
const valid=(v,max)=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=max;
const positive=v=>Number.isFinite(v)&&v>0;
const fmtM=n=>Math.round(n).toLocaleString("es-ES")+" m";

function distance(a,b){
  const rad=Math.PI/180;
  const h=Math.sin((a.lat-b.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lng-b.lng)*rad/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
}

export function personalAnalysis(data){
  const r=data.result;
  const paper=!!r.classicOutcome,started=r.status!=="not_started",linear=!["free","score","mixed"].includes(r.courseFormat);
  const passes=(data.controlPasses||[]).filter(p=>p?.checkpointId).sort((a,b)=>{
    if(!linear&&!paper){
      const time=p=>positive(p.passedAtMs)?p.passedAtMs:Infinity;
      return time(a)-time(b)||a.order-b.order;
    }
    return a.order-b.order;
  });
  const course=data.courses?.find(c=>c.courseId===r.courseId);
  const courseIds=(course?.points||[]).map(key).filter(id=>id&&id!=="START"&&id!=="FINISH");
  const byId=new Map(passes.map(p=>[key(p.checkpointId),p]));
  const permitted=new Set(courseIds.length?courseIds:byId.keys());
  const ids=linear?[...permitted]:[...new Set([...byId.keys(),...permitted])].filter(id=>permitted.has(id));
  const controls=ids.map((id,i)=>byId.get(id)||{checkpointId:id,pending:true,order:i+1});
  const aggregate=window.MilitopoRaceReport.aggregate([{
    ...r,routePoints:ids,routeId:r.courseId,controlPasses:controls,classicMarks:controls.map(p=>p.mark)
  }],{},null,{paper});
  const marks=new Map(aggregate.points.map(p=>[p.id,p.list[0].kind]));
  const checkpoints=(data.checkpoints||[]).filter(p=>p&&valid(p.lat,90)&&valid(p.lon,180)&&
    (permitted.has(checkpointKey(p))||["START","FINISH"].includes(checkpointKey(p))));
  const coords=new Map(checkpoints.map(p=>[checkpointKey(p),{lat:p.lat,lng:p.lon}]));
  const samples=[];
  let gap=false;
  if(!paper&&started)for(const p of data.track||[]){
    const last=samples[samples.length-1];
    if(!p||!positive(p.at)||!valid(p.lat,90)||!valid(p.lng,180)||last&&p.at<=last.timestamp){gap=true;continue}
    samples.push({lat:p.lat,lng:p.lng,timestamp:p.at,breakBefore:gap||!!p.breakBefore});
    gap=false;
  }
  // Recortar únicamente las muestras del intervalo, con una de margen a cada lado.
  function trace(from,to){
    if(!positive(from)||!positive(to)||from>=to)return null;
    let lo=0,hi=samples.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(samples[mid].timestamp<from)lo=mid+1;else hi=mid;
    }
    let end=lo;
    while(end<samples.length&&samples[end].timestamp<to)end++;
    return window.MilitopoGpsViewer.clip(samples.slice(Math.max(0,lo-1),end+1),from,to,distance);
  }
  const start=positive(r.startedAtMs)?r.startedAtMs:samples[0]?.timestamp;
  const finish=positive(r.finishedAtMs)?r.finishedAtMs:samples.at(-1)?.timestamp;
  const full=trace(start,finish);
  const legs=aggregate.people[0].splits.map(split=>{
    const a=coords.get(key(split.origin)),b=coords.get(key(split.destination));
    return {...split,direct:a&&b?distance(a,b):null,gps:split.ms?trace(split.from,split.to):null};
  });
  const controlList=controls.map(p=>{
    const kind=marks.get(key(p.checkpointId));
    return {...p,kind:r.courseFormat==="score"&&kind==="withdrawn"?"optional":kind};
  });
  function playback(leg=null){
    const gps=leg?leg.gps:full;
    if(!gps?.covered)return null;
    const ends=leg?[key(leg.origin),key(leg.destination)]:null;
    const track=gps.paths.flatMap(path=>path.map((p,i)=>({lat:p.lat,lng:p.lng,at:p.timestamp,breakBefore:i===0})));
    return {event:data.event,result:r,track,controlPasses:controlList,trackMeta:data.trackMeta,
      courses:course?[course]:[],checkpoints:ends?checkpoints.filter(p=>ends.includes(checkpointKey(p))):checkpoints,
      playback:{from:leg?leg.from:start,to:leg?leg.to:finish,metres:gps.metres,missing:gps.missing,
        title:leg?.key,target:ends?.[1],destination:leg?.destination}};
  }
  return {r,controls:controlList,legs,full,playback,paper,started,linear,reduced:!!data.trackMeta?.downsampled};
}

const labels={hit:"Fichada",skip:"Descartada",pending:"Pendiente",optional:"Opcional sin visitar",withdrawn:"Sin visitar",unknown:"Sin verificar",wrong:"Incorrecta",missing:"Sin perforar",absent:"Sin salida"};
const source={review:"Rectificación oficial",gps:"GPS",qr:"QR",gps_track_recovery:"Recuperada por GPS"};
export function mountPersonalAnalysis(root,model,ui){
  const {esc,time,summary,classification,play}=ui;
  const {r,controls,legs,full,paper,started,linear,reduced}=model;
  const score=r.score;
  const blockLabel=new Map();
  r.mixedBlocks?.forEach((b,k)=>b.controls.forEach((id,j)=>blockLabel.set(id,"Bloque "+(k+1)+(b.type==="linear"?" · Lineal "+(j+1):" · Libre"))));
  const format=r.courseFormat==="mixed"?"Mixta"+(r.mixedBlocks?.length?" · "+r.mixedBlocks.length+" bloques":""):r.courseFormat==="score"?"Score":linear?"Lineal":"Orden libre";
  const tabs=[["summary","Resumen"]];
  if(started&&!paper)tabs.push(["legs","Tramos"]);
  if(started)tabs.push(["controls",paper?"Tarjeta":"Balizas"]);
  tabs.push(["ranking","Clasificación"]);
  const symbols={
    summary:"M4 20v-6h3v6zM10.5 20V4h3v16zM17 20V9h3v11z",
    legs:"M6 17a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM18 2a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM8.5 19.5H16a3.75 3.75 0 1 0 0-7.5H8a3.75 3.75 0 1 1 0-7.5h7.5",
    controls:paper?"M3 5h18v14H3zM7 10h2m4 0h4M7 14h2m4 0h4":"M4 21V3m0 1c6-4 10 4 16 0v11c-6 4-10-4-16 0",
    ranking:"M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2v1q0 6 5 6M18 5h4v1q0 6-5 6M12 14v6m-5 1h10"
  };
  const tabButton=([id,label])=>`<button type="button" data-pa-tab="${id}"><span class="pa-indicator" aria-hidden="true"></span><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${symbols[id]}"/></svg>${label}</button>`;
  const missingTime=ms=>ms<1000?'Menos de 1 s':time(ms);
  const note=text=>'<p class="pa-note">'+esc(text)+'</p>';
  const badge=score&&started?'<div class="pa-score"><div><small>PUNTUACIÓN</small><strong>'+esc(score.net)+' pts</strong></div><div>'+esc(score.gross)+' obtenidos · −'+esc(score.deduction)+' por demora<br>'+esc(score.maximum??"—")+' posibles · '+esc(score.minutes??"—")+' min de límite</div></div>':"";
  const replay=(index,label)=>'<button type="button" class="pa-replay" data-pa-play="'+index+'">▶︎ '+label+'</button>';
  function rows(){
    const elapsed=leg=>positive(leg.to)&&positive(r.startedAtMs)&&leg.to>=r.startedAtMs&&leg.kind==="hit"&&(!r.finishedAtMs||leg.to<=r.finishedAtMs)?time(leg.to-r.startedAtMs):"—";
    return note((linear?"Orden del recorrido. ":"Orden de visita. ")+"Los parciales son tiempos entre fichajes, sin penalizaciones.")+
      (reduced?note("GPS reducido para el mapa. Las distancias por tramo son aproximadas."):"")+
      legs.map((leg,i)=>{
        const gps=leg.gps,has=gps?.covered>0;
        const extra=has&&!gps.missing&&leg.direct!=null&&gps.metres>leg.direct?" · +"+fmtM(gps.metres-leg.direct):"";
        const info=leg.ms?'<div class="pa-grid"><span>Acumulado<b>'+elapsed(leg)+'</b></span><span>En línea recta<b>'+(leg.direct==null?"—":fmtM(leg.direct))+'</b></span><span>GPS'+(has&&gps.missing?" parcial":"")+'<b>'+(has?fmtM(gps.metres)+extra:"—")+'</b></span></div>':"";
        return '<article class="pa-row"><div><strong>'+esc(leg.key)+'</strong><b>'+(leg.ms?time(leg.ms):"—")+'</b></div>'+info+
          (has?(gps.missing?note(missingTime(gps.missing)+" sin trazado. Solo se suman los metros registrados."):"")+replay(i,"Ver tramo"):
          note(leg.ms?"Sin trazado GPS suficiente.":leg.kind==="hit"?"Falta un fichaje con hora válida.":leg.destination==="Meta"?"Sin llegada registrada.":labels[leg.kind]))+'</article>';
      }).join("");
  }
  function evidence(){
    const heading=paper&&r.courseFormat==="mixed"?"Las perforaciones acreditan las marcas, sin demostrar el orden de paso.":paper?"Marcas de la tarjeta revisada.":linear?"Controles de tu recorrido.":"Visitas registradas y controles sin visitar.";
    return note(heading)+(ui.reviews?'<div class="pr7" role="status" data-pr-info></div>':"")+controls.map(p=>{
      const hit=p.kind==="hit";
      const label=paper&&hit?"Correcta":labels[p.kind]||"Sin verificar";
      const info=paper?"":[hit?source[p.source]:"",positive(p.passedAtMs)?"Hora "+new Date(p.passedAtMs).toLocaleTimeString("es-ES",{hour12:false}):"",hit&&positive(p.passedAtMs)&&positive(r.startedAtMs)&&p.passedAtMs>=r.startedAtMs?"Acumulado "+time(p.passedAtMs-r.startedAtMs):"",positive(p.penaltyMs)?"Penalización +"+time(p.penaltyMs):""].filter(Boolean).join(" · ");
      return '<article class="pa-row"><div><strong>'+esc(p.checkpointId)+(blockLabel.has(p.checkpointId)?'<br><small>'+esc(blockLabel.get(p.checkpointId))+'</small>':'')+'</strong><b class="'+(hit?"pa-ok":"")+'">'+esc(label)+'</b></div>'+(info?note(info):"")+
        (ui.reviews?'<div class="pr7" data-pr-control="'+esc(p.checkpointId)+'"></div>':"")+'</article>';
    }).join("");
  }
  root.innerHTML='<section class="pa6"><small>'+(r.resultRevision?'Resultado rectificado · nº '+esc(r.resultRevision)+' · ':"")+esc(format)+' · '+(paper?"Pinzas":"Móvil")+' · '+esc(r.courseId||"Sin recorrido")+'</small>'+
    '<nav aria-label="Análisis individual">'+tabs.map(tabButton).join("")+'</nav><div class="pa-content"></div></section>';
  const panel=root.querySelector(".pa-content"),nav=root.querySelector("nav");
  function show(id){
    const from=nav.querySelector('[aria-pressed="true"]'),to=nav.querySelector(`[data-pa-tab="${id}"]`);
    for(const b of nav.children)b.setAttribute("aria-pressed",String(b===to));
    if(from&&from!==to&&to.animate&&to.getAnimations&&to.offsetWidth&&from.offsetWidth&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
      // El indicador viaja entre etiquetas de distinto ancho sin mover el texto.
      const indicator=to.querySelector(".pa-indicator");
      indicator.getAnimations().forEach(a=>a.cancel());
      indicator.animate([
        {transform:`translateX(${from.offsetLeft-to.offsetLeft}px) scaleX(${from.offsetWidth/to.offsetWidth})`},
        {transform:"none"}
      ],{duration:270,easing:"cubic-bezier(.2,.8,.2,1)"});
    }
    if(id==="ranking")classification(panel);
    else if(id==="legs")panel.innerHTML=rows();
    else if(id==="controls"){
      panel.innerHTML=evidence();
      if(ui.reviews)void runnerReviews(panel,model,ui.reviews);
    }
    else panel.innerHTML=badge+summary+(!started||paper?"":full?.covered?
      (full.missing&&!r.gpsEvidence?note(missingTime(full.missing)+" sin trazado GPS. Consulta los cortes en Tramos."):"")+replay(-1,"Mapa y reproductor GPS"):
      note("No hay suficientes muestras GPS para reproducir. Puedes consultar los fichajes."));
    root.closest(".result-sheet")?.scrollTo(0,0);
  }
  nav.onclick=e=>{const b=e.target.closest("[data-pa-tab]");if(b)show(b.dataset.paTab)};
  panel.onclick=async e=>{
    const button=e.target.closest("[data-pa-play]");
    if(!button||button.disabled)return;
    const index=Number(button.dataset.paPlay);
    const detail=model.playback(index<0?null:legs[index]);
    if(!detail)return;
    button.disabled=true;
    try{await play(detail)}
    catch{button.textContent="Reintentar · revisa la conexión"}
    finally{button.disabled=false}
  };
  show("summary");
}
