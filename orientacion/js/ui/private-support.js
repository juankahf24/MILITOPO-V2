import {onAuthStateChanged} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";

const escape = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let current = null;

// One badge monitor per page, including pages that restore a suspended session.
let monitor = null;
const anyVisible=selector=>Array.from(document.querySelectorAll(selector)).some(node=>node.getClientRects().length);
function messageMarks(){
 const unread=document.documentElement.hasAttribute("data-mp-unread");
 for(const node of document.querySelectorAll('#rhCommunity,[data-organizer-tab="community"],#mtCommunity [data-do=inbox]')){
  const dot=node.querySelector(".mc-message-dot");
  if(!unread){dot?.remove();continue}
  if(dot)continue;
  const mark=document.createElement("i");
  mark.className="mc-message-dot";mark.setAttribute("role","img");
  mark.setAttribute("aria-label","Mensajes sin leer");node.appendChild(mark);
 }
 const tab=document.querySelector('#mtCommunity [data-do=messages]');
 if(tab)tab.setAttribute("aria-label",unread?"Mensajes sin leer":"Mensajes");
}
// Race cards are re-rendered independently in Home, Races and organizer views.
function watchRaceButtons(auth,callable){
  const cache=new Map();
  let activeUid="", stopped=false;
  function paint(button,unread){
    const label=unread?"Chat de la carrera, mensajes sin leer":"Chat de la carrera";
    if(button.hasAttribute("data-race-unread")!==unread)button.toggleAttribute("data-race-unread",unread);
    if(button.getAttribute("aria-label")!==label)button.setAttribute("aria-label",label);
  }
  async function check(id,entry){
    const uid=activeUid;
    entry.checked=Date.now();
    try{
      const {data}=await callable("raceChat",{action:"unread",eventId:id});
      if(auth.currentUser?.uid!==uid || cache.get(id)!==entry || stopped)return;
      entry.failed=false;entry.unread=data.unread===true;
    }catch(error){
      entry.failed=true;if(error.code==="functions/permission-denied")entry.unread=false;
    }finally{
      entry.busy=false;
      if(!stopped && uid===auth.currentUser?.uid && cache.get(id)===entry)paintAll(id,entry.unread);
    }
  }
  function begin(id,entry){
    if(entry.busy)return entry.job;
    entry.busy=true;
    entry.job=check(id,entry);
    return entry.job;
  }
  function paintAll(id,unread){
    bell?.paint();
    for(const button of document.querySelectorAll("[data-race-chat],[data-mail-room]"))if((button.dataset.raceChat||button.dataset.mailRoom)===id)paint(button,unread);
  }
  function sweep(){
    if(stopped)return;
    const uid=auth.currentUser?.uid||"";
    if(uid!==activeUid){cache.clear();activeUid=uid;}
    for(const button of document.querySelectorAll("[data-race-chat],[data-mail-room]")){
      const id=button.dataset.raceChat||button.dataset.mailRoom;
      let entry=cache.get(id);
      if(!entry){entry={unread:false,checked:0,busy:false};cache.set(id,entry);}
      paint(button,entry.unread);
      if(!uid || document.hidden || !navigator.onLine || entry.busy || Date.now()-entry.checked<30000)continue;
      const rect=button.getBoundingClientRect();
      if(rect.height && rect.bottom>0 && rect.top<innerHeight){void begin(id,entry);}
    }
  }
  const timer=setInterval(sweep,3000);
  document.addEventListener("visibilitychange",sweep);
  return {sweep,
   pending:id=>activeUid===auth.currentUser?.uid&&cache.get(id)?.unread===true,
   async scan(ids){
    sweep();
    if(!activeUid||stopped||document.hidden||!navigator.onLine)return;
    const owner=activeUid;
    await Promise.all([...new Set(ids)].map(id=>{
     const entry=cache.get(id)||{checked:0,unread:false,busy:false};
     if(entry.busy)return entry.job;
     if(Date.now()-entry.checked<15000)return;
     cache.set(id,entry);return begin(id,entry);
    }));
    return owner===activeUid&&!stopped&&!ids.some(id=>cache.get(id)?.failed);
   },
   afterRead(id){
    if(!auth.currentUser || auth.currentUser.uid!==activeUid)return;
    const entry={unread:false,checked:0,busy:false};cache.set(id,entry);paintAll(id,false);void begin(id,entry);
  },stop(){stopped=true;clearInterval(timer);document.removeEventListener("visibilitychange",sweep);cache.clear();document.querySelectorAll("[data-race-chat],[data-mail-room]").forEach(b=>paint(b,false));}};
}
export function watchMessages({auth, callable}) {
  if(!auth)return;
  if (monitor?.auth === auth) { bell?.reset(); monitor.refresh(); monitor.requests.check();return; }
  monitor?.stop();
  bell=alertSession(auth,callable);bell.start();
  let epoch=0, inFlight=false, activeUid="", lastCheck=0;
  function showUnread(unread){
    document.documentElement.toggleAttribute("data-mp-unread",unread);
    messageMarks();
    document.querySelectorAll("[data-message-entry]").forEach(button=>{
      button.setAttribute("aria-label",button.textContent.trim()+(unread?", mensajes sin leer":""));
    });
  };
  // Solo la campana abierta necesita los destinos. No se piden textos ni fotos.
  async function checkDialogs(uid,gen,dialog){
    const same=()=>gen===epoch&&uid===auth.currentUser?.uid;
    const rows=[],visited=new Set();
    let cursor=null;
    do{
      const {data}=await callable("militopoCommunity",{action:"dialogs",op:"badge",...(dialog?{details:true,cursor}:{})});
      if(!same())return null;
      if(!dialog?.open||!Array.isArray(data.rows))return data;
      rows.push(...data.rows);
      cursor=data.next;
      if(cursor&&visited.has(cursor))throw Error("Página de avisos repetida");
      visited.add(cursor);
    }while(cursor&&same()&&dialog.open&&!document.hidden&&navigator.onLine);
    if(cursor)return null;
    return {unread:rows.length>0,rows:rows.sort((a,b)=>b.at-a.at)};
  }
  async function refresh(force=false) {
    const uid=auth.currentUser?.uid || "";
    if(activeUid!==uid){epoch++;activeUid=uid;lastCheck=0;inFlight=false;showUnread(false);}
    const dialog=document.querySelector("#mtAlerts[open]");
    if(!uid||document.hidden||!navigator.onLine||(!dialog&&!anyVisible("[data-message-entry],#rhCommunity,#mtMail[open],#mtCommunity[open]")))return;
    if(force!==true&&(inFlight||Date.now()-lastCheck<15000))return;
    const generation=++epoch;inFlight=true;lastCheck=Date.now();
    const safe=fn=>Promise.resolve().then(fn).catch(e=>["functions/permission-denied","functions/unauthenticated"].includes(e?.code)?{unread:false,denied:true}:null);
    try{
      const [data,dm]=await Promise.all([safe(async()=>(await callable("privateSupport",{action:"unread"})).data),safe(()=>checkDialogs(uid,generation,dialog))]);
      if(generation!==epoch||uid!==auth.currentUser?.uid)return;
      if(dialog?.open)dialog.dispatchEvent(new CustomEvent("mt-destinations",{detail:dm?.rows||[]}));
      bell?.messages(uid,dm,data);

    }finally{if(generation===epoch)inFlight=false}
  }

  const timer=setInterval(refresh,30000);
  const requests=watchRequests(auth,callable);
  const groups=watchRaceButtons(auth,callable);
  // El selector oculta la página de Correr durante la preparación del perfil.
  // Al volver del centro integrado se consulta la cuenta, sin copiar datos del iframe.
  let masked=document.body.classList.contains("runner-choosing");
  function pause(){
    // Una respuesta del modo anterior no debe restaurar un punto ya leído.
    ++epoch;inFlight=false;lastCheck=0;requests.pause();
  }
  const resume=()=>{
    if(document.hidden||!navigator.onLine){pause();return}
    if(!auth.currentUser||masked)return;
    bell?.reset();groups.sweep();
    if(!inFlight)void refresh(true);
    void requests.check();
  };
  const chooser=new MutationObserver(()=>{
    const next=document.body.classList.contains("runner-choosing");
    if(next===masked)return;
    masked=next;
    if(masked)pause();else resume();
  });
  if(document.getElementById("rhCommunity"))chooser.observe(document.body,{attributes:true,attributeFilter:["class"]});
  const restored=e=>{if(e.persisted)resume()};
  document.addEventListener("visibilitychange",resume);
  window.addEventListener("online",resume);
  window.addEventListener("offline",pause);
  window.addEventListener("pageshow",restored);
  const unsubscribe=onAuthStateChanged(auth,()=>{groups.sweep();refresh();});
  groups.sweep();
  monitor={auth,refresh,groups,requests,showUnread,stop(){bell?.stop();bell=null;requests.stop();groups.stop();epoch++;clearInterval(timer);unsubscribe();chooser.disconnect();document.removeEventListener("visibilitychange",resume);window.removeEventListener("online",resume);window.removeEventListener("offline",pause);window.removeEventListener("pageshow",restored);showUnread(false);}};
  refresh();
}
const whatsappIcon=`<svg aria-hidden="true" viewBox="0 0 24 24" fill="#128c48"><path d="M20.52 3.45A11.88 11.88 0 0 0 12.06 0C5.48 0 .13 5.34.13 11.91c0 2.1.55 4.15 1.59 5.95L.03 24l6.32-1.66a11.97 11.97 0 0 0 5.7 1.45h.01c6.57 0 11.92-5.34 11.92-11.91 0-3.18-1.24-6.17-3.46-8.43zM12.06 21.78a9.9 9.9 0 0 1-5.04-1.38l-.36-.21-3.75.98 1-3.65-.24-.37a9.88 9.88 0 0 1-1.52-5.24C2.15 6.46 6.6 2 12.07 2a9.85 9.85 0 0 1 7 2.9 9.82 9.82 0 0 1 2.9 7c0 5.46-4.45 9.88-9.91 9.88zm5.44-7.4c-.3-.15-1.76-.87-2.03-.97-.28-.1-.48-.15-.68.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.41-1.49-.89-.79-1.49-1.77-1.66-2.07-.18-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.38-.03-.53-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.68-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.49s1.07 2.89 1.22 3.09c.15.2 2.1 3.21 5.08 4.5.71.3 1.26.48 1.69.62.72.23 1.37.2 1.88.12.57-.09 1.76-.72 2.01-1.42.25-.69.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35z"/></svg>`;
const mailIcon=`<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="1" y="4" width="22" height="16" rx="4" fill="#2670c1"/><path d="m3 7 9 6 9-6" fill="none" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg>`;

function avatar(name,photo){
  const initials=String(name||"M").trim().split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]).join("").toUpperCase();
  const img=typeof photo==="string" && photo.startsWith("https://")?`<img alt="" src="${escape(photo)}" referrerpolicy="no-referrer">`:"";
  if(img)return `<button type="button" class="mp-chat-avatar" data-enlarge data-initials="${escape(initials)}" aria-label="Ampliar foto de ${escape(name)}">${img}</button>`;
  return `<span aria-hidden="true" class="mp-chat-avatar">${escape(initials)}</span>`;
}

