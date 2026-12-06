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

export async function openSupport({auth, callable}, recipient, initialView="messages") {
  if(current?.open)return;
  const actor = auth?.currentUser;
  if(!actor)throw new Error("Inicia sesión para abrir Ayuda.");
  const helpOnly=initialView==="contacts";
  const group=recipient?.eventId || "";
  const people=new Map();
  let peer={name:"Administración MILITOPO"};
  const dialog = document.createElement("dialog");
  current = dialog;
  dialog.className="mp-help-dialog";
  dialog.setAttribute("aria-label",helpOnly?"Ayuda y contacto":group?"Chat de la carrera":"Chat privado");
  dialog.addEventListener("error",event=>{if(event.target.matches?.(".mp-chat-avatar img")){const btn=event.target.parentNode;const fallback=document.createElement("span");fallback.className="mp-chat-avatar";fallback.textContent=btn.dataset.initials;btn.replaceWith(fallback);}},true);
  dialog.innerHTML=`<header><div data-peer></div><button type="button" data-close aria-label="Cerrar">×</button></header>
    ${helpOnly?`<main><section data-channels></section><p data-status role="status">Conectando…</p></main>`:`
    ${group?'<aside class="mp-race-notice" data-notice hidden><strong>Aviso fijado</strong><p data-notice-text></p><small data-notice-author></small><button type="button" data-unpin hidden>Quitar aviso</button></aside>':""}
    <main><section data-chat><nav data-navigation></nav><h2 data-title></h2>
    <div data-list></div><div data-pages></div></section><p data-status role="status">Conectando…</p></main>
    <form data-compose hidden><label>${group?"Mensaje al grupo":"Mensaje privado"}<textarea required maxlength="2000" rows="2"></textarea></label><button>Enviar</button></form>`}`;
  document.body.append(dialog);dialog.showModal();
  const el=key=>dialog.querySelector(key);
  let ready=false, canPin=false, changingPin=false, pinId=null, pinEpoch=0;
  function paintPin(pin){
    const box=el("[data-notice]");
    if(!box)return;
    pinId=pin?.id || null;
    box.hidden=!pinId;
    el("[data-notice-text]").textContent=pin?.text || "";
    el("[data-notice-author]").textContent=pin?.name || "";
    el("[data-unpin]").hidden=!canPin;
  }
  let acknowledged=null, generation=0, timer, admin=false, destination=recipient, inbox=false, previous=[], before=null, next=null;
  let sending=false, pending=null, loading=false, last="", loadFailed=false, revision=null;
  const valid=()=>dialog.open && auth.currentUser?.uid===actor.uid;
  const call=async(action,options={})=>{
    if(!valid())throw new Error("La sesión ha cambiado.");
    const {data}=await callable(group?"raceChat":"privateSupport",group?{action,...options,eventId:group}:{action,...options});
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
    const person=group?recipient:inbox?{name:"Centro de mensajes"}:admin?destination:peer;
    const name=person?.name||"Conversación privada";
    el("[data-peer]").innerHTML=avatar(name,person?.photo)+`<div><strong>${escape(name)}</strong><small>${group?"Grupo de la carrera":inbox?"Administración MILITOPO":"Conversación privada"}</small></div>`;
  }
  let displayedLatest=null, readingGroup=false;
  async function readVisibleGroup(){
    if(!group || !displayedLatest || before || readingGroup || acknowledged===displayedLatest || document.hidden || !valid() || el(".mp-photo-viewer[open]"))return;
    const main=el("main"),row=el("[data-list]")?.lastElementChild;
    if(!row || row.getBoundingClientRect().bottom>main.getBoundingClientRect().bottom+2)return;
    const latest=displayedLatest;
    readingGroup=true;
    try{
      await call("read",{latest});
      acknowledged=latest;monitor?.groups.afterRead(group);
    }catch(e){error(e);}finally{readingGroup=false;}
  }
  if(group)el("main").addEventListener("scroll",readVisibleGroup,{passive:true});
  async function load(poll=false){
    if(!ready||!valid()||loading)return;
    const ticket=generation, pinTicket=pinEpoch;
    loading=true;
    try{
      const data=await call(inbox?"inbox":"messages",{uid:destination?.uid||actor.uid,before,...(poll&&revision?{revision}:{})});
      if(ticket!==generation || document.hidden)return;
      if(group && !changingPin && pinTicket===pinEpoch){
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
      if(inbox){
        const ids=rows.filter(row=>!people.has(row.id)).map(row=>row.id);
        if(ids.length){
          const result=await call("identities",{ids});
          if(ticket!==generation || !valid())return;
          for(const person of result.people)people.set(person.uid,person);
        }
      }else if(!group && !admin && !before){
        peer=await call("peer");
        if(ticket!==generation || !valid())return;
        paintHeader();
      }
      const html=rows.map(row=>inbox?
        `<div class="mp-thread-row">${avatar(people.get(row.id)?.name||row.name,people.get(row.id)?.photo)}<button class="mp-help-thread" data-thread="${escape(row.id)}" data-name="${escape(row.name)}"><strong>${escape(people.get(row.id)?.name||row.name)}${row.unread?' <i class="mp-room-dot" aria-label="Sin leer"></i>':""}</strong><time>${row.at?escape(new Date(row.at).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"short"})):""}</time><small>${escape(({runner:"Corredor",organizer:"Organizador",super_admin:"Súper admin"})[row.role]||"Cuenta MILITOPO")}</small><span>${row.author?escape(row.author)+": ":""}${escape(row.preview)}</span></button></div>`:
        `<article class="mp-help-message" data-mine="${row.mine}" data-organizer="${row.organizer===true}">${group?avatar(row.name,row.photo):""}<small>${group?escape(row.name)+(row.organizer?" · Organizador":"")+(row.mine?" · Tú":""):row.mine?"Tú":row.support?"Administración":escape(destination?.name||"Usuario")} · ${escape(new Date(row.at).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"short"}))}</small><p>${escape(row.text)}</p>${group&&canPin?'<button type="button" data-pin="'+escape(row.id)+'">Fijar aviso</button>':""}</article>`
      ).join("") || (inbox?"Todavía no hay conversaciones.":"Escribe el primer mensaje.");
      if(html!==last){
        displayedLatest=null;
        const main=el("main"),atEnd=main.scrollHeight-main.clientHeight-main.scrollTop<35;
        el("[data-list]").innerHTML=html;
        if(!inbox && (!last||atEnd))main.scrollTop=main.scrollHeight;
        last=html;
      }
      const latest=data.rows[0]?.id;
      if(group){displayedLatest=latest;void readVisibleGroup();}
      if(!group && !inbox && !before && latest && latest!==acknowledged && !document.hidden && valid()){
        await call("read",{uid:destination?.uid||actor.uid,latest});
        if(ticket!==generation)return;
        acknowledged=latest;monitor?.refresh(true);
      }
      el("[data-pages]").innerHTML=(previous.length?'<button data-newer>Más recientes</button>':'')+(next?'<button data-older>Más antiguos</button>':'');
      if(loadFailed||el("[data-status]").textContent==="Cargando…")status("");loadFailed=false;
    }catch(e){if(ticket===generation){revision=null;loadFailed=true;error(e);}}finally{if(ticket===generation)loading=false;}
  }
  function show(target, isInbox){
    generation++;loading=false;previous=[];before=null;next=null;last="";revision=null;acknowledged=null;destination=target;inbox=isInbox;
    el("[data-list]").replaceChildren();el("[data-pages]").replaceChildren();
    paintHeader();el("[data-title]").hidden=!inbox;el("[data-title]").textContent=inbox?"Conversaciones privadas":admin?target?.name||"Conversación privada":"Mensaje a administración";
    el("[data-navigation]").innerHTML=admin&&!inbox?'<button data-inbox>Ver conversaciones</button>':'';
    el("[data-compose]").hidden=inbox;
    el("textarea").value="";pending=null;status("");void load();
  }
  dialog.addEventListener("click",e=>{
    const pinButton=e.target.closest("[data-pin],[data-unpin]");
    if(pinButton){
      if(!group || !canPin || changingPin)return;
      changingPin=true;pinEpoch++;
      const ticket=generation;
      pinButton.disabled=true;
      (async()=>{
        try{
          const id=pinButton.dataset.pin;
          const result=await call(id?"pin":"unpin",{id:id || null,expectedPin:pinId});
          if(ticket===generation)paintPin(result.pin);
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
    if(btn)show({uid:btn.dataset.thread,name:btn.dataset.name,...people.get(btn.dataset.thread)},false);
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

  try{const info=group?{}:await call("contacts");admin=Boolean(info.admin);ready=true;show(recipient,admin&&!recipient);
    timer=setInterval(()=>{if(!document.hidden && !before && !sending)void load(true);},15000);
  }catch(e){error(e);}
}
