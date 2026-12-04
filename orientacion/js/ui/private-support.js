import {onAuthStateChanged} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";

const escape = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let current = null;

export async function openSupport({auth, callable}, recipient) {
  if(current?.open)return;
  const actor = auth?.currentUser;
  if(!actor)throw new Error("Inicia sesión para abrir Ayuda.");
  const dialog = document.createElement("dialog");
  current = dialog;
  dialog.className="mp-help-dialog";
  dialog.setAttribute("aria-label","Ayuda y mensajes privados");
  dialog.innerHTML=`<header><strong>Ayuda y mensajes</strong><button type="button" data-close>Cerrar</button></header>
    <main><section data-channels></section><nav data-navigation></nav><h2 data-title></h2>
    <p data-status role="status">Conectando…</p><div data-list></div><div data-pages></div></main>
    <form data-compose hidden><label>Mensaje privado<textarea required maxlength="2000" rows="2"></textarea></label><button>Enviar</button></form>`;
  document.body.append(dialog);dialog.showModal();
  const el=key=>dialog.querySelector(key);
  let generation=0, timer, admin=false, destination=recipient, inbox=false, previous=[], before=null, next=null;
  let sending=false, pending=null, loading=false, last="", loadFailed=false, revision=null;
  const valid=()=>dialog.open && auth.currentUser?.uid===actor.uid;
  const call=async(action,options={})=>{
    if(!valid())throw new Error("La sesión ha cambiado.");
    const {data}=await callable("privateSupport",{action,...options});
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
      generation++;clearInterval(timer);el("[data-list]").replaceChildren();el("[data-channels]").replaceChildren();el("[data-pages]").replaceChildren();el("[data-navigation]").replaceChildren();el("[data-title]").textContent="Ayuda";el("[data-compose]").hidden=true;
    }
    status(e.message||"No se pudo conectar. Vuelve a intentarlo.");};

  function channels(info){
    const email=info.email||"",phone=info.phone||"";
    el("[data-channels]").innerHTML=`${phone?`<a href="https://wa.me/${encodeURIComponent(phone.replace(/^\+/,""))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`:""}
      ${email?`<a href="mailto:${encodeURIComponent(email).replace("%40","@")}">Correo de ayuda</a>`:""}
      ${admin?`<details><summary>Contacto de ayuda</summary><form data-settings><label>WhatsApp con prefijo internacional<input type="tel" name="phone" placeholder="+34…" value="${escape(phone)}"></label><label>Correo de ayuda<input type="email" name="email" value="${escape(email)}"></label><button>Guardar contacto</button></form></details>`:""}`;
    const form=el("[data-settings]");
    if(form)form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector("button");button.disabled=true;
      try{channels(await call("configure",Object.fromEntries(new FormData(form))));status("Contacto guardado.");}catch(e){error(e);}finally{button.disabled=false;}
    };
  }
  async function load(poll=false){
    if(!valid()||loading)return;
    const ticket=generation;
    loading=true;
    try{
      const data=await call(inbox?"inbox":"messages",{uid:destination?.uid||actor.uid,before,...(poll&&revision?{revision}:{})});
      if(ticket!==generation)return;
      if(data.unchanged){
        if(loadFailed)status("");
        loadFailed=false;
        return;
      }
      revision=data.revision;
      next=data.next;
      const rows=inbox?data.rows:[...data.rows].reverse();
      const html=rows.map(row=>inbox?
        `<button class="mp-help-thread" data-thread="${escape(row.id)}" data-name="${escape(row.name)}"><strong>${escape(row.name)}</strong><span>${escape(row.preview)}</span></button>`:
        `<article class="mp-help-message" data-mine="${row.mine}"><small>${row.mine?"Tú":row.support?"Administración":escape(destination?.name||"Usuario")} · ${escape(new Date(row.at).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"short"}))}</small><p>${escape(row.text)}</p></article>`
      ).join("") || (inbox?"Todavía no hay conversaciones.":"Escribe el primer mensaje.");
      if(html!==last){
        const main=el("main"),atEnd=main.scrollHeight-main.clientHeight-main.scrollTop<35;
        el("[data-list]").innerHTML=html;
        if(!inbox && (!last||atEnd))main.scrollTop=main.scrollHeight;
        last=html;
      }
      el("[data-pages]").innerHTML=(previous.length?'<button data-newer>Más recientes</button>':'')+(next?'<button data-older>Más antiguos</button>':'');
      if(loadFailed||el("[data-status]").textContent==="Cargando…")status("");loadFailed=false;
    }catch(e){if(ticket===generation){loadFailed=true;error(e);}}finally{if(ticket===generation)loading=false;}
  }
  function show(target, isInbox){
    generation++;loading=false;previous=[];before=null;next=null;last="";revision=null;destination=target;inbox=isInbox;
    el("[data-list]").replaceChildren();el("[data-pages]").replaceChildren();
    el("[data-title]").textContent=inbox?"Conversaciones privadas":admin?target?.name||"Conversación privada":"Mensaje a administración";
    el("[data-navigation]").innerHTML=admin&&!inbox?'<button data-inbox>Ver conversaciones</button>':'';
    el("[data-compose]").hidden=inbox;
    el("textarea").value="";pending=null;status("Cargando…");void load();
  }
  dialog.addEventListener("click",e=>{
    if(sending)return;
    const btn=e.target.closest("[data-thread]");
    if(btn)show({uid:btn.dataset.thread,name:btn.dataset.name},false);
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
  try{const info=await call("contacts");admin=info.admin;channels(info);show(recipient,admin&&!recipient);
    timer=setInterval(()=>{if(!document.hidden && !before && !sending)void load(true);},15000);
  }catch(e){error(e);}
}