const firstName = name => String(name || "").trim().split(/\s+/)[0] || "Usuario";
function dayLabel(time){
  const day=new Date(time), today=new Date(), yesterday=new Date(today);
  yesterday.setDate(today.getDate()-1);
  if(day.toDateString()===today.toDateString())return "Hoy";
  if(day.toDateString()===yesterday.toDateString())return "Ayer";
  return day.toLocaleDateString("es-ES",{day:"numeric",month:"long",year:"numeric"});
}
export async function openSupport(services, recipient, initialView="messages") {
  const {auth,callable,raceRooms}=services;
  if(!recipient&&initialView==="messages")return openMailbox(services);
  if(current?.open)return;
  const actor = auth?.currentUser;
  if(!actor)throw new Error("Inicia sesión para abrir Ayuda.");
  const helpOnly=initialView==="contacts";
  let group=recipient?.eventId || "";
  const initialGroup=group;
  let groupPage=0;
  const roomNames=new Map((raceRooms || []).map(r=>[r.eventId,r.eventName || "Carrera"]));
  const people=new Map();
  let peer={name:"Administración MILITOPO"};
  const dialog = document.createElement("dialog");
  current = dialog;
  dialog.className=helpOnly?"mp-help-dialog":"mp-help-dialog mp-conversation";
  dialog.setAttribute("aria-label",helpOnly?"Ayuda y contacto":group?"Chat de la carrera":"Chat privado");
  dialog.addEventListener("error",event=>{if(event.target.matches?.(".mp-chat-avatar img")){const btn=event.target.parentNode;const fallback=document.createElement("span");fallback.className="mp-chat-avatar";fallback.textContent=btn.dataset.initials;btn.replaceWith(fallback);}},true);
  dialog.innerHTML=`<header><div data-peer></div><button type="button" data-close aria-label="Cerrar"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
    ${helpOnly?`<main><section data-channels></section><p data-status role="status">Conectando…</p></main>`:`
    <aside class="mp-race-notice" data-notice hidden><strong>Aviso fijado</strong><p data-notice-text></p><small data-notice-author></small><button type="button" data-unpin hidden>Quitar aviso</button></aside>
    <main><section data-chat><nav data-navigation></nav><h2 data-title></h2>
    <div data-list></div><div data-pages></div></section><p data-status role="status">Conectando…</p></main>
    <form data-compose hidden><textarea aria-label="Escribe un mensaje" placeholder="Escribe un mensaje…" required maxlength="2000" rows="1"></textarea><button type="submit" aria-label="Enviar mensaje"><svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M3 3.5 22 12 3 20.5l2-7.3 10-1.2-10-1.2z"/></svg></button></form>`}`;
  document.body.append(dialog);dialog.showModal();
  const el=key=>dialog.querySelector(key);
  let ready=false, canPin=false, changingPin=false, pinId=null, pinEpoch=0;
  function paintPin(pin){
    const box=el("[data-notice]");
    if(!box)return;
    pinId=pin?.id || null;
    box.hidden=!pinId;
    el("[data-notice-text]").textContent=pin?.text || "";
    el("[data-notice-author]").textContent=pin?.name ? firstName(pin.name) : "";
    el("[data-unpin]").hidden=!canPin;
  }
  let acknowledged=null, generation=0, timer, admin=false, destination=recipient, inbox=false, previous=[], before=null, next=null;
  let sending=false, pending=null, loading=false, last="", loadFailed=false, revision=null;
  const valid=()=>dialog.open && auth.currentUser?.uid===actor.uid;
  let legacyRaceInbox=false;
  async function racePreview(eventId){
    if(!legacyRaceInbox){
      try{return (await callable("raceChat",{eventId,action:"inbox"})).data;}
      catch(error){
        if(!/acci[oó]n desconocida/i.test(error.message || ""))throw error;
        legacyRaceInbox=true;
      }
    }
    const {data}=await callable("raceChat",{eventId,action:"messages"});
    const latest=data.rows[0];
    return {rows:latest?[{id:eventId,preview:latest.text,at:latest.at,author:latest.name}]:[],next:null};
  }
  const call=async(action,options={})=>{
    if(!valid())throw new Error("La sesión ha cambiado.");
    const data=group && action==="inbox"?await racePreview(group):(await callable(group?"raceChat":"privateSupport",group?{action,...options,eventId:group}:{action,...options})).data;
    if(!valid())throw new Error("La sesión ha cambiado.");
    return data;
  };
  const unsubscribe=onAuthStateChanged(auth,user=>{if(user?.uid!==actor.uid && dialog.open)dialog.close();});
  const stop=()=>dialog.open && dialog.close();
  window.addEventListener("pagehide",stop);
  dialog.addEventListener("close",()=>{clearInterval(timer);unsubscribe();window.removeEventListener("pagehide",stop);dialog.remove();if(current===dialog)current=null;},{once:true});
  el("[data-close]").onclick=stop;
  const status=msg=>el("[data-status]").textContent=msg;
  const error=e=>{if(!valid())return;
    if(["functions/permission-denied","functions/unauthenticated"].includes(e.code)){
      ready=false;generation++;pinEpoch++;canPin=false;paintPin(null);clearInterval(timer);el(".mp-photo-viewer")?.close();if(helpOnly){el("[data-channels]").replaceChildren();status(e.message);return;}el("[data-list]").replaceChildren();el("[data-pages]").replaceChildren();el("[data-navigation]").replaceChildren();el("[data-peer]").textContent="Chat";el("[data-title]").textContent="Ayuda";el("[data-compose]").hidden=true;
    }
    status(e.message||"No se pudo conectar. Vuelve a intentarlo.");};

  function channels(info){
    const email=info.email||"",phone=info.phone||"";
    el("[data-channels]").innerHTML=`${phone?`<a href="https://wa.me/${encodeURIComponent(phone.replace(/^\+/,""))}" target="_blank" rel="noopener noreferrer" class="mp-channel">${whatsappIcon}WhatsApp</a>`:""}
      ${email?`<a href="mailto:${encodeURIComponent(email).replace("%40","@")}" class="mp-channel">${mailIcon}Correo electrónico</a>`:""}
      ${admin?`<details><summary>Contacto de ayuda</summary><form data-settings><label>WhatsApp con prefijo internacional<input type="tel" name="phone" placeholder="+34…" value="${escape(phone)}"></label><label>Correo de ayuda<input type="email" name="email" value="${escape(email)}"></label><button>Guardar contacto</button></form></details>`:""}`;
    if(!phone&&!email&&!admin)el("[data-channels]").textContent="Puedes escribir a administración desde Mensajes.";
    const form=el("[data-settings]");
    if(form)form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector("button");button.disabled=true;
      try{channels(await call("configure",Object.fromEntries(new FormData(form))));status("Contacto guardado.");}catch(e){error(e);}finally{button.disabled=false;}
    };
  }
  if(helpOnly){
    el("[data-peer]").innerHTML="<strong>Ayuda y contacto</strong>";
    try{const info=await call("contacts");admin=info.admin;channels(info);status("");}catch(e){error(e);}
    return;
  }
  function enlarge(button){
    const viewer=document.createElement("dialog");
    viewer.className="mp-photo-viewer";
    viewer.setAttribute("aria-label",button.getAttribute("aria-label"));
    const close=document.createElement("button");
    close.type="button";close.setAttribute("aria-label","Cerrar foto");close.textContent="×";
    const image=button.querySelector("img").cloneNode();
    image.alt=button.getAttribute("aria-label").replace(/^Ampliar foto de /,"Foto de ");
    viewer.append(close,image);dialog.append(viewer);
    close.onclick=()=>viewer.close();
    viewer.onclick=e=>{if(e.target===viewer)viewer.close();};
    viewer.addEventListener("close",()=>viewer.remove(),{once:true});
    viewer.showModal();
  }
  function paintHeader(){
    const person=inbox?{name:"Conversaciones"}:group?destination:admin?destination:peer;
    const name=person?.name||"Conversación privada";
    el("[data-peer]").innerHTML=avatar(name,person?.photo)+`<div><strong>${escape(group||inbox?name:firstName(name))}</strong>${group?"<small>Grupo de la carrera</small>":""}</div>`;
  }
  const clock=t=>new Date(t).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"});
  let displayedLatest=null, readingGroup=false;
  async function readVisibleGroup(){
    if(inbox || !group || !displayedLatest || before || readingGroup || acknowledged===displayedLatest || document.hidden || !valid() || el(".mp-photo-viewer[open]"))return;
    const main=el("main"),row=el("[data-list]")?.lastElementChild;
    if(!row || row.getBoundingClientRect().bottom>main.getBoundingClientRect().bottom+2)return;
    const latest=displayedLatest;
    readingGroup=true;
    try{
      await call("read",{latest});
      acknowledged=latest;monitor?.groups.afterRead(group);
    }catch(e){error(e);}finally{readingGroup=false;}
  }
  el("main").addEventListener("scroll",readVisibleGroup,{passive:true});
  async function load(poll=false){
    if(!ready||!valid()||loading)return;
    const ticket=generation, pinTicket=pinEpoch;
    loading=true;
    try{
      const data=await call(inbox?"inbox":"messages",{uid:destination?.uid||actor.uid,before,...(poll&&revision?{revision}:{})});
      if(ticket!==generation || document.hidden)return;
      if(!inbox && !changingPin && pinTicket===pinEpoch){
        canPin=data.canPin===true;
        paintPin(data.pin);
      }
      if(data.unchanged){
        if(group)void readVisibleGroup();
        if(loadFailed)status("");
        loadFailed=false;
        return;
      }
      revision=data.revision;
      next=data.next;
      const rows=inbox?data.rows:[...data.rows].reverse();
      if(inbox && admin){
        const ids=rows.filter(row=>!people.has(row.id)).map(row=>row.id);
        if(ids.length){
          const result=await call("identities",{ids});
          if(ticket!==generation || !valid())return;
          for(const person of result.people)people.set(person.uid,person);
        }
      }else if(!group && !admin && !before && peer.name==="Administración MILITOPO"){
        peer=await call("peer");
        if(ticket!==generation || !valid())return;
        paintHeader();
      }
      const roomIds=[...roomNames.keys()];
      if(inbox && !group && !admin && roomIds.length){
        // Una página de carreras por consulta para acotar la carga en históricos largos.
        const rooms=await Promise.all(roomIds.slice(groupPage*6,groupPage*6+6).map(async eventId=>{
          try{
            const data=await racePreview(eventId);
            return data.rows.map(row=>({...row,room:eventId}));
          }catch(e){if(e.code==="functions/permission-denied" || e.code==="functions/not-found")return [];throw e;}
        }));
        if(ticket!==generation || !valid())return;
        rows.push(...rooms.flat());rows.sort((a,b)=>b.at-a.at);
      }
      let previousDay="";
      const html=rows.map(row=>{
        if(inbox){
          const person=row.room?{name:roomNames.get(row.room)}:group?recipient:admin?people.get(row.id):peer;
          const name=group||row.room?person.name:firstName(person?.name || row.name);
          return `<div class="mp-swipe" data-room="${escape(row.room||"")}"><button ${row.latest?"":"hidden"} type="button" class="mp-delete" data-remove="${escape(row.id)}" data-latest="${escape(row.latest)}">Borrar</button><div class="mp-thread-row">${avatar(name,person?.photo)}<button class="mp-help-thread" data-thread="${escape(row.id)}" data-name="${escape(name)}"><strong>${escape(name)} ${row.unread?' <i class="mp-room-dot" aria-label="Sin leer"></i>':""}</strong><time>${escape(dayLabel(row.at))} · ${clock(row.at)}</time><span>${row.author?escape(firstName(row.author))+": ":""}${escape(row.preview)}</span></button><button ${row.latest?"":"hidden"} type="button" data-options aria-label="Opciones de conversación">⋯</button></div></div>`;
        }
        const fallback=row.mine?actor:row.support?peer:destination;
        const name=firstName(row.name||fallback?.name||fallback?.displayName||(row.support?"Administración":"Corredor"));
        const day=dayLabel(row.at), chip=day===previousDay?"":`<span class="mp-day">${escape(day)}</span>`;
        previousDay=day;
        return chip+`<article class="mp-help-message" data-mine="${!!row.mine}" data-organizer="${row.organizer===true}" ${canPin?'tabindex="0" aria-label="Mensaje. Mantén pulsado para fijar" data-msg="'+escape(row.id)+'"':""}><div class="mp-byline">${avatar(name,row.photo||fallback?.photo||fallback?.photoURL)}<strong>${escape(name)}</strong>${row.organizer?'<small>Organizador</small>':''}</div><p>${escape(row.text)}</p><time>${clock(row.at)}</time></article>`;
      }).join("") || (inbox?"Todavía no hay conversaciones.":"Escribe el primer mensaje.");
      if(html!==last){
        displayedLatest=null;
        const main=el("main"),atEnd=main.scrollHeight-main.clientHeight-main.scrollTop<35;
        el("[data-list]").innerHTML=html;
        if(!inbox && (!last||atEnd))main.scrollTop=main.scrollHeight;
        last=html;
      }
      const latest=data.rows[0]?.id;
      if(group && !inbox){displayedLatest=latest;void readVisibleGroup();}
      if(!group && !inbox && !before && latest && latest!==acknowledged && !document.hidden && valid()){
        await call("read",{uid:destination?.uid||actor.uid,latest});
        if(ticket!==generation)return;
        acknowledged=latest;monitor?.refresh(true);
      }
      el("[data-pages]").innerHTML=(previous.length?'<button data-newer>Más recientes</button>':'')+(next?'<button data-older>Más antiguos</button>':'');
      if(inbox && !admin && !group){
        if(groupPage)el("[data-pages]").insertAdjacentHTML("beforeend",'<button data-room-page="-1">Carreras anteriores</button>');
        if((groupPage+1)*6<roomIds.length)el("[data-pages]").insertAdjacentHTML("beforeend",'<button data-room-page="1">Más carreras</button>');
      }
      if(loadFailed||el("[data-status]").textContent==="Cargando…")status("");loadFailed=false;
    }catch(e){if(ticket===generation){revision=null;loadFailed=true;error(e);}}finally{if(ticket===generation)loading=false;}
  }
  function show(target, isInbox){
    group=isInbox?initialGroup:(target?.eventId||"");
    generation++;loading=false;previous=[];before=null;next=null;last="";revision=null;acknowledged=null;destination=target;inbox=isInbox;
    el("[data-list]").replaceChildren();el("[data-pages]").replaceChildren();paintPin(null);canPin=false;pinEpoch++;displayedLatest=null;
    paintHeader();el("[data-title]").hidden=true;el("[data-title]").textContent=inbox?"Conversaciones":admin?target?.name||"Conversación privada":"Mensaje a administración";
    el("[data-navigation]").innerHTML=!inbox?'<button data-inbox>‹ Conversaciones</button>':group||!admin?'<button data-new>Escribir mensaje</button>':'';
    el("[data-compose]").hidden=inbox;
    el("textarea").value="";pending=null;status("");void load();
  }
  const list=el("[data-list]");
  let gesture=null,hold=0;
  function resetGesture(){clearTimeout(hold);gesture=null;}
  function pinMenu(message){
    if(!message || !canPin || inbox)return;
    list.querySelector("[data-pin]")?.remove();
    const button=document.createElement("button");
    button.type="button";button.dataset.pin=message.dataset.msg;button.textContent="Fijar mensaje";
    message.append(button);button.focus({preventScroll:true});
  }
  list.addEventListener("pointerdown",e=>{
    resetGesture();
    if(e.button!==0)return;
    const swipe=e.target.closest(".mp-swipe"),message=e.target.closest("[data-msg]");
    gesture={id:e.pointerId,x:e.clientX,y:e.clientY,swipe};
    if(message && !e.target.closest("button"))hold=setTimeout(()=>pinMenu(message),500);
  });
  list.addEventListener("pointermove",e=>{
    if(gesture?.id!==e.pointerId)return;
    const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
    if(Math.hypot(dx,dy)>8)clearTimeout(hold);
    if(gesture.swipe?.querySelector("[data-options]:not([hidden])") && Math.abs(dx)>40 && Math.abs(dx)>Math.abs(dy)*1.5){
      gesture.swipe.classList.toggle("revealed",dx<0);
      swipedRow=gesture.swipe;
      suppressClickUntil=performance.now()+450;
      resetGesture();
    }
  });
  let suppressClickUntil=0,swipedRow=null;
  for(const type of ["pointercancel","pointerup","pointerleave"])list.addEventListener(type,resetGesture);
  dialog.addEventListener("close",resetGesture,{once:true});
  list.addEventListener("selectstart",e=>{if((e.target.closest ? e.target : e.target.parentElement)?.closest("[data-msg]"))e.preventDefault();});
  list.oncontextmenu=e=>{const message=e.target.closest("[data-msg]");if(message){e.preventDefault();pinMenu(message);}};
  list.onkeydown=e=>{if(e.target.matches("[data-msg]") && ["Enter"," "].includes(e.key)){e.preventDefault();pinMenu(e.target);}};
  dialog.addEventListener("click",e=>{
    if(e.target.closest("[data-room-page]")){groupPage+=Number(e.target.closest("[data-room-page]").dataset.roomPage);show(null,true);return;}
    if(performance.now()<suppressClickUntil && swipedRow?.contains(e.target) && e.target.closest(".mp-thread-row"))return;
    if(e.target.closest("[data-options]")){e.target.closest(".mp-swipe").classList.toggle("revealed");return;}
    const remove=e.target.closest("[data-remove]");
    if(remove){
      if(!window.confirm("¿Borrar esta conversación para ti? Los demás conservarán sus mensajes."))return;
      remove.disabled=true;
      const eventId=remove.closest("[data-room]").dataset.room || group;
      const task=eventId?callable("raceChat",{action:"archive",eventId,latest:remove.dataset.latest}):call("archive",{uid:remove.dataset.remove,latest:remove.dataset.latest});
      task.then(()=>{
        if(!valid())return;
        generation++;loading=false;revision=null;last="";void load();monitor?.refresh(true);
        if(eventId)monitor?.groups.afterRead(eventId);
      }).catch(error).finally(()=>{remove.disabled=false;});
      return;
    }
    if(e.target.closest("[data-new]")){show(group?recipient:null,false);return;}
    const pinButton=e.target.closest("[data-pin],[data-unpin]");
    if(pinButton){
      if(!canPin || changingPin)return;
      changingPin=true;pinEpoch++;
      const ticket=generation;
      pinButton.disabled=true;
      (async()=>{
        try{
          const id=pinButton.dataset.pin;
          const result=await call(id?"pin":"unpin",{uid:destination?.uid||actor.uid,id:id || null,expectedPin:pinId});
          if(ticket===generation){paintPin(result.pin);if(id)pinButton.remove();}
        }catch(e){error(e);}
        finally{
          pinEpoch++;changingPin=false;pinButton.disabled=false;
          if(valid() && ticket===generation)void load(true);
        }
      })();
      return;
    }
    if(sending)return;
    const picture=e.target.closest("[data-enlarge]");if(picture){enlarge(picture);return;}
    const btn=e.target.closest("[data-thread]");
    if(btn && btn.closest("[data-room]").dataset.room){show({eventId:btn.dataset.thread,name:btn.dataset.name},false);return;}
    if(btn)show(group?recipient:{uid:btn.dataset.thread,name:btn.dataset.name,...people.get(btn.dataset.thread)},false);
    else if(e.target.closest("[data-inbox]"))show(null,true);
    else if(!loading && (e.target.closest("[data-newer]")||e.target.closest("[data-older]"))){
      if(e.target.closest("[data-older]")){previous.push(before);before=next;}else before=previous.pop();
      last="";void load();
    }
  });
  const form=el("[data-compose]"),input=el("textarea");
  form.onsubmit=async e=>{
    e.preventDefault();const text=input.value.trim();if(sending||!text||inbox)return;
    sending=true;input.readOnly=true;form.querySelector("button").disabled=true;
    try{
      if(pending?.text!==text)pending={id:crypto.randomUUID(),text};
      await call("send",{uid:destination?.uid||actor.uid,...pending});
      input.value="";pending=null;before=null;previous=[];generation++;loading=false;last="";status("Enviado.");await load();
    }catch(e){error(e);}finally{sending=false;input.readOnly=false;form.querySelector("button").disabled=false;}
  };

  try{const info=group?{}:await call("contacts");admin=Boolean(info.admin);ready=true;show(recipient,!recipient);
    timer=setInterval(()=>{if(navigator.onLine && !document.hidden && !before && !sending)void load(true);},15000);
  }catch(e){error(e);}
}



// C1. Sin persistencia de relaciones, fotos o búsquedas en el dispositivo.
let activeCommunity=null;

// C2 · Recibidas en todos los puntos de acceso, sin mezclar invitaciones.
let mcOwner="",mcCount=0,mcRevision=0;
function mcPaint(){
 messageMarks();
 for(const button of document.querySelectorAll('#rhCommunity,[data-organizer-tab="community"],#mtCommunity [data-do="in"]')){
  let count=button.querySelector(".mc64-count");
  if(!mcCount){count?.remove();continue}
  if(!count){count=document.createElement("span");count.className="mc64-count";button.appendChild(count)}
  const text=mcCount>99?"99+":String(mcCount);
  if(count.textContent!==text)count.textContent=text;
  count.setAttribute("aria-label",mcCount===1?"1 solicitud de amistad":mcCount+" solicitudes de amistad");
 }
 const alert=document.querySelector("#militopoPremiumHome .mc64-incoming");
 if(alert){
  alert.hidden=!mcCount;
  const target=alert.querySelector("span");
  if(target)target.textContent=mcCount===1?"Tienes una solicitud de amistad":mcCount+" solicitudes de amistad";
 }
 const inside=document.querySelector("#mtCommunity .mc-tab b");
 if(inside){inside.hidden=!mcCount;inside.textContent=mcCount>99?"99+":String(mcCount)}
}
function mcBadge(uid,n){
 ++mcRevision;mcOwner=uid;mcCount=Math.max(0,Number(n)||0);mcPaint();bell?.paint();
}
function watchRequests(auth,callable){
 let pending=null,closed=false;
 const region=document.querySelector("#militopoPremiumHome [data-mpp-view]");
 const observer=new MutationObserver(records=>{if(records.some(r=>r.target===region))mcPaint()});
 if(region)observer.observe(region,{childList:true});
 function pause(){pending=null;++mcRevision}
 function check(){
  const uid=auth.currentUser?.uid||"";
  if(uid!==mcOwner){mcBadge(uid,0);pending=null}
  if(!uid||closed||document.hidden||!navigator.onLine)return;
  if(pending)return pending;
  if(!anyVisible('#rhCommunity,#militopoPremiumHome.is-open [data-version-row],#mtCommunity[open],#mtAlerts[open]')&&!activeCommunity?.open)return;
  const task=readBadge(uid,mcRevision).finally(()=>{if(task===pending)pending=null});
  pending=task;return task;
 }
 async function readBadge(uid,rev){
  try{
   const {data}=await callable("militopoCommunity",{action:"badge"});
   if(closed||rev!==mcRevision||auth.currentUser?.uid!==uid)return;
   const changed=mcCount!==data.incoming;
   mcBadge(uid,data.incoming);
   if(changed)activeCommunity?.dispatchEvent(new Event("mc-incoming"));
  }catch(e){if(!closed&&rev===mcRevision&&["functions/permission-denied","functions/unauthenticated"].includes(e.code))mcBadge(uid,0);return false}
 }
 const timer=setInterval(check,30000);
 const off=onAuthStateChanged(auth,check);

 check();
 return {check,pause,stop(){closed=true;clearInterval(timer);off();observer.disconnect();mcBadge("",0)}};
}

