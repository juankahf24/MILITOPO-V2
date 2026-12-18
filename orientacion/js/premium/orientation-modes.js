/* MILITOPO R3 · selector único de modo. Los permisos nunca dependen del modo elegido. */
(()=>{
  if(globalThis.MILITOPO_ORIENTATION_MODES)return;
  const ROLES=new Set(["organizer","super_admin"]);
  let root=null,lastUid="",auth=null,opened=false;
  const eligible=()=>Boolean(auth?.uid&&auth?.emailVerified&&ROLES.has(String(auth.role||"").toLowerCase()));
  function ensure(){
    if(!root?.isConnected){
      root=window.createMilitopoExperiencePicker(select);
      document.body.append(root);
    }
    return root;
  }
  function close(){if(root){root.hidden=true;root.resetChoice();}document.body.classList.remove("mor-choice-open");opened=false}
  function show(){if(!eligible())return false;document.body.classList.add("mor-organizer-shell");ensure();root.querySelector("[data-mor-user]").textContent=auth.displayName||"";
    globalThis.MILITOPO_PREMIUM?.get?.("organizer-home")?.close?.();root.hidden=false;document.body.classList.add("mor-choice-open");opened=true;window.scrollTo({top:0,behavior:"instant"});return true}
  const getHome=()=>globalThis.MILITOPO_PREMIUM?.get?.("organizer-home");
  const returning=()=>{const r=globalThis.MILITOPO_UPDATE_RETURN;return r?.mode==="organizer"&&(!r.uid||r.uid===auth?.uid);};
  const directed=()=>returning()||globalThis.MILITOPO_EMBEDDED_CENTER||new URLSearchParams(location.search).get("militopo_mode")==="organizer";

  async function openOrganizer(signal) {
    const uid=auth?.uid;
    const transition=globalThis.MILITOPO_TRANSITION;
    const home=getHome() || await transition?.waitFor(getHome,signal);
    if(!eligible() || !home)throw new Error("No se pudo abrir el Centro de Carreras.");
    try {
      const view=await home.prepare();
      if(root?.dataset.entering && signal && transition?.settleView)await transition.settleView(view,signal);
      if(signal?.aborted)throw signal.reason;
      if(!eligible()||auth.uid!==uid)throw new Error("La sesión ha cambiado.");
      if(directed()&&!globalThis.MILITOPO_EMBEDDED_CENTER){
        const url=new URL(location.href);
        url.searchParams.delete("militopo_mode");
        history.replaceState(history.state,"",url);
      }
      if(root?.dataset.entering && !await root.revealChoice(signal))return view;
      if(!eligible()||auth.uid!==uid)throw new Error("La sesión ha cambiado.");
      close();
      window.scrollTo({top:0,behavior:"instant"});
      return view;
    } catch(error) {
      if(!signal?.aborted)show();
      throw error;
    }
  }

  function select(mode) {
    if(!eligible())return false;
    const button=root?.querySelector(`[data-mor-choice="${mode}"]`);
    const transition=globalThis.MILITOPO_TRANSITION;
    const status=root?.querySelector("[data-mor-error]");
    if(status)status.textContent="";
    if(mode==="runner"){
      const uid=auth.uid, source=root;
      const enter=async()=>{
        if(source&&!await source.waitForChoice())return;
        if(!eligible()||auth.uid!==uid){source?.resetChoice();return}
        if(!transition){location.assign("./participante/");return}
        const ok=await transition.navigate("./participante/",{button});
        if(!ok||!button?.disabled){source?.resetChoice();return}
        // También liberar la tarjeta si vence el plazo de navegación.
        const unlock=new MutationObserver(()=>{
          if(!button.disabled){unlock.disconnect();source?.resetChoice();}
        });
        unlock.observe(button,{attributes:true,attributeFilter:["disabled"]});
      };
      void enter().catch(reportSelectionError);
      return true;
    }
    if(mode!=="organizer")return false;
    const prepare=async signal=>{
      const view=await openOrganizer(signal);
      transition?.soft(view?.querySelector(".mpp-r3-header"));
      return view;
    };
    if(button && transition?.runInline)void transition.runInline(button,prepare).then(ok=>{if(!ok)root?.resetChoice()}).catch(reportSelectionError);
    else void prepare().catch(reportSelectionError);
    return true;
  }

  function reportSelectionError(error) {
    root?.resetChoice();
    const status=root?.querySelector("[data-mor-error]");
    if(status)status.textContent=error?.message || "No se pudo abrir la pantalla. Vuelve a intentarlo.";
  }

  function prepareEntry(signal) {
    if(directed())return openOrganizer(signal);
    if(!show())throw new Error("No se pudo abrir el selector de experiencia.");
    return root;
  }

  function onAuth(candidate) {
    auth=candidate||globalThis.MILITOPO_V2_AUTH||null;
    if(!eligible()){close();document.body.classList.remove("mor-organizer-shell");lastUid="";return;}
    document.body.classList.add("mor-organizer-shell");
    if(lastUid===auth.uid)return;
    lastUid=auth.uid;
    // On entry the controller alone opens and awaits the requested screen.
    if(globalThis.MILITOPO_EMBEDDED_CENTER||globalThis.MILITOPO_TRANSITION?.isEntering("orientation"))return;
    if(directed())select("organizer");else show();
  }
  globalThis.MILITOPO_ORIENTATION_MODES=Object.freeze({open:show,close,select,prepareEntry,isOpen:()=>opened,canOrganize:eligible});
  addEventListener("militopo:v2-auth-ready",e=>onAuth(e.detail));
  if(globalThis.MILITOPO_V2_AUTH)onAuth(globalThis.MILITOPO_V2_AUTH);
})();
