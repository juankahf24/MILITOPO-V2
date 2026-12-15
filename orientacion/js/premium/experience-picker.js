/* One experience picker for the organizer and runner views. */
window.createMilitopoExperiencePicker = (() => {
  const iconUrl = new URL('../../../icons/militopo-512.png', document.currentScript.src).href;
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
  return function createExperiencePicker(select){
    const root=document.createElement("section");root.id="militopoOrientationModes";root.className="mor-mode-gate";root.hidden=true;
    root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-labelledby","morModeHeading");
    root.innerHTML=`<div class="mor-mode-panel">
      <div class="mor-mode-brand"><div class="mor-brand-mark"><img src="${iconUrl}" alt="" width="64" height="64"><span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="m12 3 4 9-4 9-4-9Z" fill="#d9b96a"/><path d="m12 3 4 9h-8Z" fill="#fff3c6"/></svg></span></div><div class="mor-brand-copy"><span class="mor-brand-kicker">MILITOPO <i aria-hidden="true">/</i> ORIENTACIÓN</span><h1 id="morModeHeading">Elige tu experiencia<span aria-hidden="true">.</span></h1><p>Un perfil. Dos formas de vivir cada carrera.</p></div></div>
      <div class="mor-mode-choices" role="group" aria-label="Seleccionar modo">
        <button type="button" class="mor-mode-choice" data-mor-choice="runner"><span class="mor-choice-symbol" style="border-radius:50%;background:transparent!important" aria-hidden="true">${runnerSvg}</span><span class="mor-choice-copy"><small class="mor-choice-kicker">TU PRÓXIMO RETO</small><strong>Correr</strong><span>Mis carreras, GPS, clasificación y rendimiento.</span><span class="mor-choice-tags" aria-hidden="true"><em>GPS</em><em>RESULTADOS</em></span></span><b>ENTRAR COMO CORREDOR <i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></i></b></button>
        <button type="button" class="mor-mode-choice is-organizer" data-mor-choice="organizer"><span class="mor-choice-symbol" style="border-radius:50%;background:transparent!important" aria-hidden="true">${organizerSvg}</span><span class="mor-choice-copy"><small class="mor-choice-kicker">DE LA IDEA A LA META</small><strong>Organizar</strong><span>Diseñar, gestionar y seguir una carrera paso a paso.</span><span class="mor-choice-tags" aria-hidden="true"><em>RECORRIDOS</em><em>GESTIÓN</em></span></span><b>ABRIR CENTRO DE CARRERAS <i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></i></b></button>
      </div><p data-mor-error role="status"></p><div class="mor-mode-foot"><span><i aria-hidden="true">✓</i> Una cuenta. Tu actividad siempre contigo.</span><small data-mor-user></small></div>
    </div>`;
    root.addEventListener("click",e=>{const action=e.target.closest("[data-mor-choice]")?.dataset.morChoice;if(action)select(action)});
    return root;
  }
})();
