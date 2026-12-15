/* MILITOPO V2 · Fase E2 · invitaciones por @usuario, correo y lotes.
   La invitación por enlace se confirma en el servidor. */
import "../bootstrap.js";
import {raceStartMs} from "../race/race-info-ui.js?v=2.0.78";
import {
  collection,
  doc,
  documentId,
  endAt,
  getDoc,
  getDocs,
  limit,
  orderBy,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  startAt,
  startAfter,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const MANAGER_ROLES = new Set(["organizer", "super_admin"]);
const ALLOWED_EVENT_STATES = new Set(["published"]);
const state = {
  auth: globalThis.MILITOPO_V2_AUTH || null,
  services: null,
  event: null,
  rows: [],
  filter: "all",
  busy: false,
  panel: null,
  list: null,
  status: null,
  target: null,
  bulk: null,
  create: null,
  bulkCreate: null,
  userSearch: null,
  userResults: null,
  selectedBox: null,
  selectedCreate: null,
  selectedUsers: new Map(),
  directoryCache: new Map(),
  directoryIndex: [],
  directoryIndexPromise: null,
  directoryIndexLoadedAt: 0,
  directorySearchTimer: null,
  loadedEventId: "",
  loading: false,
  realtimeUnsub: null,
  realtimeKey: ""
};

function roleOf() {
  const role = String(state.auth?.role || "runner");
  return ["runner", "organizer", "super_admin"].includes(role) ? role : "runner";
}
function canManage() { return Boolean(state.auth?.uid && state.auth?.emailVerified && MANAGER_ROLES.has(roleOf())); }
function currentEventId() { return String(document.getElementById("eventId")?.value || "").trim(); }
function normalizedEmail(value) { return String(value || "").trim().toLowerCase().slice(0, 254); }
function validEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
function normalizeUsername(value) { return String(value || "").trim().toLowerCase().replace(/^@+/, "").slice(0, 24); }
function normalizeDirectorySearch(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 80);
}
function validUsername(value) { return /^[a-z0-9._-]{3,24}$/.test(normalizeUsername(value)); }
function esc(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}
function formatDate(value) {
  try {
    const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleString("es-ES") : "—";
  } catch (_) { return "—"; }
}
async function services() {
  if (state.services) return state.services;
  state.services = await globalThis.MILITOPO_V2.firebase();
  return state.services;
}
function invitationUrl(id) {
  const root = new URL("../", window.location.href);
  root.hash = "";
  root.search = "";
  root.searchParams.set("invite", String(id));
  return root.href;
}
function zoneOf(event){
  const name=String(event.meetingPoint?.name||"").replace(/[\r\n*]+/g," ").trim();
  return /^Punto (seleccionado en el mapa|de encuentro)$/i.test(name)?"":name.slice(0,100);
}
function planUrl(id,plan){
  const project=globalThis.MILITOPO_V2_CONFIG?.firebase?.projectId;
  if(!project || !/^[a-f0-9]{64}$/.test(plan?.key))return "";
  return "https://europe-west1-"+project+".cloudfunctions.net/orientationPublicPlan?id="+encodeURIComponent(id)+"&key="+plan.key;
}
function raceInvitation(event,url,info={}){
  const clean=value=>String(value||"").replace(/[\r\n*]+/g," ").trim();
  const zone=clean(info.plan?.zone||info.zone||zoneOf(event));
  const lines=["🧭 *MILITOPO · Orientación deportiva*","","¡Hola! Te invitamos a nuestra próxima carrera de orientación.","",
    "🏆 *"+(clean(event.eventName)||"Carrera de orientación")+"*"];
  if(zone)lines.push("📍 "+zone);
  const ms=raceStartMs(event.scheduledStartAt);
  if(Number.isFinite(ms)){
    try{
      const timeZone=event.timeZone||"Europe/Madrid";
      lines.push("📅 "+new Intl.DateTimeFormat("es-ES",{timeZone,dateStyle:"long"}).format(ms),
        "🕘 Inicio previsto · "+new Intl.DateTimeFormat("es-ES",{timeZone,timeStyle:"short"}).format(ms)+" h");
    }catch{}
  }
  const free=["score","free","mixed"].includes(event.courseFormat);
  const km=info.distance>0?Number(info.distance).toLocaleString("es-ES",{maximumFractionDigits:2})+" km":"";
  lines.push("🗺️ "+(event.courseFormat==="mixed"?"Mixta por bloques":event.courseFormat==="score"?"Score":free?"Orden libre":"Recorrido lineal"),
    event.punchMethod==="classic"?"🎟️ Fichaje con pinzas clásicas":"📱 Fichaje por GPS o QR",
    "📏 Distancia media · "+(km|| (free?"Variable según el itinerario":"Sin datos")),
    "⛰️ Dificultad media · "+(info.level||(free?"Variable según el itinerario":"Sin datos")));
  if(event.courseFormat==="mixed")lines.push("Completa los bloques en orden. Dentro de cada bloque libre, elige el orden de las balizas.");
  else if(free&&(km||info.level))lines.push("Valores orientativos. Tú eliges el orden de las balizas.");
  const pdf=planUrl(event.eventId,info.plan);
  if(pdf)lines.push("","📄 *Descargar plano sin balizas y simbología general*",pdf);
  lines.push("","👉 *Inscríbete en MILITOPO*","Inicia sesión o crea tu cuenta y acepta la invitación.",url,"","¡Nos vemos en la salida!");
  return lines.join("\n");
}
function shareMessage(row){
  return raceInvitation({...state.event,eventName:row.eventName||state.event?.eventName},invitationUrl(row.id),state.shareInfo);
}

