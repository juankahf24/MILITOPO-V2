/* MILITOPO F2.11 — aviso de actualización, sin borrado de datos ni takeover automático.
   La primera actualización desde clientes anteriores puede requerir cerrar todas las pestañas
   que aún usen un SW antiguo. Las siguientes muestran este aviso al instalarse una versión. */
(() => {
  "use strict";
  const scriptTag = document.currentScript;
  const swPath = scriptTag?.getAttribute("data-sw") || "./sw.js";
  const pageRelease = scriptTag?.getAttribute("data-release") || "";
  const workerUrl = new URL(swPath, location.href).href;
  const guardCache = "militopo-v2-update-guard";
  const guardPaths = ["__militopo_active_race_lock__", "orientacion/participante/__militopo_active_race_lock__"];
  const orientation=/\/orientacion\/(?:participante\/)?sw\.js$/.test(workerUrl);
  let manual=false,checking=false,manualTimeout;
  let registration = null, requested = false, notice = null, versionLabels = [];
  let versionTimer, activationTimer;
  const versionName = buildId => /^\d+\.\d+\.\d+$/.test(buildId) ? `v${buildId}` : buildId;
  const pageName = pageRelease ? `MILITOPO ${versionName(pageRelease)}` : "MILITOPO";
  const unconfirmed = `${pageName} · verificando…`;
  const retryText=pageName+" · sin verificar"+(orientation?" ↻":"");
  const seenKey="militopo.release.shown."+pageRelease;
  let releaseNews=null,seen=false,opening=false;
  const resume=globalThis.MILITOPO_UPDATE_RETURN;
  const afterUpdate=!!resume?.mode&&(!resume.build||resume.build===pageRelease);
  try{seen=!afterUpdate&&localStorage.getItem(seenKey)==="1";}catch(_){}
  let currentVersionText = unconfirmed;
  // La etiqueta pertenece al contenido desplazable de cada vista.
  function getVersionHosts() {
    // La vista Premium y el gestor LIVE se abren sobre la interfaz base:
    // cada una debe tener su propia etiqueta DENTRO de su zona desplazable.
    return [
      document.querySelector("body > .app, body > main.runner-home"),
      document.querySelector("body > .container"),
      document.querySelector("#militopoPremiumHome .mpp-home-inner"),
      document.getElementById("r1WorkspaceBody")
    ].filter(Boolean).map(host => host.querySelector(":scope > [data-version-row]") || host);
  }
  function ensureVersionLabels() {
    const hosts = getVersionHosts();
    if (versionLabels.length === hosts.length && versionLabels.every((el, i) => el.parentElement === hosts[i])) return;
    versionLabels.forEach(el => el.remove());
    versionLabels = hosts.map((host, i) => {
      const label = document.createElement("div");
      label.id = i ? `militopo-active-version-${i + 1}` : "militopo-active-version";
      label.setAttribute("role", "status");
      label.setAttribute("aria-label", "Versión de MILITOPO");
      Object.assign(label.style, {
        position:"static", display:"block", float:"none", clear:"both",
        width:"fit-content", maxWidth:"100%", boxSizing:"border-box",
        margin:"7px 0 11px", background:"rgba(16,30,23,.70)", color:"#cad6c6",
        font:"500 10px system-ui,sans-serif", border:"1px solid rgba(190,204,180,.24)",
        borderRadius:"7px", padding:"4px 8px", pointerEvents:"none"
      });
      if(orientation){
        label.tabIndex=0;
        label.style.pointerEvents="auto";
        label.style.cursor="pointer";
        label.title="Comprobar actualización";
        label.setAttribute("aria-description","Pulsa para buscar actualizaciones");
        label.addEventListener("click",checkManually);
        label.addEventListener("keydown",event=>{
          if(event.key==="Enter"||event.key===" "){event.preventDefault();checkManually();}
        });
      }
      // Inmediatamente después del encabezado; participa en el scroll de
      // Organizador, Corredor y Topografía, sin tapar sus botones o mapas.
      const header = Array.from(host.children).find(child => child.tagName === "HEADER" || child.classList.contains("header"));
      if (header) header.insertAdjacentElement("afterend",label);
      else host.insertBefore(label,host.firstElementChild);
      label.textContent = currentVersionText;
      return label;
    });
  }
  function showVersion(value) {
    if (currentVersionText === value) return;
    currentVersionText = value;
    ensureVersionLabels();
    versionLabels.forEach(label => { label.textContent = value; });
  }
  // Organizer Premium y Workspace se crean bajo demanda. Detectar su
  // aparición y re-render sin mantener un elemento flotante encima de ellos.
  let observedWorkspace = null;
  const workspaceObserver = new MutationObserver(() => ensureVersionLabels());
  function watchWorkspace() {
    const body = document.getElementById("r1WorkspaceBody");
    if (body && observedWorkspace !== body) {
      workspaceObserver.disconnect();
      workspaceObserver.observe(body, {childList:true});
      observedWorkspace = body;
    }
  }
  const dynamicHostsObserver = new MutationObserver(() => {
    ensureVersionLabels();
    watchWorkspace();
  });
  dynamicHostsObserver.observe(document.body, {childList:true});
  watchWorkspace();
  ensureVersionLabels();
  if (!("serviceWorker" in navigator) || !("caches" in window) || !/^https?:$/.test(location.protocol)) return;

  function requestActiveVersion() {
    clearTimeout(versionTimer);
    const controller = navigator.serviceWorker.controller;
    if (controller?.scriptURL !== workerUrl) { showVersion(unconfirmed);versionTimer=setTimeout(()=>showVersion(retryText),8000); return; }
    try {
      controller.postMessage({type:"MILITOPO_GET_SW_VERSION"});
      versionTimer = setTimeout(() => showVersion(retryText), 5000);
    } catch (_) { showVersion(unconfirmed); }
  }
  navigator.serviceWorker.addEventListener("message", event => {
    const {type, buildId} = event.data || {};
    if (type !== "MILITOPO_SW_VERSION" || typeof buildId !== "string" || !buildId ||
        event.source?.scriptURL !== workerUrl) return;
    if (event.source === navigator.serviceWorker.controller) {
      clearTimeout(versionTimer);
      if(pageRelease!==buildId)releaseNews=null;
      if(orientation && pageRelease===buildId && !seen && !requested){
        releaseNews=event.data.news||[];
        void showInstalled();
      }
      showVersion(buildId === pageRelease
        ? `${pageName} · activa${orientation?" ↻":""}`
        : `${pageName} · caché ${versionName(buildId)} · recarga pendiente`);
    } else if (event.source === registration?.waiting && notice && !requested) {
      if(notice.worker===event.source){notice.buildId=buildId;notice.details(buildId,event.data.news);}
    }
  });
  const root = location.pathname.includes("/MILITOPO-V2/")
    ? location.origin + location.pathname.split("/MILITOPO-V2/")[0] + "/MILITOPO-V2/"
    : new URL(swPath,location.href).href.replace(/(?:orientacion\/participante\/|orientacion\/)?sw\.js(?:\?.*)?$/,'');
  async function hasActiveRace() {
    try {
      const cache = await caches.open(guardCache);
      for (const item of guardPaths) {
        const res = await cache.match(new URL(item,root).href);
        if (!res) continue;
        const lock = await res.json();
        const elapsed = Date.now() - Number(lock?.updatedAt || 0);
        if (elapsed >= 0 && elapsed <= 36 * 3600000 &&
            ["racing", "started"].includes(String(lock?.status || "").toLowerCase()) && lock.eventId && lock.runId) return true;
      }
    } catch (_) { return true; } // No arriesgar la sesión si no podemos comprobarlo.
    return false;
  }
  let dismissedWorker=null, noticeFrame=0;
  function visible(node) {
    if(!node||!node.isConnected)return false;
    for(let el=node;el;el=el.parentElement){const css=getComputedStyle(el);if(el.hidden||css.display==="none"||css.visibility==="hidden"||Number(css.opacity)===0)return false;}
    return node.getClientRects().length>0;
  }
  function accountScreenReady() {
    if(document.visibilityState==="hidden"||document.querySelector('#m2RaceV2.m2race-is-racing,[data-militopo-runner-active="true"]'))return false;
    if(document.body.classList.contains("militopo-premium-builder-open")||document.documentElement.classList.contains("mp-update-hold"))return false;
    if(manual&&orientation)return true;
    if(!globalThis.MILITOPO_V2_AUTH?.uid)return false;
    if(visible(document.getElementById("militopoV2AuthOverlay"))||visible(document.getElementById("militopoOrientationModes")))return false;
    if(document.documentElement.classList.contains("mp-cross-hold")||globalThis.MILITOPO_TRANSITION?.active?.())return false;
    const runner=document.getElementById("rhHeaderUser");
    if(runner)return visible(runner) && !document.body.classList.contains("runner-choosing") &&
      !document.body.classList.contains("runner-organizing");
    const organizer=document.getElementById("militopoPremiumHome");
    return Boolean(organizer?.classList.contains("is-open")&&visible(organizer.querySelector("header")));
  }
  function clearNotice(animated=false) {
    if(requested)return;
    manual=false;
    const old=notice;notice=null;
    old?.close(animated===true);
  }
  function askShell(worker,type,timeout=24000){
    return new Promise(resolve=>{
      const channel=new MessageChannel();
      const finish=result=>{clearTimeout(timer);channel.port1.close();resolve(result);};
      const timer=setTimeout(()=>finish({status:"timeout"}),timeout);
      channel.port1.onmessage=e=>finish(e.data||{status:"incomplete"});
      try{worker.postMessage({type},[channel.port2]);}catch(_){finish({status:"incomplete"});}
    });
  }
  let installFailed=false;
  async function checkManually(){
    if(checking||requested||notice)return;
    checking=true;
    clearTimeout(manualTimeout);
    try{
      if(document.body.classList.contains("militopo-premium-builder-open")){showVersion("Guarda y sal antes de actualizar");return;}
      if(!navigator.onLine){showVersion("Sin conexión · reintentar");return;}
      if(await hasActiveRace()){showVersion("Actualización aplazada · carrera activa");return;}
      showVersion("Buscando actualización…");
      if(!registration)watch(await navigator.serviceWorker.register(swPath,{updateViaCache:"none"}));
      if(!registration.waiting&&!registration.installing)await registration.update();
      const worker=registration.installing;
      if(worker){
        showVersion("Descargando…");
        await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>done(false),45000);
          function done(ok){clearTimeout(timer);worker.removeEventListener("statechange",changed);ok?resolve():reject();}
          function changed(){
            if(worker.state==="redundant")done(false);
            else if(worker.state!=="installing")done(true);
          }
          worker.addEventListener("statechange",changed);changed();
        });
      }
      if(registration.waiting){
        dismissedWorker=null;manual=true;
        await showIfWaiting();
        showVersion(notice?"Actualización disponible":"Actualización aplazada");
      }else if(registration.active && registration.active!==navigator.serviceWorker.controller){
        showVersion("Nueva versión activa · vuelve a abrir");
      }else if(installFailed){
        showVersion("Descarga incompleta · pulsa para reintentar");
      }else{
        const worker=navigator.serviceWorker.controller;
        if(!worker||worker.scriptURL!==workerUrl){showVersion(retryText);return;}
        showVersion("Comprobando archivos…");
        const result=await askShell(worker,"MILITOPO_VERIFY_SHELL");
        if(notice||requested||navigator.serviceWorker.controller!==worker)return;
        if(result.status==="race")showVersion("Actualización aplazada · carrera activa");
        else if(result.status!=="ok")showVersion("Verificación pendiente · pulsa para reintentar");
        else if(result.buildId!==pageRelease)showVersion("Versión distinta · guarda y vuelve a abrir");
        else showVersion(pageName+(result.repaired?" · archivos recuperados":" · archivos verificados"));
      }
    }catch(_){showVersion("No se pudo actualizar · reintentar");}
    finally{checking=false;manualTimeout=setTimeout(requestActiveVersion,6500);if(!notice)manual=false;}
  }
  async function showInstalled(){
    if(!releaseNews||seen||opening||notice||requested||checking||registration?.waiting||registration?.installing||
      !accountScreenReady()||document.querySelector("dialog[open]"))return;
    opening=true;
    try{
      const locked=await hasActiveRace();
      try{if(!afterUpdate&&localStorage.getItem(seenKey)==="1")seen=true;}catch(_){}
      if(locked||seen||!releaseNews||notice||requested||checking||registration?.waiting||registration?.installing||
          !accountScreenReady()||document.querySelector("dialog[open]"))return;
      const panel=createUpdatePanel();
      panel.installed(pageRelease,releaseNews);
      panel.open();
      seen=true;
      try{localStorage.setItem(seenKey,"1");}catch(_){}
    }finally{opening=false;}
  }
  function refreshNotice(){
    void showInstalled();
    if(requested || noticeFrame || (!notice && !hasWaitingUpdate()))return;
    noticeFrame=requestAnimationFrame(()=>{noticeFrame=0;if(!accountScreenReady()||notice&&notice.worker!==registration?.waiting)clearNotice();else void showIfWaiting();});
  }
  const accountObserver=new MutationObserver(refreshNotice);
  function hasWaitingUpdate() {
    const worker = registration?.waiting;
    return Boolean(worker && worker !== dismissedWorker);
  }
  function watchAccountIfUpdating() {
    if (hasWaitingUpdate() || registration?.installing || notice) {
      accountObserver.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["class","hidden","style"]});
    } else {
      accountObserver.disconnect();
    }
  }
  window.addEventListener("militopo:v2-auth-ready",refreshNotice);
  window.addEventListener("militopo:account-screen-ready",refreshNotice);
  window.addEventListener("militopo:v2-auth-signed-out",clearNotice);
  function createUpdatePanel(){
    const node=document.createElement("dialog");
    node.id="militopo-version-notice";
    node.setAttribute("aria-label","Actualización de MILITOPO");
    const shell=document.createElement("div");
    node.appendChild(shell);
    const ui=shell.attachShadow({mode:"open"});
    ui.innerHTML=`<style>
      :host{display:block;color-scheme:dark;font:400 16px/1.45 system-ui,-apple-system,sans-serif;letter-spacing:normal;text-transform:none;text-align:left;color:#faf6e9}
      *{box-sizing:border-box}
      .veil{position:fixed;inset:0;display:grid;place-items:center;overflow:auto;overscroll-behavior:contain;
        padding:max(16px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));
        background:#020904bc;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);animation:veil .32s ease;transition:opacity .24s,background .45s}
      .card{position:relative;isolation:isolate;overflow:hidden;width:min(100%,428px);margin:auto;
        border:1px solid #cfb57177;border-radius:28px;background:linear-gradient(148deg,#223626,#101c14 62%);
        box-shadow:0 22px 80px #0009,inset 0 1px #fff1;padding:clamp(20px,6.4vw,32px);
        animation:arrive .56s cubic-bezier(.16,.88,.25,1);transition:opacity .25s,transform .33s}
      .terrain{position:absolute;z-index:-1;top:-44px;right:-78px;width:284px;opacity:.22;mask-image:linear-gradient(225deg,#000 20%,transparent 72%)}
      .top{display:flex;align-items:center;gap:12px;color:#edce82;font-weight:800;font-size:11px;letter-spacing:1.9px}
      .top svg{width:44px;height:44px;flex:none}
      .version{font-weight:600;letter-spacing:.3px;color:#f6dfa6;font-size:12px}
      h2{color:#fff9eb;margin:22px 0 8px;line-height:1.11;font-weight:730;font-size:clamp(26px,7vw,34px);letter-spacing:-1px;text-wrap:balance}
      p{margin:0;color:#cbd6c7;font-size:15px}
      ul{list-style:none;padding:0;margin:20px 0 22px;border-top:1px solid #ffffff20}
      li{display:flex;gap:12px;align-items:center;padding:12px 0;border-bottom:1px solid #ffffff18;font-size:14px;color:#f2f2e7}
      li:before{content:"";flex:none;width:7px;height:7px;border:1.5px solid #e6c273;transform:rotate(45deg);margin:0 3px;background:#d6ad501f}
      button{font:680 16px system-ui;cursor:pointer;width:100%;border:0;border-radius:15px;min-height:51px;display:flex;justify-content:center;align-items:center;gap:10px;transition:transform .16s}
      button:active{transform:scale(.977)}button:focus-visible{outline:3px solid ivory;outline-offset:3px}
      button:disabled{cursor:wait}#install{background:linear-gradient(110deg,#f6dfa6,#e7b750);color:#152014;box-shadow:inset 0 1px #fff6}
      #later{margin-top:9px;color:#e3e7dd;background:#ffffff06;border:1px solid #cad7b935;font-size:15px}
      #problem:not(:empty){font-size:14px;color:#ffce94;margin:0 0 16px}
      .progress{position:fixed;inset:0;display:grid;place-items:center;opacity:0;pointer-events:none;transition:opacity .32s}
      .progress b{font:650 19px system-ui;color:#f7eac8}
      .bar{position:absolute;top:calc(50% + 33px);width:148px;height:3px;border-radius:4px;overflow:hidden;background:#d5b86b33}
      .bar:after{content:"";display:block;width:50%;height:100%;background:#e8c674;border-radius:4px;animation:sweep 1.15s ease-in-out infinite alternate}
      .busy{background:#07110b;overflow:hidden}
      .busy .card,.leaving .card{animation:none;opacity:0;transform:translateY(-15px) scale(.98);pointer-events:none}
      .busy .progress{opacity:1;transition-delay:.21s}
      .leaving{animation:none;opacity:0}
      @keyframes veil{from{opacity:0}}
      @keyframes arrive{from{opacity:0;transform:translateY(-54px) scale(.975)}to{opacity:1;transform:none}}
      @keyframes sweep{from{transform:translateX(0)}to{transform:translateX(100%)}}
      @media(max-height:560px){.card{padding:18px}h2{font-size:24px;margin-top:12px}ul{margin:12px 0}li{padding:8px 0}}
      @media(prefers-reduced-motion:reduce){*,.busy .progress,.bar:after{transition:none!important;animation:none!important;transform:none!important}.bar:after{width:100%}}
    </style>
    <div class="veil">
      <section class="card">
        <svg class="terrain" viewBox="0 0 260 240" fill="none" stroke="#dcbe71" aria-hidden="true">
          ${Array.from({length:15},(_,i)=>`<path transform="translate(${i*6} ${-i*6})" d="M-20 142C45 174 32 68 111 74S163 169 210 166 232 106 284 96"/>`).join("")}
        </svg>
        <div class="top">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="24" cy="24" r="22" fill="#141f14" stroke-width="1"/><path d="M24 32V13m-8 8 8-8 8 8M15 35h18"/>
          </svg>
          <div>MILITOPO<div class="version">Nueva versión</div></div>
        </div>
        <h2>Actualización disponible</h2>
        <p>Estas son las novedades que te esperan.</p>
        <ul></ul>
        <p id="problem" role="alert"></p>
        <button type="button" id="install">Actualizar <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg></button>
        <button type="button" id="later">Más tarde</button>
      </section>
      <div class="progress" role="status" aria-live="polite"><b></b><span class="bar"></span></div>
    </div>`;
    const find=q=>ui.querySelector(q);
    const veil=find(".veil"),button=find("#install"),later=find("#later"),err=find("#problem");
    const details=(version,news)=>{
      find(".version").textContent=version?"Nueva versión · "+versionName(version):"Nueva versión";
      const items=Array.isArray(news)?news.filter(v=>typeof v==="string"&&v.trim()).slice(0,3):[];
      find("ul").replaceChildren(...(items.length?items:["La nueva versión ya se ha descargado. Puedes activarla ahora o continuar y hacerlo más tarde."]).map(value=>{
        const item=document.createElement("li");item.textContent=value;return item;
      }));
      find("p").textContent=items.length?"Estas son las novedades que te esperan.":"Hay una nueva versión de MILITOPO.";
    };
    details();
    node.style.cssText="position:fixed;inset:0;margin:auto;padding:0;border:0;width:100%;height:100%;max-width:none;max-height:none;background:transparent;color:inherit;overflow:hidden;z-index:2147483647";
    const style=document.createElement("style");
    style.textContent="#militopo-version-notice::backdrop{background:transparent}html:has(#militopo-version-notice[open]){overflow:hidden}";
    node.appendChild(style);
    const previous=document.activeElement;
    const panel={node,button,later,details,installed(version,news){
      details(version,news);
      node.setAttribute("aria-label","Novedades de MILITOPO");
      find("h2").textContent="Actualización completada";
      find("p").textContent="Ya tienes la versión "+versionName(version)+".";
      button.textContent="Entendido";
      later.style.display="none";
      let done=false;
      const finish=()=>{if(!done){done=true;panel.close(true);}};
      button.addEventListener("click",finish);
      node.addEventListener("cancel",e=>{e.preventDefault();finish();});
    },open(){
      document.body.appendChild(node);
      if(node.showModal)node.showModal();else node.setAttribute("open","");
      (later.style.display==="none"?button:later).focus({preventScroll:true});
    },busy(value,message=""){
      button.disabled=later.disabled=value;
      if(value)veil.scrollTop=0;
      veil.classList.toggle("busy",value);
      find(".card").inert=value;
      find(".progress b").textContent=value?"Actualizando MILITOPO":"";
      err.textContent=message;
      if(!value)later.focus({preventScroll:true});
    },close(animated){
      const finish=()=>{node.close?.();node.remove();if(previous?.isConnected)previous.focus?.({preventScroll:true});};
      if(!animated||reducedMotion())return finish();
      veil.classList.add("leaving");
      setTimeout(finish,260);
    }};
    return panel;
  }
  function reducedMotion(){return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;}
  let reloading=false,startedAt=0;
  async function showIfWaiting() {
    if(!hasWaitingUpdate()||requested||notice||!navigator.onLine||!accountScreenReady())return;
    if(!manual&&document.querySelector("dialog[open]"))return;
    if(await hasActiveRace()||!accountScreenReady()||!hasWaitingUpdate()||requested||notice||!navigator.onLine)return;
    const worker=registration.waiting;
    const panel=notice=createUpdatePanel();
    panel.worker=worker;
    function later(){
      if(requested||panel!==notice)return;
      dismissedWorker=worker;
      clearNotice(true);
      watchAccountIfUpdating();
    }
    panel.node.addEventListener("cancel",e=>{e.preventDefault();later();});
    panel.later.addEventListener("click",later);
    panel.button.addEventListener("click",async()=>{
      if(requested||notice!==panel||panel.button.disabled)return;
      panel.button.disabled=true;
      const active=await hasActiveRace();
      if(notice!==panel)return;
      if(active||!accountScreenReady()){clearNotice();showVersion("Actualización aplazada");return;}
      if(!navigator.onLine){panel.busy(false,"Sin conexión. Vuelve a intentarlo cuando tengas cobertura.");return;}
      if(registration.waiting!==worker){clearNotice();void showIfWaiting();return;}
      requested=true;
      startedAt=Date.now();
      panel.busy(true);
      function retry(message){
        if(reloading||notice!==panel||!requested)return;
        if(navigator.serviceWorker.controller===worker){reloadOnce();return;}
        clearTimeout(activationTimer);
        requested=false;
        if(!registration.waiting){clearNotice();requestActiveVersion();return;}
        panel.busy(false,message||"Aún no se ha activado. Comprueba la conexión y vuelve a intentarlo.");
      }
      activationTimer=setTimeout(retry,27000);
      const result=await askShell(worker,"MILITOPO_ACTIVATE_UPDATE");
      if(reloading||notice!==panel||!requested)return;
      if(navigator.serviceWorker.controller===worker){reloadOnce();return;}
      if(result.status==="race")retry("Hay una carrera en curso. Actualiza cuando haya terminado.");
      else if(result.status==="incomplete")retry("Faltan archivos de esta versión. Comprueba la conexión y pulsa Actualizar para recuperarlos.");
      else if(result.status==="timeout")retry();
    });
    // Pedir primero los textos al SW en espera. Si es antiguo, conservar el aviso genérico.
    try{worker.postMessage({type:"MILITOPO_GET_SW_VERSION"});}catch(_){}
    panel.open();
  }
  function watch(reg) {
    if (!reg) return;
    registration = reg;
    showIfWaiting();
    function watchInstalling() {
      const installing = reg.installing;
      watchAccountIfUpdating();
      installing?.addEventListener("statechange", () => {
        watchAccountIfUpdating();
        if (installing.state === "installed") {
          installFailed=false;
          void showIfWaiting();
          setTimeout(refreshNotice,500);
        }
        if(orientation && installing.state==="redundant" && !registration.waiting && !requested){
          installFailed=true;
          hasActiveRace().then(active=>showVersion(active?"Actualización aplazada · carrera activa":pageName+" · reintentar ↻"));
        }
      });
    }
    reg.addEventListener("updatefound", watchInstalling);
    watchInstalling();
  }
  function reloadOnce(){
    if(reloading||!requested||navigator.serviceWorker.controller!==notice?.worker)return;
    clearTimeout(activationTimer);
    reloading=true;
    const wait=reducedMotion()?0:Math.max(0,3000-(Date.now()-startedAt));
    setTimeout(async()=>{
      if(await hasActiveRace()||!accountScreenReady()||navigator.serviceWorker.controller!==notice?.worker){
        reloading=requested=false;
        clearNotice();
        showVersion("Recarga aplazada · vuelve a abrir al terminar");
        return;
      }
      try{sessionStorage.setItem("militopo.update.resume",JSON.stringify({time:Date.now(),path:location.pathname,
        mode:orientation?(workerUrl.includes("/participante/")?"runner":"organizer"):"",
        uid:globalThis.MILITOPO_V2_AUTH?.uid||"",build:notice?.buildId||""}));}catch(_){}
      location.reload();
    },wait);
  }
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    releaseNews=null;
    if(requested&&navigator.serviceWorker.controller===notice?.worker){reloadOnce();return;}
    if (!registration?.waiting) clearNotice();
    watchAccountIfUpdating();
    showVersion(unconfirmed);
    requestActiveVersion();
  });
  window.addEventListener("online", () => { registration?.update().catch(()=>{}); showIfWaiting(); requestActiveVersion(); });
  // Comprobar versiones al volver de otra aplicación, sin reactivar durante la carrera.
  let lastForegroundCheck = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    requestActiveVersion();
    refreshNotice();
    if (!navigator.onLine || Date.now() - lastForegroundCheck < 60000) return;
    lastForegroundCheck = Date.now();
    hasActiveRace().then(active => {
      if (!active && registration) registration.update().catch(()=>{}).then(showIfWaiting);
    });
  });
  async function registerUpdater() {
    try {
      const reg = await navigator.serviceWorker.register(swPath, {updateViaCache:"none"});
      watch(reg);
      requestActiveVersion();
      await reg.update().catch(()=>{});
      await showIfWaiting();
    } catch (_) { if(navigator.serviceWorker.controller?.scriptURL!==workerUrl)showVersion(retryText); }
  }
  if(orientation){
    // Una transición puede terminar sin modificar el DOM observado.
    setInterval(()=>{
      if(document.visibilityState!=="visible"||!navigator.onLine||requested||checking||!registration)return;
      if(registration.waiting){refreshNotice();return;}
      if(releaseNews&&!seen)void showInstalled();
      if(!registration.installing&&Date.now()-lastForegroundCheck>=300000){
        lastForegroundCheck=Date.now();
        hasActiveRace().then(active=>{if(!active)registration.update().catch(()=>{});});
      }
    },15000);
    lastForegroundCheck=Date.now();
  }
  void registerUpdater();
  requestActiveVersion();
})();
