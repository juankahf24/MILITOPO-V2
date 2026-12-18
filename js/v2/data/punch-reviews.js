// Orientación · solicitudes de revisión. No se guarda texto privado en el dispositivo.
const reasons={missing:"Fichaje que falta",time:"Hora incorrecta",discard:"Descarte o penalización",mark:"Marca de tarjeta incorrecta",other:"Otro motivo"};
const states={pending:"Pendiente",reviewing:"En revisión",accepted:"Estimada",rejected:"Desestimada"};
const sources={review:"Rectificación oficial",qr:"QR",gps:"GPS",gps_track_recovery:"GPS recuperado",hit:"Confirmado",pending:"Sin confirmar",discard:"Descartada",ok:"Correcta",wrong:"Incorrecta",missing:"Sin marca"};
const esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const date=t=>t>0?new Date(t).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"medium"}):"Sin hora";
const note=s=>'<p>'+esc(s)+'</p>';
const button=(id,text,main=false)=>'<button type="button" data-pr="'+id+'" class="'+(main?"pr-gold":"")+'">'+esc(text)+'</button>';
const option=(id,text,value)=>'<option value="'+esc(id)+'"'+(id===value?" selected":"")+'>'+esc(text)+'</option>';
const receiptCount=n=>(n===1?"1 solicitud enviada":n+" solicitudes enviadas")+". Consulta el estado en cada baliza.";
const badge=q=>'<strong>'+esc(states[q.status]||q.status)+'</strong>'+note("Enviada · "+date(q.created))+(q.reviewedAt?note("Revisión iniciada · "+date(q.reviewedAt)):"");
const quote=q=>'<b>'+esc(reasons[q.reason])+'</b><blockquote dir="auto">'+esc(q.comment)+'</blockquote>';
function failure(error){
  if(navigator.onLine===false)return "Sin conexión. Recupera la cobertura e inténtalo de nuevo.";
  return /functions\/(permission-denied|failed-precondition|invalid-argument|aborted)$/.test(error?.code)?
    error.message:"No se pudo confirmar la operación. Actualiza o vuelve a intentarlo.";
}
function styles(){
  if(document.getElementById("prStyle"))return;
  const s=document.createElement("style");
  s.id="prStyle";
  s.textContent=`
    .pr7{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-width:0;margin:10px 0 0;color:#f5f1e6;font:500 14px/1.45 system-ui;overflow-wrap:anywhere;text-align:left}
    .pr7:empty{display:none}.pr7 *{box-sizing:border-box;min-width:0;max-width:100%}
    .pr7 p,.pr7 blockquote{margin:0;color:#d4dfd1;font-size:13px;line-height:1.45}
    .pr7 blockquote{padding:9px 12px;border-left:3px solid #d8b45f;background:#07110b;white-space:pre-wrap}
    .pr7 strong,.pr7 summary{color:#f3d787;font-weight:800}.pr7 summary{cursor:pointer;padding:6px 0}
    .pr7 details,.pr7 .pr-box{border:1px solid #92783f80;background:#14251a;border-radius:14px;padding:12px}
    .pr7 label{display:grid;gap:5px;font:700 13px/1.4 system-ui;color:#eddfbc}
    .pr7 .pr-delta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;padding:7px 0;border-bottom:1px solid #d8b45f30;font:500 13px/1.35 system-ui}
    .pr7 .pr-delta b{color:#f3d787}
    .pr7 select,.pr7 textarea,.pr7 input,.pr7 button{display:block;width:100%;height:auto;min-height:44px;padding:10px;border:1px solid #92783f;border-radius:11px;background:#07110b;color:#f5f1e6;font:500 16px/1.35 system-ui}
    .pr7 button{cursor:pointer;color:#f3d787;font-weight:750;font-size:14px;white-space:normal}
    .pr7 button.pr-gold{background:#d8b45f;color:#07110b}.pr7 button:disabled{opacity:.55}
    .pr7 :focus-visible{outline:2px solid #f3d787;outline-offset:2px}
    .pr7 .pr-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:8px}
    .pr7 svg{width:88px;height:88px;background:ivory;border-radius:10px;fill:#07110b}
    .pr7 [role=alert]{color:#ffcb98}.pr7 [role=alert]:empty{display:none}
  `;
  document.head.appendChild(s);
}
function syncMessage({account,eventId},r,id){
  if(r.runId){
    try{
      const data=JSON.parse(localStorage.getItem("militopo_v2_controls_"+account+"_"+eventId+"_"+r.runId)||"{}");
      if(data?.queue?.some(p=>String(p.checkpointId||"").toUpperCase()===id))
        return "Hay un envío local pendiente en esta baliza. Recupera la conexión en este móvil y actualiza el histórico antes de reclamar. Si sigue pendiente, indícalo en el comentario. Conserva los datos de la app.";
    }catch{return "No se pudo comprobar el registro local. Comprueba la sincronización antes de reclamar.";}
  }
  return r.syncWarning?"El resultado indica una incidencia de sincronización. Revisa los envíos pendientes con conexión antes de reclamar.":"";
}
export async function runnerReviews(panel,model,api){
  styles();
  const top=panel.querySelector("[data-pr-info]");
  const active=()=>api.active()&&top.isConnected&&panel.contains(top);
  const call=(action,args={})=>api.call({action,account:api.account,eventId:api.eventId,...args});
  top.textContent="Consultando tus revisiones…";
  let data;
  try{
    data=await call("mine");
    if(!active())return;
    if((data.resultRevision||0)!==(model.r.resultRevision||0)||data.paper!==model.paper||data.start!==model.r.startedAtMs||data.route!==model.r.courseId||
       data.runId!==(model.r.runId||"")){
      top.textContent="El resultado ha cambiado. Cierra y vuelve a abrir el histórico.";
      return;
    }
  }catch(e){
    if(active()){
      top.innerHTML=note(failure(e))+button("retry","Reintentar consulta");
      top.querySelector("button").onclick=()=>runnerReviews(panel,model,api);
    }
    return;
  }
  top.innerHTML=note(receiptCount(data.requests.length));
  const qs=new Map(data.requests.map(q=>[q.control,q]));
  for(const area of panel.querySelectorAll("[data-pr-control]")){
    const id=area.dataset.prControl.toUpperCase();
    if(!data.controls.includes(id))continue;
    let reason="",comment="",busy=false;
    const context=()=>'<strong>'+esc(data.eventName+" · "+id)+'</strong>'+
      note(data.name+" · Plaza "+data.slot+" · Recorrido "+data.route)+
      note((data.publishedMs?"Publicada "+date(data.publishedMs)+" · ":"")+"Salida "+date(data.start));
    const warning=()=>{const text=syncMessage(api,model.r,id);return text?'<p role="alert">'+esc(text)+'</p>':""};
    function rest(){
      const q=qs.get(id);
      area.innerHTML=q?badge(q)+resolutionHtml(q)+'<details><summary>Ver solicitud</summary>'+quote(q)+'</details>':
        button("edit","Solicitar revisión · "+id);
    }
    function edit(){
      const keys=data.paper?["missing","mark","other"]:["missing","time","discard","other"];
      area.innerHTML=context()+warning()+'<label>Motivo<select required>'+option("","Selecciona un motivo",reason)+
        keys.map(k=>option(k,reasons[k],reason)).join("")+'</select></label>'+
        '<label>Comentario · máximo 500 caracteres<textarea required maxlength="500" rows="4" placeholder="Indica qué pasó y la hora aproximada, si la sabes.">'+esc(comment)+'</textarea></label>'+
        '<p role="alert"></p>'+button("preview","Revisar antes de enviar",true)+button("cancel","Cancelar");
    }
    area.onclick=async event=>{
      const action=event.target.closest("[data-pr]")?.dataset.pr;
      if(!active()||!action||busy)return;
      if(action==="edit"){
        edit();
        area.querySelector("select").focus?.({preventScroll:true});
        area.scrollIntoView?.({block:"nearest"});
        return;
      }
      if(action==="cancel"){reason=comment="";return rest();}
      if(action==="preview"){
        reason=area.querySelector("select").value;
        comment=area.querySelector("textarea").value.trim();
        if(!reason||!comment||comment.length>500){
          area.querySelector("[role=alert]").textContent="Elige el motivo y escribe un comentario de hasta 500 caracteres.";return;
        }
        area.innerHTML=context()+warning()+quote({reason,comment})+note("Se enviará al organizador. Solo puedes presentar una solicitud por baliza.")+
          '<p role="alert"></p>'+button("send","Enviar solicitud",true)+button("edit","Editar")+button("cancel","Cancelar");
        area.scrollIntoView?.({block:"nearest"});
        return;
      }
      if(action!=="send")return;
      busy=true;
      for(const b of area.querySelectorAll("button"))b.disabled=true;
      area.querySelector("[data-pr=send]").textContent="Enviando…";
      try{
        const q=await call("submit",{key:data.key,control:id,reason,comment});
        if(!active())return;
        qs.set(id,q);rest();
        top.textContent=receiptCount(qs.size);
      }catch(e){
        if(!active())return;
        area.querySelector("[role=alert]").textContent=failure(e);
        area.querySelector("[data-pr=send]").textContent="Reintentar envío";
        for(const b of area.querySelectorAll("button"))b.disabled=false;
      }finally{busy=false;}
    };
    rest();
  }
}