// Un diálogo modal deja inactivos los controles externos. Mover la misma barra
// al pie del diálogo mantiene sus eventos y avisos, incluso al entrar desde la campana.
function dockCommunityTabs(dialog,stop,canLeave){
 const bar=document.querySelector("#militopoPremiumHome.is-open > .mt-main-tabs,main.runner-home > .mt-main-tabs");
 if(!bar)return ()=>{};
 const anchor=document.createComment("Navegación principal");
 bar.before(anchor);
 dialog.append(bar);
 dialog.classList.add("mc-with-tabs");
 const community=bar.querySelector("#rhCommunity,[data-organizer-tab=community]");
 for(const button of bar.children)button.setAttribute("aria-pressed",String(button===community));
 const navigate=event=>{
  const button=event.target.closest("button");
  if(!button||!bar.contains(button))return;
  if(button===community||!canLeave()){
   event.preventDefault();event.stopPropagation();return;
  }
  // En captura: el botón original recibe el mismo toque tras cerrar la ficha.
  stop();
 };
 dialog.addEventListener("click",navigate,true);
 return ()=>{
  if(!anchor.parentNode)return;
  dialog.removeEventListener("click",navigate,true);
  anchor.replaceWith(bar);
  for(const button of bar.children)button.setAttribute("aria-pressed",String(button.classList.contains("is-active")));
 };
}

