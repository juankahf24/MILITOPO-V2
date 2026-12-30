/* Respuesta común al toque, al clic y a la activación por teclado. */
(() => {
  const selector=".mt-main-tabs>button,.mt75-nav [data-race-tab],.mt75-nav [data-profile-tab],.mt76-filters [data-history-filter],.mpb-progress [data-mpb-jump]";
  const effects=new WeakMap();

  function pulse(button) {
    if(!button?.isConnected || button.disabled || !button.animate)return;
    effects.get(button)?.();
    if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const wave=document.createElement("i");
    wave.setAttribute("aria-hidden","true");
    wave.style.cssText="position:absolute;inset:4px 2px;pointer-events:none;border-radius:14px;background:linear-gradient(115deg,#fff3bd59,#a0f4e437);box-shadow:inset 0 0 0 1px #ffefbca8;z-index:3";
    button.append(wave);
    const flash=wave.animate([
      {opacity:.85,transform:"scale(.78)"},
      {opacity:.54,transform:"scale(1)",offset:.34},
      {opacity:0,transform:"scale(1.02)"}
    ],{duration:310,easing:"ease-out",fill:"forwards"});
    const art=button.querySelector("svg")||button;
    const bounce=art.animate([
      {transform:"scale(.80)"},{transform:"scale(1.12)",offset:.38},
      {transform:"scale(.97)",offset:.72},{transform:"scale(1)"}
    ],{duration:255,easing:"ease-out"});
    const clear=()=>{
      flash.oncancel=flash.onfinish=null;
      flash.cancel();bounce?.cancel();wave.remove();
      effects.delete(button);
    };
    effects.set(button,clear);
    flash.oncancel=flash.onfinish=clear;
  }
  document.addEventListener("click",event=>{
    const button=event.target.closest?.(selector);
    if(!button||button.disabled)return;
    const nav=button.closest("nav");
    // Al cambiar de paso el asistente puede reconstruir los botones.
    requestAnimationFrame(()=>pulse(button.isConnected?button:nav?.querySelector('[aria-current="step"]')));
  },true);
})();
