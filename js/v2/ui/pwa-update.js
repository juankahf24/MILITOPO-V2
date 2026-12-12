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
  const unconfirmed = `${pageName} · caché sin confirmar`;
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
    if (controller?.scriptURL !== workerUrl) { showVersion(unconfirmed); return; }
    try {
      controller.postMessage({type:"MILITOPO_GET_SW_VERSION"});
      versionTimer = setTimeout(() => showVersion(unconfirmed), 5000);
    } catch (_) { showVersion(unconfirmed); }
  }
  navigator.serviceWorker.addEventListener("message", event => {
    const {type, buildId} = event.data || {};
    if (type !== "MILITOPO_SW_VERSION" || typeof buildId !== "string" || !buildId ||
        event.source?.scriptURL !== workerUrl) return;
    if (event.source === navigator.serviceWorker.controller) {
      clearTimeout(versionTimer);
      showVersion(buildId === pageRelease
        ? `${pageName} · activa${orientation?" ↻":""}`
        : `${pageName} · caché ${versionName(buildId)} · recarga pendiente`);
    } else if (event.source === registration?.waiting && notice && !requested) {
      notice.firstElementChild.textContent = `Disponible MILITOPO ${versionName(buildId)}`;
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
  function clearNotice() { manual=false;notice?.remove(); notice = null; }
  async function checkManually(){
    if(checking||requested)return;
    checking=true;
    clearTimeout(manualTimeout);
    try{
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
      }else showVersion(pageName+" · sin novedades");
    }catch(_){showVersion("No se pudo actualizar · reintentar");}
    finally{checking=false;manualTimeout=setTimeout(requestActiveVersion,6500);if(!notice)manual=false;}
  }
  function refreshNotice(){
    if(noticeFrame || (!notice && !hasWaitingUpdate()))return;
    noticeFrame=requestAnimationFrame(()=>{noticeFrame=0;if(!accountScreenReady())clearNotice();else void showIfWaiting();});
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
  async function showIfWaiting() {
    if (!hasWaitingUpdate() || requested || notice || !navigator.onLine || !accountScreenReady()) return;
    if (await hasActiveRace() || !accountScreenReady() || !registration?.waiting || registration.waiting===dismissedWorker || requested || notice || !navigator.onLine) return;
    notice = document.createElement("aside");
    notice.id = "militopo-version-notice";
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-label", "Actualización de MILITOPO disponible");
    Object.assign(notice.style, {position:"fixed",left:"12px",right:"12px",bottom:"calc(14px + env(safe-area-inset-bottom, 0px))",zIndex:"2147483646",maxWidth:"460px",margin:"0 auto",background:"#14241b",color:"#f4f3e9",border:"1px solid #72866c",borderRadius:"14px",boxShadow:"0 8px 32px #0008",padding:"12px",font:"600 13px system-ui,sans-serif",display:"flex",alignItems:"center",gap:"10px"});
    const label = document.createElement("span"); label.textContent = "Nueva versión disponible"; label.style.flex = "1";
    const button = document.createElement("button"); button.type = "button"; button.textContent = "Actualizar";
    Object.assign(button.style, {background:"#eaf1d9",color:"#102015",border:0,borderRadius:"9px",padding:"10px",font:"700 13px system-ui"});
    const later = document.createElement("button"); later.type = "button"; later.textContent = "Ahora no";
    Object.assign(later.style, {background:"transparent",color:"#cbd7c7",border:0,font:"12px system-ui"});
    later.addEventListener("click",()=>{dismissedWorker=registration?.waiting;clearNotice();watchAccountIfUpdating();});
    button.addEventListener("click", async () => {
      button.disabled = true;
      if (await hasActiveRace()) { label.textContent = "Actualización aplazada hasta terminar la carrera"; button.disabled = false; return; }
      const worker = registration?.waiting;
      if (!worker) { clearNotice(); return; }
      requested = true;
      label.textContent = "Activando nueva versión…";
      function restoreButton() {
        requested = false;
        label.textContent = "Actualización pendiente. Vuelve a intentarlo.";
        button.disabled = false;
      }
      try {
        worker.postMessage({type:"MILITOPO_ACTIVATE_UPDATE"});
        activationTimer = setTimeout(restoreButton, 12000);
      } catch (_) { restoreButton(); }
    });
    notice.append(label,button,later); document.body.appendChild(notice);
    try { registration.waiting.postMessage({type:"MILITOPO_GET_SW_VERSION"}); } catch (_) {}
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
          void showIfWaiting();
          setTimeout(refreshNotice,500);
        }
        if(orientation && installing.state==="redundant" && !registration.waiting && !requested){
          hasActiveRace().then(active=>showVersion(active?"Actualización aplazada · carrera activa":pageName+" · reintentar ↻"));
        }
      });
    }
    reg.addEventListener("updatefound", watchInstalling);
    watchInstalling();
  }
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (requested && navigator.serviceWorker.controller?.scriptURL === workerUrl) {
      clearTimeout(activationTimer);
      location.reload();
      return;
    }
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
    } catch (_) { /* La app sigue funcionando con su versión existente. */ }
  }
  if(orientation){
    // Una transición puede terminar sin modificar el DOM observado.
    setInterval(()=>{
      if(document.visibilityState!=="visible"||!navigator.onLine||requested||checking||!registration)return;
      if(registration.waiting){refreshNotice();return;}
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