export function openCommunity(services,openMessages,startRequests=false){
 const {auth,callable}=services;
 if(activeCommunity?.open)return;
 const uid=auth?.currentUser?.uid;
 if(!uid)throw new Error("Inicia sesión para abrir Comunidad.");
 const d=document.createElement("dialog");
 d.id="mtCommunity";d.setAttribute("aria-label","Comunidad MILITOPO");
 const icons={
  friends:'<circle cx="9" cy="8" r="3.7"/><path d="M2 20c0-7.9 14-7.9 14 0m-1-16c4.8.4 4.8 7 0 7.3M18 14c3 1 4 3 4 5"/>',
  requests:'<circle cx="8" cy="8" r="3.7"/><path d="M1.5 20c0-8.3 13-8.3 13 0m4-13v8M14.5 11h8"/>',
  search:'<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5.2 5.2"/>',
  messages:'<path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/><path d="M7 9h10M7 13h6"/>',
  safety:'<path d="M12 2 3.5 5.5V11c0 6 6 10 8.5 11 2.5-1 8.5-5 8.5-11V5.5Z"/><path d="m8 12 3 3 5-6"/>',
  back:'<path d="m14 5-7 7 7 7M7 12h14"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
  more:'<path d="m9 6 6 6-6 6"/>',reload:'<path d="M20 9a8 8 0 1 0-1 8M20 4v6h-6"/>'
 };
 const ico=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[k]}</svg>`;
 const tabs={friends:"Amigos",requests:"Solicitudes",search:"Buscar",messages:"Mensajes"};
 const btn=(act,text,style="")=>`<button type="button" class="${style}" data-do="${act}">${text}</button>`;
 const iconButton=(act,label)=>`<button type="button" class="mc-symbol" aria-label="${label}" data-do="${act}">${ico(act)}</button>`;
 d.innerHTML=`<div class="mc-frame"><div class="mc-top">${iconButton("close","Cerrar Comunidad")}<div><small>MILITOPO</small><h2>Comunidad</h2></div>${iconButton("safety","Privacidad y bloqueos")}</div>
 <div class="mc-tabs" role="group" aria-label="Secciones de Comunidad">${Object.entries(tabs).map(([k,v])=>btn(k,ico(k)+v+(k==="requests"?"<b hidden></b>":""),"mc-tab")).join("")}</div>
 <div class="mc-scroll"><div class="mc-view"></div><div class="mc-status" role="status" aria-live="polite"></div><div class="mc-list"></div></div></div>`;
 const $=s=>d.querySelector(s),view=$(".mc-view"),list=$(".mc-list"),notice=$(".mc-status"),scroll=$(".mc-scroll");
 let browse=[],finished=false,shown=30,statsPage=false;
 let tab="friends",kind="friend",people=[],query="",cursor=null,ticket=0,writing=false,detail=null,confirmAction="",large=false,restore=0,settings=null,serial=0;
 const valid=()=>d.open&&auth.currentUser?.uid===uid;
 let undock=()=>{};
 const stop=()=>{undock();if(d.open)d.close()};
 const say=(text,bad=false)=>{notice.textContent=text;notice.classList.toggle("bad",bad)};
 const error=e=>({
  "functions/permission-denied":"Comprueba que tu cuenta esté activa y verificada.",
  "functions/unauthenticated":"Vuelve a iniciar sesión.",
  "functions/not-found":"Comunidad aún no está disponible. Inténtalo más tarde.",
  "functions/failed-precondition":"La relación ha cambiado. Actualiza la lista.",
  "functions/invalid-argument":"Revisa el nombre de usuario.",
  "functions/resource-exhausted":"Has alcanzado el límite temporal. Inténtalo más tarde."
 })[e?.code]||"No se pudo confirmar la operación. Comprueba la conexión y actualiza.";
 async function call(data){
  if(!valid()||!navigator.onLine)throw new Error();
  return (await callable("militopoCommunity",data)).data;
 }
 function status(){
  const i=++serial;
  return call({action:"summary"}).then(data=>{
   if(!valid()||serial!==i)return;
   settings=data;
   mcBadge(uid,data.incoming);
   const b=$(".mc-tab b");
   b.hidden=!data.incoming;b.textContent=data.incoming>99?"99+":String(data.incoming||"");
   if(tab==="safety"&&!detail)privacy();
  }).catch(()=>{if(valid()&&i===serial&&tab==="safety"&&!detail){settings=null;privacy()}});
 }
 const title=(t,action="reload")=>`<div class="mc-row"><h3>${t}</h3>${action?iconButton(action,"Actualizar lista"):""}</div>`;
 function privacy(){
  const node=$(".mc-prefs");if(!node)return;
  node.innerHTML=`<p>Las cuentas verificadas de MILITOPO pueden encontrarte por tu nombre, apellidos o @usuario. Tus recorridos y datos de contacto quedan fuera de tu ficha.</p>
   ${settings?`<button type="button" data-do="pref" role="switch" aria-checked="${settings.requests}">Recibir solicitudes <i></i></button><button type="button" data-do="photoPref" role="switch" aria-checked="${settings.friendsPhoto}">Foto solo para amigos <i></i></button><button type="button" data-do="sportsPref" role="switch" aria-checked="${settings.sports===true}">Estadísticas para amigos <i></i></button>`:btn("reload","Consultar preferencias")}
   <p>Al activar las estadísticas, tus amigos verán tus totales, logros, mes de alta y comparaciones. Nunca se muestran mapas, ubicaciones ni nombres de carreras. Los ajustes solo afectan a Comunidad.</p>`;
 }
 const blank=(icon,name,text,action="")=>`<div class="mc-empty"><div>${ico(icon)}</div><h3>${name}</h3><p>${text}</p>${action}</div>`;
 function head(){
  for(const [i,t] of [...d.querySelectorAll(".mc-tab")].entries()){
   const active=t.dataset.do===tab;t.setAttribute("aria-pressed",String(active));if(active)$(".mc-tabs").style.setProperty("--mc-index",i);
  }
  $(".mc-tabs").classList.toggle("mc-away",tab==="safety");
  $('[data-do=safety]').setAttribute("aria-pressed",String(tab==="safety"));
  if(tab==="friends")view.innerHTML=title("Mis amigos");
  if(tab==="requests")view.innerHTML=title("Solicitudes")+`<div class="mc-pair">${btn("in","Recibidas",kind==="in"?"on":"")}${btn("out","Enviadas",kind==="out"?"on":"")}</div>`;
  if(tab==="requests")mcPaint();
  if(tab==="search"){
   view.innerHTML=title("Directorio")+`<form class="mc-search">${ico("search")}<input type="search" placeholder="Nombre o @usuario" aria-label="Nombre, apellido o usuario" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="100" value="${escape(query)}"><button class="main" type="submit">Buscar</button></form><p>Busca por cualquier parte del nombre o usuario.</p>`;
  }
  if(tab==="safety"){
   view.innerHTML=title("Privacidad y bloqueos")+`<div class="mc-prefs"></div><h3>Personas bloqueadas</h3>`;privacy();
  }
  if(tab==="messages")view.innerHTML=blank("messages","Tus conversaciones","Amigos, grupos de carrera, organización y soporte.",btn("inbox","Abrir conversaciones","main")+btn("guide","Ayuda de Comunidad"));
  messageMarks();
 }
 function face(u,idx){
  const initials=u.name.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join("").toUpperCase();
  const content=escape(initials)+(u.photo?`<img src="${escape(u.photo)}" alt="" referrerpolicy="no-referrer">`:"");
  return u.photo?`<button type="button" class="mc-face" data-photo="${idx}" aria-label="Ampliar foto de ${escape(u.name)}">${content}</button>`:`<span class="mc-face">${content}</span>`;
 }
 const labels={self:"Tú",in:"Recibida",out:"Enviada",friend:"Amigo",blocked:"Bloqueado",none:"Perfil privado"};

 const normalize=v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/@/g,"").trim();
 function filter(){
  const terms=normalize(query).split(/\s+/);
  people=browse.filter(u=>terms.every(t=>normalize(u.name+" "+u.username).includes(t)));
  people.sort((x,y)=>x.name.localeCompare(y.name,"es",{sensitivity:"base"})||x.username.localeCompare(y.username,"es"));
  render();
 }
 // Solo en esta ventana y mientras la misma cuenta siga visible. Una sola
 // petición por página aunque se pulse Buscar varias veces durante la carga.
 let directoryEpoch=0, directoryUntil=0, directoryRows=null;
 const pages=new Map();
 function invalidateDirectory(){
  ++directoryEpoch;pages.clear();directoryRows=null;directoryUntil=0;
 }
 function directoryPage(next){
  const key=next?.id||"";
  if(!pages.has(key)){
   const task=call({action:"directory",cursor:next}).finally(()=>{
    if(pages.get(key)===task)pages.delete(key);
   });
   pages.set(key,task);
  }
  return pages.get(key);
 }
 async function directory(n,msg){
  browse=[];finished=false;shown=30;
  if(directoryRows&&Date.now()<directoryUntil&&navigator.onLine&&valid()){
   browse=directoryRows;finished=true;filter();say(msg);return;
  }
  const epoch=directoryEpoch,visited=new Set();
  let next=null;
  try{
   do{
    const page=await directoryPage(next);
    if(!valid()||n!==ticket||epoch!==directoryEpoch||document.hidden)return;
    next=page.next;
    if(next){
     if(!next.id||visited.has(next.id))throw Error("Página repetida");
     visited.add(next.id);
    }
    browse.push(...page.rows);finished=!next;
    filter();
    if(next)say("Cargando directorio…");
   }while(next);
   directoryRows=browse;directoryUntil=Date.now()+12000;
   say(msg);
  }catch(e){if(valid()&&n===ticket){say(navigator.onLine?error(e):"Conéctate para consultar Comunidad.",true);list.innerHTML=btn("reload","Reintentar","wide")}}
 }
 function render(){
  const browsing=kind==="search";
  if(browsing){
   const hint=view.querySelector("p");
   hint.textContent=finished?(query?people.length+" de "+browse.length+" perfiles":browse.length+" perfiles · Filtra por nombre, apellido o usuario"):"Buscando en el directorio…";
  }
  list.innerHTML=people.slice(0,browsing?shown:people.length).map((u,i)=>`<div class="mc-person">${face(u,i)}<button type="button" class="mc-info" data-person="${i}"><span><strong>${escape(u.name)}</strong><small>${u.username?"@"+escape(u.username):""}${kind==="search"&&u.state!=="friend"?" · "+labels[u.state]:""}</small></span>${kind==="search"&&u.state==="friend"?'<span class="mc-amigo">✓ Amigo</span>':ico("more")}</button>${u.state==="in"?`<div class="mc-pair">${btn("decline:"+i,"Rechazar")}${btn("accept:"+i,"Aceptar","main")}</div>`:""}</div>`).join("");
  if(browsing&&people.length>shown)list.insertAdjacentHTML("beforeend",btn("extend","Mostrar más","wide"));
  if(cursor)list.insertAdjacentHTML("beforeend",btn("more","Ver más","wide"));
  if(!people.length&&!cursor&&(!browsing||finished)){
   const info={
    friend:["friends","Aquí empieza tu equipo","Busca a alguien por su usuario de MILITOPO y envíale una solicitud.",btn("search","Buscar personas","main")],
    in:["requests","Todo al día","No tienes solicitudes pendientes."],
    out:["requests","Sin solicitudes enviadas","Aquí podrás cancelar las solicitudes que envíes."],
    search:["search","Sin coincidencias","Prueba con otras letras del nombre, apellido o usuario."],
    blocked:["safety","Sin bloqueos","Puedes bloquear a alguien desde su ficha."]
   };
   list.innerHTML=blank(...info[kind]);
  }
 }
 async function load(more=false,msg=""){
  const n=++ticket;
  if(!more){people=[];cursor=null;list.replaceChildren();scroll.scrollTop=0;}
  if(tab==="search")return directory(n,msg);
  if(tab==="messages"){say(msg);return}
  say("Cargando…");
  try{
   const data=await call({action:"list",kind,cursor});
   if(!valid()||n!==ticket)return;
   cursor=data.next;
   people=Array.from(new Map([...people,...data.rows].map(u=>[u.id,u])).values());
   render();say(data.refine?"Escribe más caracteres del usuario para afinar la búsqueda.":msg);
  }catch(e){if(valid()&&n===ticket){say(navigator.onLine?error(e):"Conéctate para consultar Comunidad.",true);if(!more)list.innerHTML=btn("reload","Reintentar","wide")}}
 }
 function change(next,sub,msg=""){
  statsPage=false;sporting=null;browse=[];
  tab=next;kind=sub||({friends:"friend",requests:"in",search:"search",safety:"blocked"})[tab];
  detail=null;large=false;confirmAction="";head();void load(false,msg);
  if(tab==="requests"||tab==="safety")void status();

 }
 const verbs={request:"Enviar solicitud",cancel:"Cancelar solicitud",accept:"Aceptar",decline:"Rechazar",remove:"Eliminar amistad",block:"Bloquear",unblock:"Desbloquear"};
 const done={request:"Solicitud enviada.",cancel:"Solicitud cancelada.",accept:"Amistad confirmada.",decline:"Solicitud rechazada.",remove:"Amistad eliminada.",block:"Persona bloqueada.",unblock:"Persona desbloqueada."};
 function show(u,photo=false,confirm=""){
  if(!detail)restore=scroll.scrollTop;
  statsPage=false;sporting=null;++ticket;detail=u;large=photo;confirmAction=confirm;
  say("");list.replaceChildren();scroll.scrollTop=0;
  const options={self:[],in:["accept","decline"],out:["cancel"],friend:["remove"],blocked:["unblock"],none:u.canRequest?["request"]:[]};
  const text={self:"Esta es tu ficha en Comunidad.",in:"Quiere añadirte como amigo.",out:"Pendiente de respuesta.",friend:"Ya sois amigos en MILITOPO.",none:"Para ver sus estadísticas debéis ser amigos y tener permiso."+(u.canRequest?"":" Ahora no admite nuevas solicitudes."),blocked:"Al desbloquear no se recupera la amistad."};
  const warning={remove:"Tendréis que enviar una nueva solicitud para volver a ser amigos.",block:"Se eliminará la amistad o solicitud pendiente. Dejaréis de veros en Comunidad. Las carreras y sus grupos son independientes.",decline:"La solicitud se retirará de tu lista.",unblock:"Podréis volver a encontraros en Comunidad."};
  const privateCard=!photo&&!confirm&&u.state==="none";
  const heading=privateCard?"":`<div class="mc-row">${iconButton("back","Volver")}<h3>${photo?"Foto de perfil":confirm?verbs[confirm]:labels[u.state]}</h3></div>`;
  view.innerHTML=`${heading}<div class="mc-card">
  ${privateCard?`<button type="button" class="mc-symbol mc-dismiss" data-do="back" aria-label="Cerrar perfil privado">${ico("close")}</button>`:""}
  ${photo?`<img class="mc-large" alt="Foto de perfil" referrerpolicy="no-referrer" src="${escape(u.photo)}">`:face(u,people.indexOf(u))}
  <h3>${escape(u.name)}</h3><small>${u.username?"@"+escape(u.username):""}</small>
  ${photo?"":confirm?`<p>${warning[confirm]}</p>${btn("confirm",verbs[confirm],confirm==="unblock"?"main":"danger")}${btn("back","Volver")}`:
    `<p>${text[u.state]}</p>${["friend","self"].includes(u.state)?btn("sports",u.state==="self"?"Ver mis estadísticas":"Ver perfil deportivo","main"):""}${u.state==="friend"?btn("dm","Enviar mensaje","main"):""}${options[u.state].map(k=>btn(k,verbs[k],["accept","request"].includes(k)?"main":"")).join("")}${["blocked","self"].includes(u.state)?"":btn("block","Bloquear","danger")}`}</div>`;
 }
 // Ficha deportiva agregada. No se guarda al cerrar ni al cambiar de cuenta.
 const pct=(n,total)=>total?Math.round(n*100/total)+" %":"—";
 const kms=r=>r.gps?(r.meters/1000).toLocaleString("es-ES",{maximumFractionDigits:2}):"—";
 function hours(ms){
  const sec=Math.floor(ms/1000);
  return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,"0")).join(":");
 }
 const finish=r=>pct(r.finished,r.starts);
 const hits=r=>r.expected?r.detected+" / "+r.expected:"—";
 const score=r=>r.maximum?r.net+" / "+r.maximum:"—";
 function profileHTML(data){
  const r=data.peer;
  const row=(caption,value)=>`<div><small>${caption}</small><strong>${value}</strong></div>`;
  const modes=Object.entries({linear:"Lineal",free:"Libre",mixed:"Mixta",score:"Score",unknown:"Sin modalidad"}).map(([k,name])=>{
   const counts=r.modes[k];if(!counts.starts&&k==="unknown")return "";
   return `<div class="mc-mode"><span>${name}</span><meter aria-label="${name}" min="0" max="${counts.starts||1}" value="${counts.finished}"></meter><b>${counts.finished} / ${counts.starts}</b></div>`;
  }).join("");
  const joined=data.joined?new Date(data.joined+"-01T12:00:00Z").toLocaleDateString("es-ES",{month:"long",year:"numeric"}):"";
  const awards=[r.finished>=1?"Primera meta":"",r.finished>=10?"10 metas":"",r.detected>=100?"100 balizas":"",r.meters>=100000?"100 km GPS":"",["linear","free","mixed","score"].every(k=>r.modes[k].finished)?"Cuatro modalidades":""].filter(Boolean);
  return `<div class="mc-stats">
   <small>${joined?"En MILITOPO desde "+escape(joined):"Perfil deportivo"}</small>
   ${!data.mine?`<p>${data.enabled?"Tus amigos pueden ver este resumen.":"Solo tú puedes ver este resumen."}</p>`:""}
   ${!r.starts?'<h3>Sin participaciones todavía</h3><p>Los resultados aparecerán cuando se cierren las carreras.</p>':`
   <div class="mc-total"><span><strong>${r.finished}</strong> de ${r.starts} finalizadas</span><b>${finish(r)}</b></div>
   <div class="mc-grid">${row("Km con GPS",kms(r))}${row("Balizas",hits(r))}${row("Con pinzas",r.classic)}${row("Puntos Score",score(r))}</div>
   <h4>Finalizadas / iniciadas</h4>${modes}
   ${r.trend?`<p>Últimas cinco · ${r.trend[1]} metas. Cinco anteriores · ${r.trend[0]}.</p>`:""}
   ${awards.length?`<h4>Logros</h4><div class="mc-awards">${awards.map(v=>`<span>${v}</span>`).join("")}</div>`:""}`}
   ${data.match?`<p>${data.match.common===1?"1 carrera en común":data.match.common+" carreras en común"}</p>${btn("compare","Comparar conmigo","main")}`:btn("safety","Privacidad deportiva")}
   <p>Solo carreras cerradas. El guion indica que faltan datos.</p>
  </div>`;
 }
 function comparison(data){
  const {mine:a,peer:b,match:m}=data;
  const line=(t,x,y)=>`<div class="mc-versus"><span>${t}</span><b>${x}</b><b>${y}</b></div>`;
  return `<div class="mc-stats">
    <h3>Comparación deportiva</h3>
    ${line("Histórico","Tú",escape(detail.name.split(/\s+/)[0]))}
    ${line("Salidas",a.starts,b.starts)}${line("Metas",a.finished,b.finished)}
    ${line("Finalización",finish(a),finish(b))}${line("Km GPS",kms(a),kms(b))}
    ${line("Balizas",hits(a),hits(b))}
    ${["Lineal","Libre","Mixta","Score"].map((t,i)=>{const k=["linear","free","mixed","score"][i];return line(t,pct(a.modes[k].finished,a.modes[k].starts),pct(b.modes[k].finished,b.modes[k].starts))}).join("")}
    <p>Porcentaje de carreras finalizadas en cada modalidad.</p>
    <h4>En el mismo recorrido</h4>
    ${m.timed?`<p>Tiempo oficial acumulado en ${m.timed} pruebas comparables, con penalizaciones.</p>${line("Tiempo",hours(m.myTime),hours(m.peerTime))}`:""}
    ${m.scores?`<p>Puntos netos en ${m.scores} pruebas Score comparables.</p>${line("Score",m.myPoints,m.peerPoints)}`:""}
    ${!m.timed&&!m.scores?"<p>Aún no hay resultados comparables. Debéis terminar la misma carrera y recorrido con la misma modalidad y método de fichaje.</p>":""}
    ${btn("summary","Volver al resumen")}
   </div>`;
 }
 let sporting=null;
 async function sports(){
  const u=detail,n=++ticket;
  sporting=null;
  view.innerHTML=`<div class="mc-row">${iconButton("back","Volver")}<h3>Perfil deportivo</h3></div><div class="mc-athlete">${face(u,people.indexOf(u))}<div><strong>${escape(u.name)}</strong><small>${u.username?"@"+escape(u.username):""}</small></div></div>`;
  list.replaceChildren();say("Consultando perfil…");scroll.scrollTop=0;
  try{
   const data=await call({action:"sports",id:u.id,rev:u.rev});
   if(!valid()||n!==ticket)return;
   say("");
   if(data.private){list.innerHTML=blank("safety","Estadísticas privadas","Esta persona todavía no ha activado la visibilidad de sus estadísticas.");return}
   sporting=data;list.innerHTML=profileHTML(data);
  }catch(e){if(valid()&&n===ticket){say(error(e),true);list.innerHTML=btn("reload","Actualizar lista","wide")}}
 }

 function back(){
  if(statsPage){show(detail);return}
  if(tab==="search"&&!finished&&!large&&!confirmAction){change("search");return}
  if(large||confirmAction){show(detail);return}
  detail=null;head();render();say("");scroll.scrollTop=restore;
 }
 async function write(action){
  const u=detail;
  invalidateDirectory();writing=true;++ticket;++serial;const key=action==="pref"?"requests":action==="photoPref"?"friendsPhoto":action==="sportsPref"?"sports":null;const v=key?!settings[key]:null;
  say("Guardando…");notice.scrollIntoView({block:"nearest"});
  d.setAttribute("aria-busy","true");
  try{
   await call(key?{action:"preferences",key,value:v}:{action,id:u.id,rev:u.rev});
   if(!valid())return;
   if(key){settings[key]=v;privacy();say(key==="requests"?(v?"Solicitudes activadas.":"Solicitudes desactivadas."):key==="sports"?"Privacidad deportiva actualizada.":"Privacidad de foto actualizada.");return}
   change(tab,kind,done[action]);if(tab!=="requests"&&tab!=="safety")void status();
  }catch(e){
   if(!valid())return;
   if(key){settings=null;privacy()}
   say(navigator.onLine?error(e):"Sin conexión. No se ha confirmado el cambio.",true);
   list.innerHTML=btn("reload","Actualizar lista","wide");
  }finally{writing=false;d.removeAttribute("aria-busy")}
 }
 d.addEventListener("input",e=>{
  if(!e.target.matches(".mc-search input"))return;
  query=e.target.value;shown=30;scroll.scrollTop=0;filter();
 });
 d.addEventListener("submit",e=>{
  e.preventDefault();if(writing)return;
  query=$("input").value;$("input").blur();shown=30;filter();
 });
 d.addEventListener("mc-incoming",()=>{
  invalidateDirectory();
  if(!detail&&!writing&&((tab==="requests"&&kind==="in")||tab==="search"))void load();
 });
 d.addEventListener("error",e=>{if(e.target.tagName==="IMG"){if(e.target.classList.contains("mc-large"))say("No se pudo cargar la foto.",true);e.target.remove()}},true);
 d.addEventListener("click",e=>{
  const b=e.target.closest("button");if(!b)return;
  const k=b.dataset.do;
  if(k==="close")return stop();
  if(writing||!valid())return;
  if(Object.hasOwn(tabs,k)||k==="safety"){
   if(b.animate&&!matchMedia("(prefers-reduced-motion: reduce)").matches)b.animate([{transform:"scale(1)"},{transform:"scale(.92)"},{transform:"scale(1)"}],{duration:245});
   if(k==="search"&&tab==="search"&&!detail&&pages.size)return;
   change(k);return;
  }
  if(b.dataset.person!=null)return show(people[b.dataset.person]);
  if(b.dataset.photo!=null)return show(people[b.dataset.photo],true);
  if(!k)return;
  if(k==="extend"){shown+=30;render();return}
  if(k==="sports"){statsPage=true;void sports();return}
  if((k==="compare"||k==="summary")&&sporting){
   list.innerHTML=k==="compare"?comparison(sporting):profileHTML(sporting);scroll.scrollTop=0;return;
  }
  if(k==="dm"&&detail?.state==="friend"){const peer=detail.id;stop();openMailbox(services,{peer});return}
  if(k==="guide"){openGuide({topic:"friends",services,valid:()=>d.open&&auth.currentUser?.uid===uid,origin:b});return}
  if(k==="inbox"){stop();openMessages();return}
  if(k==="reload"){invalidateDirectory();change(tab,kind);if(tab!=="safety"&&tab!=="requests")void status();return}
  if(k==="in"||k==="out")return change("requests",k);
  if(k==="more"){b.disabled=true;void load(true).finally(()=>{b.disabled=false});return}
  if(k==="back")return back();
  if(k==="pref"||k==="photoPref"||k==="sportsPref")return void write(k);
  if(k==="confirm")return void write(confirmAction);
  const [cmd,index]=k.split(":");
  if(index!=null)show(people[index]);
  if(["remove","block","decline","unblock"].includes(cmd))return show(detail,false,cmd);
  if(["request","accept","cancel"].includes(cmd))void write(cmd);
 });
 d.addEventListener("cancel",e=>{e.preventDefault();if(detail&&!writing)back();else stop()});
 if(mcOwner!==uid)mcBadge(uid,0);
 document.body.append(d);activeCommunity=d;d.showModal();
 undock=dockCommunityTabs(d,stop,()=>valid()&&!writing);
 const off=onAuthStateChanged(auth,user=>{if(user?.uid!==uid)stop()});
 const visibility=()=>{
  if(!valid()||writing)return;
  if(document.hidden)invalidateDirectory();
  if(document.hidden&&statsPage){++ticket;sporting=null;list.replaceChildren();say("")}
  else if(!document.hidden&&statsPage)void sports();
  else if(!document.hidden&&!detail&&tab==="search")void load();
 };
 document.addEventListener("visibilitychange",visibility);
 window.addEventListener("pagehide",stop);
 d.addEventListener("close",()=>{undock();invalidateDirectory();document.removeEventListener("visibilitychange",visibility);off();++ticket;++serial;window.removeEventListener("pagehide",stop);d.remove();if(activeCommunity===d)activeCommunity=null},{once:true});
 if(startRequests)change("requests");else{change("friends");void status()}
}


// C4 · Los grupos y el soporte siguen usando sus propios servicios e historiales.
const mailPaths={
 friends:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 6 0 0 1 14 0m0-15a3 3 0 0 1 0 6m2 3q4 1 4 6"/>',
 races:'<path d="M5 22V3m0 1c5-5 9 5 15 0v11c-6 5-10-5-15 0"/>',
 org:'<path d="M3 9h5l11-5v16L8 15H3zM6 15l2 6h4l-2-5m12-6v4"/>',
 support:'<path d="M3 15v-3a9 9 0 1 1 18 0v4q0 5-7 5m-6-9H3v6h5zm8 0h5v6h-5z"/>',
 back:'<path d="M20 12H4m7-7-7 7 7 7"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
 send:'<path d="m3 3 18 9-18 9 3-9zm3 9h15"/>',more:'<path stroke-width="3.5" d="M5 12h.1M12 12h.1M19 12h.1"/>',
 refresh:'<path d="M20 4v7h-7M4 20v-7h7M5 8a8 8 0 0 1 14 1M19 16a8 8 0 0 1-14-1"/>'
};
const mailIconFor=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${mailPaths[k]}</svg>`;
function openMailbox(services,initial=null){
 const {auth,callable,raceRooms=[]}=services,uid=auth?.currentUser?.uid;
 if(!uid||document.querySelector("#mtMail[open]"))return;
 const rooms=[...new Map(raceRooms.filter(v=>v?.eventId).map(v=>[v.eventId,v])).values()];
 const dialog=document.createElement("dialog");dialog.id="mtMail";dialog.className="mp-help-dialog";
 dialog.setAttribute("aria-label","Mensajes de MILITOPO");
 const btn=(k,label,icon="")=>`<button type="button" data-mail="${k}"${icon?` aria-label="${label}"`:""}>${icon?mailIconFor(icon):label}</button>`;
 const tabs={friends:"Amigos",races:"Carreras",org:"Organización",support:"Soporte"};
 dialog.innerHTML=`<header>${btn("back","Volver","back")}<div class="dm-head"></div>${btn("refresh","Actualizar","refresh")}${btn("menu","Opciones","more")}${btn("exit","Cerrar","close")}</header>
 <nav>${Object.entries(tabs).map(([k,t])=>`<button type="button" data-mail="${k}">${mailIconFor(k)}${t}</button>`).join("")}</nav>
 <section class="dm-extra" hidden></section><main></main><p role="status"></p>
 <form hidden><textarea rows="1" autocomplete="off" required maxlength="2000" placeholder="Escribe un mensaje…" aria-label="Mensaje privado"></textarea><button type="submit" aria-label="Enviar mensaje">${mailIconFor("send")}</button></form>`;
 document.body.append(dialog);dialog.showModal();
 const $=s=>dialog.querySelector(s),box=$("main"),form=$("form"),input=$("textarea"),menu=$(".dm-extra"),status=$("[role=status]");
 let tab=initial?.event?"org":"friends",target=null,info=null,gen=0,busy=false,writing=false,muted=false,revision=null,earlier=null,pending=null,
     lastRead=0,reading=false,items=[],choices=[],threads=[],admin=false,reporting=false,unreadSupport=false,loadingFriends=false;
 const valid=n=>dialog.open&&uid===auth.currentUser?.uid&&gen===n;
 const api=async(op,options={},n=gen)=>{
  if(!valid(n)||!navigator.onLine)throw Error("Sin conexión. Vuelve a intentarlo con cobertura.");
  const {data}=await callable("militopoCommunity",{action:"dialogs",op,...options});
  if(!valid(n))throw Error("Sesión cerrada.");
  return data;
 };
 const time=t=>new Date(t).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"});
 const stop=()=>dialog.close();
 const off=onAuthStateChanged(auth,u=>{if(u?.uid!==uid)stop()});
 const notice=(t="")=>{status.textContent=t;status.hidden=!t};
 function head(){
  const chat=!!target;
  $('[data-mail=back]').hidden=!chat;
  $('[data-mail=menu]').hidden=!chat||!info;
  $('[data-mail=refresh]').hidden=chat;
  $("nav").hidden=chat;
  $(".dm-head").innerHTML=chat?`<small>${escape(info?.title|| (target.event?"Organización":"Amigos"))} · Privado</small><strong>${escape(info?.name||"Conversación")}</strong>`:'<small>MILITOPO</small><strong>Mensajes</strong>';
  for(const k of Object.keys(tabs)){
   const t=$('[data-mail="'+k+'"]');t.setAttribute("aria-pressed",String(k===tab));
   t.classList.toggle("dm-dot",k==="races"?rooms.some(r=>monitor?.groups.pending(r.eventId)):k==="support"?unreadSupport:threads.some(v=>!v.muted&&v.unread&&(v.event?"org":"friends")===k));
  }
 }
 function failure(e,n){
  if(!valid(n))return;
  if(["functions/permission-denied","functions/unauthenticated","functions/not-found"].includes(e.code)){
   ++gen;threads=[];choices=[];items=[];info=null;busy=false;writing=false;pending=null;input.value="";input.disabled=false;
   menu.hidden=true;form.hidden=true;box.replaceChildren();head();monitor?.refresh(true);
  }
  if(valid(n)&&target&&!info)box.innerHTML=btn("retry","Reintentar");
  notice(e.message||"Conexión interrumpida. Inténtalo otra vez.");
 }
 function row(k,title,sub,icon,v={}){
  const pic=v.photo?`<img src="${escape(v.photo)}" alt="" referrerpolicy="no-referrer" loading="lazy">`:"";
  return `<button type="button" class="dm-row" data-mail="${k}"><i>${mailIconFor(icon)}${pic}</i><span><strong>${escape(title)}</strong><small>${escape(sub)}</small></span><em>${v.at?escape(dayLabel(v.at))+"<br>"+time(v.at):"›"}${v.muted?"<br>Silenciado":""}${v.unread?'<b aria-label="Sin leer"></b>':""}</em></button>`;
 }
 const heading=t=>`<h3>${t}</h3>`;
 function paintList(){
  head();
  const list=threads.map((v,i)=>(v.event?"org":"friends")===tab?row("chat:"+i,v.name,(v.title?v.title+" · ":"")+v.preview,tab,v):"").join("");
  const races=rooms.map((r,i)=>row("race:"+i,r.eventName||r.eventId,tab==="org"?"Escribir en privado al organizador":"Abrir grupo de carrera",tab)).join("");
  if(tab==="friends")box.innerHTML=btn("new","+  Nuevo mensaje")+heading("Conversaciones")+(list||"<p>Elige a un amigo para empezar a hablar.</p>");
  if(tab==="races")box.innerHTML=heading("Grupos de carrera")+(races||"<p>Abre una carrera desde Mis carreras para consultar su grupo.</p>");
  if(tab==="races"){
   box.querySelectorAll(".dm-row").forEach((b,i)=>b.dataset.mailRoom=rooms[i].eventId);
   monitor?.groups.sweep();
  }
  if(tab==="org")box.innerHTML=heading("Mensajes privados")+(list||"<p>Las consultas entre corredor y organizador se guardan aquí.</p>")+(services.manager?"<p>Abre Participantes para escribir a un corredor inscrito.</p>":races?heading("Contactar por carrera")+races:"");
  if(tab==="support")box.innerHTML=heading("Soporte de MILITOPO")+row("legacy","Conversaciones de soporte","Consultar el historial y escribir a administración","support",{unread:unreadSupport})+row("help","Ayuda y contacto","Canales de atención","support")+(admin?row("reports","Denuncias","Revisar solo mensajes denunciados","org"):"");
 }
 // Una sola carga para las cuatro pestañas, limitada a esta ventana y sesión.
 let readingList=null,listTime=0;
 function forgetList(){
  readingList=null;listTime=0;threads=[];choices=[];unreadSupport=admin=false;
 }
 async function fetchThreads(ticket){
  const keep=()=>readingList===ticket&&dialog.open&&auth.currentUser?.uid===uid&&!target&&!loadingFriends;
  let cursor=null,isAdmin=false;
  const seen=new Set(),all=new Map();
  do{
   if(!keep()||!navigator.onLine)throw Error();
   const {data:page}=await callable("militopoCommunity",{action:"dialogs",op:"inbox",cursor});
   if(!keep())return;
   for(const t of page.rows)all.set(t.key,t);
   isAdmin=page.admin;cursor=page.next;
   if(cursor&&seen.has(cursor))throw Error();
   seen.add(cursor);
  }while(cursor);
  threads=Array.from(all.values());admin=isAdmin;listTime=Date.now();
  paintList();
  const {data}=await callable("privateSupport",{action:"unread"});
  if(keep()){unreadSupport=!!data.unread;if(tab==="support")paintList();else head()}
 }
 async function inbox(k=tab,quiet=false,switching=false){
  if(auth.currentUser?.uid!==uid||!dialog.open)return;
  const scroll=quiet?box.scrollTop:0;
  ++gen;tab=k;target=info=pending=null;busy=false;items=[];choices=[];writing=false;loadingFriends=false;reporting=false;
  form.hidden=menu.hidden=true;input.disabled=false;input.value="";
  if(!quiet){notice();paintList();box.scrollTop=0}
  if(readingList||switching&&Date.now()-listTime<10000)return;
  const ticket=readingList={};
  try{
   await fetchThreads(ticket);
   if(readingList===ticket&&quiet)box.scrollTop=scroll;
  }catch(e){
   if(readingList!==ticket||!dialog.open||auth.currentUser?.uid!==uid)return;
   if(["functions/permission-denied","functions/unauthenticated","functions/not-found"].includes(e?.code)){
    forgetList();paintList();monitor?.refresh(true);
    notice("Acceso no disponible. Revisa tu sesión.");
   }else notice("No se pudo actualizar la bandeja. Pulsa actualizar.");
  }finally{if(readingList===ticket)readingList=null}
 }

 async function friends(){
  const n=++gen;readingList=null;listTime=0;loadingFriends=true;notice("Buscando amigos…");box.innerHTML=btn("home","‹ Conversaciones");
  try{
   choices=[];let cursor=null;
   do{
    const {data}=await callable("militopoCommunity",{action:"list",kind:"friend",cursor});
    if(!valid(n))return;
    choices.push(...data.rows);cursor=data.next;
   }while(cursor);
   notice();choices.sort((a,b)=>a.name.localeCompare(b.name,"es"));
   box.insertAdjacentHTML("beforeend",heading("Elegir amigo")+(choices.map((u,i)=>row("friend:"+i,u.name,"@"+u.username,"friends",u)).join("")||"<p>Añade amigos desde Comunidad para poder escribirles.</p>"));
  }catch(e){failure(e,n)}
 }
 function messages(older=false){
  const top=box.scrollTop,h=box.scrollHeight,end=h-top-box.clientHeight<60;
  let day="";
  box.innerHTML=(earlier?btn("older","Mensajes anteriores"):"")+(items.map((m,i)=>{
   const label=dayLabel(m.at),title=day===label?"":`<small class="dm-date">${escape(label)}</small>`;day=label;
   return title+`<article class="${m.mine?"dm-mine":"dm-other"}"><p>${escape(m.text)}</p><time>${time(m.at)}</time>${reporting&&!m.mine?btn("report:"+i,"Denunciar"):""}</article>`;
  }).join("")||"<p>Este chat es privado. Escribe el primer mensaje.</p>");
  box.scrollTop=older?top+box.scrollHeight-h:end||!lastRead?box.scrollHeight:top;
 }
 async function read(){
  const n=gen;
  if(!target||!info||!revision||lastRead>=revision||document.hidden||reading||box.scrollHeight-box.scrollTop-box.clientHeight>18)return;
  const seq=revision;reading=true;
  try{await api("read",{...target,seq},n);if(valid(n)){lastRead=seq;monitor?.refresh(true)}}catch{}finally{if(valid(n))reading=false}
 }
 box.addEventListener("scroll",read,{passive:true});
 async function load(older=false){
  if(!target||busy||writing||document.hidden||!dialog.open)return;
  const n=gen;busy=true;
  try{
   const data=await api("messages",{...target,...(older?{before:earlier}:{revision})},n);
   if(!valid(n))return;
   if(!pending&&!reporting&&!data.unchanged)notice();
   if(data.unchanged){muted=data.muted;void read();return}
   const previous=items;
   if(!older){
    info=data.info;target={key:info.key,peer:info.peer,event:info.event};muted=data.muted;
    revision=data.revision;head();form.hidden=false;
   }
   const rows=data.rows.slice().reverse();
   if(older){items=[...rows,...previous];earlier=data.next}
   else if(previous.length&&rows.some(r=>r.id===previous.at(-1).id)){
    items=[...previous,...rows.filter(v=>v.seq>previous.at(-1).seq)];
   }else{items=rows;earlier=data.next}
   messages(older);void read();
  }catch(e){failure(e,n)}finally{if(valid(n))busy=false}
 }
 function enter(next){
  forgetList();
  ++gen;target=next;info=revision=earlier=pending=null;items=[];lastRead=0;busy=reading=reporting=loadingFriends=false;
  form.hidden=menu.hidden=true;input.value="";box.replaceChildren();notice("Abriendo conversación…");head();void load();
 }
 function options(){
  menu.hidden=false;
  menu.innerHTML=btn("mute",muted?"Activar avisos":"Silenciar avisos")+btn("flag","Denunciar mensaje")+btn("block","Bloquear persona");
 }
 async function action(k,index){
  const n=gen;
  if(k==="reports"){
   const list=await api("reports");
   if(!valid(n))return;
   ++gen;readingList=null;listTime=0;loadingFriends=true;
   box.innerHTML=btn("home","‹ Volver")+heading("Denuncias abiertas")+(list.rows.map(r=>`<article><strong>${escape(r.reason)} · ${escape(r.channel)}</strong><small>Cuenta denunciada · ${escape(r.reported)}</small><p>${escape(r.text)}</p>${btn("done:"+r.id,"Marcar revisada")}</article>`).join("")||"<p>Sin denuncias pendientes.</p>");
  }
  if(k==="done"){await api("resolve",{id:index});if(valid(n))return action("reports")}
  if(k==="mute"){
   const r=await api("mute",{...target,muted:!muted});
   if(!valid(n))return;
   muted=r.muted;menu.hidden=true;notice(muted?"Avisos silenciados.":"Avisos activados.");monitor?.refresh(true);
  }
  if(k==="confirmBlock"){
   await api("block",target);if(valid(n)){threads=[];void inbox();monitor?.refresh(true)}
  }
  if(k==="reason"){
   await api("report",{...target,id:index,reason:menu.querySelector("select").value});
   if(valid(n)){menu.hidden=true;reporting=false;messages();notice("Denuncia enviada a administración.")}
  }
 }
 dialog.addEventListener("error",e=>{if(e.target.tagName==="IMG")e.target.remove()},true);
 dialog.addEventListener("click",e=>{
  const b=e.target.closest("[data-mail]");if(!b)return;
  const [k,i]=b.dataset.mail.split(":");
  if(k==="exit"){if(!writing)stop();return}
  if(writing)return;
  if(Object.hasOwn(tabs,k)){void inbox(k,false,true);return}
  if(["home","refresh","back"].includes(k)){void inbox();return}
  if(k==="new"){void friends();return}
  if(k==="chat"){const {peer,event,key}=threads[i];enter({peer,event,key});return}
  if(k==="friend"){enter({peer:choices[i].id});return}
  if(k==="retry"){void load();return}
  if(k==="race"){
   const r=rooms[i];
   if(tab==="org")enter({event:r.eventId});
   else void openSupport(services,{eventId:r.eventId,name:r.eventName||"Carrera"});return;
  }
  if(k==="help"){openGuide({topic:"chat",services,origin:b,valid:()=>dialog.open&&auth.currentUser?.uid===uid});return}
  if(k==="legacy"){void openSupport({...services,raceRooms:[]},null,"support");return}
  if(k==="older"){void load(true);return}
  if(!info&&k!=="reports"&&k!=="done")return;
  if(k==="menu"){if(reporting){reporting=false;messages()}if(menu.hidden)options();else menu.hidden=true;return}
  if(k==="block"){menu.innerHTML='<p>Se cerrará el contacto privado y se eliminará la amistad si la hay. La inscripción y el grupo de carrera se mantienen.</p>'+btn("confirmBlock","Bloquear")+btn("cancel","Cancelar");return}
  if(k==="flag"){if(!items.some(m=>!m.mine)){menu.hidden=true;notice("Selecciona una conversación con mensajes recibidos o carga los anteriores.");return}reporting=true;messages();menu.innerHTML='<p>Selecciona un mensaje recibido. Solo se enviará ese mensaje a administración.</p>'+btn("cancel","Cancelar");return}
  if(k==="report"){menu.hidden=false;menu.innerHTML='<select aria-label="Motivo"><option>Acoso</option><option>Spam</option><option>Contenido inapropiado</option><option>Otro</option></select>'+btn("reason:"+items[i].id,"Confirmar denuncia")+btn("cancel","Cancelar");return}
  if(k==="cancel"){reporting=false;menu.hidden=true;messages();return}
  const nForButton=gen;b.disabled=true;void action(k,i).catch(err=>failure(err,nForButton)).finally(()=>b.disabled=false);
 });
 form.onsubmit=async e=>{
  e.preventDefault();
  const text=input.value.trim(),n=gen;if(!info||writing||!text)return;
  if(!pending||pending.text!==text)pending={id:crypto.randomUUID(),text};
  writing=true;input.disabled=true;notice("Enviando…");
  try{
   await api("send",{...target,...pending});
   if(!valid(n))return;
   pending=null;input.value="";notice();box.scrollTop=box.scrollHeight;
  }catch(e){failure(e,n);if(valid(n))notice("Envío sin confirmar. Pulsa enviar para reintentar sin duplicarlo.")}
  finally{if(valid(n)){writing=false;input.disabled=false;if(!pending)void load()}}
 };
 dialog.addEventListener("cancel",e=>{if(writing)e.preventDefault()});
 const resize=()=>{
  if(!dialog.open)return;
  const vv=window.visualViewport;
  const bottom=box.scrollHeight-box.scrollTop-box.clientHeight<60;
  if(vv&&matchMedia("(max-width:600px)").matches&&vv.scale===1){
   dialog.style.height=vv.height+"px";dialog.style.top=vv.offsetTop+"px";
  }else{dialog.style.height=dialog.style.top=""}
  if(bottom)box.scrollTop=box.scrollHeight;
 };
 window.visualViewport?.addEventListener("resize",resize);resize();
 const refresh=()=>{if(navigator.onLine&&!document.hidden&&!current?.open&&!writing){if(target){if(info||box.querySelector("[data-mail=retry]"))void load()}else if(!loadingFriends)void inbox(tab,true)}};
 const timer=setInterval(()=>{if(target)refresh()},12000);
 const listTimer=setInterval(()=>{if(!target)refresh()},30000);
 document.addEventListener("visibilitychange",refresh);window.addEventListener("online",refresh);window.addEventListener("pagehide",stop);
 dialog.addEventListener("close",()=>{++gen;forgetList();clearInterval(timer);clearInterval(listTimer);window.visualViewport?.removeEventListener("resize",resize);off();document.removeEventListener("visibilitychange",refresh);window.removeEventListener("online",refresh);window.removeEventListener("pagehide",stop);dialog.remove();monitor?.refresh(true)},{once:true});
 if(initial)enter(initial);else void inbox();
}
export {openMailbox};



