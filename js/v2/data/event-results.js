import {raceInsights} from "../../../orientacion/js/core/race-modes.js?v=2.1.95";
import {managerReviews,nearestSamples} from "./punch-reviews.js?v=2.1.95";
import {resultLabel,rankExplanation,gpsNote} from "./result-labels.js?v=2.1.36";
import {classificationExcel,classificationPdf,exportFilename,saveBlob} from "./classification-export.js?v=2.1.36";
/* MILITOPO V2 · H6.1 · resultados persistentes + validación de balizas GPS/QR para el organizador.
   Fuente exclusiva: Firestore events/{eventId}/results. No depende del Live RTDB. */
import "../bootstrap.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const MANAGER_ROLES = new Set(["organizer", "super_admin"]);
const STATUS_ES = {
  draft: "BORRADOR",
  prepared: "PREPARADO",
  published: "PUBLICADO",
  live: "EN DIRECTO",
  finished: "FINALIZADO",
  archived: "FINALIZADO"
};
const state = {
  auth: globalThis.MILITOPO_V2_AUTH || null,
  services: null,
  eventId: "",
  eventStatus: "",
  rows: [],
  panel: null,
  unsubscribe: null,
  bindingKey: "",
  error: "",
  classification: null,
  classLoading: false,
  classError: "",
  classView: "general",
  classToken: 0,
  exportBusy: false,
  mainView: "results"
};
const organizerPlaybackCache = new Map();

function publishOrganizerResults() {
  const eventId = String(state.eventId || currentEventId() || "").trim();
  globalThis.MILITOPO_V2_ORGANIZER_RESULTS = {
    eventId,
    error: state.error,
    rows: state.rows.map(row => ({ ...row })),
    updatedAt: Date.now()
  };
  globalThis.dispatchEvent(new CustomEvent("militopo:v2-organizer-results", { detail: { eventId, count: state.rows.length } }));
}

function safePlaybackPoint(raw) {
  if([raw?.lat,raw?.lng??raw?.lon,raw?.at].some(v=>!["number","string"].includes(typeof v)||!String(v).trim()))return null;
  const lat = Number(raw?.lat), lng = Number(raw?.lng ?? raw?.lon), at = Number(raw?.at), seq = Number(raw?.seq);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(at)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || at <= 0) return null;
  return { lat, lng, at, seq: Number.isFinite(seq) ? seq : 0, accuracy: Math.max(0, Number(raw?.accuracy || 0)) };
}

async function loadOrganizerPlaybackResult(input = {}) {
  if (!canManage()) throw new Error("No tienes permisos para cargar tracks de este evento.");
  const eventId = String(input.eventId || currentEventId() || state.eventId || "").trim();
  const runnerUid = String(input.runnerUid || "").trim();
  if (!eventId || !runnerUid) throw new Error("Falta identificar el evento o el corredor.");
  const account=state.auth.uid;
  const cacheKey = `${eventId}:${runnerUid}`;
  if (!input.force && organizerPlaybackCache.has(cacheKey)) return organizerPlaybackCache.get(cacheKey);
  const { firestore } = await services();
  const resultRef = doc(firestore, "events", eventId, "results", runnerUid);
  const resultSnap = await getDoc(resultRef);
  if (!resultSnap.exists()) throw new Error("No existe el resultado persistente de este corredor.");
  const revision = String(resultSnap.data()?.activeTrackRevision || "");
  const chunksSnap = await getDocs(revision
    ? collection(resultRef, "trackRevisions", revision, "chunks")
    : collection(resultRef, "trackChunks"));
  const chunks = chunksSnap.docs.map(row => ({ index: Math.max(0, Number(row.data()?.index || 0)), points: Array.isArray(row.data()?.points) ? row.data().points : [] })).sort((a,b) => a.index - b.index);
  const track = [];
  let gap=false,previous=null;
  for (const chunk of chunks) {
    if(!chunk.points.length||(previous!==null&&chunk.index!==previous+1))gap=true;
    previous=chunk.index;
    for (const raw of chunk.points) {
      const point=safePlaybackPoint(raw);
      if(!point){gap=true;continue}
      if(gap||raw.breakBefore)point.breakBefore=true;
      track.push(point);
      gap=false;
    }
  }
  track.sort((a,b) => (a.at - b.at) || (a.seq - b.seq));
  const payload = { ok:true, eventId, runnerUid, result:{ id: resultSnap.id, ...(resultSnap.data() || {}) }, track };
  if(account!==state.auth?.uid||!canManage()||currentEventId()!==eventId)throw new Error("Ha cambiado la sesión o la carrera.");
  organizerPlaybackCache.set(cacheKey, payload);
  return payload;
}

globalThis.MILITOPO_V2_LOAD_ORGANIZER_PLAYBACK_RESULT = loadOrganizerPlaybackResult;
globalThis.MILITOPO_REPORT_CLASSIFICATION = id => canManage() && id===state.eventId && state.classification?.eventId===id ? state.classification : null;