function auditLine(title,p){
  if(!p)return "";
  return note(title+" · "+p.id+" · "+(sources[p.source]||"Sin confirmar")+(p.at?" · "+date(p.at):""));
}
const metres=n=>Number.isFinite(n)?Math.round(n)+" m":"sin dato";
function evidenceHtml(q){
  const v=q.evidence,c=v.current;
  let html=note("Salida · "+date(v.start)+" · "+(v.finish?"Fin del registro · "+date(v.finish):"Sin llegada"));
  if(v.block)html+=note("Mixta · Bloque "+v.block.number+(v.block.type==="linear"?" · Lineal · "+v.block.controls.join(" → "):" · Libre · "+v.block.controls.join(", "))+(q.paper?" · La tarjeta no acredita el orden.":" · Valida solo con hora acreditada."));
  if(!v.ordered)html+=note(q.paper?"Orden de la tarjeta, sin horas de paso.":c.at?"Orden de visita registrado.":"Sin hora de paso. No se puede determinar el orden de visita.");
  html+=auditLine("Anterior",v.before)+'<div class="pr-box">'+auditLine("Baliza solicitada",c)+'</div>'+auditLine("Posterior",v.after);
  if(q.paper){
    const pin=v.pin;
    html+=note("Tarjeta · versión "+(v.card??"desconocida"));
    if(!pin)return html+note("Sin asignación de pinza en esta publicación.");
    html+=note("Pinza "+pin.id+" · "+(pin.sample?"Patrón de muestra":"Asignación de la publicación"));
    if(!pin.holes.length)return html+note("Plantilla no disponible.");
    const size=pin.holes.reduce((n,h)=>Math.max(n,1+Math.abs(h.x),1+Math.abs(h.y)),6);
    return html+'<svg role="img" aria-label="Plantilla de la pinza asignada" viewBox="'+[-size,-size,2*size,2*size].join(" ")+'">'+
      pin.holes.map(h=>'<circle cx="'+Number(h.x)+'" cy="'+Number(h.y)+'" r=".48"/>').join("")+'</svg>'+
      note("Contrasta la marca con la tarjeta física. La plantilla solo muestra la asignación.");
  }
  if(v.sync)html+=note("Hay una incidencia de sincronización.");
  if(c.received)html+=note("Recibido · "+date(c.received)+(c.offline?" · Envío diferido":""));
  if(c.distance!=null)html+=note("Fichaje a "+metres(c.distance)+" · precisión "+metres(c.accuracy));
  if(c.closestAt&&c.closest!=null)html+=note("Muestra guardada a "+metres(c.closest)+" · "+date(c.closestAt)+" · precisión "+metres(c.closestAccuracy));
  return html+note("Una muestra próxima o la ausencia de señal no resuelven la solicitud.")+
    '<div class="pr7" data-pr-track>'+button("gps","Consultar muestras GPS")+'</div>';
}