// C5 · Guías locales. La consulta no guarda cambios ni inicia acciones de carrera.
// En cada versión, revisar las guías, búsquedas y accesos de las funciones modificadas.
const guideTopics=[
 ["signup","Cuenta y privacidad","Crea una cuenta y revisa las condiciones","eliminar cuenta solicitar baja borrar cuenta supresión reducir movimiento transiciones alta crear cuenta registro condiciones de uso privacidad protección datos responsable edad 18 años mayor correo verificación GPS cámara aceptación guardar copia TXT baja derechos",[
  "En Crear cuenta, revisa el nombre, el usuario y el correo. El alta es gratuita para mayores de 18 años. Necesitas conexión para registrar la cuenta.",
  "Antes de enviar el formulario puedes desplegar Condiciones de uso e Información de privacidad. Guardar una copia en TXT incluye ambos textos y su versión, sin tus credenciales.",
  "Marca tú mismo la aceptación de las condiciones y la confirmación de edad. Si cambias el correo o el usuario, vuelve a confirmarlas. Recibir la información de privacidad no activa el GPS ni la cámara.",
  "Si ves Registro pendiente, mantén la pantalla abierta y pulsa Reintentar registro al recuperar la conexión. Tras completar el alta, abre el enlace que llega a tu correo y vuelve para pulsar Ya lo he verificado. Si ya tenías cuenta, usa Entrar.",
  "Desde Perfil → Datos o Mis datos puedes solicitar la eliminación de tu cuenta. También puedes hacerlo aquí. Revisa la información antes de enviar la solicitud. El equipo de soporte debe tramitarla.",
  "Para evitar las animaciones de inicio y del selector, activa Reducir movimiento o Quitar animaciones en los ajustes de accesibilidad del teléfono.",
  "Para consultas sobre tus datos o para pedir la baja, escribe a Juanka.hf.24@gmail.com sin incluir contraseñas. En Comunidad puedes gestionar la visibilidad de tus estadísticas."]],
 ["alerts","Avisos","Controla tus avisos","punto 3 sin recibir Firebase vinculación Android silencio bloqueo vibración punto amarillo barra inferior campana ajustes notificaciones silenciar privacidad privados solicitudes invitaciones grupos resultados mensajes soporte pendientes todos android",[
  "Comprueba los avisos con dos cuentas distintas y ambos móviles con internet. En la APK, Campana → Ajustes → Enviar prueba solo comprueba la conexión. Después bloquea el móvil y envía desde la otra cuenta un privado nuevo sin silenciar. Las invitaciones nuevas y el chat de carrera tienen su propio aviso.",
  "La bandeja puede actualizarse al abrir la app aunque Android no haya mostrado una notificación. Comprueba los canales, el sonido y la vibración del teléfono. Para el chat de carrera, confirma antes la plaza del corredor.",
  "Abre la campana junto a Ayuda. Pendientes reúne solicitudes, invitaciones nuevas, conversaciones sin leer y cambios de carrera. Todos incluye también avisos silenciados desde Ajustes y resultados recientes.",
  "Toca un aviso para ir a su apartado. Abrir la bandeja no acepta plazas ni lee mensajes. Marcar los cambios de carrera como vistos solo afecta al directo y los resultados de esta bandeja.",
  "En Ajustes elige qué activa la campana para tu cuenta en este dispositivo. Los indicadores originales se conservan. Si silencias un chat privado desde Chat, se excluye también de Todos.",
  "El punto amarillo de Comunidad indica mensajes sin leer. Sigue Comunidad → Mensajes → Abrir conversaciones. El número indica solicitudes de amistad. Al volver a Correr se revisan los avisos de tu cuenta con conexión.",
  "En los avisos privados verás quién te escribe y en qué conversación. Para leer el texto abre ese hilo. Si no aparece, pulsa Actualizar y comprueba la conexión o los permisos.",
  "Los datos de carrera dependen del modo y de las carreras cargadas. Consulta las invitaciones en Correr. Para grupos antiguos entra en Chat → Carreras. Actualizar revisa mensajes y solicitudes con conexión. Los avisos aquí son internos y requieren la app abierta."]],

 ["type","01 · Tipo","Elige cómo se compite","modalidad orden lineal libre mixta score gps qr tarjeta pinzas",[
  "Elige Lineal para seguir una secuencia u Orden libre para visitar todas las balizas asignadas en cualquier orden.",
  "En Score el corredor elige qué balizas visitar para sumar puntos. En Mixta completa los bloques en orden y respeta el tipo de cada bloque.",
  "Elige Móvil para fichar por GPS o QR. Los dibujos de las pinzas son provisionales. Comprueba las perforaciones reales antes de usar este sistema en competición."]],
 ["data","02 · Datos","Nombre y plazas","capacidad cupo descripción participantes",[
  "Escribe un nombre de al menos tres caracteres. Añade una descripción si quieres dar indicaciones al corredor.",
  "Indica las plazas previstas. La capacidad también limita el número de recorridos que puedes crear en el paso 7."]],
 ["map","03 · Plano","Elige la zona y la cartografía","papel encuadre cartografía escala mapa kmz geotiff zona ign mapant ortofoto",[
  "Indica el total de balizas. Elige una capa. En Plano orientación puedes cargar un GeoTIFF o KMZ o elegir uno de la lista. Toca el mapa para fijar la zona de trabajo.",
  "Pulsa la diana para acercarte a tu ubicación. En esta vista verás también los controles que ya hayas colocado.",
  "La escala y la visibilidad del PDF se eligen en el paso 6, después de colocar los puntos."]],
 ["time","04 · Horario","Programa la carrera","inicio final fecha duración hora penalización desempate score",[
  "Marca el inicio y un final posterior. Comprueba también el día si la actividad termina de madrugada.",
  "En Score revisa el límite de tiempo, la penalización por minuto y el criterio de desempate.",
  "La hora programada informa a los corredores. No sustituye la orden de inicio del organizador."]],
 ["place","05 · Ubicación","Fija el punto de encuentro","salida llegar dirección marcador localización",[
  "Busca el lugar con su municipio o pulsa Ajustar punto exacto. Sitúa el marcador donde debe reunirse el grupo y confirma el punto.",
  "El punto de encuentro sirve para llegar a la actividad. La salida deportiva se coloca en el paso 6.",
  "Pulsa Continuar para guardar el punto de encuentro y pasar a los controles. Comprueba el estado de sincronización antes de cambiar de dispositivo."]],
 ["points","06 · Colocación","Coloca los controles","balizas coordenadas plano capas progreso pendientes ign mapant aéreo limite borde salida meta llegada atak pinzas puntos score",[
  "Selecciona la salida, cada baliza y la meta. Toca el mapa o utiliza la opción de coordenadas. Comprueba que cada punto queda en su sitio.",
  "El contador muestra las balizas colocadas y las que faltan. Salida y llegada tienen sus propias marcas. Pulsa un código para seleccionar el punto.",
  "El botón de capas del mapa cambia entre IGN, Aéreo, MAPANT y el plano que hayas elegido en el paso 3. Solo cambia el fondo de Colocación. Conserva el plano de impresión.",
  "Entra en Fichas IOF y confirma los puntos. Después, en Plano PDF elige la escala y comprueba la propuesta centrada en los controles. Si ya tenías un borde guardado, se conserva. Centrar en controles propone uno nuevo.",
  "Pulsa Usar este encuadre o Ajustar borde. Arrastra la cruz y guarda el encuadre. El zoom mueve la vista y la escala cambia el terreno impreso. Imprime al 100 %.",
  "Después, en Editar visibilidad del plano, pinta o revela el fondo y guarda el plano. Puedes arrastrar los puntos azules de un polígono. Continúa a Recorridos.",
  "Revisa el borde del PDF. Si una baliza queda fuera, corrige el punto o abre Plano PDF en el paso 6 para cambiar el encuadre. Continuar igualmente no modifica el PDF.",
  "En Score revisa los puntos por baliza. Con pinzas asigna las marcas. Pulsa Continuar a IOF para revisar las fichas."]],
 ["iof","06 · Descripciones IOF","Confirma cada ficha","iof símbolos croquis c d e f g h flecha situación pendiente pinza vista previa ampliar tabla PDF medidas norte flecha cruce claro depresión al pie",[
  "Comprueba el punto seleccionado. D identifica el elemento. G indica dónde está la baliza respecto a ese elemento. Usa los demás campos cuando correspondan.",
  "La vista previa usa los mismos símbolos que el PDF. En C puedes comprobar la dirección de la flecha y en G la posición del punto respecto al elemento. Pulsa Ampliar para ver las columnas A–D y E–H en dos filas. El símbolo Foso / Hoyo de la columna D se muestra reducido también en el PDF. En Score, la primera columna muestra los puntos asignados. El orden de paso se determina al crear el recorrido. Revisa los símbolos y pulsa Confirmar. Cambiar de punto por sí solo no confirma la ficha.",
  "Sigue el contador hasta completar las pendientes. Si el punto está mal situado, vuelve a Colocación. Al terminar, pulsa Ir al plano PDF."]],
 ["routes","07 · Recorridos","Construye cada recorrido","ruta r01 quitado actualizar guardar restaurar balizas bloques mixta",[
  "Indica cuántos recorridos necesitas y cuántas balizas tendrá cada uno. Selecciona un recorrido y toca las balizas en el plano o la lista.",
  "En Lineal importa el orden. En Mixta selecciona primero el bloque que quieres editar. En Libre y Score importa qué balizas asignas.",
  "Pulsa Guardar recorrido o Actualizar recorrido. Si quitas una baliza, completa la selección o usa Restaurar guardado para descartar esa edición."]],
 ["path","08 · Itinerario","Traza el itinerario lineal","lineal recorrido distancia real camino ruta",[
  "Elige el recorrido. La línea directa es el punto de partida. Ajusta el trazado sobre el mapa para que siga el camino previsto.",
  "Guarda el itinerario de cada recorrido. Si has cambiado las balizas del paso 7, vuelve a comprobar el trazado."]],
 ["review","08 · Revisión","Revisa la modalidad","libre mixta bloques orden score puntos itinerario",[
  "En Orden libre se visitan todas las balizas asignadas sin una secuencia fija. En Score comprueba sus valores y recuerda que hay que validar la llegada.",
  "En Mixta revisa el orden de los bloques. Las líneas solo indican tramos lineales. Si el primer bloque es lineal, enlaza con la salida. Si el último es lineal, enlaza con la meta.",
  "Si hay un error de selección, corrígelo y actualiza el recorrido en el paso 7."]],
 ["publish","09 · Preflight","Revisa antes de publicar","publicación pendiente bloqueo error invitar cierre sincronización Firebase guardar borrador",[
  "Comprueba los requisitos. Corregir te lleva al paso correspondiente. Revisa también los avisos del encuadre aunque puedas continuar.",
  "Pulsa Publicar carrera una vez con conexión. Si queda un guardado, espera la confirmación de Firebase. Ante un conflicto, compara las versiones antes de continuar.",
  "Confirma para bloquear el diseño y habilitar invitaciones. La salida sigue pendiente. Tanto Quizás más tarde como la X de Montaje y recogida te llevan a los ocho apartados de Gestionar carrera."]],
 ["organize","Organizar","Prepara tu carrera","crear asistente centro gestionar borradores guardar salir sincronización pendiente conexión permisos reintentar Firebase eliminar borrar carrera ubicación ajustar borde PDF biblioteca plano KMZ GeoTIFF polígono vértices pinzas",[
  "En Inicio verás Carrera actual. Abre Gestionar carrera para consultar sus opciones o continúa el asistente si es un borrador.",
  "Usa la barra inferior para ir a Carreras, Comunidad o Perfil. En Carreras pulsa Crear nueva carrera o abre una guardada. En cada paso del asistente, Ayuda te indica qué falta.",
  "La carrera se guarda en este dispositivo. Tras editar o continuar, espera a ver Guardado en Firebase. El asistente reintenta al recuperar la conexión o reabrir el borrador. Espera la confirmación de Firebase antes de cambiar de móvil.",
  "En Plano, toca Plano orientación para buscar en MILITOPO o en este dispositivo, o importar un GeoTIFF o KMZ. La diana del mapa usa tu ubicación. En el paso 6, coloca los controles y confirma las fichas IOF antes de ajustar el plano PDF.",
  "En Plano del corredor, elige Polígono y arrastra los puntos azules para corregirlos. Termina el polígono, revisa la vista y guarda el plano.",
  "En Carreras, Eliminar carrera borra también resultados y trazas para todos. Es irreversible. Solo el titular o el súper administrador puede hacerlo y nunca en directo. Si hay un corte, revisa la eliminación pendiente.",
  "Los dibujos de las pinzas son de ensayo. Falta cotejarlos con las perforaciones reales.",
  "Guarda cada recorrido y usa Guardar y salir para retomar el trabajo. Si sigue pendiente, conserva los datos y pulsa Reintentar sincronización con internet. Si las versiones no coinciden, usa Comparar versiones. Volver conserva tu borrador. Reemplaza el diseño en la nube solo si los datos de este dispositivo son los correctos.",
  "Una vez publicada, invita a los corredores desde Gestionar carrera y revisa las plazas antes del cierre."]],
 ["supervision","Administración · Carreras","Supervisa una carrera de otro organizador","súper administrador ficha de supervisión clasificación recorrido dorsal controles balizas tarjeta resultado mediana puntos GPS provisional abrir reutilizar",[
  "Desde Organizar → Perfil → Usuarios → Carreras, toca el nombre o la tarjeta. La X conserva los filtros de la lista. La flecha circular actualiza la consulta sin cambiar la carrera abierta.",
  "Necesitas conexión para actualizar los datos y abrir o reutilizar una carrera. Resumen muestra la configuración y las plazas previstas. Recorridos incluye las balizas del diseño y un acceso a los puestos de cada recorrido con resultados.",
  "En Resultados filtra por recorrido. La tasa divide las llegadas completadas entre las salidas registradas. La media y la mediana usan finalistas con tiempo oficial. El GPS suma solo las distancias guardadas.",
  "Clasificación conserva los puestos del servidor. Si no hay puesto general, elige un recorrido. Busca por participante y toca su fila para ver tiempos y controles. Durante el directo los resultados son provisionales.",
  "Abrir carrera cambia la carrera de trabajo tras confirmar. Reutilizar crea una copia independiente sin participantes ni resultados. No está disponible en directo."]],
 ["organizerProfile","Organizar · Perfil","Consulta tu perfil y tus estadísticas","perfil de usuario controles por salida tasa de finalización correo verificado último acceso supervisión global ficha de carrera clasificación por recorrido dorsal tiempos mediana resultados provisionales salidas reutilizar buscar carrera ID organizador ficha contador estado barra inferior mi perfil datos editar foto organización rendimiento usuarios roles administración insignia cambiar permisos ficha corredor organizador bandera corona chat filtros",[
  "Pulsa Perfil en la barra inferior. En Mis datos puedes editar tu información y consultar tu foto. Para cargar y guardar los cambios necesitas conexión.",
  "Organización muestra tu actividad y permite abrir las carreras. Rendimiento reúne tus estadísticas deportivas y el acceso al perfil de corredor.",
  "Como súper administrador, abre Usuarios → Carreras. Filtra por estado, busca por nombre, ID u organizador y toca la tarjeta para ver su ficha de supervisión. La X vuelve al mismo listado. Cargar carrera abre el listado de Organizar.",
  "Resumen muestra diseño y organizador. Recorridos permite consultar las balizas y abrir la clasificación de cada trazado. Pulsa la flecha circular para actualizar la ficha.",
  "En Resultados, la tasa de finalización solo cuenta las salidas registradas. La media y la mediana usan finalistas con tiempo oficial. En Clasificación, filtra por recorrido, busca por nombre, usuario o dorsal y toca la fila para ver los detalles. En directo, los datos son provisionales.",
  "Consultar la ficha mantiene tu carrera actual. Abrir carrera pide confirmación antes de cargarla. Reutilizar crea un borrador independiente sin participantes ni resultados y permanece bloqueado durante el directo.",
  "Usuarios y roles solo aparece para el súper administrador. Pulsa un contador para filtrar o busca por nombre, usuario o correo. La flecha circular junto a la lupa actualiza usuarios y carreras. Toca la fila para abrir la ficha, la foto para ampliarla o el bocadillo para iniciar un chat.",
  "En la ficha, Mensaje privado abre el chat y la X vuelve a la lista. Verás primero la actividad del rol principal. La tasa de finalización y la media de controles por salida usan solo carreras iniciadas. Sin salidas, el promedio aparece sin valor.",
  "La figura verde identifica al corredor, la bandera dorada al organizador y la corona violeta al súper administrador. Para cambiar el rol de otra persona, pulsa su insignia, elige el nuevo rol, pulsa Aplicar y confirma. Necesitas conexión. Tu propio rol está bloqueado."]],
 ["calendar","Mis carreras","Abre o reutiliza un diseño","estados colores borrador preparada publicada en directo finalizada organizador catálogo compartido plano recorridos duplicar crear nueva carrera calendario barra inferior",[
  "En Mis carreras verás el nombre a la izquierda y el estado arriba a la derecha. Cada etiqueta tiene el mismo color que en supervisión. El lila identifica un borrador, el turquesa una carrera preparada, el dorado una publicada, el verde una en directo y el coral una finalizada.",
  "En la barra inferior pulsa Carreras. Arriba tienes Crear nueva carrera. Si eres súper administrador, la lista se llama Todas las carreras.",
  "Busca por nombre, modalidad o fichaje. Usa el filtro de estado para localizar borradores. Abrir recupera la carrera seleccionada.",
  "Para trabajar sobre otro diseño, utiliza la opción de reutilizar o entra en Planos y recorridos compartidos. Revisa el plano, la fecha y las plazas de tu nueva carrera."]],
 ["manage","Gestionar carrera","De la publicación a los resultados","sincronización automática del trazado GPS histórico ruta cola verificada LIVE reiniciar turnos ampliar horario escalonada simultánea llegada GPS sin cobertura sincronización iniciar carrera inicio live tiempo oficial cronómetro meta ordenar columnas organizador inscripciones turnos descarga cierre live seguimiento incidencias tabla traza autorizar salidas clasificación revisiones análisis comparador ampliar mapa sincronización tiempo real hora real saltar 10 segundos reproductor GPS velocidad x20 20x",[
  "Confirma que la carrera seleccionada es la correcta y está publicada. En Participantes puedes invitar y revisar las plazas.",
  "Al cerrar las inscripciones se bloquean las invitaciones pendientes. Después prepara los turnos si corresponden y descarga el paquete.",
  "En 04, antes de iniciar la carrera, cambia a simultánea o escalonada y genera la parrilla. Si quedan turnos fuera del horario, confirma la ampliación al guardar. Reiniciar turnos conserva la asistencia y quita las horas al guardar.",
  "La autorización puede concederse directamente o en respuesta a una solicitud. Con la salida autorizada espera tu turno y comprueba el GPS.",
  "Al terminar, la ruta se sincroniza automáticamente. Si falta conexión, se guarda en el móvil y el envío se reanuda al volver la red o al abrir MILITOPO con la misma cuenta.",
  "Los tiempos y el trazado se confirman por separado. Conserva los datos de la aplicación y no desinstales mientras se sincroniza.",
  "Una vez verificada la ruta del corredor, abre Resultados, pulsa Actualizar y vuelve al análisis para reproducir los tramos disponibles.",
  "Con móvil, abre 06 · Iniciar carrera y LIVE. Pulsa Iniciar carrera y confirma después de las comprobaciones. Autoriza las salidas cuando corresponda. Con pinzas usa Control de meta y prepara las tarjetas.",
  "Los botones de gestión se distinguen por el color. El candado indica que el paso está bloqueado. La tabla de seguimiento se desliza horizontalmente con la columna Participante.",
  "En la tabla LIVE toca una cabecera para ordenar. Al cambiar una posición, las otras filas conservan sus datos. El tiempo oficial confirmado en meta permanece fijo mientras siguen los demás.",
  "En Live usa los accesos a mapa y tabla. Si están habilitados, también verás incidencias y autorizaciones de salida. Selecciona un corredor para ver su traza.",
  "Resultados reúne resultados, clasificación y revisiones. Desliza la tabla para ver las columnas y elige General o un recorrido en Clasificación. Excel y PDF se habilitan al finalizar.",
  "En Análisis, si la carrera admite GPS, abre Reproductor y elige hasta diez participantes. Puedes comparar desde cero o por hora real. Pulsa Ampliar mapa y reproducir para ver la comparación a pantalla completa.",
  "En ambos reproductores de Análisis usa las flechas de 10 segundos, el botón central para reproducir o pausar y el selector de velocidad hasta 20×. Reiniciar vuelve al principio. Los cortes de GPS no suman distancia en el visor ampliado."]],
 ["invite","Participantes · Invitar","Envía invitaciones","amigos todos plazas compartir enlace buscar revocar",[
  "Selecciona personas desde Mis amigos o Todos. Puedes combinar los dos grupos y buscar por parte del nombre o usuario.",
  "Revisa Para invitar antes de enviar. Las pendientes reducen el margen disponible. La plaza se asigna al aceptar.",
  "En Seguimiento filtra las respuestas. Para usar un enlace despliega Enlace de inscripción y plano PDF."]],
 ["roster","Participantes · Lista y cierre","Comprueba las plazas","inscripciones confirmados pendientes mensaje recorrido bloqueo",[
  "Busca por nombre, plaza o recorrido y comprueba las asignaciones. Si eres el propietario puedes pulsar Mensaje para hablar en privado con un inscrito.",
  "Mis pendientes cuenta tus invitaciones aún sin responder. Los confirmados corresponden a la carrera.",
  "Al cerrar ya no se podrá añadir ni retirar corredores y las invitaciones pendientes dejarán de ser válidas. Revisa el resumen antes de confirmar."]],
 ["print","Material","Plano y tarjeta de pinzas","pdf imprimir escala reserva casillas recortar tijeras iof zip",[
  "Después de cerrar participantes descarga el paquete. Comprueba que el nombre y el recorrido coinciden en el plano y la tarjeta.",
  "Imprime al 100 % o tamaño real, sin ajustar a página. Comprueba una distancia conocida en papel antes de hacer copias. Un centímetro equivale a 75 m a 1:7.500 y a 100 m a 1:10.000.",
  "Corta por la línea discontinua. Conserva las reservas de la tarjeta y evita utilizar las casillas anuladas."]],
 ["field","Montaje y recogida","Localiza cada baliza","organizador gps centrar mapa colocada recoger flecha rumbo dirección movimiento",[
  "En Montaje y recogida abre el mapa y la lista. Verifica la pestaña activa antes de marcar puntos.",
  "Permite la ubicación y pulsa la diana para seguir tu posición. El rombo marca tu ubicación hasta obtener rumbo. Al caminar, la flecha azul indica tu avance. La línea discontinua guía al destino. Selecciona la baliza en la lista o en el plano y registra la acción cuando la hayas realizado."]],
 ["run","Correr","Prepara tu próxima carrera","inicio corredor entrar invitación activa barra inferior perfil",[
  "Desde Inicio usa la barra inferior para abrir Carreras, Comunidad o Perfil. La barra sigue disponible dentro de Comunidad.",
  "Abre Carreras y revisa Invitaciones. Cuando aceptes una plaza, entra en Activas y comprueba el horario, el punto de encuentro y tu recorrido.",
  "Antes de salir revisa el método de fichaje. Si usas móvil, permite la ubicación y comprueba el acceso a la carrera con cobertura."]],
 ["invites","Carreras · Invitaciones","Acepta una plaza","corredor solicitud participar rechazar aceptar contador aviso pendientes nuevas",[
  "El contador de Invitaciones muestra las pendientes. El color naranja indica que hay alguna nueva. Al entrar se apaga el aviso y el total sigue visible.",
  "Revisa el nombre de la carrera y pulsa Aceptar o Rechazar. Confirma la decisión. No necesitas ser amigo del organizador.",
  "Comprueba que aparece en Activas. Si la lista ya se cerró o no quedan plazas, consulta al organizador."]],
 ["active","Carreras · Activas","Comprueba tu inscripción","cancelar mi plaza salir baja abandonar contacto activas bandera recorrido controles",[
  "En Activas, la bandera identifica las carreras en las que tienes plaza. Comprueba el estado, la plaza y el recorrido antes de entrar.",
  "Usa Ver detalles para consultar el punto de encuentro y tu recorrido. En Chat puedes abrir el grupo de la carrera o escribir en privado desde Organización.",
  "Si no puedes asistir, busca Cancelar mi plaza debajo de Ver detalles. Revisa la carrera antes de confirmar. Si el cierre impide cancelar, avisa al organizador."]],
 ["gps","En carrera","Ficha con GPS o QR","envío automático móvil señal ubicación pitido pantalla bloqueada modo avión sin conexión cronómetro progreso tiempo oficial baliza penalización escanear QR ver recorrido",[
  "Consulta el sistema de fichaje de la carrera. Con móvil permite la ubicación precisa. En la web mantén MILITOPO visible y la pantalla encendida. En la APK espera al aviso «Puedes bloquear la pantalla» antes de bloquear Android.",
  "Al iniciar, consulta el tiempo oficial y el progreso. La tarjeta central muestra la siguiente baliza o las opciones de tu modalidad. Ver recorrido abre los datos del recorrido asignado.",
  "Acércate a la baliza. Comprueba que el control queda registrado. Usa el QR si está disponible y respeta el orden de tu modalidad.",
  "Al volver la conexión se envían automáticamente los fichajes y la ruta. El resultado y el recorrido se confirman por separado. Si se cierra MILITOPO, vuelve a abrirlo con la misma cuenta en ese dispositivo."]],
 ["history","Histórico y perfil","Revisa tus resultados","sincronización automática del trazado GPS cola puntos pendientes sin cobertura tiempo confirmado buscador buscar filtros nombre recorrido modalidad código incompletas no salió datos editar foto resumen rendimiento estadísticas racha salidas recientes finalizadas controles histórico récords tiempos puntos distancia reclamación pestañas barra clasificación recorrido velocidad reproductor GPS x20 20x tramos balizas retroceder avanzar 10 segundos capas MapAnt IGN aéreo encuadrar plano reiniciar",[
  "Los puestos de las carreras se consultan al acercarte a cada tarjeta. Con conexión, vuelve a entrar en Histórico para reintentar si indica No disponible.",
  "En Histórico puedes buscar por nombre, código de carrera, recorrido o modalidad entre los resultados cargados. Los cuatro filtros cuentan las coincidencias. La X borra el texto y Todas reúne los estados.",
  "En Carreras → Histórico abre Ver resultado con conexión. La barra muestra Resumen y Clasificación. Si tomaste la salida, también verás Tramos y Balizas con móvil o Tarjeta con pinzas.",
  "En Clasificación elige General o un recorrido. Desliza la fila si hay más recorridos. Puedes desplazar la tabla para consultar todas las columnas.",
  "Al terminar, la ruta se sincroniza automáticamente. Si falta conexión, se guarda en el móvil y el envío se reanuda al volver la red o al abrir MILITOPO con la misma cuenta.",
  "Las lecturas del sensor y los puntos de la ruta pueden diferir. El reproductor necesita posiciones seguidas. Conserva la aplicación y sus datos hasta comprobar la ruta.",
  "Si hay trazado, toca Reproducir GPS en Histórico, abre el mapa desde Resumen o elige Ver tramo en Tramos. En la carrera completa puedes tocar una baliza para ir al inicio de su tramo.",
  "El botón central reproduce o pausa. Las flechas de 10 saltan diez segundos de carrera incluso a 20×. Arrastra la barra para pausar en un instante o pulsa Reiniciar para volver al principio.",
  "Capas permite elegir MapAnt, IGN, Aéreo o el plano de carrera si está disponible. Encuadrar, arriba a la derecha, vuelve a mostrar el recorrido completo. Sin señal GPS indica un intervalo sin posición registrada.",
  "En Perfil, Datos reúne tu foto y la edición de tu información. Resumen muestra tus totales deportivos. Para ver tus carreras organizadas cambia a Organizar y abre Perfil y Organización.",
  "En Rendimiento, las últimas diez salidas aparecen de izquierda a derecha, con la más reciente a la derecha. Una marca verde indica una finalizada y una raya naranja una incompleta.",
  "Racha actual cuenta las últimas salidas consecutivas finalizadas. Mejor racha es la serie más larga en el histórico disponible, de hasta 200 resultados. Las incompletas cortan la racha. Si no saliste, esa carrera se omite. Compara resultados de una misma modalidad y tipo de fichaje."]],
 ["friends","Comunidad","Encuentra a tus amigos","buscar nombre amistad privacidad perfil privado cerrar ficha volver solicitudes bloqueo barra inferior fija",[
  "Busca por una parte del nombre, apellido o usuario. Toca la ficha para enviar una solicitud o pulsa Amigo en una amistad aceptada.",
  "La X de la ficha privada vuelve a la lista. La X de la cabecera cierra Comunidad y recupera la pantalla anterior.",
  "En Correr y Organizar puedes pasar directamente de Comunidad a Inicio, Carreras o Perfil desde la barra inferior. Para consultar amigos y mensajes necesitas conexión.",
  "Si vuelves enseguida a Buscar, puedes ver la lista reciente. Pulsa Actualizar lista para consultar los últimos cambios.",
  "Revisa Solicitudes para aceptar o rechazar. En privacidad puedes gestionar los bloqueos y la visibilidad de tus datos deportivos."]],
 ["chat","Mensajes","Elige la conversación correcta","chat privado soporte organización denunciar grupo silenciar acceso permisos actualizar",[
  "Pulsa Chat de la carrera para abrir el grupo con conexión. El punto amarillo indica mensajes sin leer.",
  "Usa Amigos para hablar en privado y Carreras para los grupos. En Organización están los mensajes privados sobre una inscripción. Soporte conecta con administración.",
  "Puedes cambiar de pestaña sin esperar a que termine la carga. Para pedir la lista más reciente, pulsa Actualizar. Una cuenta suspendida o una amistad que ya no existe pueden dejar de aparecer.",
  "En un privado abre las opciones para silenciar avisos, bloquear o denunciar un mensaje recibido. Bloquear no cancela la plaza ni te saca del grupo."]],
 ["update","Aplicación","Actualiza sin perder trabajo","hola bienvenida nombre entrar orientación transición teclado parpadeo logo movimiento pwa versión caché iPhone conexión pendiente borrador cerrar sesión salir cambiar cuenta",[
  "Termina la carrera o guarda el borrador. Espera a que se sincronicen los cambios antes de actualizar.",
  "Al iniciar sesión, el teclado se cierra antes del saludo. Si aparece «Entrar en Orientación», pulsa una sola vez. Si tienes acceso a ambos modos, elige Correr u Organizar. El ajuste Reducir movimiento acorta la entrada.",
  "Al cerrar sesión verás el logo y «Cerrando sesión». Espera hasta que aparezca la pantalla para iniciar sesión o crear una cuenta.",
  "Con cobertura pulsa Actualizar cuando esté disponible. Comprueba la versión al volver a entrar. Si sigue pendiente, conserva la aplicación y apunta la versión y el aviso para soporte."]]
];

