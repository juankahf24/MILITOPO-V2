import { observeVisible } from "../ui/observe-visible.js?v=2.0.86";
/* MILITOPO V2 · F2C · Monitor Live del organizador.
   Solo lectura sobre Realtime Database V2.
   El Live heredado queda oculto en el organizador y se mantiene intacto como respaldo hasta F3. */
import "../bootstrap.js";
import { collection, doc, getDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { ref, onValue } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";

const MANAGER_ROLES = new Set(["organizer", "super_admin"]);
const CONTROL_PENALTY_MS = 15 * 60 * 1000;
const EVENT_STATUS_ES = {
  draft: "BORRADOR",
  prepared: "PREPARADO",
  published: "PUBLICADO",
  live: "EN DIRECTO",
  finished: "FINALIZADO",
  archived: "FINALIZADO"
};
const RUN_STATUS_ES = {
  active: "EN DIRECTO",
  closing: "CERRANDO",
  finished: "FINALIZADO",
  archived: "FINALIZADO"
};
const PARTICIPANT_STATUS_ES = {
  not_started: "SIN SALIR",
  ready: "PREPARADO",
  racing: "EN CARRERA",
  started: "EN CARRERA",
  finished: "FINALIZADO",
  removed: "RETIRADO"
};

const state = {
  auth: globalThis.MILITOPO_V2_AUTH || null,
  services: null,
  eventId: "",
  ownerUid: "",
  eventStatus: "draft",
  runId: "",
  runStatus: "",
  participants: {},
  roster: {},
  unsubActive: null,
  unsubParticipants: null,
  unsubRoster: null,
  panel: null,
  lastError: "",
  profileCache: new Map(),
  profileLoads: new Set(),
  clockTimer: null
};

function roleOf() {
  const role = String(state.auth?.role || "runner");
  return ["runner", "organizer", "super_admin"].includes(role) ? role : "runner";
}
function canManage() {
  return Boolean(state.auth?.uid && state.auth?.emailVerified && MANAGER_ROLES.has(roleOf()));
}
function esc(value) {
  return String(value ?? "").replace(/[&<>'"]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[ch]));
}
let timeFormat;
const zoneFormats = new Map();
function fmtTime(value) {
  const n = Number(value || 0);
  if (!n) return "—";
  try {
    return (timeFormat??=new Intl.DateTimeFormat("es-ES", { hour:"2-digit", minute:"2-digit", second:"2-digit" })).format(new Date(n));
  } catch (_) { return "—"; }
}
function fmtAgo(value) {
  const n = Number(value || 0);
  if (!n) return "—";
  const sec = Math.max(0, Math.floor((Date.now() - n) / 1000));
  if (sec < 10) return "ahora";
  if (sec < 60) return `hace ${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `hace ${min} min`;
  return fmtTime(n);
}
function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
}
function updateClockCell(cell, value) {
  if (cell && cell.textContent !== value) cell.textContent = value;
}
function liveScore(gross,raw){
  const rules=state.scoreRules;
  if(!rules)return "";
  const remaining=rules.minutes*60000-raw;
  const deduction=Math.ceil(Math.max(0,-remaining)/60000)*rules.penalty;
  return Math.max(0,gross-deduction)+" pts · "+(remaining<0?"Retraso ":"Quedan ")+fmtDuration(Math.abs(remaining));
}
function refreshOfficialClocks() {
  document.querySelectorAll("#m2F2CBody tr[data-started-at]").forEach(tr => {
    const start = Number(tr.dataset.startedAt || 0);
    const finish = Number(tr.dataset.finishedAt || 0);
    const syncEl = tr.querySelector("[data-role='last-sync']");
    if (syncEl) updateClockCell(syncEl, fmtAgo(Number(tr.dataset.lastSeen || 0)));
    // La cifra confirmada en meta puede incluir correcciones de organización.
    if (!start || finish || tr.dataset.ticking!=="1") return;
    const raw = Math.max(0, (finish || Date.now()) - start);
    const penalty = Math.max(0, Number(tr.dataset.penaltyMs || 0));
    const rawEl = tr.querySelector("[data-role='real-time']");
    const officialEl = tr.querySelector("[data-role='official-time']");
    const scoreEl=tr.querySelector("[data-score-gross]");
    if(scoreEl)updateClockCell(scoreEl,liveScore(Number(scoreEl.dataset.scoreGross),raw));
    if (rawEl) rawEl.dataset.sortValue = String(raw);
    if (officialEl) officialEl.dataset.sortValue = String(raw + penalty);
    if (rawEl) updateClockCell(rawEl, fmtDuration(raw));
    if (officialEl) updateClockCell(officialEl, fmtDuration(raw + penalty));
  });
  window.MILITOPO_TABLE_SORT?.apply(document.getElementById("m2F2CBody"), [5,7]);
}
let tableVisible = false;
let unobserveTable;
function syncClockTimer() {
  const needed = tableVisible && canManage() && state.panel?.querySelector('#m2F2CBody tr[data-started-at]:not([data-started-at="0"]):not([data-started-at=""])');
  if (!needed) {
    clearInterval(state.clockTimer);
    state.clockTimer = null;
  } else if (!state.clockTimer) {
    refreshOfficialClocks();
    state.clockTimer = setInterval(refreshOfficialClocks, 1000);
  }
}
async function services() {
  if (!state.services) state.services = await globalThis.MILITOPO_V2.firebase();
  return state.services;
}
function hideLegacyOrganizerLive() {
  if (document.getElementById("m2F2CHideLegacyStyle")) return;
  const style = document.createElement("style");
  style.id = "m2F2CHideLegacyStyle";
  style.textContent = `
    /* F2C: el panel V77 no se elimina; solo queda fuera de la UI del organizador. */
    #militopoLivePhase2Panel{display:none!important}
    .m2-f2c{margin:0;padding:14px;border-radius:18px;border:1px solid rgba(255,255,255,.09);background:linear-gradient(180deg,#1c281d,#151f16);color:#f4f2e7;min-width:0;max-width:100%;box-sizing:border-box}
    .m2-f2c-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
    .m2-f2c-title{font:950 .76rem/1 system-ui,-apple-system,sans-serif;letter-spacing:.09em;color:#eef2e5}
    .m2-f2c-chip{padding:6px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.045);font:900 .60rem/1 system-ui;letter-spacing:.06em}
    .m2-f2c-message{margin:9px 0 10px;line-height:1.35;font-size:.66rem;color:#aeb7ac}
    .m2-f2c-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:10px 0}
    .m2-f2c-metric{min-width:0;padding:9px 5px;border-radius:12px;border:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.03);text-align:center}
    .m2-f2c-metric strong{display:block;font:950 1.08rem/1 system-ui}.m2-f2c-metric span{display:block;margin-top:4px;font:850 .48rem/1.05 system-ui;letter-spacing:.05em;color:#98a398}
    .m2-f2c-run{padding:8px 10px;border-radius:11px;border:1px solid rgba(255,255,255,.06);background:rgba(0,0,0,.13);font-size:.60rem;line-height:1.35;color:#b4beb2;word-break:break-word}
    .m2-f2c-table-wrap{margin-top:10px;overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid rgba(255,255,255,.08);border-radius:13px;max-width:100%}
    .m2-f2c-table{width:100%;border-collapse:collapse;min-width:1280px;background:rgba(0,0,0,.08)}
    .m2-f2c-table th,.m2-f2c-table td{padding:8px 7px;border-bottom:1px solid rgba(255,255,255,.055);font-size:.61rem;text-align:left;vertical-align:middle}
    .m2-f2c-table th{font-size:.52rem;color:#d9c792;letter-spacing:.045em;white-space:nowrap;position:sticky;top:0;background:#172219;z-index:2}.m2-f2c-table td{white-space:nowrap}.m2-f2c-table td:first-child{white-space:normal;min-width:185px;position:sticky;left:0;background:#172219;z-index:1}.m2-f2c-time{font-variant-numeric:tabular-nums;font-weight:850}.m2-f2c-penalty{color:#ffd28c;font-weight:900}
    .m2-f2c-state{display:inline-flex;padding:4px 7px;border-radius:999px;border:1px solid rgba(255,255,255,.12);font-size:.53rem;font-weight:900}
    .m2-f2c-state.racing{color:#d7ecff;border-color:rgba(102,172,242,.35);background:rgba(76,136,197,.14)}
    .m2-f2c-state.finished{color:#e8ffd7;border-color:rgba(126,220,150,.34);background:rgba(96,160,77,.14)}
    .m2-f2c-state.pending{color:#ffe6a7;border-color:rgba(245,204,121,.34);background:rgba(170,121,43,.12)}
    .mt-timeline{display:grid;gap:3px;margin-top:8px;line-height:1.35;color:#f8f2de;font-size:12px;font-variant-numeric:tabular-nums}
    .mt-timeline span{display:inline-block;color:#c5d7ca;min-width:92px}
    .m2-f2c-signal{display:flex;gap:5px;flex-wrap:wrap;margin-top:4px;font:800 .47rem/1.05 system-ui}.m2-f2c-signal .ok{color:#bde99c}.m2-f2c-signal .off{color:#889188}.m2-f2c-signal .gps{color:#b9dcf2}
    @media(max-width:600px){.m2-f2c{padding:10px}.m2-f2c-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.m2-f2c-table-wrap{border-radius:11px}}
  `;
  document.head.appendChild(style);
}
function ensurePanel() {
  if (state.panel?.isConnected) return state.panel;
  hideLegacyOrganizerLive();
  const foundation = document.getElementById("m2LiveV2Foundation");
  const step = document.getElementById("step1");
  if (!step) return null;
  const panel = document.createElement("section");
  panel.id = "m2OrganizerLiveMonitor";
  panel.className = "m2-f2c";
  panel.innerHTML = `
    <div class="m2-f2c-head">
      <div class="m2-f2c-title">SEGUIMIENTO EN DIRECTO</div>
      <div id="m2F2CChip" class="m2-f2c-chip">ESPERANDO</div>
    </div>
    <div id="m2F2CMessage" class="m2-f2c-message">Carga un evento para conectar el seguimiento V2.</div>
    <div class="m2-f2c-metrics">
      <div class="m2-f2c-metric"><strong id="m2F2CTotal">0</strong><span>PARTICIPANTES</span></div>
      <div class="m2-f2c-metric"><strong id="m2F2CPending">0</strong><span>SIN SALIR</span></div>
      <div class="m2-f2c-metric"><strong id="m2F2CRacing">0</strong><span>EN CARRERA</span></div>
      <div class="m2-f2c-metric"><strong id="m2F2CFinished">0</strong><span>FINALIZADOS</span></div>
    </div>
    <div id="m2F2CRun" class="m2-f2c-run">Sin sesión de seguimiento cargada.</div>
    <section id="m2LiveIncidents" tabindex="-1" hidden>
      <h3>Incidencias LIVE</h3><div data-incident-list></div>
    </section>
    <section id="m2StartPermissions" tabindex="-1" hidden>
      <h3>Autorizar salidas</h3>
      <p>Autoriza a cada corredor cuando pueda salir. El tiempo empieza cuando confirme en su móvil.</p>
      <div id="m2StartRows"></div><p id="m2StartFeedback" role="status"></p>
    </section>
    <div class="m2-f2c-table-wrap">
      <table class="m2-f2c-table">
        <thead><tr><th>PARTICIPANTE</th><th>ESTADO</th><th>PROGRESO</th><th>PUNTOS PENDIENTES</th><th>PUNTOS DESCARTADOS</th><th>TIEMPO OFICIAL</th><th>PENALIZACIÓN CONTROLES</th><th>TIEMPO REAL</th><th>ÚLTIMA SINCRONIZACIÓN</th><th>SALIDA REAL</th><th>HORA LLEGADA</th></tr></thead>
        <tbody id="m2F2CBody"><tr><td colspan="11">Todavía no hay una sesión de seguimiento activa.</td></tr></tbody>
      </table>
    </div>`;
  if (foundation?.parentNode) foundation.insertAdjacentElement("afterend", panel);
  else {
    const nav = step.querySelector(".nav-row");
    if (nav) nav.insertAdjacentElement("beforebegin", panel); else step.appendChild(panel);
  }
  panel.querySelector("#m2StartPermissions").addEventListener("click", approveStart);
  unobserveTable?.();
  stopIncidentObserver?.();
  state.panel = panel;
  stopIncidentObserver = observeVisible(panel.querySelector("#m2LiveIncidents"), visible => {
    incidentsVisible = visible;
    renderIncidents(panel);
  });
  unobserveTable = observeVisible(panel.querySelector("#m2F2CBody"), visible => {
    tableVisible = visible;
    syncClockTimer();
  });
  render();
  return panel;
}
function participantRows() {
  const source = state.runId ? state.participants : state.roster;
  return Object.values(source || {}).filter(row => row && row.active !== false).map(row => {
    if (state.runId) return row;
    return { ...row, status: "ready", online: false };
  }).sort((a,b) => {
    const an = String(a.displayName || a.username || a.uid || "").toLowerCase();
    const bn = String(b.displayName || b.username || b.uid || "").toLowerCase();
    return an.localeCompare(bn, "es");
  });
}
async function hydrateParticipantProfiles() {
  const scope=eventEpoch,loads=state.profileLoads;
  const source = state.runId ? state.participants : state.roster;
  const rows = Object.values(source || {}).filter(Boolean);
  const pending = rows.filter(row => {
    const uid = String(row?.uid || "").trim();
    if (!uid) return false;
    if (row.displayName || row.username || row.email) return false;
    if (state.profileCache.has(uid) || state.profileLoads.has(uid)) return false;
    return true;
  });
  if (!pending.length) return;

  const { firestore } = await services();
  if(scope!==eventEpoch)return;
  await Promise.allSettled(pending.map(async row => {
    const uid = String(row.uid || "").trim();
    if(loads.has(uid))return;
    loads.add(uid);
    try {
      const snap = await getDoc(doc(firestore, "users", uid));
      if(scope!==eventEpoch)return;
      const profile = snap.exists() ? (snap.data() || {}) : {};
      const hydrated = {
        displayName: String(profile.displayName || "").trim(),
        username: String(profile.usernameKey || profile.username || "").replace(/^@/, "").trim(),
        email: String(profile.email || "").trim()
      };
      state.profileCache.set(uid, hydrated);
      if (state.participants?.[uid]) Object.assign(state.participants[uid], hydrated);
      if (state.roster?.[uid]) Object.assign(state.roster[uid], hydrated);
    } catch (error) {
      if(scope!==eventEpoch)return;
      console.warn("[MILITOPO F2C] No se pudo actualizar un perfil.");
      state.profileCache.set(uid, {});
    } finally {
      loads.delete(uid);
    }
  }));
  if(scope===eventEpoch)render();
}
function normalizedStatus(row) {
  const raw = String(row?.status || "not_started").toLowerCase();
  if (raw === "started") return "racing";
  return raw;
}
// Presencia solo durante una sesión activa: onDisconnect/heartbeats antiguos pueden
// dejar online=true después de la llegada. Nunca se muestra en el histórico.
function liveSignal(row, participantStatus, runStatus, eventStatus, runId, now = Date.now()) {
  if (!runId) return { visible: true, online: false, label: "EN ESPERA" };
  if (["finished", "archived", "removed"].includes(participantStatus) ||
      ["finished", "archived"].includes(runStatus) ||
      ["finished", "archived"].includes(eventStatus)) return { visible: false, online: false, label: "" };
  const lastSeen = Number(row.lastSeen || 0);
  const fresh = Number.isFinite(lastSeen) && lastSeen > 0 && lastSeen <= now + 30000 && now - lastSeen <= 65000;
  const online = row.online === true && fresh;
  return { visible: true, online, label: online ? "● EN LÍNEA" : "○ SIN CONEXIÓN" };
}
// Match the freshness window used by the organizer's live map.
const GPS_WINDOW_MS = 30000;
let incidentsVisible = false;
let stopIncidentObserver, incidentTimer;
function renderIncidents(panel, rows) {
  clearTimeout(incidentTimer);
  const section = panel.querySelector("#m2LiveIncidents");
  const list = section.querySelector("[data-incident-list]");
  section.hidden = !canManage() || !state.runId || state.runStatus !== "active";
  if (section.hidden) { list.replaceChildren(); return; }
  if (!incidentsVisible) return;
  const now = Date.now();
  let nextCheck = Infinity;
  const entries = [];
  for (const row of rows || participantRows()) {
    const status = normalizedStatus(row);
    let issue, detail;
    if (["ready","not_started"].includes(status) && row.startAuthorization?.status === "pending") {
      issue = "Solicita autorización de salida";
    } else if (status === "racing") {
      const gps = row.gps;
      const hasFix = gps && Number.isFinite(gps.lat) && Number.isFinite(gps.lng) && gps.updatedAt > 0;
      const last = Number(hasFix ? gps.updatedAt : row.startedAt) || 0;
      const expires = Math.min(last, now) + GPS_WINDOW_MS + 1;
      if (expires > now && (!hasFix || gps.active === true)) {
        nextCheck = Math.min(nextCheck, expires);
        continue;
      }
      issue = hasFix ? "GPS sin actualizar" : "Sin primera posición GPS";
      detail = hasFix ? "Última posición · " + fmtTime(gps.updatedAt) : "Sin posición recibida";
    } else continue;
    const name = row.displayName || row.username || row.participantId || row.uid;
    entries.push(`<li><strong>${esc(name)}</strong><span>${issue}</span>${detail ? `<small>${detail}</small>` : ""}</li>`);
  }
  const markup = state.lastError ? "<p>Seguimiento sin actualizar.</p>" :
    entries.length ? `<ul>${entries.join("")}</ul>` : "<p>Sin incidencias.</p>";
  if (list._incidentMarkup !== markup || !list.hasChildNodes()) {
    list.innerHTML = markup;
    list._incidentMarkup = markup;
  }
  if (Number.isFinite(nextCheck)) incidentTimer = setTimeout(() => renderIncidents(panel), nextCheck - now);
}
const approvalsInFlight = new Set();
let approvalListKey = "";
let approvalContext = "";

function slotTime(slot){
  if(!slot?.at)return "Manual";
  const zone=slot.zone||"Europe/Madrid";
  try{
    if(!zoneFormats.has(zone)){
      if(zoneFormats.size>=12)zoneFormats.clear();
      zoneFormats.set(zone,new Intl.DateTimeFormat("es-ES",{timeZone:zone,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}));
    }
    return zoneFormats.get(zone).format(slot.at);
  }catch(_){return fmtTime(slot.at);}
}
function fieldTimeline(row){
  const slot=row.startSlot,zone=slot?.zone;
  const time=at=>{
    if(!Number.isFinite(at)||at<=0)return "—";
    try{return zone?slotTime({at,zone}):fmtTime(at);}catch(_){return fmtTime(at);}
  };
  const id=String(row.lastControlId||"");
  const discard=Array.isArray(row.discardedControls)&&row.discardedControls.includes(id);
  const gps=row.gps,validGps=Number.isFinite(gps?.lat)&&Number.isFinite(gps?.lng)&&gps.updatedAt>0;
  const attended={waiting:"Pendiente",present:"Presente",absent:"Ausente"}[slot?.attendance]||"Sin dato";
  const actual=row.startedAt>0?time(row.startedAt):"Sin registrar";
  const lines=[
    ["Asistencia",attended],["Prevista",slot?.at?time(slot.at):slot?"Manual":"Sin turno"],
    ["Salida real",actual],["GPS",validGps?time(gps.updatedAt):"Sin posición"],
    [discard?"Descarte":"Último fichaje",id&&row.lastControlAt>0?(id==="FINISH"?"Meta":id)+" · "+time(row.lastControlAt):"Sin registro"]
  ];
  return '<div class="mt-timeline">'+lines.map(([k,v])=>'<div><span>'+k+'</span> '+esc(v)+'</div>').join("")+'</div>';
}
function slotTargets(rows,at){
  return rows.filter(r=>!r.startedAt && r.startSlot?.at && (!at || (r.startSlot.at===at &&
    r.startSlot.attendance!=="absent" && r.startAuthorization?.status!=="approved")));
}
function slotTools(rows){
  const timed=slotTargets(rows);
  if(!timed.length)return "";
  const eligible=slotTargetsForApproval(timed);
  const groups=new Map();
  for(const r of eligible)groups.set(r.startSlot.at,(groups.get(r.startSlot.at)||0)+1);
  const attendanceCount=kind=>timed.filter(r=>r.startSlot.attendance===kind).length;
  const summary="Presentes "+attendanceCount("present")+" · Ausentes "+attendanceCount("absent")+
    " · Sin comprobar "+attendanceCount("waiting");
  return `<div style="background:#dabe6a10;border:1px solid #dabe6a66;border-radius:14px;padding:12px;display:grid;gap:10px">
    <strong>Turnos pendientes</strong><small>${summary}</small>
    ${groups.size?`<select aria-label="Turno para autorizar" style="min-width:0;width:100%;font-size:16px;min-height:44px;padding:6px;border-radius:10px;border:1px solid #c9ab61;background:#13241a;color:#fff4d8" data-slot-choice>
      ${[...groups].map(([at,count])=>`<option value="${at}">${esc(slotTime({at,zone:timed[0].startSlot.zone}))} · ${count}</option>`).join("")}</select>
      <button type="button" data-slot-action="group">Autorizar turno</button>
      <small>Excluye ausentes y autorizados. Cada corredor debe iniciar su recorrido a partir de su hora.</small>`:""}
    <button type="button" data-slot-action="delay" style="background:#352f1d!important;border-color:#cda957!important;color:#ffe299!important">Retrasar salidas pendientes</button>
    <small>El retraso incluye a los autorizados que siguen sin salir. Se conserva su autorización.</small></div>`;
}
function slotTargetsForApproval(rows){
  return rows.filter(r=>r.startSlot.attendance!=="absent" && r.startAuthorization?.status!=="approved");
}
let slotBusy=false;
async function changeSlots(button){
  if(slotBusy || !canManage() || state.runStatus!=="active")return;
  const {eventId,runId,panel}=state, action=button.dataset.slotAction;
  const feedback=panel.querySelector("#m2StartFeedback");
  const at=action==="group"?Number(panel.querySelector("[data-slot-choice]")?.value):null;
  if(action==="group"&&!at)return;
  const rows=slotTargets(participantRows().filter(r=>["ready","not_started"].includes(normalizedStatus(r))),at);
  if(!rows.length)return;
  let minutes=null;
  if(!at){
    const value=prompt("¿Cuántos minutos quieres retrasar las salidas pendientes?","5");
    if(value===null)return;
    minutes=Number(value);
    if(!Number.isInteger(minutes)||minutes<1||minutes>1440){feedback.textContent="Indica de 1 a 1440 minutos.";return}
  }
  const msg=at?"¿Autorizar a "+rows.length+" participante(s) del turno de "+slotTime(rows[0].startSlot)+"?":
    "¿Retrasar "+minutes+" min las "+rows.length+" salidas pendientes? Los que ya salieron conservan su tiempo.";
  if(!confirm(msg))return;
  slotBusy=true;button.disabled=true;feedback.textContent="Actualizando turnos…";
  const current=()=>eventId===state.eventId&&runId===state.runId&&canManage();
  try{
    const svc=await services();
    if(!current())return;
    const expected=rows.map(r=>JSON.stringify([r.uid,r.startSlot.at]));
    const {data}=await svc.callable("liveStartAuthorization",{eventId,expectedRunId:runId,action,at,minutes,expected});
    if(current())feedback.textContent=(at?"Autorizaciones concedidas · ":"Salidas retrasadas · ")+data.count;
  }catch(e){if(current())feedback.textContent=e.message||"Revisa el estado de las salidas."}
  finally{slotBusy=false;button.disabled=false}
}

async function approveStart(event) {
  const bulk=event.target.closest("[data-slot-action]");
  if(bulk)return changeSlots(bulk);
  const button = event.target.closest("button[data-approve]");
  if (!button || button.disabled || !canManage()) return;
  const {eventId, runId} = state;
  const uid = button.dataset.approve;
  if(state.participants[uid]?.startSlot?.attendance==="absent"&&!confirm("Figura como ausente. ¿Confirmas que puede salir?"))return;
  const key = JSON.stringify([eventId, runId, uid]);
  if (approvalsInFlight.has(key)) return;
  approvalsInFlight.add(key);
  render();
  const feedback = state.panel.querySelector("#m2StartFeedback");
  feedback.textContent = "";
  try {
    const svc = await services();
    await svc.callable("liveStartAuthorization", {action:"approve", eventId, expectedRunId:runId, participantUid:uid});
    if (eventId === state.eventId && runId === state.runId) feedback.textContent = "Salida autorizada.";
  } catch (error) {
    if (eventId === state.eventId && runId === state.runId) feedback.textContent = error.message || "No se pudo autorizar la salida.";
  } finally { approvalsInFlight.delete(key); render(); }
}

function renderApprovals(panel, rows) {
  const section = panel.querySelector("#m2StartPermissions");
  section.hidden = !canManage() || !state.runId || state.runStatus !== "active";
  const context = JSON.stringify([state.eventId, state.runId, state.auth?.uid]);
  if (context !== approvalContext) {
    approvalContext = context;
    panel.querySelector("#m2StartFeedback").textContent = "";
  }
  const list = section.hidden ? [] : rows.filter(row => ["ready", "not_started"].includes(normalizedStatus(row)));
  const priority = row => ({pending:0, approved:2}[row.startAuthorization?.status] ?? 1);
  list.sort((a,b) => (a.startSlot?.at||0)-(b.startSlot?.at||0) || priority(a) - priority(b));
  section.dataset.requests = String(list.filter(row => priority(row) === 0).length);
  const markup = slotTools(list)+list.map(row => {
    const approved = priority(row) === 2;
    const pending = priority(row) === 0;
    const busy = approvalsInFlight.has(JSON.stringify([state.eventId, state.runId, row.uid]));
    const name = row.displayName || row.username || row.participantId || row.uid;
    return `<div class="m2-start-row"><div><strong>${esc(name)}</strong>${row.startSlot?`<small style="display:block;color:#ffdc91">${esc(slotTime(row.startSlot))}${row.startSlot.delay?" · +"+row.startSlot.delay+" min":""} · ${({present:"Presente",absent:"Ausente",waiting:"Sin comprobar"})[row.startSlot.attendance]||""}</small>`:""}<small>${esc([row.participantId, row.routeId].filter(Boolean).join(" · "))} · ${approved ? "Autorizado" : pending ? "Solicita salir" : "Sin solicitud"}</small></div><button type="button" data-approve="${esc(row.uid)}" aria-label="Autorizar salida de ${esc(name)}" ${approved || busy ? "disabled" : ""}>${approved ? "✓ Autorizado" : busy ? "Autorizando…" : "Autorizar"}</button></div>`;
  }).join("") || "<p>No hay corredores pendientes de salida.</p>";
  if (markup !== approvalListKey || !panel.querySelector("#m2StartRows").hasChildNodes()) {
    approvalListKey = markup;
    const oldChoice=panel.querySelector("[data-slot-choice]")?.value;
    panel.querySelector("#m2StartRows").innerHTML = markup;
    const choice=panel.querySelector("[data-slot-choice]");
    if(choice&&[...choice.options].some(o=>o.value===oldChoice))choice.value=oldChoice;
  }
}

// Una entrada por cuerpo de tabla. Se invalida con la cuenta, la carrera o la sesión.
// No guardar coordenadas, trayectos ni objetos de Firebase en la caché visual.
const liveTables = new WeakMap();
function render() {
  const panel = ensurePanel();
  if (!panel) return;
  const chip = panel.querySelector("#m2F2CChip");
  const message = panel.querySelector("#m2F2CMessage");
  const run = panel.querySelector("#m2F2CRun");
  const body = panel.querySelector("#m2F2CBody");
  const rows = participantRows();
  renderApprovals(panel, rows);
  renderIncidents(panel, rows);
  if (!canManage()) {
    liveTables.delete(body);
    body.replaceChildren();
    run.textContent="";
    for(const id of ["Total","Pending","Racing","Finished"])updateClockCell(panel.querySelector("#m2F2C"+id),"0");
    chip.textContent = "SIN PERMISOS";
    message.textContent = "Se necesita una cuenta verificada de ORGANIZADOR o SÚPER ADMINISTRADOR.";
    syncClockTimer();
    return;
  }
  const pending = rows.filter(r => ["not_started","ready"].includes(normalizedStatus(r))).length;
  const racing = rows.filter(r => normalizedStatus(r) === "racing").length;
  const finished = rows.filter(r => normalizedStatus(r) === "finished").length;
  panel.querySelector("#m2F2CTotal").textContent = String(rows.length);
  panel.querySelector("#m2F2CPending").textContent = String(pending);
  panel.querySelector("#m2F2CRacing").textContent = String(racing);
  panel.querySelector("#m2F2CFinished").textContent = String(finished);

  const eventLabel = EVENT_STATUS_ES[state.eventStatus] || String(state.eventStatus || "").toUpperCase() || "ESPERANDO";
  const runLabel = RUN_STATUS_ES[state.runStatus] || eventLabel;
  chip.textContent = state.runId ? runLabel : eventLabel;

  if (state.lastError) message.textContent = state.lastError;
  else if (!state.eventId) message.textContent = "Carga un evento para conectar el seguimiento V2.";
  else if (!state.runId) message.textContent = rows.length
    ? `${rows.length} corredor${rows.length === 1 ? "" : "es"} inscrito${rows.length === 1 ? "" : "s"}. El seguimiento se activará al iniciar la carrera.`
    : (state.eventStatus === "published"
      ? "Evento PUBLICADO. No hay corredores inscritos todavía."
      : `Evento ${eventLabel}. No hay corredores inscritos todavía.`);
  else message.textContent = state.runStatus === "finished"
    ? "Carrera finalizada. Se conserva la última tabla recibida."
    : "Seguimiento conectado en tiempo real.";

  run.textContent = state.runId
    ? `${runLabel} · ${rows.length} participante${rows.length === 1 ? "" : "s"}`
    : `Pre-salida · ${rows.length} corredor${rows.length === 1 ? "" : "es"} inscrito${rows.length === 1 ? "" : "s"}`;

  if(state.runId){
    const details=document.createElement("details"), summary=document.createElement("summary");
    summary.textContent="Identificador de sesión";
    details.append(summary,document.createTextNode(String(state.runId)));run.append(details);
  }
  if(!rows.length)liveTables.delete(body);
  if (!state.runId && !rows.length) {
    body.innerHTML = `<tr><td colspan="11">Todavía no hay corredores inscritos para el seguimiento.</td></tr>`;
    syncClockTimer();
    return;
  }
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="11">La sesión no tiene corredores autorizados.</td></tr>`;
    syncClockTimer();
    return;
  }
  const scope=JSON.stringify([state.auth.uid,state.eventId,state.runId,state.courseFormat,state.scoreRules]);
  const cache=liveTables.get(body);
  const old=cache?.scope===scope?cache.rows:new Map();
  const next=new Map();
  let structural=old.size!==rows.length, changed=false;
  const nodes=rows.map((row,index) => {
    const st = normalizedStatus(row);
    const cls = st === "finished" ? "finished" : st === "racing" ? "racing" : "pending";
    const label = row.manualFinishIncomplete ? "ABANDONO" : (PARTICIPANT_STATUS_ES[st] || st.toUpperCase());
    const name = String(row.displayName || row.username || row.email || row.uid || "Corredor");
    const sub = row.username ? `@${String(row.username).replace(/^@/,"")}` : String(row.email || row.uid || "");
    const signal = liveSignal(row, st, state.runStatus, state.eventStatus, state.runId);
    const gps = row.gps || {};
    const hasGps = Number.isFinite(gps.lat) && Number.isFinite(gps.lng) && Number(gps.updatedAt || 0) > 0;
    const gpsActive = gps.active === true;
    const id=String(row.uid||row.participantId||("#"+index));
    const key=next.has(id)?"duplicate:"+index+":"+id:id;
    // El reloj tiene su propio ciclo. Solo importa lo que cambia la fila visible.
    const signature=JSON.stringify([st,label,name,sub,signal.label,hasGps,gpsActive,gps.updatedAt,gps.accuracy,
      row.startSlot,row.online,row.lastSeen,row.startedAt,row.finishedAt,row.arrivalValidatedAt,row.officialDurationMs,row.penaltyMs,
      row.controlExpectedCount,row.routeControlCount,row.controlCompletedCount,row.discardedControlCount,
      row.lastControlId,row.lastControlAt,row.discardedControls,row.mixedBlock,row.mixedBlockCount,
      row.mixedType,row.courseFormat,row.score?.gross]);
    const prev=old.get(key);
    if(prev?.node.parentNode===body && prev.signature===signature){
      next.set(key,prev);return prev.node;
    }
    changed=true;
    const template=document.createElement("template");
    const gpsLabel = !state.runId ? "—" : hasGps
      ? `${gpsActive ? "● GPS" : "○ ÚLTIMO"} ${Number.isFinite(gps.accuracy)?"±"+Math.round(gps.accuracy)+" m · ":""}${fmtTime(gps.updatedAt)}`
      : "SIN GPS";
    const expectedControls = Math.max(0, Number(row.controlExpectedCount || row.routeControlCount || 0));
    // controlCompletedCount representa el avance secuencial e incluye los descartes.
    const completedControls = Math.min(expectedControls || Number.MAX_SAFE_INTEGER, Math.max(0, Number(row.controlCompletedCount || 0)));
    const discardedControls = Math.min(completedControls, Math.max(0, Number(row.discardedControlCount || 0)));
    const pendingControls = Math.max(0, expectedControls - completedControls);
    const progressLabel = expectedControls > 0 ? `${completedControls}/${expectedControls}` : "—";
    const progressDone = expectedControls > 0 && completedControls >= expectedControls;
    const startedAt = Math.max(0, Number(row.startedAt || 0));
    const provisional = !row.finishedAt && !!row.arrivalValidatedAt && row.arrivalValidated===true;
    const finishedAt = Math.max(0, Number(row.finishedAt || (provisional?row.arrivalValidatedAt:0)));
    const hasStarted = startedAt > 0 && ["racing","finished"].includes(st);
    // Durante la carrera solo cuentan penalizaciones ya ocurridas (descartes).
    // Las balizas que sigan pendientes se penalizan únicamente al finalizar.
    const accumulatedPenalty = hasStarted ? discardedControls * CONTROL_PENALTY_MS : 0;
    const finalPenalty = st === "finished" && row.penaltyMs != null && Number.isFinite(Number(row.penaltyMs)) ? Math.max(0, Number(row.penaltyMs)) : accumulatedPenalty;
    const rawDuration = hasStarted ? Math.max(0, (finishedAt || Date.now()) - startedAt) : null;
    const finalOfficial = st === "finished" && row.officialDurationMs != null && Number.isFinite(Number(row.officialDurationMs)) ? Math.max(0, Number(row.officialDurationMs)) : (rawDuration == null ? null : rawDuration + finalPenalty);
    const lastSeen = state.runId?Math.max(0,Number(row.lastSeen||0)):0;
    template.innerHTML=`<tr data-ticking="${st==="racing"&&!finishedAt?1:0}" data-started-at="${startedAt}" data-finished-at="${finishedAt}" data-penalty-ms="${finalPenalty}" data-last-seen="${lastSeen}">
      <td data-sort-value="${esc(name)}"><strong>${esc(name)}</strong><br><span style="opacity:.62">${esc(sub)}</span>${signal.visible ? `<span class="m2-f2c-signal"><span class="${signal.online ? "ok" : "off"}">${signal.label}</span><span class="gps">${esc(gpsLabel)}</span></span>` : ""}</td>
      <td><span class="m2-f2c-state ${cls}">${esc(label)}</span>${state.runId?fieldTimeline(row):""}</td>
      <td data-sort-value="${esc(expectedControls ? completedControls/expectedControls : "")}"><strong style="color:${progressDone ? "#bde99c" : "#f5d18b"}">${esc(progressLabel)}</strong>${row.mixedBlock?`<small style="display:block">Bloque ${Number(row.mixedBlock)}/${Number(row.mixedBlockCount)} · ${esc(({linear:"Lineal",free:"Libre",finish:"Meta",done:"Completo"})[row.mixedType]||"Mixta")}</small><small style="display:block">Última · ${esc(row.lastControlId==="FINISH"?"Meta":row.lastControlId||"—")}</small>`:state.courseFormat==="score"?`<small style="display:block" data-score-gross="${Number(row.score?.gross||0)}">${esc(liveScore(Number(row.score?.gross||0),rawDuration||0))}</small>`:(row.courseFormat||state.courseFormat)==="free"?`<small style="display:block">Orden libre · ${pendingControls?pendingControls+" pendientes":"Todas registradas"}</small>`:""}</td>
      <td><strong>${pendingControls}</strong></td>
      <td><strong>${discardedControls}</strong></td>
      <td class="m2-f2c-time" data-role="official-time" data-sort-value="${esc(finalOfficial ?? "")}">${finalOfficial == null ? "—" : fmtDuration(finalOfficial)}</td>
      <td class="m2-f2c-time m2-f2c-penalty" data-sort-value="${esc(hasStarted ? finalPenalty : "")}">${finalPenalty ? `+${fmtDuration(finalPenalty)}` : (hasStarted ? "+00:00:00" : "—")}</td>
      <td class="m2-f2c-time" data-role="real-time" data-sort-value="${esc(rawDuration ?? "")}">${rawDuration == null ? "—" : fmtDuration(rawDuration)}</td>
      <td data-role="last-sync" data-sort-value="${esc(lastSeen || "")}">${esc(fmtAgo(lastSeen))}</td>
      <td data-sort-value="${esc(startedAt || "")}">${esc(fmtTime(startedAt))}</td>
      <td data-sort-value="${esc(finishedAt || "")}">${esc(fmtTime(finishedAt))}${provisional?"<small> · Pendiente de cierre</small>":""}</td>
    </tr>`;
    const node=template.content.firstElementChild;
    next.set(key,{node,signature});
    if(prev?.node.parentNode!==body)structural=true;
    else if(!structural)prev.node.replaceWith(node);
    return node;
  });
  const sorted=!!body.closest("table")?.querySelector("th[aria-sort]");
  if(structural)body.replaceChildren(...nodes);
  else if(changed&&!sorted)nodes.forEach((node,i)=>{
    if(node!==body.children[i])body.insertBefore(node,body.children[i]||null);
  });
  liveTables.set(body,{scope,rows:next});
  if(changed||structural)window.MILITOPO_TABLE_SORT?.bind(body);
  syncClockTimer();
}
// Evitar que una lectura lenta de la carrera anterior vuelva a instalar sus escuchas.
let eventEpoch=0,rosterEpoch=0,runEpoch=0,binding="";
function clearListeners() {
  eventEpoch++;rosterEpoch++;runEpoch++;binding="";
  state.profileLoads=new Set();state.profileCache.clear();
  try { state.unsubActive?.(); } catch (_) {}
  try { state.unsubParticipants?.(); } catch (_) {}
  try { state.unsubRoster?.(); } catch (_) {}
  state.unsubActive = null;
  state.unsubParticipants = null;
  state.unsubRoster = null;
}
async function resolveOwner(eventId,epoch) {
  const { firestore } = await services();
  if(epoch!==eventEpoch)return;
  const snap = await getDoc(doc(firestore, "events", eventId));
  if(epoch!==eventEpoch)return;
  if (!snap.exists()) throw new Error("EVENT_NOT_FOUND");
  const data = snap.data() || {};
  const ownerUid = String(data.ownerUid || "").trim();
  if (!ownerUid) throw new Error("EVENT_OWNER_MISSING");
  if (roleOf() !== "super_admin" && ownerUid !== String(state.auth?.uid || "")) throw new Error("EVENT_NOT_OWNED");
  state.courseFormat=data.courseFormat||"linear";state.scoreRules=data.scoreRules||null;
  state.eventStatus = String(data.status || "draft").toLowerCase();
  return ownerUid;
}
async function bindRoster() {
  if(!canManage()||!state.ownerUid)return;
  const epoch=++rosterEpoch;
  try { state.unsubRoster?.(); } catch (_) {}
  state.unsubRoster = null;
  state.roster = {};
  if (!state.eventId) { render(); return; }
  try {
    const { firestore } = await services();
    if(epoch!==rosterEpoch)return;
    // Antes de iniciar una sesión, la fuente de verdad es el censo Firestore.
    // Esto evita depender de que el espejo RTDB haya terminado de sincronizar.
    state.unsubRoster = onSnapshot(collection(firestore, "events", state.eventId, "members"), snap => {
      if(epoch!==rosterEpoch)return;
      const next = {};
      snap.forEach(memberDoc => {
        const row = memberDoc.data() || {};
        const uid = String(row.uid || memberDoc.id || "").trim();
        if (!uid) return;
        const status = String(row.status || "active").toLowerCase();
        next[uid] = {
          uid,
          active: status === "active",
          status,
          displayName: String(row.displayName || row.name || "").trim(),
          username: String(row.username || row.usernameKey || "").replace(/^@/, "").trim(),
          email: String(row.email || "").trim(),
          routeControlCount: Math.max(0, Number(row.routeControlCount || row.controlCount || 0)),
          controlExpectedCount: Math.max(0, Number(row.controlExpectedCount || row.routeControlCount || row.controlCount || 0)),
          controlCompletedCount: Math.max(0, Number(row.controlCompletedCount || 0)),
          updatedAt: row.updatedAt?.toMillis?.() || Date.now()
        };
      });
      state.roster = next;
      for (const [uid, cached] of state.profileCache.entries()) {
        if (state.roster?.[uid]) Object.assign(state.roster[uid], cached);
      }
      state.lastError = "";
      render();
      hydrateParticipantProfiles();
    }, error => {
      if(epoch!==rosterEpoch)return;
    console.error("[MILITOPO F2C] roster firestore", error);
      state.lastError = "No se pudo leer el censo del evento en tiempo real.";
      render();
    });
  } catch (error) {
    if(epoch!==rosterEpoch)return;
    console.error("[MILITOPO F2C] bindRoster", error);
    state.lastError = "No se pudo preparar el censo Live V2.";
    render();
  }
}

async function bindParticipants() {
  const epoch=++runEpoch;
  try { state.unsubParticipants?.(); } catch (_) {}
  state.unsubParticipants = null;
  state.participants = {};
  render();
  if (!state.runId || !state.ownerUid || !state.eventId) return;
  const { database } = await services();
  if(epoch!==runEpoch)return;
  const path = `v2/live/${state.ownerUid}/${state.eventId}/runs/${state.runId}/participants`;
  state.unsubParticipants = onValue(ref(database, path), snap => {
    if(epoch!==runEpoch)return;
    state.participants = snap.exists() ? (snap.val() || {}) : {};
    for (const [uid, cached] of state.profileCache.entries()) {
      if (state.participants?.[uid]) Object.assign(state.participants[uid], cached);
    }
    state.lastError = "";
    render();
    hydrateParticipantProfiles();
  }, error => {
    if(epoch!==runEpoch)return;
    console.error("[MILITOPO F2C] participants", error);
    state.lastError = "No se pudo leer la tabla Live V2 del organizador.";
    render();
  });
}
async function bindEvent(eventId) {
  const nextId = String(eventId || "").trim();
  if (!nextId || !canManage()) return;
  if(binding===nextId)return;
  if (nextId === state.eventId && state.unsubActive) {
    if (!state.unsubRoster) await bindRoster();
    return;
  }
  clearListeners();
  const epoch=eventEpoch;
  binding=nextId;
  state.courseFormat="linear";state.scoreRules=null;
  state.eventId = nextId;
  state.ownerUid = "";
  state.runId = "";
  state.runStatus = "";
  state.participants = {};
  state.roster = {};
  state.lastError = "";
  render();
  try {
    const owner=await resolveOwner(nextId,epoch);
    if(epoch!==eventEpoch)return;
    state.ownerUid=owner;
    await bindRoster();
    if(epoch!==eventEpoch)return;
    const { database } = await services();
    if(epoch!==eventEpoch)return;
    const activePath = `v2/live/${state.ownerUid}/${state.eventId}/activeRun`;
    state.unsubActive = onValue(ref(database, activePath), snap => {
      if(epoch!==eventEpoch)return;
      const active = snap.exists() ? (snap.val() || {}) : {};
      const nextRunId = String(active.runId || "").trim();
      const changed = nextRunId !== state.runId;
      state.runId = nextRunId;
      state.runStatus = String(active.status || "").toLowerCase();
      state.lastError = "";
      if (changed) void bindParticipants();
      else render();
    }, error => {
      if(epoch!==eventEpoch)return;
    console.error("[MILITOPO F2C] activeRun", error);
      state.lastError = "No se pudo conectar con la sesión Live V2.";
      render();
    });
  } catch (error) {
    if(epoch!==eventEpoch)return;
    console.error("[MILITOPO F2C] bindEvent", error);
    state.lastError = "No se pudo preparar el monitor Live V2 para este evento.";
    render();
  } finally { if(epoch===eventEpoch)binding=""; }
}
function eventIdNow(detail = null) {
  return String(detail?.eventId || globalThis.MILITOPO_V2_EVENT_STATUS?.eventId || document.getElementById("eventId")?.value || "").trim();
}
function onAuth(event) {
  const before=state.auth;
  state.auth = event?.type==="militopo:v2-auth-signed-out"?null:(event?.detail || globalThis.MILITOPO_V2_AUTH || null);
  if(!canManage()||before?.uid!==state.auth?.uid||before?.role!==state.auth?.role){
    clearListeners();
    Object.assign(state,{eventId:"",ownerUid:"",runId:"",runStatus:"",eventStatus:"draft",
      courseFormat:"linear",scoreRules:null,lastError:"",roster:{},participants:{}});
    render();
  }
  ensurePanel();
  const id = eventIdNow();
  if (id) bindEvent(id);
}
function init() {
  hideLegacyOrganizerLive();
  ensurePanel();
  globalThis.addEventListener("militopo:v2-auth-ready", onAuth);
  globalThis.addEventListener("militopo:v2-auth-signed-out", onAuth);
  globalThis.addEventListener("militopo:v2-event-status", event => {
    const d = event?.detail || {};
    if (d.status) state.eventStatus = String(d.status).toLowerCase();
    const id = eventIdNow(d);
    if (id) bindEvent(id);
    render();
  });
  globalThis.addEventListener("militopo:v2-event-status-changed", event => {
    const d = event?.detail || {};
    if (d.to) state.eventStatus = String(d.to).toLowerCase();
    const id = eventIdNow(d);
    if (id) bindEvent(id);
    render();
  });
  globalThis.addEventListener("militopo:v2-live-run-changed", event => {
    const d = event?.detail || {};
    if (d.status) state.eventStatus = String(d.status).toLowerCase();
    const id = eventIdNow(d);
    if (id) bindEvent(id);
    render();
  });
  globalThis.addEventListener("militopo:v2-roster-changed", () => { const id = eventIdNow(); if (id) bindRoster(); });
  globalThis.addEventListener("militopo:v2-roster-refresh", () => { const id = eventIdNow(); if (id) bindRoster(); });
  globalThis.addEventListener("militopo:v2-invitation-accepted", () => { const id = eventIdNow(); if (id) bindRoster(); });
  globalThis.addEventListener("militopo:v2-live-foundation-ready", () => { const id = eventIdNow(); if (id) bindRoster(); });
  globalThis.addEventListener("online", () => { const id = eventIdNow(); if (id) bindEvent(id); });
  globalThis.addEventListener("offline", () => { state.lastError = "Sin conexión. Se mantiene la última tabla Live V2 recibida."; render(); });
  if (globalThis.MILITOPO_V2_AUTH) onAuth({ detail: globalThis.MILITOPO_V2_AUTH });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once:true });
else init();