function esc(value) {
  return String(value ?? "").replace(/[&<>'"]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[ch]));
}
function roleOf() {
  const role = String(state.auth?.role || "runner");
  return ["runner", "organizer", "super_admin"].includes(role) ? role : "runner";
}
function canManage() {
  return Boolean(state.auth?.uid && state.auth?.emailVerified && MANAGER_ROLES.has(roleOf()));
}
async function services() {
  if (!state.services) state.services = await globalThis.MILITOPO_V2.firebase();
  return state.services;
}
function currentEventId() {
  return String(state.eventId || document.getElementById("eventId")?.value || "").trim();
}
function injectStyle() {
  if (document.getElementById("m2H2ResultsStyle")) return;
  const style = document.createElement("style");
  style.id = "m2H2ResultsStyle";
  style.textContent = `
    .m2-h2{margin:0;padding:14px;border-radius:18px;border:1px solid rgba(255,255,255,.09);background:linear-gradient(180deg,#1c281d,#151f16);color:#f4f2e7;min-width:0;max-width:100%;box-sizing:border-box}
    .m2-h2-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}.m2-h2-heading{display:grid;gap:3px}.m2-h2-heading span{font:850 .53rem/1 system-ui;letter-spacing:.11em;color:#96a394}.m2-h2-title{font:950 1.18rem/1 system-ui;letter-spacing:.025em;color:#f3f2e7}.m2-h2-chip{padding:6px 10px;border-radius:999px;border:1px solid rgba(216,180,94,.28);background:rgba(216,180,94,.08);font-size:.68rem;font-weight:900;color:#f1dda6}
    .m2-h2-message{margin:9px 0 11px;font-size:.68rem;line-height:1.4;color:#adb8ac}.m2-h2-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:10px 0 12px}.m2-h2-metric{min-width:0;padding:10px 5px;border-radius:12px;border:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.03);text-align:center}.m2-h2-metric strong{display:block;font:950 1.08rem/1 system-ui}.m2-h2-metric span{display:block;margin-top:4px;font:850 .49rem/1.08 system-ui;letter-spacing:.045em;color:#99a499}
    .m2-h2-tools{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:5px 0 10px;flex-wrap:wrap}.m2-h2-source{font-size:.61rem;color:#89958a}.m2-h2-refresh{min-height:36px;padding:6px 12px;border-radius:10px;border:1px solid rgba(216,180,94,.28);background:rgba(216,180,94,.09);color:#f5e6b7;font:900 .62rem/1 system-ui;cursor:pointer}.m2-h2-refresh:disabled{opacity:.45;cursor:not-allowed}
    .m2-r4-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:10px 0}.m2-r4-tab{min-height:42px;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:rgba(0,0,0,.16);color:#d7ddd3;font:900 .67rem/1 system-ui;letter-spacing:.045em;cursor:pointer}.m2-r4-tab.active{background:#d8b45e;color:#211708;border-color:#f1d88e}.m2-r4-view[hidden]{display:none!important}
    .m2-h2-table-wrap,.m2-h5-table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid rgba(255,255,255,.08);border-radius:13px;max-width:100%}.m2-h2-table{width:100%;border-collapse:collapse;min-width:1470px;background:rgba(0,0,0,.08)}.m2-h2-table th,.m2-h2-table td,.m2-h5-table th,.m2-h5-table td{padding:8px 7px;border-bottom:1px solid rgba(255,255,255,.055);font-size:.61rem;text-align:left;white-space:nowrap}.m2-h2-table th,.m2-h5-table th{font-size:.52rem;color:#d9c792;letter-spacing:.04em;position:sticky;top:0;background:#172219;z-index:2}.m2-h2-table td:first-child,.m2-h5-table td:nth-child(2){white-space:normal;min-width:170px}.m2-h2-state{display:inline-flex;padding:4px 7px;border-radius:999px;border:1px solid rgba(255,255,255,.13);font-size:.53rem;font-weight:900}.m2-h2-state.finished{color:#dcffd0;border-color:rgba(126,220,150,.35);background:rgba(82,145,66,.15)}.m2-h2-state.incomplete{color:#ffe4a8;border-color:rgba(245,204,121,.34);background:rgba(160,114,43,.14)}.m2-h2-state.not_started{color:#d2d8dc;opacity:.72}.m2-h2-empty{padding:18px!important;text-align:center!important;font-size:.70rem!important;color:#9ba69d}.m2-h2-num{font-variant-numeric:tabular-nums}.m2-h2-official{font-weight:950;color:#f4e2ad}.m2-h2-penalty{font-weight:900;color:#ffc98b}.m2-h2-detail{display:block;margin-top:3px;font-size:.54rem;line-height:1.3;font-weight:500;color:#aebca9;white-space:normal}.m2-h2-warning{color:#ffc490}.m2-h2-counter{font-variant-numeric:tabular-nums;font-weight:850}
    .m2-h5{margin:0}.m2-h5-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:5px}.m2-h5-title{font:950 .78rem/1 system-ui;letter-spacing:.07em;color:#f3dfa8}.m2-h5-note{margin:7px 0 9px;font-size:.65rem;line-height:1.4;color:#9da79e}.m2-h5-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.m2-h5-tab{min-height:35px;padding:6px 10px;border-radius:999px;border:1px solid rgba(240,193,106,.28);background:rgba(240,193,106,.06);color:#f1ede0;font:900 .61rem/1 system-ui;cursor:pointer}.m2-h5-tab.active{background:#d8b45e;color:#201608;border-color:#f2d58f}.m2-h5-table{width:100%;border-collapse:collapse;min-width:1090px}.m2-h5-rank{font-weight:950;color:#f6e2a6}.m2-h5-gap{font-variant-numeric:tabular-nums}.m2-h5-own{background:rgba(240,193,106,.08)}
    @media(max-width:600px){.m2-h2{padding:10px}.m2-h2-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.m2-h2-heading .m2-h2-title{font-size:1.02rem}.m2-r4-tabs{grid-template-columns:repeat(3,minmax(0,1fr))}.m2-r4-tab{min-height:44px;font-size:.61rem;min-width:0;padding:5px;overflow-wrap:anywhere}#prCount{grid-column:auto}}
  `;
  document.head.appendChild(style);
}
function ensurePanel() {
  if (state.panel?.isConnected) return state.panel;
  const step = document.getElementById("step1");
  if (!step) return null;
  const mapPanel = document.getElementById("m2OrganizerLiveMap");
  const monitor = document.getElementById("m2OrganizerLiveMonitor");
  const panel = document.createElement("section");
  panel.id = "m2EventHistoricalResults";
  panel.className = "m2-h2";
  panel.innerHTML = `
    <div class="m2-h2-head"><div class="m2-h2-heading"><span>ORGANIZACIÓN · CARRERA</span><div class="m2-h2-title">RESULTADOS Y CLASIFICACIÓN</div></div><div id="m2H2Chip" class="m2-h2-chip">SIN CARRERA</div></div>
    <div id="mtResultBreakdown"></div>
    <div id="m2H2Message" class="m2-h2-message">Carga una carrera para consultar sus resultados.</div>
    <div class="m2-h2-metrics">
      <div class="m2-h2-metric"><strong id="m2H2Total">0</strong><span>RESULTADOS</span></div>
      <div class="m2-h2-metric"><strong id="m2H2Finished">0</strong><span>FINALIZADOS</span></div>
      <div class="m2-h2-metric"><strong id="m2H2Incomplete">0</strong><span>INCOMPLETOS</span></div>
      <div class="m2-h2-metric"><strong id="m2H2NotStarted">0</strong><span>NO SALIERON</span></div>
    </div>
    <div class="m2-h2-tools"><div class="m2-h2-source">Resultados guardados</div><button id="m2H2Refresh" class="m2-h2-refresh" type="button">ACTUALIZAR</button></div>
    <div class="m2-r4-tabs" role="tablist" aria-label="Vista de resultados">
      <button type="button" class="m2-r4-tab active" data-r4-results-view="results">Resultados</button>
      <button type="button" class="m2-r4-tab" data-r4-results-view="classification">Clasificación</button>
      <button type="button" id="prCount" class="m2-r4-tab" data-r4-results-view="reviews">Revisiones</button>
    </div>
    <section id="prInbox" class="pr7 m2-r4-view" aria-label="Revisiones de fichajes" hidden></section>
    <section id="m2R4ResultsView" class="m2-r4-view">
      <div class="m2-h2-table-wrap"><table class="m2-h2-table"><thead><tr><th>PARTICIPANTE</th><th>ESTADO</th><th>RECORRIDO</th><th>SALIDA</th><th>LLEGADA</th><th>TIEMPO REAL</th><th>DESCARTADAS</th><th>PENDIENTES</th><th>PENALIZACIÓN</th><th>TIEMPO OFICIAL</th><th>BALIZAS</th><th>VALIDACIÓN</th><th>GPS GUARDADO</th><th>COBERTURA GPS</th></tr></thead><tbody id="m2H2Body"><tr><td colspan="14" class="m2-h2-empty">Sin resultados cargados.</td></tr></tbody></table></div>
    </section>
    <section id="m2R4ClassView" class="m2-r4-view" hidden>
      <section class="m2-h5"><div class="m2-h5-head"><div class="m2-h5-title">CLASIFICACIÓN</div><div id="m2H5Chip" class="m2-h2-chip">SIN DATOS</div></div><div id="m2H5Note" class="m2-h5-note">GENERAL incluye a todos los participantes. POR RECORRIDO compara únicamente corredores con el mismo recorrido.</div><div id="m2H5Tabs" class="m2-h5-tabs"></div><div class="m2-h5-table-wrap"><table class="m2-h5-table"><thead><tr><th>PUESTO</th><th>PARTICIPANTE</th><th>PLAZA</th><th>RECORRIDO</th><th>DISTANCIA</th><th>PENALIZACIÓN</th><th>DESC./PEND.</th><th>TIEMPO OFICIAL</th><th>DIF. LÍDER</th><th>ESTADO</th></tr></thead><tbody id="m2H5Body"><tr><td colspan="10" class="m2-h2-empty">Sin clasificación cargada.</td></tr></tbody></table></div></section>
    </section>
    <div class="m2-h2-tools" style="margin-top:20px" aria-label="Exportar clasificación">
      <p id="m2ExportNote" class="m2-h5-note" role="status">🔒 Las exportaciones estarán disponibles cuando se finalice la carrera.</p>
      <div class="m2-h5-tabs"><button type="button" class="m2-h2-refresh" data-class-export="xlsx" disabled>🔒 EXCEL</button><button type="button" class="m2-h2-refresh" data-class-export="pdf" disabled>🔒 PDF</button></div>
    </div>`;
  if (mapPanel?.parentNode) mapPanel.insertAdjacentElement("afterend", panel);
  else if (monitor?.parentNode) monitor.insertAdjacentElement("afterend", panel);
  else {
    const nav = step.querySelector(".nav-row");
    if (nav) nav.insertAdjacentElement("beforebegin", panel); else step.appendChild(panel);
  }
  panel.querySelector("#m2H2Refresh")?.addEventListener("click", () => { organizerPlaybackCache.clear(); syncInbox(true); bindResults(true); loadClassification(true); });
  panel.addEventListener("click", event => {
    const download = event.target.closest("[data-class-export]");
    if(download){void downloadClassification(download.dataset.classExport);return;}
    const main = event.target.closest("[data-r4-results-view]");
    if (main) { state.mainView = String(main.dataset.r4ResultsView || "results"); renderMainView(); if(state.mainView==="reviews")syncInbox(true); return; }
    const btn = event.target.closest("[data-h5-view]");
    if (!btn) return;
    state.classView = String(btn.dataset.h5View || "general");
    renderClassification();
  });
  state.panel = panel;
  render();
  return panel;
}
function setText(id, value) {
  const node = state.panel?.querySelector(`#${id}`);
  if (node) node.textContent = String(value ?? "");
}
let inbox=null;
function resetInbox(){
  inbox?.controller.clear();
  inbox=null;
}
function syncInbox(force=false,control){
  if(!state.panel)return;
  const eventId=currentEventId(),account=state.auth?.uid;
  const closed=["finished","archived"].includes(state.eventStatus);
  const key=JSON.stringify([eventId,account,closed]);
  if(!canManage()||!eventId){resetInbox();return;}
  if(inbox?.key!==key||inbox.panel!==state.panel){
    resetInbox();
    const panel=state.panel;
    const active=()=>canManage()&&state.auth?.uid===account&&currentEventId()===eventId&&panel===state.panel&&inbox?.key===key;
    const api={eventId,account,active,closed,
      changed(uid){
        if(!active())return;
        organizerPlaybackCache.delete(eventId+":"+uid);
        state.classification=null;
        void loadClassification(true);
      },
      async call(payload){
        const svc=await services();
        if(!active())throw new Error("Ha cambiado la sesión.");
        return (await svc.callable("orientationPunchReviews",payload)).data;
      },
      async samples(q){
        const {firestore}=await services();
        if(!active()||!q.control||q.control.includes("/"))throw new Error("Control no válido");
        const [cp,record]=await Promise.all([
          getDoc(doc(firestore,"events",eventId,"checkpoints",q.control)),
          loadOrganizerPlaybackResult({eventId,runnerUid:q.runnerUid,force:true})
        ]);
        if(!active()||record.result.runId!==q.runId)throw new Error("Edición diferente");
        const p=cp.data();
        return nearestSamples(record.track,{lat:p?.lat,lng:p?.lon??p?.lng},q.evidence);
      }};
    inbox={key,panel,controller:managerReviews(panel.querySelector("#prInbox"),panel.querySelector("#prCount"),api)};
    force=true;
  }
  if(force)void inbox.controller.refresh(state.mainView!=="reviews",control);
}
function renderMainView() {
  if (!state.panel) return;
  const view = ["classification","reviews"].includes(state.mainView)?state.mainView:"results";
  state.panel.querySelector("#prInbox").hidden=view!=="reviews";
  state.mainView = view;
  const results = state.panel.querySelector("#m2R4ResultsView");
  const classification = state.panel.querySelector("#m2R4ClassView");
  if (results) results.hidden = view !== "results";
  if (classification) classification.hidden = view !== "classification";
  state.panel.querySelectorAll("[data-r4-results-view]").forEach(btn => btn.classList.toggle("active", btn.dataset.r4ResultsView === view));
}
// F2.22: null/undefined/"" significan DATO AUSENTE, nunca 00:00:00.
function nonnegativeMetric(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}
function storedPenalty(row = {}) {
  const candidates = [row.penaltyMs, row.controlPenaltyMs, row.totalPenaltyMs, row.discardPenaltyMs, row.discardPenaltyTotalMs];
  for (const value of candidates) {
    const number = nonnegativeMetric(value);
    if (number !== null) return number;
  }
  return null;
}
function penaltyMs(row = {}) {
  // Históricos sin desglose: 0 solo como cálculo provisional, no como dato publicado.
  return storedPenalty(row) ?? 0;
}
function officialDurationMs(row = {}) {
  if(row.status==="not_started" || (row.status==="incomplete" &&
    (row.score||row.courseFormat==="free"||row.classificationVersion===2)))return null;
  if(row.classicOutcome && row.classicOutcome!=="valid")return null;
  for (const value of [row.officialDurationMs, row.adjustedDurationMs, row.officialTimeMs]) {
    const number = nonnegativeMetric(value);
    if (number !== null) return number;
  }
  const real = nonnegativeMetric(row.durationMs);
  return real === null ? null : real + penaltyMs(row);
}
function countOrDash(value) {
  const n = nonnegativeMetric(value);
  return n === null ? "—" : String(Math.trunc(n));
}
function penaltyEvidence(row = {}) {
  const penalty = nonnegativeMetric(row.penaltyMs);
  const discarded = nonnegativeMetric(row.discardedControlCount);
  const pending = nonnegativeMetric(row.pendingControlCount ?? row.controlMissingCount);
  const perControl = nonnegativeMetric(row.penaltyPerControlMs ?? row.penaltyPerDiscardMs);
  if (penalty === null || discarded === null || pending === null || perControl === null) return "";
  if (Math.abs((discarded + pending) * perControl - penalty) > 1) {
    return '<span class="m2-h2-detail m2-h2-warning">⚠ Revisar desglose almacenado</span>';
  }
  return `<span class="m2-h2-detail">${esc(countOrDash(discarded))} descartadas + ${esc(countOrDash(pending))} pendientes</span>`;
}
function sourceBreakdown(row = {}) {
  const gps = nonnegativeMetric(row.controlGpsLiveCount);
  const qr = nonnegativeMetric(row.controlQrCount);
  const recovered = nonnegativeMetric(row.controlTrackRecoveryCount);
  if (gps === null && qr === null && recovered === null) return "—";
  const bits = [];
  if(row.controlReviewCount>0)bits.push("Revisión "+row.controlReviewCount);
  if (gps !== null) bits.push(`GPS ${Math.trunc(gps)}`);
  if (qr !== null) bits.push(`QR ${Math.trunc(qr)}`);
  if (recovered !== null && recovered > 0) bits.push(`GPS recuperado ${Math.trunc(recovered)}`);
  return bits.join(" · ");
}
function formatDateTime(value) {
  const ms = Number(value || 0);
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  try { return new Intl.DateTimeFormat("es-ES", { day:"2-digit", month:"2-digit", year:"2-digit", hour:"2-digit", minute:"2-digit", second:"2-digit" }).format(new Date(ms)); }
  catch (_) { return new Date(ms).toLocaleString(); }
}
function formatDuration(value) {
  const ms = nonnegativeMetric(value);
  if (ms === null) return "—";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
}
function formatDistance(value) {
  const m = nonnegativeMetric(value);
  if (m === null) return "—";
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(2)} km`;
}
function formatGap(value) {
  if (value === null || value === undefined || String(value).trim() === "") return "—";
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms === 0) return "LÍDER";
  return `+${formatDuration(ms)}`;
}
function classRows() {
  if (!state.classification) return [];
  if (state.classView === "general") return Array.isArray(state.classification.general) ? state.classification.general : [];
  return Array.isArray(state.classification.byRoute?.[state.classView]) ? state.classification.byRoute[state.classView] : [];
}
function renderClassification() {
  ensurePanel();
  renderMainView();
  if (!state.panel) return;
  renderExportControls();
  const tabs = state.panel.querySelector("#m2H5Tabs");
  const body = state.panel.querySelector("#m2H5Body");
  const chip = state.panel.querySelector("#m2H5Chip");
  const note = state.panel.querySelector("#m2H5Note");
  if (!tabs || !body || !chip || !note) return;
  const data = state.classification;
  if (state.classLoading) chip.textContent = "CARGANDO";
  else if (state.classError) chip.textContent = "ERROR";
  else if (data?.event?.provisional) chip.textContent = "PROVISIONAL";
  else if (data) chip.textContent = "OFICIAL";
  else chip.textContent = "SIN DATOS";

  const routes = Array.isArray(data?.routes) ? data.routes : [];
  if (state.classView !== "general" && !routes.some(row => row.routeId === state.classView)) state.classView = "general";
  tabs.innerHTML = `<button class="m2-h5-tab ${state.classView === "general" ? "active" : ""}" type="button" data-h5-view="general">GENERAL</button>` + routes.map(route => `<button class="m2-h5-tab ${state.classView === route.routeId ? "active" : ""}" type="button" data-h5-view="${esc(route.routeId)}">${esc(route.routeId)} · ${esc(route.participantCount)} corredores</button>`).join("");

  if (state.classError) note.textContent = `⚠️ ${state.classError}`;
  else note.textContent=data?(data.event?.resultsRevision?"Revisión de carrera "+data.event.resultsRevision+" · ":"")+rankExplanation(data.event,state.classView==="general"):"Esperando la clasificación.";
  renderExportControls();
  if (state.classLoading) { body.innerHTML = '<tr><td colspan="10" class="m2-h2-empty">Calculando clasificación…</td></tr>'; return; }
  const rows = classRows();
  if (!rows.length) { body.innerHTML = `<tr><td colspan="10" class="m2-h2-empty">${state.classError ? "No se pudo cargar la clasificación." : "Todavía no hay participantes clasificables."}</td></tr>`; return; }
  body.innerHTML = rows.map(row => {
    const status = ["finished","incomplete","not_started"].includes(String(row.status)) ? String(row.status) : "not_started";
    return `<tr class="${row.runnerUid === state.auth?.uid ? "m2-h5-own" : ""}"><td class="m2-h5-rank">${row.rank ?? "—"}</td><td><strong>${esc(runnerName(row))}</strong>${row.score?`<small style="display:block">${Number(row.score.gross)} − ${Number(row.score.deduction)} = ${Number(row.score.net)} pts</small>`:""}</td><td>${esc(row.participantId || "—")}</td><td>${esc(row.routeId || "—")}</td><td data-sort-value="${esc(row.routeDistanceKm ?? "")}">${row.routeDistanceKm == null ? "—" : `${esc(Number(row.routeDistanceKm).toFixed(2))} km`}</td><td class="m2-h2-penalty" data-sort-value="${esc(status === "not_started" ? "" : storedPenalty(row) ?? "")}">${status === "not_started" || storedPenalty(row) === null ? "—" : `+${esc(formatDuration(penaltyMs(row)))}`}</td><td>${status === "not_started" ? "—" : `${esc(countOrDash(row.discardedControlCount))} / ${esc(countOrDash(row.pendingControlCount))}`}</td><td data-sort-value="${esc(officialDurationMs(row) ?? "")}"><strong>${esc(formatDuration(officialDurationMs(row)))}</strong></td><td class="m2-h5-gap" data-sort-value="${esc(row.gapToLeaderMs ?? "")}">${esc(formatGap(row.gapToLeaderMs))}</td><td><span class="m2-h2-state ${esc(status)}">${esc(resultLabel(row))}</span>${row.syncWarning&&resultLabel(row)!=="Revisar sincronización"?'<small style="display:block">Revisar sincronización</small>':""}</td></tr>`;
  }).join("");
  window.MILITOPO_TABLE_SORT?.bind(body);
}
function exportReady(){
  const data=state.classification;
  return canManage() && ["finished","archived"].includes(state.eventStatus)
    && data?.event?.eventId===currentEventId() && ["finished","archived"].includes(data.event.status)
    && !state.classLoading && !state.classError && !state.exportBusy && classRows().length>0;
}
function renderExportControls(){
  if(!state.panel)return;
  const finished=["finished","archived"].includes(state.eventStatus),ready=exportReady();
  state.panel.querySelectorAll("[data-class-export]").forEach(btn=>{btn.disabled=!ready;btn.textContent=`${finished?"↓":"🔒"} ${btn.dataset.classExport==="xlsx"?"EXCEL":"PDF"}`;});
  setText("m2ExportNote",!finished?"🔒 Las exportaciones estarán disponibles cuando se finalice la carrera.":state.exportBusy?"Preparando descarga…":ready?`Exportar clasificación ${state.classView==="general"?"general":"del recorrido "+state.classView}. Selecciona GENERAL o un recorrido en Clasificación.`:"Actualiza la clasificación para disponer de resultados oficiales exportables.");
}
function classificationExportRows(rows){
  return rows.map(row=>{
    const status=["finished","incomplete","not_started"].includes(row.status)?row.status:"not_started";
    return [row.rank??"—",runnerName(row),row.participantId||"—",row.routeId||"—",row.routeDistanceKm==null?"—":`${Number(row.routeDistanceKm).toFixed(2)} km`,status==="not_started"||storedPenalty(row)===null?"—":`+${formatDuration(penaltyMs(row))}`,status==="not_started"?"—":`${countOrDash(row.discardedControlCount)} / ${countOrDash(row.pendingControlCount)}`,formatDuration(officialDurationMs(row)),formatGap(row.gapToLeaderMs),resultLabel(row)];
  });
}
async function downloadClassification(format){
  if(!exportReady())return;
  const eventId=currentEventId(),view=state.classView,data=state.classification,uid=state.auth.uid;
  let exportError="";
  const selected=classRows();
  const classic=selected.every(row=>row.classicOutcome);
  const score=data.event?.courseFormat==="score";
  const mixed=data.event?.courseFormat==="mixed";
  const headers=mixed?["Puesto","Nombre","Plaza","Recorrido","Mixta","Aciertos","Tiempo real","Penalización","Oficial","Estado"]:score?["Puesto","Nombre","Usuario","Recorrido","Aciertos","Brutos","Descuento","Netos","Tiempo","Estado"]:classic?["Puesto","Nombre","Usuario","Recorrido","Plaza","Correctas","Balizas","Tiempo real","Oficial","Estado"]:undefined;

  const rows=mixed?selected.map(row=>[row.rank??"—",row.displayName||row.username||"—",row.participantId||"—",row.routeId,
    classic?"Pinzas · orden sin verificar":"GPS o QR",String(row.controlDetectedCount??0)+" / "+String(row.controlExpectedCount??0),
    formatDuration(row.durationMs),classic?"—":formatDuration(row.penaltyMs),formatDuration(row.officialDurationMs),resultLabel(row)]):score?selected.map(row=>[row.rank??"—",row.displayName||"—",row.username?"@"+row.username:"—",
    row.routeId,row.score?.hits??"—",row.score?.gross??"—",row.score?.deduction??"—",row.score?.net??"—",formatDuration(row.durationMs),
    resultLabel(row)]):classic?selected.map(row=>[row.rank??"—",row.displayName||"—",row.username?"@"+row.username:"—",
    row.routeId,row.participantId,row.controlDetectedCount,row.controlExpectedCount,formatDuration(row.durationMs),
    formatDuration(row.officialDurationMs),resultLabel(row)]):classificationExportRows(selected);
  state.exportBusy=true;renderExportControls();
  try{
    const blob=format==="xlsx"?await classificationExcel(rows,headers):await classificationPdf(rows,data.event.eventName||eventId,view==="general"?(data.event.byRouteOnly?"general sin puesto común":"general"):"del recorrido "+view,headers);
    if(data!==state.classification||state.classLoading){
      exportError="La clasificación ha cambiado. Genera el archivo de nuevo.";return;
    }
    if(eventId!==currentEventId()||uid!==state.auth?.uid||!canManage()||!["finished","archived"].includes(state.eventStatus))return;
    saveBlob(blob,exportFilename(eventId,view,format));
  }catch(error){exportError=String(error?.message||"No se pudo descargar la clasificación.");}
  finally{state.exportBusy=false;renderExportControls();if(exportError)setText("m2ExportNote",exportError);}
}
async function loadClassification(force = false) {
  const eventId = currentEventId();
  if (!canManage() || !eventId || !navigator.onLine) {
    ++state.classToken;
    state.classLoading=false;state.classRefreshPending=false;
    state.classification=null;
    state.classError=eventId&&!navigator.onLine?"Sin conexión. Actualiza la clasificación al recuperar la red.":"";
    renderClassification();return;
  }
  if (state.classLoading && !force) {state.classRefreshPending=true;return;}
  state.classRefreshPending=false;
  const token = ++state.classToken;
  state.classLoading = true; state.classError = ""; renderClassification();
  try {
    const svc = await services();
    if (typeof svc.callable !== "function") throw new Error("Backend de clasificación no disponible.");
    const response = await svc.callable("getEventClassification", { eventId, clientVersion:"v2-h5-classification-20260925" });
    if (token !== state.classToken || eventId !== currentEventId()) return;
    state.classification = response?.data ? {...response.data,eventId} : null;
    if(state.classification?.event?.eventId===eventId&&!state.eventStatus){
      state.eventStatus=state.classification.event.status||"";
      syncInbox();
    }
    globalThis.dispatchEvent(new CustomEvent("militopo:report-ranks",{detail:{eventId}}));
    state.classError = "";
  } catch (error) {
    if (token !== state.classToken) return;
    console.error("[MILITOPO H5 organizer]", error);
    state.classification = null;
    state.classError = String(error?.message || "No se pudo calcular la clasificación.");
  } finally {
    if (token === state.classToken) {
      state.classLoading = false;
      if(state.classRefreshPending)void loadClassification(true);
      else renderClassification();
    }
  }
}

function runnerName(row) {
  const display = String(row.displayName || "").trim();
  const username = String(row.username || "").replace(/^@/, "").trim();
  if (display && username) return `${display} (@${username})`;
  if (display) return display;
  if (username) return `@${username}`;
  if (row.email) return String(row.email);
  return String(row.runnerUid || "Corredor");
}
function sortedRows() {
  const rank = { finished:0, incomplete:1, not_started:2 };
  return [...state.rows].sort((a,b) => {
    const rs = (rank[String(a.status)] ?? 9) - (rank[String(b.status)] ?? 9);
    if (rs) return rs;
    if(a.score&&b.score){
      const diff=b.score.net-a.score.net||(a.score.tie==="controls"?b.score.hits-a.score.hits:0);
      if(diff)return diff;
    }
    const ao = officialDurationMs(a), bo = officialDurationMs(b);
    if (Number.isFinite(ao) && Number.isFinite(bo) && ao !== bo) return ao - bo;
    if (Number.isFinite(ao) !== Number.isFinite(bo)) return Number.isFinite(ao) ? -1 : 1;
    return runnerName(a).localeCompare(runnerName(b), "es");
  });
}
function render() {
  ensurePanel();
  if (!state.panel) return;
  renderExportControls();
  syncInbox();
  const eventId = currentEventId();
  const body = state.panel.querySelector("#m2H2Body");
  const refresh = state.panel.querySelector("#m2H2Refresh");
  if (refresh) refresh.disabled = !canManage() || !eventId || !navigator.onLine;

  if (!canManage()) {
    setText("m2H2Chip", "SIN PERMISOS");
    setText("m2H2Message", "Los resultados de la carrera solo están disponibles para ORGANIZADOR o SÚPER ADMINISTRADOR verificados.");
    state.rows = [];
  } else if (!eventId) {
    setText("m2H2Chip", "SIN EVENTO");
    setText("m2H2Message", "Carga una carrera para consultar sus resultados.");
    state.rows = [];
  } else {
    setText("m2H2Chip", STATUS_ES[state.eventStatus] || (state.eventStatus ? state.eventStatus.toUpperCase() : "CARGADO"));
    if (state.error) setText("m2H2Message", `⚠️ ${state.error}`);
    else if (!state.rows.length) {
      const live = state.eventStatus === "live";
      setText("m2H2Message", live ? "La carrera está EN DIRECTO. Los participantes aparecerán aquí cuando su resultado se consolide." : "Todavía no hay resultados guardados para esta carrera.");
    } else if (state.eventStatus === "live") {
      setText("m2H2Message", "Resultados parciales. Al FINALIZAR la carrera se consolidarán también resultados incompletos y participantes que no salieron.");
    } else {
      setText("m2H2Message", "Resultados consolidados y disponibles para consulta permanente.");
    }
  }

  const rows = canManage() && eventId ? sortedRows() : [];
  const counts = rows.reduce((acc,row) => { const key = String(row.status || "not_started"); if (key === "finished") acc.finished++; else if (key === "incomplete") acc.incomplete++; else acc.notStarted++; return acc; }, {finished:0,incomplete:0,notStarted:0});
  const detail=document.getElementById("mtResultBreakdown");
  if(detail)detail.innerHTML=raceInsights(rows);
  setText("m2H2Total", rows.length);
  setText("m2H2Finished", counts.finished);
  setText("m2H2Incomplete", counts.incomplete);
  const incompleteLabel=document.getElementById("m2H2Incomplete")?.nextElementSibling;
  if(incompleteLabel)incompleteLabel.textContent=rows.some(row=>row.classicOutcome)?"INCOMPLETAS":"INCOMPLETOS";
  setText("m2H2NotStarted", counts.notStarted);

  if (!body) return;
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="14" class="m2-h2-empty">${state.error ? "No se pudieron leer los resultados." : "Sin resultados guardados para esta carrera."}</td></tr>`;
    return;
  }
  body.innerHTML = rows.map(row => {
    const status = ["finished","incomplete","not_started"].includes(String(row.status)) ? String(row.status) : "not_started";
    const penalty = penaltyMs(row);
    const official = officialDurationMs(row);
    const route = String(row.routeId || row.routeCode || row.recorrido || "—");
    return `<tr>
      <td><strong>${esc(runnerName(row))}</strong>${row.score?`<small style="display:block">${Number(row.score.gross)} − ${Number(row.score.deduction)} = ${Number(row.score.net)} pts</small>`:""}</td>
      <td><span class="m2-h2-state ${esc(status)}">${esc(resultLabel(row))}</span>${row.syncWarning&&resultLabel(row)!=="Revisar sincronización"?'<small style="display:block">Revisar sincronización</small>':""}</td>
      <td>${esc(route)}</td>
      <td class="m2-h2-num" data-sort-value="${esc(row.startedAtMs || "")}">${esc(formatDateTime(row.startedAtMs))}</td>
      <td class="m2-h2-num" data-sort-value="${esc(row.finishedAtMs || "")}">${row.status==="incomplete"&&!row.arrivalValidated?"—":esc(formatDateTime(row.finishedAtMs))}</td>
      <td class="m2-h2-num" data-sort-value="${esc(row.durationMs ?? "")}">${esc(formatDuration(row.durationMs))}</td>
      <td class="m2-h2-num m2-h2-counter">${status === "not_started" ? "—" : esc(countOrDash(row.discardedControlCount))}</td>
      <td class="m2-h2-num m2-h2-counter">${status === "not_started" ? "—" : esc(countOrDash(row.pendingControlCount ?? row.controlMissingCount))}</td>
      <td class="m2-h2-num m2-h2-penalty" data-sort-value="${esc(status === "not_started" ? "" : storedPenalty(row) ?? "")}">${status === "not_started" || storedPenalty(row) === null ? "—" : `+${esc(formatDuration(penalty))}${penaltyEvidence(row)}`}</td>
      <td class="m2-h2-num m2-h2-official" data-sort-value="${esc(official ?? "")}">${esc(formatDuration(official))}</td>
      <td class="m2-h2-num">${nonnegativeMetric(row.controlExpectedCount) > 0 ? `${esc(countOrDash(row.controlDetectedCount ?? row.controlCompletedCount))} / ${esc(countOrDash(row.controlExpectedCount))}` : "—"}</td>
      <td class="m2-h2-num">${esc(sourceBreakdown(row))}</td>
      <td class="m2-h2-num" data-sort-value="${esc(row.trackDistanceM ?? "")}">${row.classicOutcome||row.gpsEvidence?.segments===0||!(row.trackPointCount>1||row.trackDistanceM>0)?"—":esc(formatDistance(row.trackDistanceM))}</td>
      <td class="m2-h2-num">${row.classicOutcome?"—":esc(gpsNote(row.gpsEvidence)||(row.trackPointCount>1?"Histórico · Sin desglose":"Sin trazado"))}</td>
    </tr>`;
  }).join("");
  window.MILITOPO_TABLE_SORT?.bind(body);
  renderMainView();
  renderClassification();
}
function stopResults() {
  try { state.unsubscribe?.(); } catch (_) {}
  state.unsubscribe = null;
  state.bindingKey = "";
}
async function bindResults(force = false) {
  ensurePanel();
  const eventId = currentEventId();
  if (!canManage() || !eventId) {
    stopResults(); state.rows = []; state.error = ""; render(); return;
  }
  const key = `${state.auth.uid}:${eventId}`;
  if (!force && state.unsubscribe && state.bindingKey === key) { render(); return; }
  stopResults();
  state.eventId = eventId;
  state.bindingKey = key;
  state.error = "";
  render();
  try {
    const { firestore } = await services();
    if(state.bindingKey!==key||currentEventId()!==eventId)return;
    state.unsubscribe = onSnapshot(collection(firestore, "events", eventId, "results"), snap => {
      if(state.bindingKey!==key||currentEventId()!==eventId)return;
      // Una revisión GPS recién publicada invalida el reproductor cacheado.
      if(snap.docChanges().some(change=>change.type==="modified"&&change.doc.data().resultRevision)){
        state.classification=null;
        ++state.classToken;state.classLoading=false;state.classRefreshPending=false;
      }
      for (const changed of snap.docChanges()) organizerPlaybackCache.delete(`${eventId}:${changed.doc.id}`);
      state.rows = snap.docs.map(d => ({ id:d.id, ...(d.data() || {}) }));
      state.error = "";
      publishOrganizerResults();
      render();
      loadClassification(false);
    }, error => {
      if(state.bindingKey!==key)return;
      console.error("[MILITOPO H2] resultados", error);
      state.rows = [];
      state.error = String(error?.message || "No se pudieron consultar los resultados de Firestore.");
      publishOrganizerResults();
      render();
    });
  } catch (error) {
    console.error("[MILITOPO H2] bind", error);
    state.error = String(error?.message || error);
    render();
  }
}
function updateFromHeader(event) {
  const next = String(event?.detail?.header?.eventId || document.getElementById("eventId")?.value || "").trim();
  if (next !== state.eventId) {
    resetInbox();
    state.eventId = next;
    state.eventStatus = "";
    ++state.classToken;state.classLoading=false;
    state.rows = [];
    state.error = "";
    state.classification = null; state.classError = ""; state.classView = "general";
    organizerPlaybackCache.clear();
    stopResults();
    publishOrganizerResults();
  }
  setTimeout(() => bindResults(), 160);
}
function init() {
  injectStyle();
  ensurePanel();
  publishOrganizerResults();
  addEventListener("militopo:v2-auth-ready", event => {
    const auth=event?.detail||globalThis.MILITOPO_V2_AUTH||null;
    if(state.auth?.uid!==auth?.uid||state.auth?.role!==auth?.role||!auth?.emailVerified){
      resetInbox();stopResults();organizerPlaybackCache.clear();
      state.rows=[];state.classification=null;++state.classToken;state.classLoading=false;
      state.auth=auth;publishOrganizerResults();render();renderClassification();
    }
    state.auth=auth;
    setTimeout(() => bindResults(true), 160);
  });
  addEventListener("militopo:v2-auth-signed-out", () => {
    state.auth = null; state.rows = []; state.eventId = ""; state.eventStatus = ""; ++state.classToken;state.classLoading=false; state.classification = null; state.classError = ""; state.classView = "general"; organizerPlaybackCache.clear(); stopResults(); publishOrganizerResults(); render(); renderClassification();
  });
  addEventListener("militopo:v2-orientation-header", updateFromHeader);
  addEventListener("militopo:v2-cloud-event-applied", event => {
    if (!event?.detail?.ok) return;
    if(event.detail.eventId&&event.detail.eventId!==state.eventId)resetInbox();
    state.eventId = String(event.detail.eventId || state.eventId || "");
    setTimeout(() => bindResults(true), 200);
  });
  addEventListener("militopo:v2-event-status", event => {
    const detail = event?.detail || {};
    if(detail.eventId&&detail.eventId!==state.eventId)resetInbox();
    if (detail.eventId) state.eventId = String(detail.eventId);
    state.eventStatus = String(detail.status || state.eventStatus || "").toLowerCase();
    render();
    setTimeout(() => bindResults(), 120);
  });
  addEventListener("militopo:v2-event-status-changed", event => {
    const detail = event?.detail || {};
    if(detail.eventId&&detail.eventId!==state.eventId)resetInbox();
    if (detail.eventId) state.eventId = String(detail.eventId);
    if (detail.to) state.eventStatus = String(detail.to).toLowerCase();
    setTimeout(() => { bindResults(true); loadClassification(true); }, 350);
  });
  addEventListener("online", () => { bindResults(true); loadClassification(true); });
  addEventListener("offline", () => { state.error = "Sin conexión: se mantiene la última vista cargada, pero Firestore no puede actualizarse."; render(); });
  if (globalThis.MILITOPO_V2_AUTH) {
    state.auth = globalThis.MILITOPO_V2_AUTH;
    setTimeout(() => { bindResults(); loadClassification(); }, 220);
  }
}

globalThis.MILITOPO_V2_RESULTS_SET_VIEW = (view,review) => {
  if(review&&review.eventId!==currentEventId())return;
  state.mainView = ["classification","reviews"].includes(view)?view:"results";
  renderMainView();
  syncInbox(true,review?.control||"");
};

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once:true });
else init();
