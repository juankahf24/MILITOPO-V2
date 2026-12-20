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
  if (monitor?.auth === auth) { monitor.refresh(); monitor.requests.check();return; }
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
  const requests=watchRequests(auth,callable);
  const groups=watchRaceButtons(auth,callable);
  const unsubscribe=onAuthStateChanged(auth,()=>{groups.sweep();refresh();});
  groups.sweep();
  monitor={auth,refresh,groups,requests,stop(){requests.stop();groups.stop();epoch++;clearInterval(timer);unsubscribe();document.removeEventListener("visibilitychange",refresh);window.removeEventListener("online",refresh);paint(false);}};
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



// C1. Sin persistencia de relaciones, fotos o búsquedas en el dispositivo.
let activeCommunity=null;

// C2 · Recibidas en todos los puntos de acceso, sin mezclar invitaciones.
let mcOwner="",mcCount=0,mcRevision=0;
function mcPaint(){
 for(const button of document.querySelectorAll('#rhCommunity,#militopoPremiumHome [data-mpp-action="community"],#militopoPremiumHome [data-mpp-action="home"],#mtCommunity [data-do="in"]')){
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
 ++mcRevision;mcOwner=uid;mcCount=Math.max(0,Number(n)||0);mcPaint();
}
function watchRequests(auth,callable){
 let busy=false,closed=false;
 const region=document.querySelector("#militopoPremiumHome [data-mpp-view]");
 const observer=new MutationObserver(records=>{if(records.some(r=>r.target===region))mcPaint()});
 if(region)observer.observe(region,{childList:true});
 async function check(){
  const uid=auth.currentUser?.uid||"";
  if(uid!==mcOwner){mcBadge(uid,0);busy=false}
  if(!uid||closed||busy||document.hidden||!navigator.onLine)return;
  if(!document.querySelector('#rhCommunity,#militopoPremiumHome.is-open [data-version-row],#mtCommunity[open]')?.getClientRects().length&&!activeCommunity?.open)return;
  busy=true;
  const rev=mcRevision;
  try{
   const {data}=await callable("militopoCommunity",{action:"badge"});
   if(closed||rev!==mcRevision||auth.currentUser?.uid!==uid)return;
   const changed=mcCount!==data.incoming;
   mcBadge(uid,data.incoming);
   if(changed)activeCommunity?.dispatchEvent(new Event("mc-incoming"));
  }catch(e){if(!closed&&rev===mcRevision&&["functions/permission-denied","functions/unauthenticated"].includes(e.code))mcBadge(uid,0)}
  finally{busy=false}
 }
 const timer=setInterval(check,30000);
 const off=onAuthStateChanged(auth,check);
 document.addEventListener("visibilitychange",check);window.addEventListener("online",check);
 check();
 return {check,stop(){closed=true;clearInterval(timer);off();observer.disconnect();document.removeEventListener("visibilitychange",check);window.removeEventListener("online",check);mcBadge("",0)}};
}

export function openCommunity({auth,callable},openMessages,startRequests=false){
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
 const stop=()=>{if(d.open)d.close()};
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
  if(tab==="messages")view.innerHTML=blank("messages","Tus conversaciones","Abre los grupos de tus carreras y el chat privado con administración.",btn("inbox","Abrir conversaciones","main"))+"<p>El chat privado entre amigos estará disponible más adelante.</p>";
 }
 function face(u,idx){
  const initials=u.name.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join("").toUpperCase();
  const content=escape(initials)+(u.photo?`<img src="${escape(u.photo)}" alt="" referrerpolicy="no-referrer">`:"");
  return u.photo?`<button type="button" class="mc-face" data-photo="${idx}" aria-label="Ampliar foto de ${escape(u.name)}">${content}</button>`:`<span class="mc-face">${content}</span>`;
 }
 const labels={self:"Tú",in:"Recibida",out:"Enviada",friend:"Amistad",blocked:"Bloqueado",none:"Perfil privado"};

 const normalize=v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/@/g,"").trim();
 function filter(){
  const terms=normalize(query).split(/\s+/);
  people=browse.filter(u=>terms.every(t=>normalize(u.name+" "+u.username).includes(t)));
  people.sort((x,y)=>x.name.localeCompare(y.name,"es",{sensitivity:"base"})||x.username.localeCompare(y.username,"es"));
  render();
 }
 async function directory(n,msg){
  browse=[];finished=false;shown=30;
  let next=null;
  try{
   do{
    const page=await call({action:"directory",cursor:next});
    if(!valid()||n!==ticket)return;
    next=page.next;
    browse.push(...page.rows);finished=!next;
    filter();
    if(next)say("Cargando directorio…");
   }while(next);
   say(msg);
  }catch(e){if(valid()&&n===ticket){say(navigator.onLine?error(e):"Conéctate para consultar Comunidad.",true);list.innerHTML=btn("reload","Reintentar","wide")}}
 }
 function render(){
  const browsing=kind==="search";
  if(browsing){
   const hint=view.querySelector("p");
   hint.textContent=finished?(query?people.length+" de "+browse.length+" perfiles":browse.length+" perfiles · Filtra por nombre, apellido o usuario"):"Buscando en el directorio…";
  }
  list.innerHTML=people.slice(0,browsing?shown:people.length).map((u,i)=>`<div class="mc-person">${face(u,i)}<button type="button" class="mc-info" data-person="${i}"><span><strong>${escape(u.name)}</strong><small>${u.username?"@"+escape(u.username):""}${kind==="search"?" · "+labels[u.state]:""}</small></span>${ico("more")}</button>${u.state==="in"?`<div class="mc-pair">${btn("decline:"+i,"Rechazar")}${btn("accept:"+i,"Aceptar","main")}</div>`:""}</div>`).join("");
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
  view.innerHTML=`<div class="mc-row">${iconButton("back","Volver")}<h3>${photo?"Foto de perfil":confirm?verbs[confirm]:labels[u.state]}</h3></div><div class="mc-card">
  ${photo?`<img class="mc-large" alt="Foto de perfil" referrerpolicy="no-referrer" src="${escape(u.photo)}">`:face(u,people.indexOf(u))}
  <h3>${escape(u.name)}</h3><small>${u.username?"@"+escape(u.username):""}</small>
  ${photo?"":confirm?`<p>${warning[confirm]}</p>${btn("confirm",verbs[confirm],confirm==="unblock"?"main":"danger")}${btn("back","Volver")}`:
    `<p>${text[u.state]}</p>${["friend","self"].includes(u.state)?btn("sports",u.state==="self"?"Ver mis estadísticas":"Ver perfil deportivo","main"):""}${options[u.state].map(k=>btn(k,verbs[k],["accept","request"].includes(k)?"main":"")).join("")}${["blocked","self"].includes(u.state)?"":btn("block","Bloquear","danger")}`}</div>`;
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
  writing=true;++ticket;++serial;const key=action==="pref"?"requests":action==="photoPref"?"friendsPhoto":action==="sportsPref"?"sports":null;const v=key?!settings[key]:null;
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
  if(tab==="requests"&&kind==="in"&&!detail&&!writing)void load();
 });
 d.addEventListener("error",e=>{if(e.target.tagName==="IMG"){if(e.target.classList.contains("mc-large"))say("No se pudo cargar la foto.",true);e.target.remove()}},true);
 d.addEventListener("click",e=>{
  const b=e.target.closest("button");if(!b)return;
  const k=b.dataset.do;
  if(k==="close")return stop();
  if(writing||!valid())return;
  if(Object.hasOwn(tabs,k)||k==="safety"){
   if(b.animate&&!matchMedia("(prefers-reduced-motion: reduce)").matches)b.animate([{transform:"scale(1)"},{transform:"scale(.92)"},{transform:"scale(1)"}],{duration:245});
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
  if(k==="inbox"){stop();openMessages();return}
  if(k==="reload"){change(tab,kind);if(tab!=="safety"&&tab!=="requests")void status();return}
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
 d.addEventListener("cancel",e=>{if(detail&&!writing){e.preventDefault();back()}});
 if(mcOwner!==uid)mcBadge(uid,0);
 document.body.append(d);activeCommunity=d;d.showModal();
 const off=onAuthStateChanged(auth,user=>{if(user?.uid!==uid)stop()});
 const visibility=()=>{
  if(!valid()||writing)return;
  if(document.hidden&&statsPage){++ticket;sporting=null;list.replaceChildren();say("")}
  else if(!document.hidden&&statsPage)void sports();
  else if(!document.hidden&&!detail&&tab==="search")void load();
 };
 document.addEventListener("visibilitychange",visibility);
 window.addEventListener("pagehide",stop);
 d.addEventListener("close",()=>{document.removeEventListener("visibilitychange",visibility);off();++ticket;++serial;window.removeEventListener("pagehide",stop);d.remove();if(activeCommunity===d)activeCommunity=null},{once:true});
 if(startRequests)change("requests");else{change("friends");void status()}
}
