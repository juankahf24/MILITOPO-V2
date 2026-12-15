// Display the invitation only after Firebase has restored a verified session.
// Opening or dismissing it makes no registration writes.
export async function showRaceLink({fragment, user, call, current, openRace}) {
  const match = /^#invitacion=([A-Za-z0-9_-]{1,120})\.([a-f0-9]{64})$/.exec(fragment);
  const dialog = document.createElement("dialog");
  dialog.id = "rhRaceLink";
  dialog.setAttribute("aria-labelledby","rhJoinTitle");
  dialog.innerHTML = `
    <style>
      #rhRaceLink{box-sizing:border-box;position:fixed;inset:0;margin:auto;padding:0;width:min(92vw,450px);max-width:92vw;max-height:88vh;max-height:88dvh;overflow:auto;overscroll-behavior:contain;background:#14251a;color:#f5f1e6;border:1px solid #aa9158;border-radius:24px;box-shadow:0 24px 80px #0009;text-align:left;font-family:system-ui,sans-serif}
      #rhRaceLink::backdrop{background:#020a06cb;backdrop-filter:blur(5px)}
      #rhRaceLink .rh-join-cover{background:linear-gradient(0deg,#14251a 0%,#09190fc9 58%,#08160d55),url("../../assets/tactical-gold/race-ridgeline.webp") center/cover;padding:38px 22px 10px}
      #rhRaceLink small{display:flex;align-items:center;gap:8px;font-size:11px;font-weight:850;letter-spacing:.13em;color:#f3d787}
      #rhRaceLink h2{color:#fff9eb;margin:12px 0 0;font-size:clamp(23px,6.4vw,32px);line-height:1.13;letter-spacing:-.03em;overflow-wrap:anywhere;text-transform:none}
      #rhRaceLink .rh-join-inner{padding:6px 22px 22px}
      #rhRaceLink p{font-size:15px;line-height:1.45;overflow-wrap:anywhere;margin:0 0 16px}
      #rhRaceLink .rh-join-facts{font-size:14px;color:#f3d787;font-weight:750}
      #rhRaceLink .rh-join-user{padding:12px 14px;background:#0c1a11;border-radius:14px;color:#d4dfd4}
      #rhRaceLink button{width:100%;display:block;min-height:48px;color:#f5f1e6;border:1px solid #a48f5f;background:transparent;border-radius:14px;padding:12px;margin:9px 0 0;font-size:15px;font-weight:800;text-transform:none;letter-spacing:0}
      #rhRaceLink button::after{display:none!important}
      #rhRaceLink button[data-join]{color:#111c11!important;background:linear-gradient(115deg,#fae19a,#dbac4b)!important}
      #rhRaceLink button:disabled{opacity:.68}
      #rhRaceLink [hidden]{display:none!important}
    </style>
    <div class="rh-join-cover">
      <small><svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 22V3m0 1c5-5 9 5 15 0v10c-6 5-10-5-15 0"/></svg>INVITACIÓN A CARRERA</small>
      <h2 id="rhJoinTitle">Comprobando invitación…</h2>
    </div>
    <div class="rh-join-inner">
      <p class="rh-join-facts" hidden></p>
      <p class="rh-join-user"></p>
      <p role="status" aria-live="polite"></p>
      <button type="button" data-join hidden>Aceptar invitación</button>
      <button type="button" data-dismiss>Ahora no</button>
    </div>`;
  const title = dialog.querySelector("h2"), facts = dialog.querySelector(".rh-join-facts");
  const note = dialog.querySelector("[role=status]"), yes = dialog.querySelector("[data-join]");
  const no = dialog.querySelector("[data-dismiss]");
  dialog.querySelector(".rh-join-user").textContent = "Tu cuenta · " + (user.email || user.displayName || "MILITOPO");
  document.body.append(dialog);
  dialog.showModal();
  function dismiss() {
    if (location.hash === fragment) history.replaceState(history.state,"",location.pathname + location.search);
    dialog.close();
    dialog.remove();
  }
  no.onclick = dismiss;
  dialog.oncancel = e => { e.preventDefault(); if (!no.disabled) dismiss(); };
  if (!match) {
    title.textContent = "Enlace incompleto";
    note.textContent = "Vuelve a abrir el enlace completo que compartió la organización.";
    no.textContent = "Cerrar";
    return;
  }
  const [,eventId,secret] = match;
  const valid = () => dialog.open && current() && location.hash === fragment;
  let next = "view";
  async function run() {
    if (yes.disabled || !valid()) return;
    yes.disabled = true;
    no.disabled = next !== "view";
    note.textContent = next === "view" ? "Consultando la carrera…" : next === "accept" ? "Confirmando tu plaza y recorrido…" : "Abriendo tu carrera…";
    try {
      if (next !== "open") {
        const {data} = await call({action:next,eventId,secret});
        if (!valid()) return;
        if (data.eventId !== eventId) throw new Error("La carrera no coincide con la invitación.");
        title.textContent = data.eventName;
        const mode = data.courseFormat === "mixed" ? "Mixta por bloques" : data.courseFormat === "score" ? "Score" : data.courseFormat === "free" ? "Orden libre" : "Lineal";
        facts.textContent = mode + "  ·  " + (data.punchMethod === "classic" ? "Pinzas clásicas" : "Móvil · GPS o QR");
        facts.hidden = false;
        if (!data.joined) {
          next = "accept";
          note.textContent = "Al aceptar, MILITOPO te asignará una plaza y un recorrido. La salida seguirá a cargo de la organización.";
          yes.hidden = false;
          yes.textContent = "Aceptar invitación";
          no.textContent = "Ahora no";
          return;
        }
        next = "open";
      }
      if (await openRace(eventId,valid)) dismiss();
      else throw new Error("Tu plaza está confirmada. Vuelve a abrir la ficha desde Carreras → Activas.");
    } catch (error) {
      if (!valid()) return;
      const permanent = ["not-found","permission-denied","failed-precondition","resource-exhausted"].includes(String(error.code || "").replace("functions/",""));
      if (next === "view") title.textContent = "Invitación de carrera";
      note.textContent = next === "open" ? "Tu plaza está confirmada. Puedes volver a abrir la ficha desde Carreras." :
        permanent ? error.message : "No se pudo comprobar la inscripción. Revisa tu conexión y vuelve a intentarlo.";
      yes.hidden = permanent;
      yes.textContent = next === "open" ? "Abrir mi carrera" : "Reintentar";
      no.textContent = "Cerrar";
    } finally {
      yes.disabled = no.disabled = false;
      if (dialog.open && !valid()) dismiss();
    }
  }
  yes.onclick = run;
  await run();
}
