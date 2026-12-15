const labels={pending:"Sin revisar",ok:"Correcta",missing:"Sin perforar",wrong:"Incorrecta"};
const escape=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function identity(row){
  return escape(row.displayName)+(row.username?' <small>@'+escape(row.username)+'</small>':'');
}
function status(row){
  if(row.start==null)return "Sin salir";
  if(row.finish==null)return "En carrera";
  if(row.marks.length!==row.points.length||row.marks.includes("pending"))return "Pendiente de revisión";
  if(row.courseFormat==="score")return "Válida";
  return row.marks.every(mark=>mark==="ok")?"Válida":"Tarjeta incompleta";
}
function duration(row){
  const seconds=row.finish-row.start;
  return Math.floor(seconds/3600)+":"+String(Math.floor(seconds/60)%60).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");
}
function localValue(seconds){
  if(seconds==null)return "";
  const d=new Date(seconds*1000);
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19);
}
function ranking(rows){
  const groups=new Map();
  for(const row of rows.filter(r=>status(r)==="Válida")){
    if(!groups.has(row.route))groups.set(row.route,[]);
    groups.get(row.route).push(row);
  }
  if(!groups.size)return "<p>La clasificación aparecerá cuando haya una tarjeta válida con salida y llegada.</p>";
  return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([route,group])=>{
    const compare=(a,b)=>(b.score?.net||0)-(a.score?.net||0)||
      (a.score?.tie==="controls"?(b.score?.hits||0)-a.score.hits:0)||(a.finish-a.start)-(b.finish-b.start);
    group.sort((a,b)=>compare(a,b)||a.slot.localeCompare(b.slot,"es",{numeric:true}));
    let rank=0,last=null;
    return '<section><h3>Recorrido '+escape(route)+'</h3>'+group.map((row,i)=>{
      if(!last||compare(row,last)){rank=i+1;last=row;}
      return '<div class="mcf-row"><b>'+rank+'º · '+identity(row)+'</b><span>'+escape(row.slot)+' · '+(row.score?row.score.net+" pts · ":"")+duration(row)+'</span></div>';
    }).join("")+'</section>';
  }).join("");
}
function markDrawing(pin){
  if(!Array.isArray(pin?.holes))return "";
  return '<svg viewBox="-8 -8 16 16" aria-label="Patrón de '+escape(pin.id)+'" role="img">'+pin.holes.filter(h=>Number.isFinite(h.x)&&Number.isFinite(h.y)).map(h=>'<circle cx="'+h.x+'" cy="'+h.y+'" r=".65"/>').join("")+'</svg>';
}
function planned(row,zone){
  if(!row.plannedAt)return "Salida manual";
  return "Prevista · "+new Intl.DateTimeFormat("es-ES",{timeZone:zone,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(row.plannedAt);
}
function scheduling(row,zone){
  const attendance={present:"Presente",absent:"Ausente",waiting:"Sin comprobar"}[row.attendance];
  const info=[planned(row,zone),attendance];
  if(row.start!=null){
    info.push("Real "+new Intl.DateTimeFormat("es-ES",{timeZone:zone,timeStyle:"medium"}).format(row.start*1000));
    if(row.plannedAt){
      const seconds=row.start-row.plannedAt/1000,n=Math.abs(seconds);
      info.push(seconds===0?"Puntual":(seconds>0?"Retraso ":"Adelanto ")+Math.floor(n/60)+" min "+n%60+" s");
    }
  }
  return escape(info.filter(Boolean).join(" · "));
}
export function openClassicFinish({eventId,call,isCurrent}){
  if(document.querySelector(".mcf-dialog"))return;
  const dialog=document.createElement("dialog");dialog.className="mcf-dialog";dialog.setAttribute("aria-labelledby","mcf-title");
  dialog.innerHTML='<header><div><small>CONTROL DE META</small><h2 id="mcf-title">Tarjetas clásicas</h2></div><button type="button" data-close aria-label="Cerrar">×</button></header><main></main><p data-status role="status"></p>';
  const main=dialog.querySelector("main"),note=dialog.querySelector("[data-status]"),opener=document.activeElement;
  let zone,scheduleVersion;
  let rows=[],pins=new Map(),mode="cards",editing=null,busy=false,dirty=false;
  const current=()=>dialog.open&&isCurrent();
  function valid(){if(current())return true;dialog.close();return false;}
  function close(){if(!main.inert&&(!dirty||window.confirm("¿Salir sin guardar los cambios de esta tarjeta?")))dialog.close();}
  dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
  dialog.querySelector("[data-close]").onclick=close;
  dialog.addEventListener("close",()=>{dialog.remove();if(opener?.isConnected)opener.focus();},{once:true});
  document.body.append(dialog);dialog.showModal();
  function list(){
    editing=null;dirty=false;
    main.innerHTML='<nav><button data-tab="cards" aria-pressed="'+(mode==="cards")+'">Participantes</button><button data-tab="rank" aria-pressed="'+(mode==="rank")+'">Clasificación</button></nav>'+
      (mode==="rank"?ranking(rows):rows.map((r,i)=>'<button data-row="'+i+'" class="mcf-row"><b>'+identity(r)+'</b><span>'+escape(r.slot)+' · '+escape(r.route)+' · '+status(r)+'</span><span style="color:#f3d787">'+scheduling(r,zone)+'</span></button>').join("")||"<p>No hay participantes confirmados.</p>")+
      '<button data-refresh>Actualizar lista</button><button class="mcf-save" data-review-final>Revisar cierre oficial</button>';
  }
  async function load(){
    if(!valid())return;
    busy=true;main.innerHTML="";note.textContent="Cargando tarjetas…";
    try{
      const data=await call("orientationClassicFinish",{eventId,action:"list"});
      if(!valid())return;
      zone=data.timeZone||"Europe/Madrid";scheduleVersion=data.scheduleVersion;
      rows=data.rows.sort((a,b)=>(a.plannedAt||0)-(b.plannedAt||0)||a.slot.localeCompare(b.slot,"es",{numeric:true}));pins=new Map(data.pins.map(a=>[a.control,a.pin]));
      dialog.querySelector("h2").textContent=data.name;note.textContent="";list();
    }catch(error){if(current()){note.textContent=error.message||"No se pudo cargar la carrera.";main.innerHTML='<button data-refresh>Reintentar</button>';}}
    finally{busy=false;}
  }
  async function reviewFinal(){
    busy=true;note.textContent="Revisando tarjetas…";
    try{
      const data=await call("orientationClassicFinish",{eventId,action:"previewFinal"});
      if(!valid())return;
      const c=data.counts;
      main.innerHTML='<button data-back>Volver a participantes</button><h3>Cierre oficial</h3><p>'+c.valid+' válidas · '+c.invalid+' incorrectas · '+c.absent+' sin salida · '+c.withdrawn+' abandonos.</p>'+
        data.exceptions.map(r=>'<p>'+escape(r.slot)+' · '+escape(r.name)+' · '+(r.outcome==="absent"?'Sin salida':'Salida sin llegada')+'</p>').join("")+
        (c.withdrawn?'<label><input type="checkbox" data-withdraw> Confirmo que los corredores con salida y sin llegada han abandonado.</label>':'')+
        '<p>Al confirmar, se cierran las tarjetas y cada corredor podrá consultar su resultado.</p><button class="mcf-save" data-official>Publicar resultados oficiales</button>';
      note.textContent="";
      const publish=main.querySelector("[data-official]"),check=main.querySelector("[data-withdraw]");
      if(check){publish.disabled=true;check.onchange=()=>publish.disabled=!check.checked;}
      publish.onclick=async()=>{
        if(busy||!valid())return;
        busy=true;main.inert=true;
        try{
          await call("orientationClassicFinish",{eventId,action:"finalize",token:data.token,confirmWithdrawals:Boolean(check?.checked)});
          if(!dialog.open)return;
          main.innerHTML='<h3>Resultados oficiales publicados</h3><p>En Gestionar carrera → Resultados puedes consultar la clasificación y descargar el Excel o el PDF.</p>';note.textContent="";
        }catch(e){if(dialog.open){list();note.textContent=e.message||"Revisa el estado de la carrera antes de reintentar.";}}
        finally{main.inert=false;busy=false;}
      };
    }catch(e){if(current())note.textContent=e.message||"No se pudo revisar el cierre.";}
    finally{busy=false;}
  }
  function card(row){
    const blocks=new Map();
    row.mixedBlocks?.forEach((b,k)=>b.controls.forEach((id,j)=>blocks.set(id,{
      heading:j?"":'<h4 style="color:#f3d787">Bloque '+(k+1)+(b.type==="linear"?' · Lineal desde '+escape(id):' · Libre, cualquier inicio')+'</h4>',
      position:b.type==="linear"?(j+1)+' · ':""})));
    editing=row;dirty=false;note.textContent="";
    const timeField=(key,label)=>'<label>'+label+'<span class="mcf-time"><input type="datetime-local" step="1" data-time="'+key+'" value="'+localValue(row[key])+'"><button type="button" data-now="'+key+'">Ahora</button></span></label>';
    main.innerHTML='<button data-back>Volver a participantes</button><h3>'+identity(row)+'</h3><p>'+escape(row.slot)+' · '+escape(row.route)+'</p><p style="color:#f3d787">'+scheduling(row,zone)+'</p><small>La previsión usa '+escape(zone)+'. Registra las horas reales en la hora local del dispositivo. Solo estas cuentan para el resultado.</small><form>'+
      timeField("start","Salida real")+timeField("finish","Llegada real")+'<fieldset><legend>'+(row.courseFormat==="mixed"?"Mixta · las marcas no acreditan el orden de paso":row.courseFormat==="score"?"Score · solo las correctas suman. Revisa también las vacías.":row.courseFormat==="free"?"Orden libre · revisa por código":"Corrección por orden de recorrido")+'</legend><p>Al registrar la llegada, compara cada perforación con el dibujo de su baliza.</p>'+
      row.points.map((id,i)=>(blocks.get(id)?.heading||"")+'<label class="mcf-mark"><span>'+(blocks.has(id)?blocks.get(id).position:["score","free"].includes(row.courseFormat)?"":String(i+1)+' · ')+escape(id)+(row.scoreRules?' · '+Number(row.scoreRules.points[id])+' pts':'')+'</span>'+markDrawing(pins.get(id))+'<select aria-label="Baliza '+escape(id)+'" data-mark>'+Object.entries(labels).map(([v,l])=>'<option value="'+v+'" '+((row.marks[i]||"pending")===v?"selected":"")+'>'+l+'</option>').join("")+'</select></label>').join("")+
      '</fieldset><button type="submit" class="mcf-save">Guardar tarjeta</button></form>';
    const form=main.querySelector("form");
    const toggle=()=>form.querySelector("fieldset").disabled=!form.querySelector('[data-time="finish"]').value;
    toggle();form.oninput=()=>{dirty=true;toggle();};
    form.onsubmit=async e=>{
      e.preventDefault();if(busy||!valid())return;
      const read=k=>{const value=form.querySelector('[data-time="'+k+'"]').value;if(value&&row[k]!=null&&value===localValue(row[k]))return row[k];return value?Math.floor(new Date(value).getTime()/1000):null;};
      const start=read("start"),finish=read("finish"),marks=[...form.querySelectorAll("[data-mark]")].map(s=>s.value);
      if(finish!==null&&(start===null||finish<start)){note.textContent="Comprueba la salida y la llegada.";return;}
      if(row.attendance==="absent"&&row.start==null&&start!=null&&!confirm("Figura como ausente. ¿Confirmas que ha tomado la salida?"))return;
      busy=true;main.inert=true;note.textContent="Guardando…";
      try{
        const result=await call("orientationClassicFinish",{action:"save",scheduleVersion,eventId,uid:row.uid,version:row.version,start,finish,marks});
        if(!valid())return;
        Object.assign(row,{start,finish,marks,version:result.version,score:result.score});list();note.textContent="Tarjeta guardada.";
      }catch(error){if(current())note.textContent=(error.message||"No se pudo guardar.")+(String(error.code||"").endsWith("aborted")?" Vuelve a participantes y pulsa Actualizar lista.":"");}
      finally{busy=false;main.inert=false;}
    };
  }
  main.addEventListener("click",e=>{
    const button=e.target.closest("button");if(!button||busy||!valid())return;
    const d=button.dataset;
    if("reviewFinal" in d){reviewFinal();return;}
    if("refresh" in d){load();return;}
    if("tab" in d){mode=d.tab;note.textContent="";list();return;}
    if("row" in d){card(rows[Number(d.row)]);return;}
    if("back" in d&&(!dirty||window.confirm("¿Volver sin guardar los cambios?"))){note.textContent="";list();return;}
    if("now" in d&&editing){const input=main.querySelector('[data-time="'+d.now+'"]');input.value=localValue(Math.floor(Date.now()/1000));input.dispatchEvent(new Event("input",{bubbles:true}));}
  });
  load();
  return dialog;
}