// Solo muestras reales dentro de la carrera. Sin interpolaciones a través de cortes.
export function nearestSamples(track,point,v){
  const coord=(n,max)=>Number.isFinite(n)&&Math.abs(n)<=max;
  if(!coord(point?.lat,90)||!coord(point?.lng,180))return "No hay coordenadas fiables para esta baliza.";
  const rad=Math.PI/180,rows=[];
  for(const p of track){
    if(!coord(p.lat,90)||!coord(p.lng,180)||!Number.isFinite(p.at)||p.at<v.start||(v.finish&&p.at>v.finish))continue;
    const h=Math.sin((p.lat-point.lat)*rad/2)**2+Math.cos(point.lat*rad)*Math.cos(p.lat*rad)*Math.sin((p.lng-point.lng)*rad/2)**2;
    rows.push({at:p.at,accuracy:p.accuracy>0?p.accuracy:null,m:12742000*Math.asin(Math.sqrt(Math.min(1,h)))});
  }
  return rows.sort((a,b)=>a.m-b.m).slice(0,3).map(p=>date(p.at)+" · "+metres(p.m)+" · precisión "+metres(p.accuracy)).join("\n")||"Sin muestras GPS utilizables en la carrera.";
}

const decisions={validate:"Validar fichaje",time:"Corregir hora",missing:"Marcar como no fichada",ok:"Marca correcta",wrong:"Marca incorrecta",reject:"Desestimar solicitud"};
const outcome={valid:"Válida",invalid:"Tarjeta incorrecta",withdrawn:"Abandono",finished:"Finalizado",penalized:"Con penalización",incomplete:"Incompleto",sync:"Revisar sincronización"};
const place=v=>v==null?"—":v+"º";
function duration(v){
  if(v==null)return "—";
  const sec=Math.floor(v/1000);
  return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,"0")).join(":")+
    (v%1000?","+String(v%1000).padStart(3,"0"):"");
}
function changes(report,moves){
  const before=report.before,after=report.after;
  if(!before||!after)return "";
  const fields=[["Estado","state",k=>outcome[k]||k],["Fichajes","hits"],["Tiempo oficial","official",duration],
    ["Penalización","penalty",duration],["Puesto del recorrido","route",place],["Puesto general","general",place]];
  if(before.points!=null||after.points!=null)fields.splice(2,0,["Puntos netos","points"]);
  const lines=fields.map(([title,key,fmt=x=>x??"—"])=>{
    const a=fmt(before[key]),b=fmt(after[key]);
    return '<div class="pr-delta"><span>'+esc(title)+'</span><span>'+esc(a)+'</span><b>'+esc(b)+'</b></div>';
  }).join("");
  const affected=moves?.length?'<details><summary>Plazas que cambian de puesto · '+moves.length+'</summary>'+
    moves.map(m=>note(m.slot+" · "+m.route+
      (m.from.route!==m.to.route?" · Recorrido "+place(m.from.route)+" → "+place(m.to.route):"")+
      (m.from.general!==m.to.general?" · General "+place(m.from.general)+" → "+place(m.to.general):""))).join("")+'</details>':
    moves?note("Sin cambios de puesto."):"";
  return '<div class="pr-box"><div class="pr-delta"><span>Resultado</span><strong>Antes</strong><strong>Después</strong></div>'+lines+'</div>'+affected;
}
function decisionText(d){
  return '<strong>'+esc(decisions[d.mode])+'</strong>'+
    (d.at?note("Hora reconocida · "+date(d.at)):d.mode==="validate"?note("Sin hora acreditada. Los parciales que dependan de ella quedarán en blanco."):"")+
    '<blockquote dir="auto">'+esc(d.reason)+'</blockquote>';
}
function resolutionHtml(q,manager=false){
  const d=q.resolution;
  if(!d)return "";
  return '<section class="pr7"><strong>'+esc(states[q.status])+' · '+esc(date(d.decidedAt))+'</strong>'+
    decisionText(d)+(manager?note("Responsable · "+q.resolverUid)+(q.original?auditLine("Registro anterior",q.original):""):"")+
    (d.mode==="reject"?note("Resultado sin cambios."):note("Rectificación nº "+d.after.version+
      (q.editionRevision?" · Revisión de carrera "+q.editionRevision:""))+changes(d,manager?q.affected:null))+'</section>';
}
function bindDecision(box,q,send,alive,done){
  const hit=!["discard","pending"].includes(q.evidence.current.source);
  const modes=q.paper?["ok","wrong","missing"].filter(m=>m!==q.evidence.current.source):hit?["time","missing"]:["validate"];
  modes.push("reject");
  let draft={mode:"",reason:"",elapsed:""},busy=false;
  function edit(){
    box.innerHTML='<strong>Resolver solicitud · '+esc(q.control)+'</strong><label>Decisión<select required>'+
      option("","Selecciona una decisión",draft.mode)+modes.map(m=>option(m,decisions[m],draft.mode)).join("")+'</select></label>'+
      '<div data-pr-clock></div><label>Motivo visible para el corredor<textarea rows="3" maxlength="500" required placeholder="Explica la decisión sin incluir datos privados de terceros.">'+esc(draft.reason)+'</textarea></label>'+
      note("Si faltan pruebas, deja la solicitud en revisión.")+'<p role="alert"></p>'+button("calculate","Ver efecto de la decisión",true);
    const select=box.querySelector("select"),clock=box.querySelector("[data-pr-clock]");
    function updateClock(){
      const time=select.value==="time"||(select.value==="validate"&&!!q.evidence.block);
      clock.innerHTML=time||select.value==="validate"?'<label>Tiempo desde la salida '+(time?"· obligatorio":"· opcional")+
        '<input type="text" autocomplete="off" placeholder="HH:MM:SS" maxlength="13" value="'+esc(draft.elapsed)+'"></label>'+
        note("Salida · "+date(q.evidence.start)+". Ejemplo 00:25:10 equivale a 25 min y 10 s desde la salida."+(time?"":" Si lo desconoces, déjalo vacío.")):"";
    }
    select.onchange=()=>{draft.elapsed="";updateClock();};updateClock();
    const calc=box.querySelector("[data-pr=calculate]");
    calc.onclick=async()=>{
      if(busy||!alive())return;
      draft={mode:select.value,reason:box.querySelector("textarea").value.trim(),elapsed:clock.querySelector("input")?.value.trim()||""};
      const {mode,reason,elapsed}=draft,error=box.querySelector("[role=alert]");
      if(!mode||!reason||reason.length>500){error.textContent="Selecciona la decisión y escribe el motivo.";return;}
      let at=null;
      if(elapsed||mode==="time"||(mode==="validate"&&q.evidence.block)){
        const m=/^(\d{1,3}):([0-5]\d):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(elapsed);
        if(!m){error.textContent="Usa HH:MM:SS desde la salida. Puedes añadir milésimas.";return;}
        at=q.evidence.start+(Number(m[1])*3600+Number(m[2])*60+Number(m[3]))*1000+Number((m[4]||"").padEnd(3,"0"));
      }
      const fields=box.querySelectorAll("button,select,textarea,input");
      busy=true;for(const f of fields)f.disabled=true;calc.textContent="Calculando…";
      try{
        const preview=await send("preview",{id:q.id,decision:{mode,reason,at}});
        if(alive())confirm(preview);
      }catch(e){
        if(alive()){error.textContent=failure(e);for(const f of fields)f.disabled=false;calc.textContent="Volver a calcular";}
      }finally{busy=false;}
    };
  }
  function confirm(p){
    const reject=p.decision.mode==="reject";
    box.innerHTML='<strong>Vista previa · '+esc(q.name+" · "+q.route+" · "+q.control)+'</strong>'+
      decisionText(p.decision)+changes(p,p.moves)+
      note(reject?"Al confirmar se cerrará la solicitud sin modificar el resultado.":"Al confirmar se actualizará el resultado oficial. Se conservará el original. Vuelve a generar los documentos descargados.")+
      '<p role="alert"></p>'+button("apply",reject?"Confirmar desestimación":"Aplicar rectificación oficial",true)+button("editDecision","Volver a editar");
    box.scrollIntoView?.({block:"nearest"});
    const apply=box.querySelector("[data-pr=apply]"),back=box.querySelector("[data-pr=editDecision]");
    back.onclick=()=>{if(!busy)edit();};
    apply.onclick=async()=>{
      if(busy||!alive())return;
      busy=true;apply.disabled=back.disabled=true;apply.textContent="Guardando…";
      try{
        const result=await send("apply",{id:q.id,decision:p.decision,token:p.token});
        if(alive())done(result);
      }catch(e){
        if(!alive())return;
        const stale=e?.code==="functions/aborted";
        box.querySelector("[role=alert]").textContent=failure(e);
        back.disabled=false;apply.disabled=stale;
        apply.textContent=stale?"Vista previa caducada":"Reintentar confirmación";
      }finally{busy=false;}
    };
  }
  edit();
}

