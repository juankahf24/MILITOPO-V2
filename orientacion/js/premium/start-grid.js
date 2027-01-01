// Scheduling uses absolute instants. Only the editor converts to local wall time.
const pad = n => String(n).padStart(2,"0");
const esc = s => String(s ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function clock(zone) {
  const format = new Intl.DateTimeFormat("en-GB",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  const label = ms => {
    const p = Object.fromEntries(format.formatToParts(ms).map(x=>[x.type,x.value]));
    return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute+":"+p.second;
  };
  function parse(str) {
    if (!str) throw Error("Elige la fecha y la hora.");
    const local = str.length===16 ? str+":00" : str;
    const base=Date.parse(local+"Z");
    if (!Number.isFinite(base)) throw Error("Comprueba la fecha y la hora.");
    const offsets=new Set([-86400000,86400000].map(d=>Date.parse(label(base+d)+"Z")-base-d));
    const matches=[...offsets].map(offset=>base-offset).filter(t=>label(t)===local);
    if(matches.length!==1)throw Error("La hora no existe o es ambigua por el cambio horario. Elige otra.");
    return matches[0];
  }
  return {label,parse,short:ms=>ms==null?"Sin hora":label(ms).slice(11),
    date:ms=>ms==null?"":label(ms).slice(0,10).split("-").reverse().join("/")};
}

export function generateGrid(roster, settings, first, previous=[]) {
  const {mode, interval, lanes, order, alternate}=settings;
  const pool=roster.slice(), rows=[], attendance=new Map(previous.map(r=>[r.uid,r.attendance]));
  if(order==="random") for(let i=pool.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [pool[i],pool[j]]=[pool[j],pool[i]];
  }
  const add=(r,at)=>rows.push({uid:r.uid,at,attendance:attendance.get(r.uid)||"waiting"});
  if(mode!=="stagger") pool.forEach(r=>add(r,mode==="mass"?first:null));
  else {
    let last="",at=first;
    while(pool.length) {
      const used=new Set();
      for(let lane=0;lane<lanes;lane++){
        const counts=new Map();
        for(const r of pool)if(!used.has(r.routeId))counts.set(r.routeId,(counts.get(r.routeId)||0)+1);
        if(!counts.size)break;
        let route=counts.keys().next().value;
        if(alternate){
          const options=[...counts.keys()].filter(k=>k!==last || counts.size===1);
          route=options.sort((a,b)=>counts.get(b)-counts.get(a))[0];
        }
        const index=pool.findIndex(r=>r.routeId===route);
        add(pool.splice(index,1)[0],at);
        used.add(route);
        last=route;
      }
      at+=interval*1000;
    }
  }
  return {...settings,rows};
}

export async function openStartGrid({id,uid,name,valid}) {
  if(document.getElementById("mpStartGrid"))return;
  const d=document.createElement("dialog");
  d.id="mpStartGrid";
  d.setAttribute("aria-labelledby","sg-title");
  d.innerHTML=`<div class="sg-wrap"><header><div><small>GESTIONAR CARRERA · 04</small><h2 id="sg-title">Turnos de salida</h2><p>${esc(name)}</p></div><button data-do="close" aria-label="Cerrar">×</button></header>
    <nav aria-label="Turnos"></nav><main>Consultando participantes confirmados…</main>
    <footer><p role="status" aria-live="polite"></p><div></div></footer></div>`;
  document.body.appendChild(d);
  d.showModal();
  const $=s=>d.querySelector(s), main=$("main"), note=$("footer p");
  let info, time, people, plan, config, tab, editing="", search="", route="", filter="", dirty=false, busy=false;
  const btn=(key,text,primary=false)=>`<button type="button" data-do="${key}"${primary?' class="sg-gold"':""}>${text}</button>`;
  const option=(val,label,chosen)=>`<option value="${esc(val)}" ${val===chosen?"selected":""}>${esc(label)}</option>`;
  const modes={manual:"Manual",stagger:"Escalonada",mass:"Simultánea"};
  let liveRows=null,readAt=0;
  const attendance={waiting:"Pendiente",present:"Presente",absent:"Ausente"};
  const options=(set,current)=>Object.entries(set).map(([v,t])=>option(v,t,current)).join("");
  const alertText=(text="",error=false)=>{note.textContent=text;note.classList.toggle("sg-error",error)};
  const close=()=>{d.close();d.remove()};
  function checkSession(){if(!valid()){close();return false}return true}
  const onAuth=()=>checkSession();
  const listeners=["militopo:v2-auth-signed-out","militopo:v2-auth-ready","militopo:v2-cloud-event-applied"];
  listeners.forEach(k=>window.addEventListener(k,onAuth));
  d.addEventListener("close",()=>listeners.forEach(k=>window.removeEventListener(k,onAuth)),{once:true});
  async function call(data) {
    const svc=await globalThis.MILITOPO_V2.firebase();
    if(!valid()||svc.auth?.currentUser?.uid!==uid)throw Error("Ha cambiado la sesión.");
    const result=await svc.callable("orientationStartGrid",{eventId:id,...data});
    if(!valid()||result?.data?.eventId!==id||svc.auth.currentUser?.uid!==uid)throw Error("La carrera o la cuenta ha cambiado.");
    return result.data;
  }
  function requestClose(){
    if(!busy && (!dirty || confirm("¿Salir sin guardar los cambios en los turnos?")))close();
  }
  d.oncancel=e=>{e.preventDefault();requestClose()};
  function settings(){
    const {mode,lanes,interval,order,alternate,first}=config;
    const hint=mode==="stagger"?"En cada turno habrá como máximo una persona por recorrido. Si solo queda un recorrido, saldrá una por turno.":mode==="mass"?"Todos los corredores compartirán la misma hora prevista.":"Sin hora asignada. La organización controla cada salida como hasta ahora.";
    return `<div class="sg-box"><small>${people.size} PARTICIPANTES CONFIRMADOS</small>
    ${plan?btn("reset","Reiniciar turnos · sin hora"):""}
    <label>Tipo de salida<select id="sg-mode">${options(modes,mode)}</select></label><p>${hint}</p>
    ${mode==="manual"?"":`<label>Primera salida · ${esc(info.timeZone)}<input type="datetime-local" step="1" id="sg-first" value="${esc(first)}"></label>`}
    ${mode!=="stagger"?"":`<div class="sg-pair"><label>Intervalo (s)<input type="number" inputmode="numeric" id="sg-interval" min="1" max="3600" value="${interval}"></label>
    <label>Por turno<input type="number" inputmode="numeric" id="sg-lanes" min="1" max="${people.size}" value="${lanes}"></label></div>
    <label>Orden inicial<select id="sg-order">${options({bib:"Por dorsal",random:"Sorteo aleatorio"},order)}</select></label>
    <label class="sg-check"><input type="checkbox" id="sg-alt" ${alternate?"checked":""}>Alternar recorridos cuando sea posible</label>`}
    ${!info.classic && mode!=="manual"?`<label>Permitir solicitar la salida (min antes)<input type="number" inputmode="numeric" id="sg-lead" value="${config.lead}" min="0" max="60"></label><p>De 0 a 60 minutos. El corredor solo podrá iniciar a partir de su hora con autorización.</p>`:""}
    </div><div class="sg-box"><strong>Antes de empezar</strong><p>${info.classic?"La organización registra la salida real con las tarjetas.":"Al guardar, cada corredor podrá consultar su turno. Autoriza desde LIVE. El tiempo empieza cuando el corredor inicia su recorrido."}</p></div>`;
  }
  function inputSettings(){
    const val=(id,key)=>$(id)?.value??config[key];
    return {mode:$("#sg-mode").value,lead:Number(val("#sg-lead","lead")),interval:Number(val("#sg-interval","interval")),lanes:Number(val("#sg-lanes","lanes")),
      order:val("#sg-order","order"),alternate:$("#sg-alt")?.checked??config.alternate,first:val("#sg-first","first")};
  }
  function validate(rows,mode,lanes){
    const slots=new Map();
    for(const r of rows){
      if(mode==="manual")continue;
      if(!Number.isSafeInteger(r.at)||r.at<=0||r.at>8640000000000000-3600000)throw Error("Comprueba la fecha de salida.");
      if(mode==="mass")continue;
      const used=slots.get(r.at)||new Set(), routeId=people.get(r.uid).routeId;
      if(used.size>=lanes)throw Error("El turno está lleno. Usa Intercambiar o elige otra hora.");
      if(used.has(routeId))throw Error("Ya sale otra persona del mismo recorrido a esa hora.");
      used.add(routeId);slots.set(r.at,used);
    }
  }
  function extension(){
    const hours=plan.rows.map(r=>r.at).filter(Number.isSafeInteger);
    if(!hours.length)return null;
    const first=Math.min(...hours),last=Math.max(...hours);
    const start=info.start&&first<info.start?first:info.start;
    const end=info.end&&last>=info.end?last+3600000:info.end;
    if(start===info.start&&end===info.end)return null;
    const show=v=>time.date(v)+" "+time.short(v);
    return {start:info.start,end:info.end,newStart:start,newEnd:end,
      text:[start!==info.start?"Nuevo inicio previsto · "+show(start):"",end!==info.end?"Nuevo final previsto · "+show(end)+" (1 h después del último turno)":""].filter(Boolean).join(" · ")};
  }
  function summary(){
    const rows=plan.rows, times=rows.map(r=>liveRows?.[r.uid]?.startSlot?.at??r.at).filter(Number.isFinite);
    const a=times.length?Math.min(...times):null,b=times.length?Math.max(...times):null;
    const cells=tab==="control"?Object.entries(attendance).map(([key,title])=>[title,rows.filter(r=>r.attendance===key).length]):
      [["Corredores",rows.length],["Primera prevista",time.short(a)],["Última prevista",time.short(b)]];
    return `${dirty&&extension()?`<p>Al guardar se pedirá ampliar el horario. ${esc(extension().text)}</p>`:""}<div class="sg-stats">${cells.map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join("")}</div>
    <p>${modes[plan.mode]}${a==null?"":" · "+time.date(a)+(time.date(a)!==time.date(b)?" – "+time.date(b):"")+" · "+esc(info.timeZone)}</p>`;
  }
  function timing(r){
    const live=liveRows?.[r.uid],planned=live?.startSlot?.at??r.at;
    const actual=Number(live?.startedAt||0);
    const line=actual>0?time.short(actual)+(planned&&time.date(planned)!==time.date(actual)?" "+time.date(actual):""):live?"Sin registrar":"Sin datos";
    return '<small>Prevista</small><strong>'+time.short(planned)+'</strong>'+
      (planned&&(planned!==r.at||time.date(plan.rows[0].at)!==time.date(plan.rows.at(-1).at))?'<small>'+time.date(planned)+'</small>':'')+
      (info.livePath?'<small>Real · '+(liveRows?line:"Sin consultar")+'</small>':"");
  }
  function list(){
    const q=search.toLocaleLowerCase("es").trim();
    const rows=plan.rows.filter(r=>{
      const p=people.get(r.uid);
      return (!route||route===p.routeId)&&(!filter||filter===r.attendance)&&
        [p.bib,p.name,"@"+p.username,p.routeId].join(" ").toLocaleLowerCase("es").includes(q);
    });

    $("#sg-list").innerHTML=rows.map(r=>{
      const p=people.get(r.uid), edit=!info.locked && tab==="grid" && plan.mode==="stagger";
      return `<article data-person="${esc(r.uid)}"><div>${timing(r)}</div><div><b>${esc(p.name)}</b><small>${esc(p.bib)} · ${esc(p.routeId)}</small></div>
      ${tab==="control"&&!info.locked?`<select aria-label="Asistencia de ${esc(p.bib)}" data-state="${r.attendance}">${options(attendance,r.attendance)}</select>`:edit?btn("edit","Editar"):`<small data-state="${r.attendance}">${attendance[r.attendance]}</small>`}</article>`;
    }).join("")||"<p>No hay coincidencias con estos filtros.</p>";
  }
  function editor(){
    const r=plan.rows.find(r=>r.uid===editing), p=people.get(editing);
    return `<div class="sg-box"><small>${esc(p.bib)} · ${esc(p.routeId)}</small><h3>${esc(p.name)}</h3>
      <label>Nueva salida · ${esc(info.timeZone)}<input id="sg-time" type="datetime-local" step="1" value="${time.label(r.at)}"></label>
      ${btn("move","Aplicar hora",true)}
      ${plan.rows.length>1?`<label>Intercambiar turno con<select id="sg-other">${plan.rows.filter(x=>x.uid!==editing).map(x=>{
        const m=people.get(x.uid);return option(x.uid,[time.short(x.at),m.bib,m.name,m.routeId].join(" · "),"");
      }).join("")}</select></label>${btn("swap","Intercambiar")}`:""}
      ${btn("last","Pasar al final")}</div>`;
  }
  function render(message=""){
    $("nav").innerHTML=editing?"":Object.entries({settings:"Configuración",grid:"Parrilla",control:"Control"}).filter(([k])=>k==="settings"?!info.locked:!!plan)
      .map(([k,t])=>`<button type="button" data-do="${k}" aria-pressed="${tab===k}">${t}</button>`).join("");
    if(editing)main.innerHTML=editor();
    else if(tab==="settings")main.innerHTML=settings();
    else if(!plan)main.innerHTML="<p>Esta carrera comenzó sin parrilla de salidas guardada.</p>";
    else {
      const routes=[...new Set(info.roster.map(m=>m.routeId))].sort((a,b)=>a.localeCompare(b,"es",{numeric:true}));
      main.innerHTML=`<section id="sg-summary">${summary()}</section>
        ${tab==="control"?"<p>La asistencia solo sirve para el recuento. No modifica la clasificación ni los permisos de salida.</p>":""}
        ${info.livePath?btn("actual",readAt?"Actualizar salidas · lectura "+time.short(readAt):"Consultar salidas reales"):""}
        <input type="search" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Buscar corredor" placeholder="Nombre, usuario o dorsal" id="sg-search" value="${esc(search)}">
        <div class="sg-pair"><select id="sg-route" aria-label="Recorrido"><option value="">Recorridos</option>${routes.map(k=>option(k,k,route)).join("")}</select>
        <select id="sg-filter" aria-label="Asistencia"><option value="">Asistencia</option>${options(attendance,filter)}</select></div>
        ${!info.locked && tab==="grid" && plan.mode!=="manual"?`<details><summary>Retrasar todas las salidas</summary><label>Minutos<input type="number" min="1" max="1440" id="sg-delay" value="5"></label>${btn("delay","Aplicar retraso")}</details>`:""}
        <section id="sg-list"></section>`;
      list();
    }
    $("footer div").innerHTML=editing?btn("cancel","Volver sin aplicar"):info.locked?btn("close","Cerrar"):tab==="settings"?btn("generate","Generar parrilla",true):btn("save","Guardar turnos",true);
    if($('[data-do="save"]'))$('[data-do="save"]').disabled=!dirty;
    alertText(message||(info.locked?"Solo lectura · Las salidas han comenzado.":dirty?"Cambios pendientes de guardar.":tab==="settings"?"Revisa la configuración antes de generar.":"✓ Parrilla guardada"));
    main.scrollTop=0;
  }
  function apply(rows,settings=plan){
    validate(rows,settings.mode,settings.lanes);
    plan={...settings,rows:rows.sort((a,b)=>a.at-b.at)};
    config={...plan,first:plan.rows[0].at===null?config.first:time.label(plan.rows[0].at)};
    editing="";dirty=true;tab="grid";route=filter=search="";render();
  }
  main.oninput=e=>{if(e.target.id==="sg-search"){search=e.target.value;list()}};
  main.onchange=e=>{
    const t=e.target;
    if(t.id==="sg-mode"){config=inputSettings();render();return}
    if(t.id==="sg-route"||t.id==="sg-filter"){route=$("#sg-route").value;filter=$("#sg-filter").value;list();return}
    if(t.matches("select[data-state]")&&!info.locked&&!busy){
      const r=plan.rows.find(r=>r.uid===t.closest("article").dataset.person);
      r.attendance=t.value;dirty=true;t.dataset.state=t.value;
      $("#sg-summary").innerHTML=summary();$('[data-do="save"]').disabled=false;
      alertText("Asistencia pendiente de guardar.");
      if(filter)list();
    }
  };
  d.onclick=async e=>{
    const button=e.target.closest("[data-do]");
    if(!button||busy)return;
    const action=button.dataset.do;
    if(action==="close"){requestClose();return}
    if(!checkSession()||!info)return;
    try{
      if(["settings","grid","control"].includes(action)){
        if(tab==="settings")config=inputSettings();
        tab=action;render();return;
      }
      if(action==="actual"&&info.locked&&info.livePath){
        if(!navigator.onLine)throw Error("Sin conexión. Se conserva la última consulta.");
        busy=true;button.disabled=true;alertText("Consultando salidas…");
        const [{get,ref},svc]=await Promise.all([import("https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js"),globalThis.MILITOPO_V2.firebase()]);
        if(!d.open||!checkSession()||svc.auth.currentUser?.uid!==uid)return;
        const snap=await get(ref(svc.database,info.livePath));
        if(!d.open||!checkSession()||svc.auth.currentUser?.uid!==uid)return;
        liveRows=snap.val()||{};readAt=Date.now();
        button.textContent="Actualizar salidas · lectura "+time.short(readAt);
        $("#sg-summary").innerHTML=summary();list();alertText("Consulta de LIVE. Incluye los retrasos de turno disponibles.");return;
      }
      if(info.locked)return;
      if(action==="reset"){
        if(!plan||!confirm("¿Quitar todas las horas y pasar a salida manual? Se conserva la asistencia. Pulsa Guardar turnos para confirmar."))return;
        apply(plan.rows.map(r=>({...r,at:null})),{mode:"manual",lanes:1,interval:60,order:"bib",alternate:false,lead:plan.lead??5});return;
      }
      if(action==="generate"){
        config=inputSettings();
        const {first,...settings}=config;
        if(settings.mode!=="stagger"){settings.interval=60;settings.lanes=1}
        if(!Number.isInteger(settings.interval)||settings.interval<1||settings.interval>3600)throw Error("El intervalo debe ser de 1 a 3600 segundos.");
        if(!Number.isInteger(settings.lanes)||settings.lanes<1||settings.lanes>people.size)throw Error("Revisa el número de corredores por turno.");
        if(!Number.isInteger(settings.lead)||settings.lead<0||settings.lead>60)throw Error("El margen debe ser de 0 a 60 minutos.");
        const at=settings.mode==="manual"?null:time.parse(first);
        const generated=generateGrid(info.roster,settings,at,plan?.rows);
        validate(generated.rows,settings.mode,settings.lanes);
        if(plan&&!confirm("¿Regenerar los turnos? Se sustituirán las horas y se conservará la asistencia."))return;
        apply(generated.rows,settings);
      }else if(action==="edit"){
        editing=button.closest("article").dataset.person;render("El cambio se guardará al pulsar Guardar turnos.");
      }else if(action==="cancel"){
        editing="";render();
      }else if(["move","swap","last","delay"].includes(action)){
        const rows=plan.rows.map(r=>({...r})), r=rows.find(x=>x.uid===editing);
        if(action==="move")r.at=time.parse($("#sg-time").value);
        if(action==="last")r.at=rows.at(-1).at+plan.interval*1000;
        if(action==="swap"){
          const other=rows.find(x=>x.uid===$("#sg-other").value);
          [other.at,r.at]=[r.at,other.at];
        }
        if(action==="delay"){
          const min=Number($("#sg-delay").value);
          if(!Number.isInteger(min)||min<1||min>1440)throw Error("Elige entre 1 y 1440 minutos.");
          rows.forEach(x=>x.at+=min*60000);
        }
        apply(rows);
      }else if(action==="save" && dirty){
        if(!navigator.onLine)throw Error("Sin conexión. Mantén esta ventana abierta y guarda al reconectar.");
        const proposed=extension();
        if(proposed&&!confirm("¿Ampliar el horario de carrera y guardar los turnos?\n"+proposed.text+"\nLa carrera seguirá publicada sin iniciarse."))return;
        busy=true;main.inert=true;button.disabled=true;alertText("Guardando…");
        const saved=await call({action:"save",plan,windowChange:proposed,version:info.version,fingerprint:info.fingerprint});
        if(proposed){info.start=saved.start;info.end=saved.end;}info.version=saved.version;dirty=false;alertText("✓ Turnos y asistencia guardados · "+time.short(Date.now()));
      }
    }catch(error){alertText(error.message||"No se pudo completar la operación.",true)}
    finally{busy=false;main.inert=false;if(action==="save")button.disabled=!dirty;if(action==="actual")button.disabled=false}
  };
  try{
    info=await call({action:"read"});
    if(!d.open)return;
    time=clock(info.timeZone);
    people=new Map(info.roster.map(m=>[m.uid,m]));
    plan=info.plan;
    config={lead:5,mode:"stagger",interval:60,lanes:1,order:"bib",alternate:true,...plan,
      first:time.label(plan?.rows[0].at??info.start??Date.now())};
    tab=info.locked||plan?"grid":"settings";
    render(info.stale?"Cambió la lista de participantes. Genera de nuevo los turnos.":"");
  }catch(error){main.textContent=error.message||"No se pudo cargar la parrilla.";info=null}
}
