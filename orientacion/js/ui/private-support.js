import {onAuthStateChanged} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";

const escape = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let current = null;

// One badge monitor per page, including pages that restore a suspended session.
let monitor = null;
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
      entry.unread=data.unread===true;
    }catch(error){
      if(error.code==="functions/permission-denied")entry.unread=false;
    }finally{
      entry.busy=false;
      if(!stopped && uid===auth.currentUser?.uid && cache.get(id)===entry)paintAll(id,entry.unread);
    }
  }
  function paintAll(id,unread){
    for(const button of document.querySelectorAll("[data-race-chat]"))if(button.dataset.raceChat===id)paint(button,unread);
  }
  function sweep(){
    if(stopped)return;
    const uid=auth.currentUser?.uid||"";
    if(uid!==activeUid){cache.clear();activeUid=uid;}
    for(const button of document.querySelectorAll("[data-race-chat]")){
      const id=button.dataset.raceChat;
      let entry=cache.get(id);
      if(!entry){entry={unread:false,checked:0,busy:false};cache.set(id,entry);}
      paint(button,entry.unread);
      if(!uid || document.hidden || !navigator.onLine || entry.busy || Date.now()-entry.checked<30000)continue;
      const rect=button.getBoundingClientRect();
      if(rect.height && rect.bottom>0 && rect.top<innerHeight){entry.busy=true;void check(id,entry);}
    }
  }
  const timer=setInterval(sweep,3000);
  document.addEventListener("visibilitychange",sweep);
  return {sweep,afterRead(id){
    if(!auth.currentUser || auth.currentUser.uid!==activeUid)return;
    const entry={unread:false,checked:0,busy:true};cache.set(id,entry);paintAll(id,false);void check(id,entry);
  },stop(){stopped=true;clearInterval(timer);document.removeEventListener("visibilitychange",sweep);cache.clear();document.querySelectorAll("[data-race-chat]").forEach(b=>paint(b,false));}};
}
export function watchMessages({auth, callable}) {
  if(!auth)return;
  if (monitor?.auth === auth) { monitor.refresh(); return; }
  monitor?.stop();
  let epoch=0, inFlight=false, activeUid="", lastCheck=0;
  const paint=unread=>{
    document.documentElement.toggleAttribute("data-mp-unread",unread);
    document.querySelectorAll("[data-message-entry]").forEach(button=>{
      button.setAttribute("aria-label",button.textContent.trim()+(unread?", mensajes sin leer":""));
    });
  };
  async function refresh(force=false) {
    const uid=auth.currentUser?.uid || "";
    if(activeUid!==uid){epoch++;activeUid=uid;lastCheck=0;inFlight=false;paint(false);}
    if (!uid || document.hidden || !navigator.onLine || !document.querySelector("[data-message-entry]")?.getClientRects().length) return;
    if(force===true){epoch++;inFlight=false;} else if(inFlight || Date.now()-lastCheck<15000)return;
    const generation=epoch;inFlight=true;lastCheck=Date.now();
    try{
      const {data}=await callable("privateSupport",{action:"unread"});
      if(generation===epoch && uid===auth.currentUser?.uid)paint(data.unread===true);
    }catch(error){if(generation===epoch && error.code==="functions/permission-denied")paint(false);}
    finally{if(generation===epoch)inFlight=false;}
  }
  const timer=setInterval(refresh,30000);
  document.addEventListener("visibilitychange",refresh);window.addEventListener("online",refresh);
  const groups=watchRaceButtons(auth,callable);
  const unsubscribe=onAuthStateChanged(auth,()=>{groups.sweep();refresh();});
  groups.sweep();
  monitor={auth,refresh,groups,stop(){groups.stop();epoch++;clearInterval(timer);unsubscribe();document.removeEventListener("visibilitychange",refresh);window.removeEventListener("online",refresh);paint(false);}};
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
export async function openSupport({auth, callable, raceRooms}, recipient, initialView="messages") {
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
    timer=setInterval(()=>{if(!document.hidden && !before && !sending)void load(true);},15000);
  }catch(e){error(e);}
}