const hcArt={
 book:"M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14",
 now:"M12 2a10 10 0 1 1-.01 0M16 8l-2.5 5.5L8 16l2.5-5.5Z",
 chat:"M4 17a8 8 0 0 1-2-5c0-5 4-9 10-9s10 4 10 9-4 9-10 9a12 12 0 0 1-5-1l-5 2zM8 10h8m-8 4h5",
 close:"M6 6l12 12M6 18 18 6",go:"M5 12h14m-6-6 6 6-6 6",back:"M19 12H5m6-6-6 6 6 6",
 search:"M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2 6 6 6",
 help:"M12 2a10 10 0 1 1-.01 0M9 9a3 3 0 1 1 5 2.2q-2 1.2-2 2.8m0 3h.01"
};
const hcIcon=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${hcArt[k]}"/></svg>`;
const hcNorm=x=>String(x).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^\p{L}\d]+/gu," ").trim();
const hcFind=k=>guideTopics.find(a=>a[0]===k);
export function openGuide({topic="run",services=null,getServices=null,context=null,valid=()=>true,origin=document.activeElement}={}){
 if(!valid()||document.getElementById("mtGuide"))return;
 const initial=hcFind(topic)||hcFind("run"),dialog=document.createElement("dialog");
 const el=s=>dialog.querySelector(s),esc=escape;
 dialog.id="mtGuide";dialog.setAttribute("aria-labelledby","hc-title");
 dialog.innerHTML=`<header><div class="hc-mark">${hcIcon("now")}</div><div><small>MILITOPO</small><h2 id="hc-title">Centro de ayuda</h2></div><button type="button" aria-label="Cerrar ayuda" data-hc="exit" autofocus>${hcIcon("close")}</button></header>
 <nav aria-label="Apartados de ayuda">${[["now","Aquí"],["book","Guías"],["chat","Contacto"]].map(([key,title])=>`<button type="button" data-hc="${key}">${hcIcon(key)}${title}</button>`).join("")}</nav>
 <main tabindex="-1"></main><p role="status" hidden></p>`;
 document.body.append(dialog);
 const main=el("main"),status=el("[role=status]");
 let tab="now",q="",scroll=0,busy=false,stopAuth,restoreFocus=true,active=true;
 const say=(text="")=>{status.hidden=!text;status.textContent=text};
 const stop=()=>{active=false;if(dialog.open)dialog.close()};
 const current=()=>active&&dialog.open&&valid();
 const online=()=>{if(tab==="chat"&&current()&&!el("[data-privacy]"))contact()};
 const check=()=>{if(!valid())stop()};
 const clean=()=>{
  active=false;stopAuth?.();window.removeEventListener("pagehide",stop);window.removeEventListener("online",online);window.removeEventListener("offline",online);
  for(const name of ["militopo:v2-auth-signed-out","militopo:v2-auth-ready"])window.removeEventListener(name,name==="militopo:v2-auth-signed-out"?stop:check);
  dialog.remove();
  if(restoreFocus&&origin?.isConnected&&!document.querySelector("dialog[open]:not(#mtGuide)"))origin.focus({preventScroll:true});
 };
 dialog.addEventListener("close",clean,{once:true});
 window.addEventListener("pagehide",stop);window.addEventListener("online",online);window.addEventListener("offline",online);
 for(const name of ["militopo:v2-auth-signed-out","militopo:v2-auth-ready"])window.addEventListener(name,name==="militopo:v2-auth-signed-out"?stop:check);
 dialog.showModal();
 if(services?.auth){const uid=services.auth.currentUser?.uid;stopAuth=onAuthStateChanged(services.auth,u=>{if(u?.uid!==uid)stop()})}
 const button=(key,title,icon="go",cls="")=>`<button type="button" class="${cls}" data-hc="${key}">${esc(title)}${hcIcon(icon)}</button>`;
 function select(k){
  tab=k;say();main.scrollTop=0;
  for(const b of dialog.querySelectorAll("nav button"))b.setAttribute("aria-pressed",String(k===b.dataset.hc));
 }
 const card=a=>`<button type="button" data-hc="page-${a[0]}" class="hc-link"><span><small>${esc(a[1])}</small><strong>${esc(a[2])}</strong></span>${hcIcon("go")}</button>`;
 function article(a,here=false){
  select(here?"now":"book");
  const [id,tag,title,,tips]=a;
  const c=here?context:null;
  const extra=c?.extra||"";
  const related=({signup:["friends","alerts"],type:["routes","gps"],points:["iof","map"],iof:["points","routes"],map:["print","points"],routes:["review","path"],invite:["roster"],roster:["manage","chat"],active:["gps","chat"],run:["invites","history","gps","alerts","signup"],organize:["calendar","organizerProfile","friends","manage","type","alerts"],supervision:["organizerProfile","calendar","manage"],organizerProfile:["supervision","calendar","history","friends","signup"],manage:["invite","print","chat"],publish:["manage","print"],calendar:["organize","type","manage"],history:["friends"],friends:["chat"],chat:["friends","alerts"],alerts:["chat","invites"],invites:["alerts","active"]})[id]||[];
  main.innerHTML=`${here?"":button("return","Todas las guías","back","hc-back")}
  <article class="hc-lead"><small>${esc(tag)}</small><h3>${esc(title)}</h3>
  ${extra?`<p>${esc(extra)}</p>`:""}</article>
  ${c?.message?`<section class="hc-note ${c.pending?"is-pending":""}"><small>${esc(c.label)}</small><p>${esc(c.message)}</p>${c.go?button("fix",c.action||"Ir al pendiente","go","hc-action"):""}</section>`:""}
  ${c?.others?`<details class="hc-other"><summary>Ver los demás pendientes (${c.others.length})</summary>${c.others.map(text=>`<p>${esc(text)}</p>`).join("")}</details>`:""}
  ${c?.warning?`<section class="hc-note is-pending"><small>Encuadre del PDF</small><p>${esc(c.warning)}</p>${c.locate?button("locate","Ver punto en el mapa","now"):""}</section>`:""}
  ${id==="signup"?button("privacy","Solicitar eliminación de cuenta","go","hc-action"):""}
  <h4>Cómo hacerlo</h4><ol>${tips.map(t=>`<li>${esc(t)}</li>`).join("")}</ol>
  ${here&&related.length?"<h4>También te puede servir</h4>"+related.map(k=>card(hcFind(k))).join(""):""}
  ${here?button("exit",c?"Volver al paso":"Volver a MILITOPO","back","hc-back"):button("return","Volver a las guías","back","hc-back")}`;
  main.scrollTop=0;
 }
 function results(){
  const terms=hcNorm(q).split(" ").filter(Boolean);
  const hits=guideTopics.map(a=>{
   const title=hcNorm(a[1]+" "+a[2]),words=hcNorm(a.slice(1).flat().join(" "));
   return {a,rank:terms.every(t=>words.includes(t))?terms.filter(t=>title.includes(t)).length:-1};
  }).filter(x=>x.rank>=0).sort((a,b)=>b.rank-a.rank);
  el(".hc-total").textContent=hits.length===1?"1 guía":hits.length+" guías";
  el(".hc-hits").innerHTML=hits.length?hits.map(x=>card(x.a)).join(""):'<p>Prueba con «baliza», «plaza» o «GPS».</p>'+button("clear","Borrar búsqueda","close");
 }
 function library(restore=false){
  select("book");
  main.innerHTML=`<label class="hc-search">${hcIcon("search")}<input type="search" aria-label="Buscar en las guías" placeholder="Buscar por tema o paso" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="100"></label><h4 class="hc-total" aria-live="polite"></h4><div class="hc-hits"></div>`;
  const input=el("input");input.value=q;
  input.oninput=()=>{q=input.value;results();main.scrollTop=0};
  input.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();input.blur()}};
  results();main.scrollTop=restore?scroll:0;
 }
 function contact(){
  select("chat");
  main.innerHTML=`<article class="hc-lead"><small>Soporte de MILITOPO</small><h3>¿Sigues con dudas?</h3><p>Indica qué pantalla estabas usando, qué pulsaste y qué aviso apareció.</p></article>
  ${navigator.onLine?button("support","Conversaciones de soporte","chat","hc-action")+button("channels","Ver canales de contacto","go"):"<p>Necesitas conexión para contactar. Puedes seguir consultando las guías.</p>"}
  ${button("privacy","Solicitar eliminación de cuenta","go")}
  <section class="hc-note"><small>Antes de enviarlo</small><p>Evita incluir contraseñas, códigos de acceso, enlaces privados o datos personales de otras personas.</p></section>
  <p>Para consultar una inscripción, abre Chat → Organización y elige tu carrera.</p>`;
 }
 // Solicitud privada, sin privilegios de administración ni borrado desde el cliente.
 let requestId="",requestUid="",requestSent=false;
 function privacy(){
  select("chat");
  main.innerHTML=`<article data-privacy class="hc-lead"><small>Cuenta y privacidad</small><h3>Eliminar mi cuenta</h3>
   <p>La solicitud se envía al equipo de MILITOPO desde tu cuenta. La baja se tramita después de revisar tu identidad. Puedes seguir la respuesta en Soporte.</p></article>
   <section class="hc-note"><small>Qué implica</small>
   <p>Al completarse perderás el acceso. Se eliminarán tu perfil, tu foto y tu conversación de soporte. Los registros de carreras se conservan. Puedes consultar el tratamiento de otros datos con el equipo.</p>
   <p>Si tienes una carrera en curso, termínala y sincronízala primero.</p></section>
   ${requestSent?'<p role="status">Solicitud enviada a soporte. Tu cuenta sigue activa hasta que se tramite.</p>':
    '<p>Al confirmar, pedirás la eliminación de tu cuenta y de tus datos asociados.</p>'+button("confirm-privacy","Enviar solicitud de eliminación","go","hc-action")}
   ${button("chat",requestSent?"Volver a Contacto":"Cancelar","back","hc-back")}
   <p>También puedes solicitarlo por correo a Juanka.hf.24@gmail.com. No compartas tu contraseña.</p>`;
  main.focus({preventScroll:true});
 }
 async function requestRemoval(btn){
  if(busy||requestSent||!current())return;
  busy=true;btn.disabled=true;say("Enviando la solicitud…");
  try{
   const svc=services||await getServices?.();
   if(!current()||!btn.isConnected)return;
   const actor=svc?.auth?.currentUser;
   if(!actor?.uid||!actor.emailVerified||!svc.callable||navigator.onLine===false)throw Error();
   const uid=actor.uid;
   const role=(await actor.getIdTokenResult()).claims.role;
   if(!current()||!btn.isConnected||svc.auth.currentUser?.uid!==uid)return;
   if(role==="super_admin"){
    say("Usa el correo indicado para coordinar la baja con otra persona administradora.");return;
   }
   if(!requestId||requestUid!==uid){requestId=crypto.randomUUID();requestUid=uid;}
   const result=await svc.callable("privateSupport",{action:"send",uid,id:requestId,
    text:"Solicito la eliminación de mi cuenta de MILITOPO y de mis datos asociados. Quiero recibir confirmación de la tramitación."});
   if(!current()||svc.auth.currentUser?.uid!==uid)return;
   if(!result?.data?.ok)throw Error();
   requestSent=true;
   if(btn.isConnected)privacy();
  }catch{
   if(current()&&btn.isConnected)say("No se pudo confirmar el envío. Revisa la conexión y tu cuenta verificada. Puedes reintentar o escribir al correo indicado.");
  }finally{busy=false;btn.disabled=false;}
 }
 async function connect(btn,k){
  if(busy)return;
  busy=true;btn.disabled=true;say("Abriendo soporte…");
  try{
   const svc=services||await getServices?.();
   if(!current()||tab!=="chat"||!btn.isConnected)return;
   if(!svc?.auth?.currentUser||!svc.callable)throw Error();
   await openSupport({...svc,raceRooms:[]},null,k==="channels"?"contacts":"support");
  }catch{if(current()&&tab==="chat")say("No se pudo abrir soporte. Revisa la conexión y tu sesión.")}
  finally{busy=false;btn.disabled=false;if(status.textContent==="Abriendo soporte…")say()}
 }
 dialog.addEventListener("click",e=>{
  const b=e.target.closest("[data-hc]");if(!b)return;
  const k=b.dataset.hc;
  if(!current()||k==="exit"){stop();return}
  if(k==="fix"||k==="locate"){
   const fn=k==="fix"?context?.go:context?.locate;
   if(fn){restoreFocus=false;stop();if(valid())fn()}return;
  }
  if(k==="now")article(initial,true);
  if(k==="book"||k==="return")library(k==="return");
  if(k==="clear"){q="";library();el("input").focus()}
  if(k==="chat")contact();
  if(k==="privacy")privacy();
  if(k==="confirm-privacy")void requestRemoval(b);
  if(k.startsWith("page-")){
   scroll=tab==="book"?main.scrollTop:0;
   article(hcFind(k.slice(5)));main.focus({preventScroll:true});
  }
  if(k==="channels"||k==="support")void connect(b,k);
 });
 if(topic==="privacy")privacy();else article(initial,true);
 return dialog;
}



