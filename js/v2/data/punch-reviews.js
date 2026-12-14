// Orientación · solicitudes de revisión. No se guarda texto privado en el dispositivo.
const reasons={missing:"Fichaje que falta",time:"Hora incorrecta",discard:"Descarte o penalización",mark:"Marca de tarjeta incorrecta",other:"Otro motivo"};
const states={pending:"Pendiente",reviewing:"En revisión"};
const sources={qr:"QR",gps:"GPS",gps_track_recovery:"GPS recuperado",hit:"Confirmado",pending:"Sin confirmar",discard:"Descartada",ok:"Correcta",wrong:"Incorrecta",missing:"Sin marca"};
const esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const date=t=>t>0?new Date(t).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"medium"}):"Sin hora";
const note=s=>'<p>'+esc(s)+'</p>';
const button=(id,text,main=false)=>'<button type="button" data-pr="'+id+'" class="'+(main?"pr-gold":"")+'">'+esc(text)+'</button>';
const option=(id,text,value)=>'<option value="'+esc(id)+'"'+(id===value?" selected":"")+'>'+esc(text)+'</option>';
const receiptCount=n=>(n===1?"1 solicitud enviada":n+" solicitudes enviadas")+". La clasificación se mantiene hasta una resolución.";
const badge=q=>'<strong>'+esc(states[q.status]||q.status)+'</strong>'+note("Enviada · "+date(q.created))+(q.reviewedAt?note("En revisión desde "+date(q.reviewedAt)):"");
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
    .pr7 select,.pr7 textarea,.pr7 button{display:block;width:100%;height:auto;min-height:44px;padding:10px;border:1px solid #92783f;border-radius:11px;background:#07110b;color:#f5f1e6;font:500 16px/1.35 system-ui}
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
    if(data.paper!==model.paper||data.start!==model.r.startedAtMs||data.route!==model.r.courseId||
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
      area.innerHTML=q?badge(q)+'<details><summary>Ver solicitud</summary>'+quote(q)+'</details>':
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
      select("control","Baliza",choices("control"))+'</div>'+button("clear","Quitar filtros")+'<div class="pr7" data-pr-list></div>';
    const list=root.querySelector("[data-pr-list]");
    for(const s of root.querySelectorAll("select"))s.onchange=()=>{filters[s.dataset.prFilter]=s.value;page=0;show();};
    root.querySelector("[data-pr=clear]").onclick=()=>{filters={};page=0;paint(n);};
    function show(confirmation=""){
      const matched=rows.filter(q=>Object.entries(filters).every(([k,v])=>!v||q[k]===v));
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
              if(filters.status&&filters.status!==row.status){show(q.control+" · "+q.name+" · "+states[q.status]);return;}
              el.querySelector("summary").textContent=q.control+" · "+q.route+" · "+q.name+" · "+states[q.status];
            }
            area.innerHTML=note("Plaza "+q.slot+" · "+(q.paper?"Pinzas":"Móvil"))+badge(q)+quote(q)+evidenceHtml(q)+
              (q.status==="pending"?button("review","Marcar en revisión",true):"");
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