function eventStatusLabelEs(value) {
  const key = String(value || "draft").toLowerCase();
  return ({ draft:"BORRADOR", prepared:"PREPARADO", published:"PUBLICADO", live:"EN DIRECTO", finished:"FINALIZADO", archived:"FINALIZADO" })[key] || "BORRADOR";
}
function statusLabel(row) {
  const status = String(row.status || "pending");
  if (status === "accepted") return "ACEPTADA";
  if (status === "revoked") return "REVOCADA";
  if (status === "withdrawn") return "PLAZA CANCELADA POR EL CORREDOR";
  if (status === "declined") return "RECHAZADA POR EL CORREDOR";
  return "PENDIENTE";
}
function targetLabel(row) {
  if (row.targetUsername) return `@${row.targetUsername}${row.targetDisplayName ? ` · ${row.targetDisplayName}` : ""}`;
  return row.targetEmail || "Sin destinatario";
}
function injectStyle() {
  if (document.getElementById("m2InviteStyle")) return;
  const style = document.createElement("style");
  style.id = "m2InviteStyle";
  style.textContent = `
    #m2RaceLink{box-sizing:border-box;min-width:0;width:100%;margin:12px 0 18px;padding:14px;border:1px solid #977e46;border-radius:16px;background:linear-gradient(125deg,#2c3422,#101f16);color:#f5f1e6}
    #m2RaceLink[hidden],#m2RaceLink [hidden]{display:none!important}
    #m2RaceLink strong{display:flex;align-items:center;gap:8px;font-size:17px;color:#f3d787}
    #m2RaceLink p{margin:8px 0 12px;font-size:14px;line-height:1.45;color:#ebe9de}
    #m2RaceLink input{box-sizing:border-box;width:100%;min-width:0;font:16px system-ui;margin:0 0 10px;padding:10px;text-transform:none!important}
    #m2RaceLink div{display:flex;flex-wrap:wrap;gap:8px}
    #m2RaceLink button{flex:1 1 115px;min-height:44px;min-width:0;padding:9px 5px!important;border-radius:12px;font-size:13px!important;font-weight:800;white-space:normal!important}
    #m2RaceLink button::after{display:none!important}
    #m2RaceLink button:is([data-link-action="getOrCreate"],[data-link-action="copy"]){background:linear-gradient(120deg,#f3d787,#d8b45f)!important;color:#161c10!important}
    #m2RaceLink [data-plan-details]{display:block;margin-bottom:12px;padding:12px 0 0;border-block:1px solid #977e4670}
    #m2RaceLink [data-plan-details] label{display:grid;gap:7px;color:#f3d787;font-size:14px}
    #m2RaceLink [data-plan-details] input{text-align:left;color:#fff;background:#101b12;border-radius:10px;border:1px solid #c1a961}
    #m2RaceLink button[data-link-action="prepare"]{background:#215338!important;color:white!important}
    #m2RaceLink button[data-link-action="disable"]{flex-basis:100%;color:#ffb8a7!important;background:transparent!important;border:1px solid #ac6555!important}
    .m2-invites{margin:14px 0;padding:14px;border:1px solid rgba(255,255,255,.16);border-radius:14px;background:rgba(255,255,255,.035)}
    .m2-invites-head{display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
    .m2-invites-title{font-weight:900;letter-spacing:.04em}.m2-invites-chip{font-size:.75rem;font-weight:900;border:1px solid rgba(245,204,121,.32);border-radius:999px;padding:5px 9px}
    .m2-invites-form{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end}.m2-invites-form label,.m2-invites-bulk label{display:grid;gap:5px;font-size:.82rem;font-weight:800}
    .m2-invites input,.m2-invites textarea{width:100%;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:#0d140b;color:#fff;padding:10px 12px;font:inherit;font-size:16px;box-sizing:border-box}
    .m2-invites input{min-height:44px}.m2-invites textarea{min-height:110px;resize:vertical;line-height:1.45}
    .m2-invites button{min-height:44px;border-radius:10px;border:1px solid rgba(245,204,121,.35);background:rgba(245,204,121,.14);color:inherit;padding:9px 12px;font:inherit;font-weight:900;cursor:pointer}.m2-invites button:disabled{opacity:.45;cursor:not-allowed}
    .m2-invites-create{background:linear-gradient(180deg,#f6d285,#d99c38)!important;color:#1b160c!important}.m2-invites-status{margin:9px 0;font-size:.82rem;line-height:1.55;opacity:.9;white-space:pre-line}
    .m2-user-picker{position:relative;margin-top:12px;padding-top:12px;border-top:1px solid rgba(255,255,255,.1);display:grid;gap:8px}.m2-user-picker label{display:grid;gap:5px;font-size:.82rem;font-weight:800}
    .m2-user-results{display:grid;gap:5px;max-height:280px;overflow:auto;padding:5px;border:1px solid rgba(255,255,255,.12);border-radius:11px;background:#0b1209}.m2-user-results[hidden]{display:none!important}
    .m2-user-option{display:flex!important;align-items:center;justify-content:space-between;gap:10px;text-align:left;width:100%;background:rgba(255,255,255,.04)!important}.m2-user-option-main{min-width:0}.m2-user-option-name{font-weight:900;overflow-wrap:anywhere}.m2-user-option-handle{font-size:.76rem;opacity:.68;overflow-wrap:anywhere}.m2-user-option-state{font-size:.72rem;opacity:.72;white-space:nowrap}
    .m2-selected-users{display:flex;gap:6px;flex-wrap:wrap;min-height:8px}.m2-selected-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid rgba(126,220,150,.3);border-radius:999px;padding:6px 8px;background:rgba(126,220,150,.08);font-size:.78rem}.m2-selected-chip button{min-height:28px!important;padding:1px 7px!important;border-radius:999px!important}.m2-user-picker small{opacity:.68;line-height:1.4}
    .m2-invites-bulk{margin-top:12px;padding-top:12px;border-top:1px solid rgba(255,255,255,.1);display:grid;gap:8px}.m2-invites-bulk small{opacity:.68;line-height:1.4}
    .m2-invites-tracking{margin-top:20px;padding-top:16px;border-top:1px solid rgba(245,204,121,.3)}
    .m2-invites-tracking>strong{font-size:12px;letter-spacing:.07em}
    .m2-invites-filters{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:12px}
    .m2-invites-filters button{min-width:0;padding:10px 5px;font-size:12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px}
    .m2-invites-filters button span{display:inline-grid;place-items:center;min-width:22px;height:22px;padding:0 5px;border-radius:999px;font-size:11px}
    .m2-invites-summary{font-size:12px;line-height:1.5;margin:10px 0}
    .m2-invites-empty{padding:16px;border:1px dashed rgba(245,204,121,.35);border-radius:12px;font-size:13px}
    .m2-invite-meta{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
    .m2-invite-state{display:inline-block;padding:4px 8px;border:1px solid currentColor;border-radius:999px;font-size:10px;font-weight:850;letter-spacing:.04em}
    .m2-invites-list{display:grid;gap:8px;margin-top:10px;min-height:22px}.m2-invite-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px;border:1px solid rgba(255,255,255,.12);border-radius:11px;background:rgba(0,0,0,.12)}
    .m2-invite-email{font-weight:900;overflow-wrap:anywhere}.m2-invite-link{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.73rem;opacity:.76;overflow-wrap:anywhere;margin-top:3px}.m2-invite-meta{font-size:.75rem;opacity:.65;margin-top:3px}
    .m2-invite-actions{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;max-width:360px}.m2-invite-actions button{font-size:.78rem}.m2-invite-revoked{opacity:.55}.m2-invite-accepted{border-color:rgba(126,220,150,.35)}.m2-invite-declined{border-color:rgba(226,102,94,.48);background:rgba(122,41,37,.16)}.m2-invite-declined .m2-invite-meta{color:#ffb5ae;opacity:1;font-weight:950}
    @media(max-width:680px){.m2-invites-form{grid-template-columns:1fr}.m2-invites-form button,.m2-invites-bulk button,.m2-user-picker>.m2-selected-create{width:100%}.m2-invite-item{grid-template-columns:1fr}.m2-invite-actions{justify-content:stretch;max-width:none}.m2-invite-actions button{flex:1 1 45%}}
  `;
  document.head.appendChild(style);
}
// The shared link belongs to a publication, not to an individual invitation.
function mountRaceLink(panel) {
  const box = panel.querySelector("#m2RaceLink");
  const field = box.querySelector("input"), note = box.querySelector("p");
  const buttons = [...box.querySelectorAll("button")];
  const zone=box.querySelector("[data-plan-zone]"),details=box.querySelector("[data-plan-details]");
  const pdfField=box.querySelector("[data-plan-url]"),summary=box.querySelector("[data-plan-info]");
  zone.oninput=()=>{state.shareInfo.zone=zone.value;};
  const hint = "Cualquier persona con el enlace y una cuenta verificada podrá aceptar mientras haya plazas y las inscripciones estén abiertas.";
  let key = "", secret = "", busy = false;
  function refresh() {
    const event = state.event;
    const valid = canManage() && event?.eventId === currentEventId() && event?.status === "published" && !event.registrationClosed;
    const next = valid ? state.auth.uid + ":" + event.eventId : "";
    if (next !== key) {
      key = next;
      secret = field.value = "";
      state.shareInfo={zone:valid?zoneOf(event):""};
      zone.value=state.shareInfo.zone;
      note.textContent = hint;
      busy = false;
    }
    box.hidden = !valid;
    field.hidden = !secret;
    details.hidden=!secret;
    zone.disabled=busy;
    const info=state.shareInfo||{};
    const pdf=planUrl(event?.eventId,info.plan);
    pdfField.hidden=!pdf;pdfField.value=pdf;
    summary.textContent=(info.distance?Number(info.distance).toLocaleString("es-ES",{maximumFractionDigits:2})+" km":"Distancia variable o sin datos")+" · "+(info.level?"Dificultad "+info.level:"Dificultad variable o sin datos")+
      (pdf?" · PDF listo para compartir":" · Prepara el PDF para incluirlo en el mensaje.");

    for (const button of buttons) {
      const action = button.dataset.linkAction;
      button.hidden = action === "getOrCreate" ? !!secret : !secret || (action === "share" && !navigator.share);
      if(action==="copyPdf"||action==="remove")button.hidden=!secret||!pdf;
      if(action==="prepare")button.textContent=pdf?"Actualizar plano PDF":"Preparar plano PDF";
      if(action==="share")button.textContent=pdf?"Compartir con PDF":"Compartir sin PDF";
      button.disabled = busy || !navigator.onLine;
    }
  }
  box.addEventListener("click", async event => {
    const button = event.target.closest("[data-link-action]");
    if (!button || busy) return;
    refresh();
    if (!key || button.disabled || button.hidden) return;
    const action = button.dataset.linkAction;
    const before = key, eventId = state.event.eventId;
    if(action==="prepare"&&!zone.value.trim()){note.textContent="Indica la zona o localidad, por ejemplo Los Garres, Murcia.";zone.focus();return;}
    if(action==="share"&&state.shareInfo.plan&&zone.value.trim()!==state.shareInfo.plan.zone){note.textContent="Pulsa Actualizar plano PDF para guardar la zona antes de compartir.";return;}
    const current = () => before === key && currentEventId() === eventId && canManage() && key === state.auth.uid + ":" + eventId;
    busy = true;
    refresh();
    try {
      if(action==="prepare"||action==="remove"){
        const remove=action==="remove";
        if(!confirm(remove?"¿Retirar el plano público? La invitación seguirá activa.":
          "Cualquier persona con el enlace podrá descargar el plano y la simbología mientras las invitaciones estén abiertas. Comprueba que el fondo original no incluye marcas privadas. Si sustituyes el PDF, su enlace anterior dejará de funcionar. ¿Continuar?"))return;
        note.textContent=remove?"Retirando el plano…":"Preparando el plano y la simbología…";
        const svc=await services();
        if(!current())return;
        const pages=remove?undefined:await globalThis.MILITOPO_R2_BRIDGE.invitationPlanPages(eventId,current);
        if(!current())return;
        const {data}=await svc.callable("orientationRacePlan",{eventId,action,secret,zone:zone.value.trim(),...(pages?{pages}:{})});
        if(!current())return;
        state.shareInfo.plan=data.plan;
        note.textContent=remove?"Plano retirado.":"PDF listo. Puedes copiar solo el plano o compartir la invitación completa.";
        return;
      }
      if (action === "copy"||action==="copyPdf") {
        const input=action==="copyPdf"?pdfField:field;
        try {
          await navigator.clipboard.writeText(input.value);
          if (current()) note.textContent = "Enlace copiado. Ya puedes pegarlo en la otra aplicación.";
        } catch {
          if (current()) { input.focus(); input.select(); note.textContent = "Selecciona el enlace completo y pulsa Copiar."; }
        }
        return;
      }
      if (action === "share") {
        await navigator.share({title:state.event.eventName || "MILITOPO",text:raceInvitation(state.event,field.value,state.shareInfo)});
        return;
      }
      if (action === "disable") {
        const warning = "El enlace dejará de funcionar para todos. Las plazas ya confirmadas se conservarán.";
        const confirmed = globalThis.MILITOPO_CONFIRM
          ? await globalThis.MILITOPO_CONFIRM(warning,{title:"DESACTIVAR ENLACE",confirmText:"DESACTIVAR"})
          : confirm(warning);
        if (!confirmed || !current()) return;
      }
      note.textContent = "Comprobando la carrera…";
      const svc = await services();
      if (!current() || svc.auth.currentUser?.uid !== state.auth.uid) return;
      const {data} = await svc.callable("orientationRaceLink", {eventId,action,secret});
      if (!current()) return;
      if (action === "disable" && data.disabled) {
        field.value = secret = "";
        state.shareInfo.plan=null;
        note.textContent = "Enlace desactivado. Puedes generar otro cuando quieras.";
      } else {
        if (!/^[a-f0-9]{64}$/.test(data.secret)) throw new Error("No se pudo obtener el enlace.");
        secret = data.secret;
        const url = new URL("../../../orientacion/participante/acceso.html",import.meta.url);
        url.hash = "invitacion=" + eventId + "." + secret;
        field.value = url.href;
        note.textContent = hint;
      }
    } catch (error) {
      if (current() && error.name !== "AbortError") {
        if (action!=="prepare"&&action!=="remove"&&["functions/not-found","functions/failed-precondition","functions/permission-denied"].includes(error.code)) field.value = secret = "";
        note.textContent = error.message || "No se pudo preparar el enlace. Comprueba tu conexión.";
      }
    } finally {
      if (key === before) { busy = false; refresh(); }
    }
  });
  return refresh;
}