// C6. Las consultas existentes conservan la autoridad sobre acceso y lectura.
// El almacenamiento local solo contiene preferencias e identificadores de carrera.
const alertTypes={
 friend:["Solicitudes de amistad","friends"],
 dm:["Mensajes privados","chat"],
 group:["Grupos de carrera","races"],
 support:["Soporte","support"],
 invite:["Invitaciones","send"],
 race:["Carreras y resultados","org"]
};
const alertKey=uid=>"militopo.alerts.v1."+encodeURIComponent(uid);
const alertSvg=k=>k==="chat"||k==="help"||k==="go"?hcIcon(k):mailIconFor(k);
let bell=null;
function alertSession(auth,callable){
 let uid="",prefs={},seen=[],historyReady=false,data={},chat=false,support=false,stale=false,local=true,previous="",dialog=null,unwatch=null;
 const valid=()=>!!uid&&auth.currentUser?.uid===uid&&bell===session;
 function read(){
  try{
   const stored=JSON.parse(localStorage.getItem(alertKey(uid))||"{}");
   prefs=Object.fromEntries(Object.keys(alertTypes).map(k=>[k,stored?.prefs?.[k]!==false]));
   const list=x=>Array.isArray(x)?x.filter(t=>typeof t==="string").slice(-240):[];
   seen=list(stored?.seen);historyReady=stored?.historyReady===true;
   local=true;
  }catch{local=false}
 }
 function save(){
  if(!valid())return;
  try{
   localStorage.setItem(alertKey(uid),JSON.stringify({prefs,seen,historyReady}));local=true;
  }catch{local=false}
 }
 function acknowledge(ids){
  if(!valid())return;
  if(local)read();
  seen=[...new Set([...seen,...ids])].slice(-240);save();paint();
 }
 const rooms=()=>[...new Map((data.rooms||[]).filter(r=>r?.eventId).map(r=>[r.eventId,r])).values()];
 const finished=r=>"end/"+r.eventId+"/"+(r.resultsRevision||0);
 function update(owner,next){
  if(!owner||owner!==auth.currentUser?.uid||owner!==uid)return;
  data=next;
  // El primer histórico completo es una referencia, no una avalancha de avisos.
  if(next.historyReady&&!historyReady){
   historyReady=true;
   const baseline=(next.history||[]).slice(0,12).filter(r=>r?.eventId&&!seen.some(s=>s.startsWith("live/"+r.eventId+"/")));
   seen=[...new Set([...seen,...baseline.map(finished)])].slice(-240);
   save();
  }
  paint();
 }
 function list(){
  if(!valid())return [];
  const out=[],add=(kind,title,sub,open,opts={})=>{
   const pending=opts.id?!seen.includes(opts.id):opts.pending!==false;
   out.push({kind,title,sub,open,pending,...opts});
  };
  for(const r of data.active||[]){
   if(!r.eventId||r.status!=="live")continue;
   add("race",r.eventName||"Carrera","En directo · "+(data.manager?"Abrir en Organizar":"Ver en Activas"),()=>data.go("active",r.eventId),{id:"live/"+r.eventId+"/"+(r.liveRunId||"")});
  }
  for(const r of data.invites||[]){
   add("invite",r.eventName||"Invitación de carrera","Revisar invitación",()=>data.go("invites",r.id),{pending:!data.known?.has(String(r.id))});
  }
  if(mcOwner===uid&&mcCount)add("friend",mcCount===1?"Una solicitud de amistad":mcCount+" solicitudes de amistad","Revisar en Comunidad",svc=>openCommunity(svc,()=>openMailbox(svc),true));
  if(chat)add("dm","Mensajes sin leer","Amigos y organización",svc=>openMailbox(svc));
  if(support)add("support","Soporte de MILITOPO","Tienes mensajes sin leer",svc=>openSupport(svc,null,"support"));
  for(const r of rooms()){
   if(monitor?.groups.pending(r.eventId))add("group",r.eventName||"Grupo de carrera","Mensajes en el grupo",svc=>openSupport(svc,{eventId:r.eventId,name:r.eventName||"Carrera"}));
  }
  for(const r of (data.history||[]).slice(0,12)){
   if(!r.eventId)continue;
   add("race",r.eventName||"Carrera finalizada","Resultados · Ver en Histórico",()=>data.go("history",r.eventId),{id:finished(r)});
  }
  return out;
 }
 function paint(){
  const items=list();
  const pending=items.filter(x=>x.pending&&prefs[x.kind]!==false);
  if(monitor?.auth===auth){
   monitor.showUnread(items.some(x=>["dm","support","group"].includes(x.kind)));
   document.querySelector('#mtMail [data-mail="races"]')?.classList.toggle("dm-dot",items.some(x=>x.kind==="group"));
  }
  for(const b of document.querySelectorAll("[data-mt-bell]")){
   b.toggleAttribute("data-pending",pending.length>0);
   b.setAttribute("aria-label",pending.length?"Avisos pendientes":"Avisos");
  }
  // Contrato interno para el futuro icono nativo, sin nombres ni contenido.
  const kinds=Object.keys(alertTypes).filter(k=>pending.some(x=>x.kind===k));
  const signature=kinds.join(",");
  if(previous!==signature){previous=signature;window.dispatchEvent(new CustomEvent("militopo:alert-kinds",{detail:{kinds}}))}
  if(dialog?.open)dialog.dispatchEvent(new Event("mt-refresh"));
 }
 function reset(){
  const id=auth.currentUser?.uid||"";
  if(uid===id)return;
  dialog?.close();uid=id;data={};chat=support=stale=false;seen=[];historyReady=false;prefs={};local=true;
  if(uid)read();paint();
 }
 function sync(e){
  if(valid()&&(!e.key||e.key===alertKey(uid))){read();paint()}
 }
 function close(){dialog?.close()}
 function clear(){
  close();uid="";data={};chat=support=stale=false;paint();
 }
 function open(){
  if(!valid()||dialog?.open)return;
  const owner=uid,d=dialog=document.createElement("dialog");
  d.id="mtAlerts";d.setAttribute("aria-labelledby","mtAlertsTitle");
  const button=(key,title,icon)=>`<button type="button" data-alert="${key}" aria-label="${title}" title="${title}">${alertSvg(icon)}</button>`;
  d.innerHTML=`<header><div><small>MILITOPO</small><h2 id="mtAlertsTitle">Avisos</h2></div>${button("help","Ayuda de avisos","help")}${button("refresh","Actualizar avisos","refresh")}${button("exit","Cerrar avisos","close")}</header>
  <nav aria-label="Bandeja de avisos">${["Pendientes","Todos","Ajustes"].map((x,i)=>`<button type="button" data-alert="${i}">${x}</button>`).join("")}</nav>
  <div role="status"></div><main></main>`;
  document.body.append(d);d.showModal();
  const box=d.querySelector("main"),status=d.querySelector("[role=status]"),refresh=d.querySelector('[data-alert="refresh"]');
  let tab=0,busy=false,rows=[],signature="",failed=false,details=null,serial=0;
  const alive=()=>dialog===d&&d.open&&owner===uid&&valid();
  const service=()=>({auth,callable,manager:!!data.manager,raceRooms:rooms()});
  function render(){
   if(!alive()){d.close();return}
   const all=list();
   const warn=!local?"Ajustes temporales. No se pudo guardar en el dispositivo.":!navigator.onLine?"Sin conexión. Algunos avisos pueden haber cambiado.":busy?"Actualizando avisos…":failed||stale?"Algunos avisos no se han podido comprobar. Vuelve a actualizar.":"";
   if(status.textContent!==warn)status.textContent=warn;
   refresh.disabled=busy||!navigator.onLine;
   d.querySelectorAll("nav button").forEach((b,i)=>b.setAttribute("aria-pressed",String(i===tab)));
   if(tab===2){
    if(box.dataset.screen!=="prefs"){
     box.innerHTML=`<h3>Qué muestra la campana</h3><p>Solo para esta cuenta en este dispositivo. Los avisos desactivados siguen en Todos y en su apartado.</p>
     ${Object.entries(alertTypes).map(([k,[label,icon]])=>`<button type="button" class="mt-switch" role="switch" data-alert="pref-${k}">${alertSvg(icon)}<span>${label}</span><i></i></button>`).join("")}
     <p>Silenciar una conversación en Chat también la excluye de esta bandeja. La web consulta los avisos al abrirla. Para recibirlos con el móvil bloqueado, activa los avisos en la APK de Android. Enviar prueba comprueba solo la conexión.</p>`;
     box.dataset.screen="prefs";signature="";
    }
    for(const b of box.querySelectorAll("[role=switch]"))b.setAttribute("aria-checked",String(prefs[b.dataset.alert.slice(5)]!==false));
    return;
   }
   box.dataset.screen="list";
   const expanded=all.flatMap(x=>x.kind==="dm"&&details?.length?details:[x]);
   const visible=expanded.filter(x=>tab===1||x.pending&&prefs[x.kind]!==false);
   const html=visible.map((x,i)=>`<button type="button" class="mt-item" data-alert="open-${i}" data-kind="${x.kind}" ${x.pending&&prefs[x.kind]!==false?"data-new":""}>
    <i>${alertSvg(alertTypes[x.kind][1])}</i><span><small>${alertTypes[x.kind][0]}${prefs[x.kind]===false?" · Silenciado":""}</small><strong>${escape(x.title)}</strong><em>${escape(x.sub)}</em></span>${alertSvg("go")}</button>`).join("");
   const races=visible.filter(x=>x.pending&&x.id);
   const output=(races.length?'<button type="button" class="mt-seen" data-alert="seen">Marcar cambios de carrera como vistos</button>':"")+
    (html||`<section>${alertSvg("races")}<h3>${busy?"Consultando avisos":warn?"Sin avisos disponibles":tab?"Sin actividad reciente":"Estás al día"}</h3><p>${tab?"Cuando recibas novedades aparecerán aquí.":"Puedes revisar la actividad en Todos."}</p></section>`);
   rows=visible;
   if(output!==signature){
    const y=box.scrollTop;
    box.innerHTML=output;signature=output;box.scrollTop=y;
   }
  }
  async function load(){
   if(!alive()||busy||!navigator.onLine){render();return}
   const n=++serial;
   busy=true;failed=false;details=null;render();
   try{
    const initial=rooms().filter(r=>["live","published"].includes(r.status)).sort((a,b)=>Number(b.status==="live")-Number(a.status==="live")).slice(0,6);
    const [,requests,groups]=await Promise.all([monitor?.refresh(true),monitor?.requests.check(),monitor?.groups.scan(initial.map(r=>r.eventId))]);
    if(requests===false||groups===false)failed=true;
   }catch{if(alive())failed=true}
   finally{if(alive()&&n===serial){busy=false;render()}}
  }
  d.addEventListener("click",e=>{
   const b=e.target.closest("[data-alert]");if(!b||!alive())return;
   const k=b.dataset.alert;
   if(k==="exit"){d.close();return}
   if(k==="refresh"){void load();return}
   if(k==="help"){openGuide({topic:"alerts",origin:b,services:service(),valid:alive});return}
   if(k==="seen"){acknowledge(rows.filter(x=>x.id&&x.pending).map(x=>x.id));return}
   if(k.startsWith("pref-")){
    const key=k.slice(5);
    if(!Object.hasOwn(alertTypes,key))return;
    if(local)read();prefs[key]=prefs[key]===false;save();paint();return;
   }
   if(k.startsWith("open-")){
    const row=rows[Number(k.slice(5))];if(!row)return;
    if(!navigator.onLine&&(!["invite","race"].includes(row.kind)||data.manager)){
     status.textContent="Recupera la conexión para abrir este aviso.";return;
    }
    const svc=service();d.close();
    if(row.id)acknowledge([row.id]);
    void row.open(svc);return;
   }
   if(["0","1","2"].includes(k)){tab=Number(k);render();box.scrollTop=0}
  });
  d.addEventListener("mt-destinations",e=>{
   if(!alive())return;
   details=e.detail.map(({peer,event,key,name,title})=>({
    kind:"dm",pending:true,title:name||"Mensaje privado",
    sub:event?"Organización · "+(title||"Carrera"):"Amigos · Abrir conversación",
    open:svc=>openMailbox(svc,{peer,event,key})
   }));
  });
  const repaint=()=>{if(!chat)details=null;render()};
  d.addEventListener("mt-refresh",repaint);
  window.addEventListener("online",load);window.addEventListener("offline",render);
  d.addEventListener("close",()=>{
   ++serial;window.removeEventListener("online",load);window.removeEventListener("offline",render);
   d.remove();if(dialog===d)dialog=null;
  },{once:true});
  render();void load();
 }
 function tap(e){
  const b=e.target.closest("[data-mt-bell]");if(b)open();
 }
 const session={reset,update,paint,close,
  messages(owner,dm,help){
   if(!valid()||owner!==uid)return;
   stale=!dm||!help||dm.denied||help.denied;
   if(dm)chat=!!dm.unread;
   if(help)support=!!help.unread;
   paint();
  },
  start(){
   reset();unwatch=onAuthStateChanged(auth,reset);
   window.addEventListener("storage",sync);window.addEventListener("pagehide",close);window.addEventListener("militopo:v2-auth-signed-out",clear);
   document.addEventListener("click",tap);
  },
  stop(){
   close();unwatch?.();window.removeEventListener("storage",sync);window.removeEventListener("pagehide",close);
   window.removeEventListener("militopo:v2-auth-signed-out",clear);document.removeEventListener("click",tap);
  }
 };
 return session;
}
export function updateAlerts(uid,context){bell?.update(uid,context)}