export function managerReviews(root,counter,api){
  styles();
  let epoch=0,rows=[],filters={},page=0;
  const call=(action,args={})=>api.call({action,account:api.account,eventId:api.eventId,...args});
  const valid=n=>n===epoch&&api.active()&&root.isConnected;
  const count=n=>{counter.textContent="REVISIONES · "+n;};
  async function refresh(onlyCount=false,control){
    const n=++epoch;
    if(control!==undefined){filters={control};page=0;}
    count("…");
    root.textContent=onlyCount?"":"Consultando revisiones…";
    if(!api.closed){
      counter.textContent="REVISIONES";
      root.textContent="Las revisiones estarán disponibles al finalizar la carrera.";return;
    }
    try{
      if(onlyCount){
        const result=await call("count");
        if(valid(n))count(result.total);
        return;
      }
      const all=new Map();
      let cursor=null;
      do{
        const result=await call("list",{cursor});
        if(!valid(n))return;
        for(const row of result.rows)all.set(row.id,row);
        cursor=result.next;
      }while(cursor);
      rows=[...all.values()].sort((a,b)=>a.created-b.created);
      count(rows.filter(q=>["pending","reviewing"].includes(q.status)).length);
      paint(n);
    }catch(error){
      if(!valid(n))return;
      count("—");
      root.innerHTML=note(failure(error))+button("retry","Reintentar");
      root.querySelector("button").onclick=()=>refresh();
    }
  }
  function paint(n){
    if(!valid(n))return;
    function select(key,label,choices){
      const selected=filters[key]||"";
      if(selected&&!choices.includes(selected))choices.push(selected);
      return '<label>'+label+'<select data-pr-filter="'+key+'">'+option("","Todos",selected)+
        choices.map(k=>option(k,key==="status"?states[k]||k:k,selected)).join("")+'</select></label>';
    }
    const choices=k=>[...new Set(rows.map(q=>q[k]))].sort((a,b)=>a.localeCompare(b,"es",{numeric:true}));
    root.innerHTML=note("El contador incluye pendientes y en revisión. La clasificación sigue intacta.")+
      '<div class="pr-filters">'+select("status","Estado",Object.keys(states))+select("route","Recorrido",choices("route"))+
      select("control","Baliza",choices("control"))+'</div>'+button("clear","Quitar filtros")+'<details class="mt53-method" data-pr-by-control hidden></details><div class="pr7" data-pr-list></div>';
    const list=root.querySelector("[data-pr-list]");
    for(const s of root.querySelectorAll("select"))s.onchange=()=>{filters[s.dataset.prFilter]=s.value;page=0;show();};
    root.querySelector("[data-pr=clear]").onclick=()=>{filters={};page=0;paint(n);};
    function groupByControl(matched){
      const summary=root.querySelector("[data-pr-by-control]");
      if(!summary)return;
      const stats=new Map();
      for(const row of matched){
        const id=row.control||"Sin baliza";
        if(!stats.has(id))stats.set(id,{total:0,pending:0,reviewing:0,accepted:0,rejected:0});
        const item=stats.get(id);
        item.total++;
        if(Object.hasOwn(states,row.status))item[row.status]++;
      }
      const sorted=[...stats].sort(([a,x],[b,y])=>(y.pending+y.reviewing)-(x.pending+x.reviewing)||a.localeCompare(b,"es",{numeric:true}));
      summary.hidden=!matched.length;
      summary.innerHTML='<summary>Por baliza · '+matched.length+' solicitudes</summary>'+
        note("Se aplican los filtros actuales. Primero las balizas con más solicitudes abiertas.")+
        sorted.map(([id,item])=>'<p><b>'+esc(id)+' · '+item.total+'</b><br>'+item.pending+' pendientes · '+item.reviewing+' en revisión · '+item.accepted+' estimadas · '+item.rejected+' desestimadas</p>').join("");
    }
    function show(confirmation=""){
      const matched=rows.filter(q=>Object.entries(filters).every(([k,v])=>!v||q[k]===v));
      groupByControl(matched);
      page=Math.min(page,Math.max(0,Math.ceil(matched.length/20)-1));
      const slice=matched.slice(page*20,page*20+20);
      list.innerHTML=(confirmation?'<strong role="status">'+esc(confirmation)+'</strong>':"")+note(!rows.length?"Aún no se han recibido solicitudes.":!slice.length?"Ninguna solicitud coincide con estos filtros.":
        (page*20+1)+"–"+(page*20+slice.length)+" de "+matched.length+" · Más antiguas primero")+
        slice.map(q=>'<details><summary>'+esc(q.control+" · "+q.route+" · "+q.name+" · "+(states[q.status]||q.status))+'</summary><div class="pr7"></div></details>').join("")+
        (page?button("prev","Anteriores"):"")+((page+1)*20<matched.length?button("next","Siguientes"):"");
      for(const b of list.querySelectorAll("button"))b.onclick=()=>{page+=b.dataset.pr==="prev"?-1:1;show();list.scrollIntoView({block:"start"});};
      list.querySelectorAll("details").forEach((el,i)=>{
        const area=el.querySelector("div");
        el.ontoggle=()=>{
          if(!el.open||!valid(n)||!list.contains(el))return;
          if(!area.childNodes.length)load("detail");
        };
        async function load(action){
          if(!valid(n)||!list.contains(el))return;
          const row=slice[i];
          area.textContent="Consultando la solicitud…";
          try{
            const q=await call(action,{id:row.id});
            if(!valid(n)||!list.contains(el))return;
            if(q.status!==row.status){
              row.status=q.status;
              count(rows.filter(x=>["pending","reviewing"].includes(x.status)).length);
              if(filters.status&&filters.status!==row.status){show(q.control+" · "+q.name+" · "+states[q.status]);return;}
              groupByControl(matched);
              el.querySelector("summary").textContent=q.control+" · "+q.route+" · "+q.name+" · "+states[q.status];
            }
            area.innerHTML=note("Plaza "+q.slot+" · "+(q.paper?"Pinzas":"Móvil"))+badge(q)+quote(q)+evidenceHtml(q)+
              resolutionHtml(q,true)+(q.status==="pending"?button("review","Marcar en revisión",true):
                q.status==="reviewing"?'<div class="pr7" data-pr-decision></div>':"");
            const box=area.querySelector("[data-pr-decision]");
            if(box)bindDecision(box,q,call,()=>valid(n)&&list.contains(el)&&area.contains(box),result=>{
              if(result.status==="accepted")api.changed?.(q.runnerUid);
              row.status=result.status;
              count(rows.filter(x=>["pending","reviewing"].includes(x.status)).length);
              const message=q.control+" · "+q.name+" · "+states[result.status];
              if(filters.status&&filters.status!==row.status){show(message);return;}
              groupByControl(matched);
              el.querySelector("summary").textContent=q.control+" · "+q.route+" · "+q.name+" · "+states[result.status];
              area.innerHTML='<strong role="status">Decisión guardada</strong>'+resolutionHtml(result)+button("reread","Consultar registro actualizado");
              area.querySelector("[data-pr=reread]").onclick=()=>load("detail");
            });
            const mark=area.querySelector("[data-pr=review]");
            if(mark)mark.onclick=()=>load("review");
            const gps=area.querySelector("[data-pr-track]");
            if(gps)gps.querySelector("button").onclick=async()=>{
              if(!valid(n)||!area.contains(gps))return;
              gps.textContent="Leyendo muestras…";
              try{
                const samples=await api.samples(q);
                if(valid(n)&&area.contains(gps)){
                  gps.style.whiteSpace="pre-line";
                  gps.textContent="Muestras más próximas de toda la carrera\n"+samples;
                }
              }catch{if(valid(n)&&area.contains(gps))gps.textContent="No se pudo leer el trazado. Actualiza para reintentar.";}
            };
          }catch(e){
            if(!valid(n)||!list.contains(el))return;
            area.innerHTML=note(failure(e))+button("retry","Volver a consultar");
            area.querySelector("button").onclick=()=>load("detail");
          }
        }
      });
    }
    show();
  }
  return {refresh,clear(){++epoch;rows=[];root.replaceChildren();counter.textContent="REVISIONES";}};
}
