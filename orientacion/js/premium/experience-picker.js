/* One experience picker for the organizer and runner views. */
window.createMilitopoExperiencePicker = (() => {
  const artBase=new URL('../../../assets/tactical-gold/',document.currentScript.src);
  // Símbolos de señalética deportiva. Geometría propia, sin fuentes ni imágenes externas.
  function badge(id,shape){
    const gold="url(#mor-"+id+")";
    return `<svg xmlns="http://www.w3.org/2000/svg" class="mor-illustration" viewBox="0 0 128 128" fill="none" focusable="false" aria-hidden="true">
      <defs><linearGradient id="mor-${id}" x1="0" y1="0" x2=".8" y2="1">
        <stop stop-color="#fff3c8"/><stop offset=".52" stop-color="#ecc66e"/><stop offset="1" stop-color="#b6893d"/>
      </linearGradient></defs>
      <circle cx="64" cy="64" r="60" fill="#101d15" stroke="#847345" stroke-width="1.2"/>
      <circle cx="64" cy="64" r="54" stroke="#bca365" stroke-opacity=".46" stroke-width="3" stroke-dasharray="1 6.0686"/>
      <path d="M64 5v8m0 102v8M5 64h8m102 0h8" stroke="#e9c574" stroke-width="2"/>
      ${shape(gold)}
    </svg>`;
  }
  const runnerSvg=badge("stride",gold=>`
    <path d="M19 54h24m-20 8h14M31 70h11" stroke="#c29c54" stroke-width="2.4" stroke-linecap="round"/>
    <path fill="${gold}" d="M54 63 43 78l-15 3-6-4-2 2 3 10 25-2q3 0 5-3l11-12zM56 41l-13 10-4-5 16-14q2-2 6-1l15 5-9 10z"/>
    <path fill="#f7e6b5" d="M79 24q3-6 10-4 8 2 6 10l-2 6q-2 5-7 4l-6-4q-5-4-1-12Z"/>
    <path fill="${gold}" d="M70 37q4-3 10 2l4 4 4 13 14-7 3 6-17 11q-5 3-8-3l-4-7-10 12 13 9q4 3 2 8l-8 17 6 6-1 2-15-3 6-22-18-10q-6-4-3-10l11-16Z"/>
    <path d="m59 61 11-13-8 14z" fill="#fff1cd"/>
  `);
  const organizerSvg=badge("course",gold=>`
    <path d="m25 41 26-10 26 10 26-10v56L77 97 51 87 25 97z" fill="#243426" stroke="${gold}" stroke-width="4" stroke-linejoin="round"/>
    <path d="m51 33 26 10v52L51 85z" fill="#d2af62" fill-opacity=".12"/>
    <path d="M51 33v54m26-45v53" stroke="#aa955f" stroke-width="2"/>
    <g stroke="#f8eaca" stroke-width="2.5" stroke-linejoin="round">
      <path d="m33 81 10-13 4 13zM43 68l17-16m8 1 11 15m6 0 8-11"/>
      <circle cx="62" cy="50" r="5" fill="#132119"/><circle cx="80" cy="73" r="5" fill="#132119"/>
      <circle cx="93" cy="51" r="8" stroke="${gold}"/><circle cx="93" cy="51" r="3.7" stroke="${gold}"/>
    </g>
  `);
  const brandLogo=new URL("../../assets/militopo-logo.png",document.currentScript.src).href;
  const course=`<svg class="mor-trace" viewBox="0 0 160 94" fill="none" stroke="#ffdf91" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
    <path d="M11 68 23 78 8 83Z"/><path d="M16 72 46 38m10-4 35 13m10-3 32-24" stroke-dasharray="4 4"/>
    <circle cx="51" cy="33" r="5.5"/><circle cx="96" cy="48" r="5.5"/><circle cx="141" cy="15" r="9"/><circle cx="141" cy="15" r="5"/>
  </svg>`;
  function choiceCard(mode,title,description,icon,art){
    return `<button type="button" class="mor-tile" data-mor-choice="${mode}">
      <img class="mor-scenery" alt="" src="${new URL(art,artBase).href}" fetchpriority="high">
      <span class="mor-shade" aria-hidden="true"></span>
      ${mode==="organizer"?course:""}
      <span class="mor-medal" aria-hidden="true">${icon}</span>
      <span class="mor-action">
        <span class="mor-copy"><strong>${title}</strong><span class="mor-description">${description}</span><span class="mor-preparing" role="status">Preparando…</span></span>
        <span class="mor-load" aria-hidden="true"></span>
      </span>
    </button>`;
  }
  return function createExperiencePicker(select){
    const root=document.createElement("section");
    root.id="militopoOrientationModes";root.className="mor-mode-gate";root.hidden=true;
    root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-labelledby","morModeHeading");
    root.innerHTML=`<div class="mor-deck">
      <div class="mor-mast">
        <div class="mor-wordmark"><img class="mor-logo" src="${brandLogo}" alt="" width="72" height="72" fetchpriority="high"><span>MILITOPO<small>ORIENTACIÓN</small></span></div>
        <div class="mor-account">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/></svg>
          <span data-mor-user></span>
        </div>
      </div>
      <h1 id="morModeHeading">Elige tu <span>experiencia.</span></h1>
      <div class="mor-tiles" role="group" aria-labelledby="morModeHeading">
        ${choiceCard("runner","Correr","Mis carreras y resultados",runnerSvg,"terrain-orienteer.webp")}
        ${choiceCard("organizer","Organizar","Crear y gestionar carreras",organizerSvg,"race-ridgeline.webp")}
      </div>
      <p data-mor-error role="status"></p>
      <div class="mor-switch-hint">
        Puedes cambiar de modo cuando quieras
      </div>
    </div>`;
    let choice=null;
    const reduced=()=>window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.resetChoice=()=>{
      if(!choice)return;
      choice.fade?.cancel();
      choice.button.classList.remove("mor-selected");
      delete root.dataset.entering;
      root.removeAttribute("aria-busy");
      choice=null;
      window.removeEventListener("pagehide",root.resetChoice);
    };
    // Preparar el destino en paralelo. Solo se espera el tiempo restante.
    root.waitForChoice=async()=>{
      const current=choice;
      if(!current)return true;
      const remaining=current.until-performance.now();
      if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
      return current===choice&&root.isConnected&&!root.hidden;
    };
    root.revealChoice=async(signal,show)=>{
      if(!await root.waitForChoice()||signal?.aborted)return false;
      if(show?.()===false)return false;
      const current=choice;
      if(current&&!reduced()&&root.animate){
        current.fade=root.animate([{opacity:1},{opacity:0}],{duration:220,easing:"ease-in-out",fill:"forwards"});
        await current.fade.finished.catch(()=>{});
      }
      return choice===current&&!signal?.aborted;
    };
    root.addEventListener("click",e=>{
      const button=e.target.closest("[data-mor-choice]");
      if(!button||button.disabled||choice||button.getAttribute("aria-busy")==="true"||globalThis.MILITOPO_TRANSITION?.active?.())return;
      root.querySelector("[data-mor-error]").textContent="";
      const offset=Math.max(0,-root.getBoundingClientRect().top);
      root.setAttribute("aria-busy","true");
      choice={button,until:performance.now()+(reduced()?0:190)};
      root.dataset.entering=button.dataset.morChoice;
      button.classList.add("mor-selected");
      root.scrollTop=offset;
      window.addEventListener("pagehide",root.resetChoice,{once:true});
      try{if(select(button.dataset.morChoice)===false)root.resetChoice();}
      catch(error){root.resetChoice();throw error}
    });
    return root;
  }
})();