function ensurePanel() {
  if (state.panel?.isConnected) return state.panel;
  const step = document.getElementById("step1");
  if (!step) return null;
  injectStyle();
  const panel = document.createElement("section");
  panel.id = "m2Invitations";
  panel.className = "m2-invites";
  panel.innerHTML = `
    <div class="m2-invites-head"><div class="m2-invites-title">👥 PARTICIPANTES · INVITACIONES</div><div id="m2InviteChip" class="m2-invites-chip">SIN EVENTO</div></div>
    <section id="m2RaceLink" hidden aria-labelledby="m2RaceLinkTitle">
      <strong id="m2RaceLinkTitle"><svg width="22" height="22" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 14l4-4M7 11l-2 2a4 4 0 0 0 6 6l3-3M17 13l2-2a4 4 0 0 0-6-6l-3 3"/></svg>Invitar por enlace</strong>
      <p role="status"></p>
      <input type="text" readonly hidden aria-label="Enlace de la carrera">
      <section data-plan-details hidden>
        <label>📍 Zona o localidad<input data-plan-zone type="text" maxlength="100" placeholder="Ej. Los Garres, Murcia"></label>
        <p data-plan-info></p>
        <input data-plan-url type="text" hidden readonly aria-label="Enlace público del PDF">
        <div><button type="button" data-link-action="prepare">Preparar plano PDF</button>
        <button type="button" data-link-action="copyPdf">Copiar enlace PDF</button>
        <button type="button" data-link-action="remove">Retirar PDF</button></div>
        <p>Un PDF con plano sin balizas y guía de símbolos. El enlace caduca al cerrar las invitaciones.</p>
      </section>
      <div>
        <button type="button" data-link-action="getOrCreate">Obtener enlace</button>
        <button type="button" hidden data-link-action="copy">Copiar enlace</button>
        <button type="button" hidden data-link-action="share">Compartir</button>
        <button type="button" hidden data-link-action="disable">Desactivar enlace</button>
      </div>
    </section>
    <div class="m2-invites-form">
      <label>@usuario o correo
        <input id="m2InviteTarget" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="@corredor o participante@correo.com">
      </label>
      <button id="m2InviteCreate" class="m2-invites-create" type="button" disabled>INVITAR</button>
    </div>
    <div class="m2-user-picker">
      <label>Buscar usuarios registrados en MILITOPO
        <input id="m2InviteUserSearch" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Nombre o @usuario: Marta, cala…">
      </label>
      <small>Busca por nombre o por @usuario. No hace falta escribirlo completo.</small>
      <div id="m2InviteUserResults" class="m2-user-results" hidden></div>
      <div id="m2InviteSelected" class="m2-selected-users"></div>
      <button id="m2InviteSelectedCreate" class="m2-selected-create" type="button" disabled>INVITAR USUARIOS SELECCIONADOS</button>
    </div>
    <div class="m2-invites-bulk">
      <label>Pegar lista de usuarios o correos
        <textarea id="m2InviteBulk" autocapitalize="none" spellcheck="false" placeholder="@juan\n@maria\npedro@correo.com"></textarea>
      </label>
      <small>Para listas externas puedes pegar usuarios o correos separados por líneas, espacios, comas o punto y coma. MILITOPO elimina duplicados y omite los que ya tengan invitación pendiente.</small>
      <button id="m2InviteBulkCreate" type="button" disabled>INVITAR A TODOS</button>
    </div>
    <div id="m2InviteStatus" class="m2-invites-status">Publica el evento para habilitar las invitaciones.</div>
    <div class="m2-invites-tracking"><strong>SEGUIMIENTO DE INVITACIONES</strong>
      <div class="m2-invites-filters" role="group" aria-label="Filtrar invitaciones">
        <button type="button" data-invite-filter="all" aria-controls="m2InviteList" aria-pressed="true">Todas <span data-invite-count="all">0</span></button>
        <button type="button" data-invite-filter="pending" aria-controls="m2InviteList" aria-pressed="false">Pendientes <span data-invite-count="pending">0</span></button>
        <button type="button" data-invite-filter="accepted" aria-controls="m2InviteList" aria-pressed="false">Aceptadas <span data-invite-count="accepted">0</span></button>
      </div>
      <p class="m2-invites-summary" data-invite-summary role="status" aria-live="polite"></p>
      <div id="m2InviteList" class="m2-invites-list"></div>
    </div>`;
  const lifecycle = document.getElementById("m2EventLifecycle");
  if (lifecycle) lifecycle.insertAdjacentElement("afterend", panel);
  else {
    const nav = step.querySelector(".nav-row");
    if (nav) nav.insertAdjacentElement("beforebegin", panel); else step.appendChild(panel);
  }
  state.panel = panel;
  state.refreshRaceLink = mountRaceLink(panel);
  state.list = panel.querySelector("#m2InviteList");
  state.status = panel.querySelector("#m2InviteStatus");
  state.target = panel.querySelector("#m2InviteTarget");
  state.bulk = panel.querySelector("#m2InviteBulk");
  state.create = panel.querySelector("#m2InviteCreate");
  state.bulkCreate = panel.querySelector("#m2InviteBulkCreate");
  state.userSearch = panel.querySelector("#m2InviteUserSearch");
  state.userResults = panel.querySelector("#m2InviteUserResults");
  state.selectedBox = panel.querySelector("#m2InviteSelected");
  state.selectedCreate = panel.querySelector("#m2InviteSelectedCreate");
  state.create.addEventListener("click", () => createTargets([state.target.value], false, "single"));
  state.bulkCreate.addEventListener("click", () => createTargets(parseBulk(state.bulk.value), true, "bulk"));
  state.selectedCreate.addEventListener("click", () => createTargets([...state.selectedUsers.keys()].map(key => `@${key}`), true, "selected"));
  state.userSearch.addEventListener("focus", () => scheduleDirectorySearch(0));
  state.userSearch.addEventListener("input", () => scheduleDirectorySearch(180));
  state.userResults.addEventListener("click", onDirectoryClick);
  state.selectedBox.addEventListener("click", onSelectedClick);
  state.list.addEventListener("click", onListClick);
  panel.querySelector(".m2-invites-filters").addEventListener("click", event => {
    const button = event.target.closest("[data-invite-filter]");
    if (!button) return;
    state.filter = button.dataset.inviteFilter;
    renderList(state.rows);
  });
  renderList(state.rows);
  renderSelectedUsers();
  return panel;
}
function paint(message = "") {
  ensurePanel(); if (!state.panel) return;
  state.refreshRaceLink();
  const chip = state.panel.querySelector("#m2InviteChip");
  if (!canManage()) {
    chip.textContent = "SIN PERMISOS"; state.status.textContent = "Se necesita una cuenta de organizador o súper administrador verificada.";
    state.create.disabled = true; state.bulkCreate.disabled = true; state.selectedCreate.disabled = true;
    state.target.disabled = true; state.bulk.disabled = true; state.userSearch.disabled = true; return;
  }
  state.target.disabled = state.busy; state.bulk.disabled = state.busy; state.userSearch.disabled = state.busy;
  renderSelectedUsers();
  if (!state.event) {
    chip.textContent = currentEventId() ? "COMPROBANDO" : "SIN EVENTO";
    state.status.textContent = message || "Publica el evento para habilitar las invitaciones."; state.create.disabled = true; state.bulkCreate.disabled = true; state.selectedCreate.disabled = true; return;
  }
  const status = String(state.event.status || "draft"); chip.textContent = eventStatusLabelEs(status);
  const allowed = ALLOWED_EVENT_STATES.has(status) && state.event.registrationClosed !== true;
  state.create.disabled = state.busy || !allowed || !navigator.onLine;
  state.bulkCreate.disabled = state.busy || !allowed || !navigator.onLine;
  state.selectedCreate.disabled = state.busy || !allowed || !navigator.onLine || state.selectedUsers.size === 0;
  state.status.textContent = message || (state.event.registrationClosed === true ? "Inscripciones cerradas. Ya puedes descargar el ZIP antes de iniciar la carrera." : allowed ? "Busca por @usuario si ya tiene cuenta MILITOPO, o usa su correo si todavía no está registrado." : `Para invitar, la carrera debe estar PUBLICADA. Estado actual: ${eventStatusLabelEs(status)}.`);
}
async function loadEvent({ force = false } = {}) {
  ensurePanel(); const eventId = currentEventId();
  if (!canManage() || !eventId || !navigator.onLine) { paint(); return false; }
  if (!force && state.event?.eventId === eventId && state.loadedEventId === eventId) return true;
  if (state.loading) return false;
  const changedEvent = state.loadedEventId && state.loadedEventId !== eventId; state.loading = true;
  if (changedEvent) { stopRealtimeInvitations(); state.event = null; state.rows = []; state.filter = "all"; renderList([]); state.list.innerHTML = `<div style="font-size:.82rem;opacity:.68">Cargando invitaciones…</div>`; paint("Cargando el evento seleccionado…"); }
  try {
    const { firestore } = await services(); const snap = await getDoc(doc(firestore, "events", eventId));
    if (!snap.exists()) { if (changedEvent) state.list.innerHTML = ""; paint("El evento todavía no existe en Firestore."); return false; }
    const data = snap.data() || {};
    if (roleOf() !== "super_admin" && String(data.ownerUid || "") !== String(state.auth.uid || "")) { if (changedEvent) state.list.innerHTML = ""; paint("Este evento no pertenece a esta cuenta."); return false; }
    if(eventId!==currentEventId()||!canManage())return false;
    state.event = { ...data, eventId: snap.id }; state.loadedEventId = eventId; paint();
    if(data.status==="published"&&!data.registrationClosed){
      const target=state.shareInfo;
      try{
        const svc=await services();
        const {data:info}=await svc.callable("orientationRacePlan",{action:"info",eventId});
        if(target===state.shareInfo&&eventId===currentEventId()){
          if(info.plan&&target.zone===zoneOf(state.event)){
            target.zone=info.plan.zone;
            state.panel.querySelector("[data-plan-zone]").value=target.zone;
          }
          Object.assign(target,info);state.refreshRaceLink();
        }
      }catch{if(target===state.shareInfo)state.panel.querySelector("#m2RaceLink p").textContent="No se pudieron consultar las medias y el PDF. Comprueba la conexión y la versión de Firebase.";}
    }
    await loadInvitations(); return true;
  } catch (error) { console.error("[MILITOPO E2] load event", error); paint("No se pudo leer el evento. La aplicación local sigue intacta."); return false; }
  finally { state.loading = false; }
}
function stopRealtimeInvitations() {
  try { state.realtimeUnsub?.(); } catch (_) {}
  state.realtimeUnsub = null;
  state.realtimeKey = "";
}
function invitationQuery(firestore) {
  if (roleOf() === "super_admin") return query(collection(firestore, "invitations"), where("eventId", "==", state.event.eventId));
  return query(collection(firestore, "invitations"), where("createdBy", "==", state.auth.uid));
}
function applyInvitationSnapshot(snap) {
  if (!state.event) return;
  const rows = [];
  snap.forEach(d => {
    const data = d.data() || {};
    if (String(data.eventId || "") === String(state.event.eventId || "")) rows.push({ id:d.id, ...data });
  });
  rows.sort((a,b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
  state.rows = rows;
  renderList(rows);
  try { globalThis.dispatchEvent(new CustomEvent("militopo:v2-invitations-realtime", { detail:{ eventId:state.event.eventId, rows:rows.map(row => ({ id:row.id, status:String(row.status || "pending"), targetUid:String(row.targetUid || ""), targetUsername:String(row.targetUsername || "") })) } })); } catch (_) {}
}
async function bindRealtimeInvitations() {
  if (!state.event || !canManage() || !navigator.onLine) return false;
  const key = `${roleOf()}:${state.auth?.uid || ""}:${state.event.eventId}`;
  if (state.realtimeUnsub && state.realtimeKey === key) return true;
  stopRealtimeInvitations();
  try {
    const { firestore } = await services();
    const q = invitationQuery(firestore);
    state.realtimeKey = key;
    state.realtimeUnsub = onSnapshot(q, snap => {
      applyInvitationSnapshot(snap);
    }, error => {
      console.warn("[MILITOPO E2] realtime invitations", error);
      stopRealtimeInvitations();
    });
    return true;
  } catch (error) {
    console.warn("[MILITOPO E2] bind realtime invitations", error);
    stopRealtimeInvitations();
    return false;
  }
}

async function loadInvitations() {
  if (!state.event || !canManage()) return;
  try {
    const { firestore } = await services();
    const snap = await getDocs(invitationQuery(firestore));
    applyInvitationSnapshot(snap);
    await bindRealtimeInvitations();
  } catch (error) { console.error("[MILITOPO E2] list", error); state.list.innerHTML = `<div class="status warn">No se pudieron cargar las invitaciones.</div>`; }
}
function renderList(rows) {
  if (!state.panel || !state.list) return;
  const counts = {all:rows.length, pending:0, accepted:0};
  for (const row of rows) {
    const status = String(row.status || "pending");
    if (status === "pending" || status === "accepted") counts[status]++;
  }
  state.panel.querySelectorAll("[data-invite-filter]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.inviteFilter === state.filter));
    button.querySelector("[data-invite-count]").textContent = counts[button.dataset.inviteFilter];
  });
  const visible = state.filter === "all" ? rows : rows.filter(row => String(row.status || "pending") === state.filter);
  state.panel.querySelector("[data-invite-summary]").textContent = rows.length
    ? `${visible.length} de ${rows.length} invitaciones · más recientes primero` : "";
  if (!rows.length) { state.list.innerHTML = `<div style="font-size:.82rem;opacity:.68">Aún no hay invitaciones para este evento.</div>`; return; }
  if (!visible.length) {
    state.list.innerHTML = `<div class="m2-invites-empty">${state.filter === "accepted" ? "Todavía no hay invitaciones aceptadas." : "No hay invitaciones pendientes."}</div>`;
    return;
  }
  state.list.innerHTML = visible.map(row => {
    const status = String(row.status || "pending"), revoked = status === "revoked", accepted = status === "accepted", declined = status === "declined", url = invitationUrl(row.id);
    const statusAt = status==="withdrawn"?row.withdrawnAt:declined ? row.declinedAt : accepted ? row.acceptedAt : revoked ? row.revokedAt : row.createdAt;
    const pendingActions = status === "pending" ? `<div class="m2-invite-actions"><button type="button" data-whatsapp="${esc(row.id)}">WHATSAPP</button><button type="button" data-share="${esc(row.id)}">COMPARTIR</button><button type="button" data-copy-link="${esc(row.id)}">COPIAR ENLACE</button>${row.targetEmail ? `<button type="button" data-email="${esc(row.id)}">EMAIL</button>` : ""}<button type="button" data-revoke="${esc(row.id)}">REVOCAR</button></div>` : "";
    return `<article class="m2-invite-item ${revoked ? "m2-invite-revoked" : ""} ${accepted ? "m2-invite-accepted" : ""} ${declined ? "m2-invite-declined" : ""}">
      <div><div class="m2-invite-email">${esc(targetLabel(row))}</div><div class="m2-invite-meta"><span class="m2-invite-state" data-invitation-state="${esc(status)}">${esc(statusLabel(row))}</span><span>${esc(formatDate(statusAt))}</span></div>${status === "pending" ? `<div class="m2-invite-link">${esc(url)}</div>` : ""}</div>
      ${pendingActions}
    </article>`;
  }).join("");
}
function renderSelectedUsers() {
  if (!state.selectedBox || !state.selectedCreate) return;
  const rows = [...state.selectedUsers.values()];
  state.selectedBox.innerHTML = rows.map(row => `<span class="m2-selected-chip"><span>@${esc(row.username)}${row.displayName ? ` · ${esc(row.displayName)}` : ""}</span><button type="button" data-remove-user="${esc(row.username)}" aria-label="Quitar @${esc(row.username)}">×</button></span>`).join("");
  const status = String(state.event?.status || "");
  state.selectedCreate.disabled = state.busy || !ALLOWED_EVENT_STATES.has(status) || !navigator.onLine || rows.length === 0;
}
function renderDirectoryResults(rows, search = "") {
  if (!state.userResults) return;
  if (!rows.length) {
    state.userResults.hidden = false;
    state.userResults.innerHTML = `<div style="padding:8px;font-size:.8rem;opacity:.7">${search ? `No hay usuarios que coincidan con “${esc(search)}”.` : "Todavía no hay usuarios para mostrar."}</div>`;
    return;
  }
  state.userResults.hidden = false;
  state.userResults.innerHTML = rows.map(row => {
    const username = normalizeUsername(row.usernameKey || row.username || row.id);
    const own = String(row.uid || "") === String(state.auth?.uid || "");
    const selected = state.selectedUsers.has(username);
    const label = own ? "TU CUENTA" : selected ? "AÑADIDO" : "AÑADIR";
    return `<button class="m2-user-option" type="button" data-select-user="${esc(username)}" ${own || selected ? "disabled" : ""}>
      <span class="m2-user-option-main"><span class="m2-user-option-name">${esc(row.displayName || `@${username}`)}</span><br><span class="m2-user-option-handle">@${esc(username)}</span></span>
      <span class="m2-user-option-state">${label}</span>
    </button>`;
  }).join("");
}
async function loadDirectoryIndex({ force = false } = {}) {
  const now = Date.now();
  if (!force && state.directoryIndex.length && now - state.directoryIndexLoadedAt < 5 * 60 * 1000) return state.directoryIndex;
  if (state.directoryIndexPromise) return state.directoryIndexPromise;
  state.directoryIndexPromise = (async () => {
    const { firestore } = await services();
    const base = collection(firestore, "usernames");
    const rows = [];
    const pageSize = 250;
    let last = null;
    for (;;) {
      const q = last
        ? query(base, orderBy(documentId()), startAfter(last), limit(pageSize))
        : query(base, orderBy(documentId()), limit(pageSize));
      const snap = await getDocs(q);
      snap.forEach(d => rows.push({ id:d.id, ...(d.data() || {}) }));
      if (snap.size < pageSize) break;
      last = snap.docs[snap.docs.length - 1];
      if (!last) break;
    }
    state.directoryIndex = rows;
    state.directoryIndexLoadedAt = Date.now();
    return rows;
  })();
  try { return await state.directoryIndexPromise; }
  finally { state.directoryIndexPromise = null; }
}
function directoryMatches(rows, raw) {
  const needle = normalizeDirectorySearch(raw);
  if (!needle) return rows.slice(0, 12);
  return rows
    .map(row => {
      const username = normalizeDirectorySearch(row.usernameKey || row.username || row.id);
      const name = normalizeDirectorySearch(row.displayName || "");
      const usernameAt = username.indexOf(needle);
      const nameAt = name.indexOf(needle);
      if (usernameAt < 0 && nameAt < 0) return null;
      let rank = 9;
      if (usernameAt === 0) rank = 0;
      else if (nameAt === 0) rank = 1;
      else if (usernameAt > 0) rank = 2;
      else if (nameAt > 0) rank = 3;
      return { row, rank, username, name };
    })
    .filter(Boolean)
    .sort((a,b) => a.rank - b.rank || a.name.localeCompare(b.name, "es") || a.username.localeCompare(b.username, "es"))
    .slice(0, 20)
    .map(item => item.row);
}
async function searchDirectory(raw = "") {
  if (!canManage() || !navigator.onLine || !state.userResults) return;
  const search = normalizeDirectorySearch(raw);
  const cacheKey = search || "*";
  if (state.directoryCache.has(cacheKey)) {
    renderDirectoryResults(state.directoryCache.get(cacheKey), search);
    return;
  }
  state.userResults.hidden = false;
  state.userResults.innerHTML = `<div style="padding:8px;font-size:.8rem;opacity:.7">Buscando usuarios…</div>`;
  try {
    const rows = await loadDirectoryIndex();
    const matches = directoryMatches(rows, search);
    state.directoryCache.set(cacheKey, matches);
    renderDirectoryResults(matches, search);
  } catch (error) {
    console.error("[MILITOPO E2] directory search", error);
    state.userResults.hidden = false;
    state.userResults.innerHTML = `<div style="padding:8px;font-size:.8rem;opacity:.75">No se pudo consultar el directorio de usuarios.</div>`;
  }
}
function scheduleDirectorySearch(delay = 180) {
  clearTimeout(state.directorySearchTimer);
  state.directorySearchTimer = setTimeout(() => searchDirectory(state.userSearch?.value || ""), delay);
}
function onDirectoryClick(event) {
  const button = event.target.closest("[data-select-user]");
  if (!button) return;
  const username = normalizeUsername(button.dataset.selectUser);
  if (!username) return;
  const candidates = [...state.directoryCache.values()].flat();
  const row = candidates.find(item => normalizeUsername(item.usernameKey || item.username) === username);
  if (!row || String(row.uid || "") === String(state.auth?.uid || "")) return;
  state.selectedUsers.set(username, {
    username,
    uid: String(row.uid || ""),
    displayName: String(row.displayName || "").slice(0, 80)
  });
  renderSelectedUsers();
  const search = normalizeDirectorySearch(state.userSearch?.value || "");
  renderDirectoryResults((state.directoryCache.get(search || "*") || []), search);
}
function onSelectedClick(event) {
  const button = event.target.closest("[data-remove-user]");
  if (!button) return;
  state.selectedUsers.delete(normalizeUsername(button.dataset.removeUser));
  renderSelectedUsers();
  scheduleDirectorySearch(0);
}
function parseBulk(text) {
  return [...new Set(String(text || "").split(/[\s,;]+/).map(x => x.trim()).filter(Boolean))].slice(0, 200);
}
async function resolveTarget(raw) {
  const value = String(raw || "").trim();
  if (!value) return { ok:false, reason:"vacío" };
  if (validEmail(normalizedEmail(value))) return { ok:true, kind:"email", targetEmail:normalizedEmail(value), key:`email:${normalizedEmail(value)}` };
  const username = normalizeUsername(value);
  if (!validUsername(username)) return { ok:false, reason:`${value}: formato no válido` };
  const { firestore } = await services();
  const snap = await getDoc(doc(firestore, "usernames", username));
  if (!snap.exists()) return { ok:false, reason:`@${username}: usuario no encontrado` };
  const data = snap.data() || {};
  if (!data.uid) return { ok:false, reason:`@${username}: registro incompleto` };
  return { ok:true, kind:"user", targetUid:String(data.uid), targetUsername:username, targetUsernameKey:username, targetDisplayName:String(data.displayName || "").slice(0,80) || null, key:`uid:${data.uid}` };
}
function existingPending(target) {
  return state.rows.some(row => {
    if (String(row.status || "pending") !== "pending") return false;
    if (target.kind === "user") return String(row.targetUid || "") === String(target.targetUid);
    return normalizedEmail(row.targetEmail) === target.targetEmail;
  });
}
async function createOne(target) {
  const { firestore } = await services(); const ref = doc(collection(firestore, "invitations"));
  const payload = {
    schemaVersion: 3,
    eventId: state.event.eventId,
    eventName: String(state.event.eventName || "").slice(0,140),
    createdBy: state.auth.uid,
    role: "runner", status: "pending", createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  };
  if (target.kind === "user") Object.assign(payload, { targetUid:target.targetUid, targetUsername:target.targetUsername, targetUsernameKey:target.targetUsernameKey, targetDisplayName:target.targetDisplayName });
  else payload.targetEmail = target.targetEmail;
  await setDoc(ref, payload);
  return ref.id;
}
async function createTargets(rawTargets, bulkMode, origin = bulkMode ? "bulk" : "single") {
  if (state.busy || !state.event) return;
  const inputs = [...new Set((rawTargets || []).map(v => String(v || "").trim()).filter(Boolean))];
  if (!inputs.length) { paint("Escribe al menos un @usuario o correo."); return; }
  if (!ALLOWED_EVENT_STATES.has(String(state.event.status || ""))) { paint(); return; }
  state.busy = true; paint(`Comprobando ${inputs.length} destinatario${inputs.length === 1 ? "" : "s"}…`);
  try {
    const resolved = [];
    const errors = [];
    for (const value of inputs) {
      try {
        const target = await resolveTarget(value);
        if (!target.ok) errors.push(target.reason); else if (!resolved.some(x => x.key === target.key)) resolved.push(target);
      } catch (_) { errors.push(`${value}: no se pudo comprobar`); }
    }
    const notMembers = [];
    let alreadyJoined = 0;
    const { firestore } = await services();
    for (const target of resolved) {
      if (target.kind === "user") {
        const memberSnap = await getDoc(doc(firestore, "events", state.event.eventId, "members", target.targetUid));
        if (memberSnap.exists()) { alreadyJoined += 1; continue; }
      }
      notMembers.push(target);
    }
    const fresh = notMembers.filter(target => !existingPending(target));
    const skipped = notMembers.length - fresh.length;
    let created = 0;
    for (const target of fresh) { await createOne(target); created += 1; }
    if (origin === "single" && created) state.target.value = "";
    if (origin === "bulk" && created) state.bulk.value = "";
    if (origin === "selected") { state.selectedUsers.clear(); renderSelectedUsers(); }
    await loadInvitations();
    const pieces = [`✅ ${created} invitación${created === 1 ? "" : "es"} creada${created === 1 ? "" : "s"}`];
    if (alreadyJoined) pieces.push(`ℹ️ ${alreadyJoined} ya estaba${alreadyJoined === 1 ? "" : "n"} unido${alreadyJoined === 1 ? "" : "s"} al evento`);
    if (skipped) pieces.push(`ℹ️ ${skipped} ya tenía${skipped === 1 ? "" : "n"} invitación pendiente`);
    if (errors.length) {
      pieces.push(`⚠️ ${errors.length} entrada${errors.length === 1 ? "" : "s"} no válida${errors.length === 1 ? "" : "s"}`);
      errors.slice(0,5).forEach(item => pieces.push(`   • ${item}`));
      if (errors.length > 5) pieces.push(`   • …y ${errors.length - 5} más`);
    }
    paint(pieces.join("\n"));
  } catch (error) { console.error("[MILITOPO E2] create", error); paint(`No se pudieron crear las invitaciones: ${String(error?.message || error)}`); }
  finally { state.busy = false; paint(state.status.textContent); }
}
async function revokeInvitation(id) {
  if (!id || state.busy) return; if (!await globalThis.MILITOPO_CONFIRM("¿Revocar esta invitación? El participante ya no podrá utilizar este enlace.",{title:"REVOCAR INVITACIÓN",confirmText:"REVOCAR",danger:true})) return;
  state.busy = true; paint("Revocando invitación…");
  try { const { firestore } = await services(); await updateDoc(doc(firestore, "invitations", id), { status:"revoked", revokedAt:serverTimestamp(), updatedAt:serverTimestamp() }); await loadInvitations(); paint("✅ Invitación revocada."); }
  catch (error) { console.error("[MILITOPO E2] revoke", error); paint(`No se pudo revocar: ${String(error?.message || error)}`); }
  finally { state.busy = false; paint(state.status.textContent); }
}
function rowById(id) { return state.rows.find(row => String(row.id) === String(id)) || null; }
async function copyLink(id) {
  const url = invitationUrl(id); try { await navigator.clipboard.writeText(url); if (typeof globalThis.toast === "function") globalThis.toast("Enlace de invitación copiado"); else paint("✅ Enlace copiado."); } catch (_) { prompt("Copia este enlace de invitación:", url); }
}
function shareWhatsApp(id) { const row = rowById(id); if (!row) return; window.open(`https://wa.me/?text=${encodeURIComponent(shareMessage(row))}`, "_blank", "noopener,noreferrer"); }
function shareEmail(id) { const row = rowById(id); if (!row?.targetEmail) return; const subject = `Invitación MILITOPO · ${row.eventName || "Carrera"}`; window.location.href = `mailto:${encodeURIComponent(row.targetEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(shareMessage(row))}`; }
async function shareNative(id) {
  const row = rowById(id); if (!row) return; const text = shareMessage(row);
  if (navigator.share) { try { await navigator.share({ title:`Invitación MILITOPO · ${row.eventName || "Carrera"}`, text }); return; } catch (error) { if (error?.name === "AbortError") return; } }
  await copyLink(id);
}
function onListClick(event) {
  const whatsapp = event.target.closest("[data-whatsapp]"); if (whatsapp) return shareWhatsApp(whatsapp.dataset.whatsapp);
  const share = event.target.closest("[data-share]"); if (share) return shareNative(share.dataset.share);
  const copy = event.target.closest("[data-copy-link]"); if (copy) return copyLink(copy.dataset.copyLink);
  const email = event.target.closest("[data-email]"); if (email) return shareEmail(email.dataset.email);
  const revoke = event.target.closest("[data-revoke]"); if (revoke) revokeInvitation(revoke.dataset.revoke);
}
function scheduleLoad(delay = 250, force = false) {
  clearTimeout(scheduleLoad.timer); scheduleLoad.force = Boolean(scheduleLoad.force || force);
  scheduleLoad.timer = setTimeout(() => { const mustForce = Boolean(scheduleLoad.force); scheduleLoad.force = false; loadEvent({ force:mustForce }); }, delay);
}
function init() {
  ensurePanel();
  globalThis.addEventListener("militopo:v2-auth-ready", event => { stopRealtimeInvitations(); const previousUid = state.auth?.uid; state.auth = event?.detail || globalThis.MILITOPO_V2_AUTH || null; state.loadedEventId = ""; if (previousUid !== state.auth?.uid || !canManage()) { state.event = null; state.rows = []; state.filter = "all"; renderList([]); } state.directoryCache.clear(); state.selectedUsers.clear(); renderSelectedUsers(); scheduleLoad(150, true); });
  globalThis.addEventListener("militopo:v2-orientation-header", () => scheduleLoad(250, false));
  globalThis.addEventListener("militopo:v2-cloud-event-applied", event => { if (event?.detail?.ok) scheduleLoad(180, true); });
  globalThis.addEventListener("militopo:registration-state", () => { if (state.panel && !state.panel.hidden) scheduleLoad(150, true); });
  globalThis.addEventListener("militopo:v2-event-status-changed", () => scheduleLoad(180, true));
  globalThis.addEventListener("online", () => scheduleLoad(100, true));
  globalThis.addEventListener("offline", () => { stopRealtimeInvitations(); paint("📴 Sin conexión: no se pueden crear invitaciones ahora."); });
  if (globalThis.MILITOPO_V2_AUTH) scheduleLoad(120, true);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once:true }); else init();
