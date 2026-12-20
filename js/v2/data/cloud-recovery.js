/* MILITOPO V2 · R8D · centro de eventos del Organizador.
   El organizador ve sus carreras y el súper administrador puede consultar todas.
   R8D añade búsqueda incremental por subcadena y retorno integrado a Administración.
   Mantiene la recuperación C3 y nunca borra eventos físicamente. */
import {modeBadges,modeText,matchesRace} from "../../../orientacion/js/core/race-modes.js?v=2.1.53";
import "../bootstrap.js";
import {
  Bytes, setDoc, updateDoc, writeBatch, deleteDoc,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  query,
  where,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const MANAGER_ROLES = new Set(["organizer", "super_admin"]);
const state = {
  auth: globalThis.MILITOPO_V2_AUTH || null,
  authEpoch: 0,
  services: null,
  busy: false,
  confirming: false,
  overlay: null,
  list: null,
  status: null,
  events: [],
  overlayMode: "events",
  openResultsAfterRecover: "",
  filter: "all",
  query: "",
  adminReturn: false,
  historyFilter: "all",
  historyRows: []
};

function cleanRole(role) {
  return ["runner", "organizer", "super_admin"].includes(String(role || "")) ? String(role) : "runner";
}
function canManage(auth = state.auth) {
  return Boolean(auth?.uid && auth?.emailVerified && MANAGER_ROLES.has(cleanRole(auth.role)));
}
function isSuperAdmin(auth = state.auth) {
  return cleanRole(auth?.role) === "super_admin";
}
const STATUS_LABELS = {
  draft: "BORRADOR", prepared: "PREPARADO", published: "PUBLICADO",
  live: "EN DIRECTO", finished: "FINALIZADO", archived: "FINALIZADO"
};
function statusLabel(value) {
  return STATUS_LABELS[String(value || "draft")] || String(value || "draft").toUpperCase();
}
function cleanString(value, max = 300) {
  return String(value ?? "").trim().slice(0, max);
}
function finiteOrNull(value) {
  if (value === null || value === "" || typeof value === "undefined") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function timestampMs(value) {
  try {
    if (value && typeof value.toMillis === "function") return value.toMillis();
    if (value && typeof value.toDate === "function") return value.toDate().getTime();
    if (typeof value === "string") return Date.parse(value) || 0;
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  } catch (_) {}
  return 0;
}
function formatDate(value) {
  const ms = timestampMs(value);
  if (!ms) return "Sin fecha";
  try {
    return new Intl.DateTimeFormat("es-ES", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(new Date(ms));
  } catch (_) {
    return new Date(ms).toLocaleString();
  }
}
function formatDuration(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return "—";
  const total = Math.floor(n / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
}
function historyNumber(values,missing=NaN){
  for(const value of values){
    if(value==null||typeof value==="string"&&!value.trim())continue;
    if(!["string","number"].includes(typeof value))return NaN;
    const n=Number(value);
    return Number.isFinite(n)&&n>=0?n:NaN;
  }
  return missing;
}
function officialDurationMs(row={}){
  if(row.classicOutcome&&row.classicOutcome!=="valid")return NaN;
  const official=historyNumber([row.officialDurationMs,row.adjustedDurationMs,row.officialTimeMs],null);
  if(official!==null)return official;
  return historyNumber([row.durationMs])+historyNumber([row.penaltyMs,row.controlPenaltyMs,row.totalPenaltyMs,row.discardPenaltyMs,row.discardPenaltyTotalMs],0);
}
function resultName(row = {}) {
  const display = cleanString(row.displayName, 120);
  const username = cleanString(row.username, 40).replace(/^@/, "");
  if (display && username) return `${display} (@${username})`;
  return display || (username ? `@${username}` : "Corredor");
}
function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
function searchKey(value) {
  return String(value ?? "").toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

async function services() {
  if (state.services) return state.services;
  state.services = await globalThis.MILITOPO_V2.firebase();
  return state.services;
}

function ensureStyles() {
  if (document.getElementById("m2CloudRecoveryStyles")) return;
  const style = document.createElement("style");
  style.id = "m2CloudRecoveryStyles";
  style.textContent = `
    .m2-cloud-recovery-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0}
    .m2-cloud-recovery-btn{min-height:44px;border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:10px 14px;background:#1b2517;color:#fff;font-weight:800;cursor:pointer}
    .m2-cloud-recovery-btn:disabled{opacity:.55;cursor:not-allowed}
    .m2-cloud-recovery-overlay{position:fixed;inset:0;z-index:2147481000;background:rgba(0,0,0,.72);display:grid;place-items:center;padding:16px}
    .m2-cloud-recovery-overlay[hidden]{display:none!important}
    .m2-cloud-recovery-panel{width:min(760px,100%);max-height:82vh;overflow:auto;background:#11180e;color:#fff;border:1px solid rgba(255,255,255,.18);border-radius:16px;padding:16px;box-shadow:0 18px 60px rgba(0,0,0,.55)}
    .m2-cloud-recovery-head{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:12px}
    .m2-cloud-recovery-close{min-width:44px;min-height:44px;border:0;border-radius:10px;background:#262e22;color:#fff;font-size:20px;cursor:pointer}
    .m2-cloud-recovery-list{display:grid;gap:10px}
    .m2-cloud-event{border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:12px;background:rgba(255,255,255,.04)}
    .m2-cloud-event h3{margin:0 0 5px;font-size:1rem}
    .m2-cloud-event-meta{font-size:.86rem;opacity:.78;display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
    .m2-cloud-event-status{display:inline-flex;align-items:center;min-height:26px;padding:3px 8px;border-radius:999px;border:1px solid rgba(245,204,121,.34);font-size:.74rem;font-weight:900;letter-spacing:.04em}
    .m2-cloud-event.archived{opacity:.72}
    .m2-cloud-event-open{min-height:42px;border:0;border-radius:9px;padding:9px 13px;font-weight:900;cursor:pointer;background:#d9e8c9;color:#10150d}
    .m2-cloud-history-btn{border-color:rgba(245,204,121,.40);background:#282313;color:#ffe7a3}
    .m2-cloud-history-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:0 0 12px}
    .m2-cloud-history-stat{border:1px solid rgba(255,255,255,.11);border-radius:12px;padding:9px 6px;background:rgba(255,255,255,.035);text-align:center}
    .m2-cloud-history-stat strong{display:block;font-size:1.05rem}.m2-cloud-history-stat span{display:block;margin-top:2px;font-size:.60rem;opacity:.68}
    .m2-cloud-history-metrics{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin:9px 0 10px}
    .m2-cloud-history-metric{border:1px solid rgba(255,255,255,.09);border-radius:10px;padding:7px 5px;text-align:center;background:rgba(255,255,255,.025)}
    .m2-cloud-history-metric strong{display:block;font-size:.91rem}.m2-cloud-history-metric span{display:block;font-size:.53rem;opacity:.66;margin-top:2px}
    .m2-cloud-history-best{font-size:.77rem;line-height:1.4;margin:0 0 10px;color:#e8f6df}
    .m2-r4-history-tools{display:flex;align-items:end;justify-content:space-between;gap:10px;margin:0 0 12px;padding:10px;border:1px solid rgba(255,255,255,.09);border-radius:13px;background:rgba(255,255,255,.025)}
    .m2-r4-history-tools label{display:grid;gap:5px;min-width:min(300px,100%);font-size:.57rem;font-weight:900;letter-spacing:.08em;color:#dfe6d9}.m2-r4-history-tools select{width:100%;min-height:42px;box-sizing:border-box;border:1px solid #d7dfc8;border-radius:10px;padding:8px 34px 8px 10px;background:#f7f9ee!important;background-color:#f7f9ee!important;color:#111811!important;-webkit-text-fill-color:#111811!important;opacity:1!important;font:900 .72rem/1 system-ui;appearance:auto;-webkit-appearance:menulist}.m2-r4-history-tools select option{background:#ffffff!important;color:#111811!important;-webkit-text-fill-color:#111811!important}.m2-r4-history-tools span{font-size:.58rem;color:#b4bdb2;text-align:right}
    .m2-cloud-history-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.m2-cloud-history-card-head h3{min-width:0;overflow:hidden;text-overflow:ellipsis}.m2-cloud-history-best strong{color:#f5d48b}
    .m2-cloud-recovery-empty{padding:14px;border:1px dashed rgba(255,255,255,.25);border-radius:10px;opacity:.82}
    @media(max-width:600px){.m2-cloud-history-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.m2-cloud-history-metrics{grid-template-columns:repeat(3,minmax(0,1fr))}.m2-r4-history-tools{align-items:stretch;flex-direction:column}.m2-r4-history-tools span{text-align:left}}
    /* R3A · Centro profesional MIS CARRERAS */
    .m2-cloud-recovery-panel{width:min(1180px,100%);max-height:calc(100dvh - 28px);background:linear-gradient(180deg,#151d14,#0e140d);border-radius:22px;padding:18px}
    .m2-cloud-recovery-head{position:sticky;top:-18px;z-index:3;margin:-18px -18px 14px;padding:18px;background:linear-gradient(180deg,#182217 82%,rgba(24,34,23,.96));border-bottom:1px solid rgba(255,255,255,.09)}
    .m2-r3-head-copy{min-width:0}.m2-r3-head-copy h2{font-size:clamp(1.12rem,3vw,1.55rem);letter-spacing:.02em}.m2-r3-head-copy p{margin:5px 0 0;font-size:.80rem;opacity:.68}
    .m2-r3-head-actions{display:flex;gap:7px;align-items:center;flex-wrap:wrap;justify-content:flex-end}
    .m2-r3-head-btn{min-height:42px;border:1px solid rgba(255,255,255,.15);border-radius:11px;padding:8px 12px;background:#283326;color:#f6f4e8;font-weight:900;cursor:pointer}
    .m2-r3-head-btn.is-new{background:#e9eddc;color:#152016;border-color:#e9eddc}.m2-r3-head-btn:disabled{opacity:.5;cursor:not-allowed}
    .m2-r3-summary{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:7px;margin:0 0 10px}
    .m2-r3-summary[hidden],.m2-r3-filters[hidden]{display:none!important}
    .m2-r3-summary-card{min-width:0;border:1px solid rgba(255,255,255,.10);border-radius:13px;padding:9px 8px;background:rgba(255,255,255,.035);text-align:center}
    .m2-r3-summary-card strong{display:block;font-size:1.12rem;line-height:1}.m2-r3-summary-card span{display:block;margin-top:4px;font-size:.55rem;opacity:.63;letter-spacing:.08em}
    .m2-r3-filters{display:flex;gap:6px;overflow-x:auto;padding:2px 0 12px;scrollbar-width:none}.m2-r3-filters::-webkit-scrollbar{display:none}
    .m2-r3-filter{flex:0 0 auto;min-height:36px;border:1px solid rgba(255,255,255,.13);border-radius:999px;padding:7px 11px;background:rgba(255,255,255,.045);color:#dce4d6;font-size:.68rem;font-weight:900;cursor:pointer}
    .m2-r3-filter.is-active{background:#e8ecd9;color:#162017;border-color:#e8ecd9}
    .m2-cloud-recovery-list.m2-r3-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .m2-cloud-event{position:relative;overflow:hidden;border-radius:16px;padding:14px;background:linear-gradient(180deg,rgba(255,255,255,.055),rgba(255,255,255,.025))}
    .m2-cloud-event::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:#69766a}
    .m2-cloud-event[data-status="draft"]::before{background:#8b9189}.m2-cloud-event[data-status="prepared"]::before{background:#c5a65b}.m2-cloud-event[data-status="published"]::before{background:#69a86f}.m2-cloud-event[data-status="live"]::before{background:#d46045}.m2-cloud-event[data-status="finished"]::before{background:#6e8da5}.m2-cloud-event[data-status="archived"]::before{background:#555e56}
    .m2-r3-event-title{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.m2-r3-event-title h3{font-size:1.02rem;line-height:1.15;margin:0;min-width:0;overflow:hidden;text-overflow:ellipsis}
    .m2-cloud-event-status{flex:0 0 auto}.m2-r3-event-id{font-size:.67rem;opacity:.48;margin:5px 0 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .m2-r3-event-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:0 0 11px}
    .m2-r3-event-metric{border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:7px 4px;text-align:center;background:rgba(0,0,0,.12)}
    .m2-r3-event-metric strong{display:block;font-size:.91rem}.m2-r3-event-metric span{display:block;margin-top:2px;font-size:.49rem;opacity:.58;letter-spacing:.05em}
    .m2-r3-event-footer{display:flex;align-items:center;justify-content:space-between;gap:10px}.m2-r3-event-updated{font-size:.66rem;opacity:.52;min-width:0}
    .m2-cloud-event-open{min-height:42px;flex:0 0 auto;border-radius:10px;padding:9px 13px;background:#e5ead8;color:#111811}.m2-cloud-event-open:disabled{opacity:.55}
    @media(max-width:760px){.m2-cloud-recovery-overlay{padding:0}.m2-cloud-recovery-panel{width:100%;height:100dvh;max-height:100dvh;border:0;border-radius:0;padding:14px}.m2-cloud-recovery-head{top:-14px;margin:-14px -14px 12px;padding:calc(14px + env(safe-area-inset-top)) 14px 12px}.m2-cloud-recovery-list.m2-r3-grid{grid-template-columns:1fr}.m2-r3-summary{grid-template-columns:repeat(3,minmax(0,1fr))}.m2-r3-head-actions .m2-r3-head-btn:not(.is-new){display:none}}
    @media(max-width:480px){.m2-cloud-recovery-panel{padding:12px}.m2-cloud-event-open{width:auto}.m2-cloud-history-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.m2-r3-event-metrics{grid-template-columns:repeat(4,minmax(0,1fr))}.m2-r3-event-footer{align-items:flex-end}}
    .m2-r5-choice{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:4px 0 11px}.m2-r5-choice.is-admin-context{grid-template-columns:repeat(3,minmax(0,1fr))}.m2-r5-choice button{min-width:0;min-height:64px;border:1px solid rgba(255,255,255,.12);border-radius:13px;padding:8px 9px;background:#202b21;color:#eef1e6;text-align:left;display:grid;grid-template-columns:31px minmax(0,1fr);gap:7px;align-items:center;cursor:pointer}.m2-r5-choice button.is-active{background:#edf0df;color:#172018;border-color:#edf0df}.m2-r5-choice-icon{width:31px;height:31px;border-radius:9px;display:grid;place-items:center;background:#101711;font-size:1rem}.m2-r5-choice button.is-active .m2-r5-choice-icon{background:#2f5b39;color:#fff}.m2-r5-choice strong{display:block;font:950 .67rem/1.05 system-ui}.m2-r5-choice small{display:block;margin-top:3px;font:650 .51rem/1.18 system-ui;opacity:.75}.m2-r5-admin-return{border-color:rgba(240,163,84,.52)!important;background:rgba(240,163,84,.10)!important;color:#f7e8c7!important}.m2-r5-admin-return[hidden]{display:none!important}.m2-r5-admin-return .m2-r5-choice-icon{color:#f0a354}.m2-r5-existing-wrap[hidden]{display:none!important}.m2-r5-filterbar{display:grid;grid-template-columns:auto minmax(160px,1fr) minmax(150px,.55fr);gap:8px;align-items:center;margin:8px 0 12px;padding:9px 10px;border:1px solid rgba(255,255,255,.09);border-radius:13px;background:#171f17}.m2-r5-filterbar label{font:900 .57rem/1 system-ui;letter-spacing:.09em;color:#b6c0b3}.m2-r5-filterbar input,.m2-r5-filterbar select{width:100%;min-height:40px;box-sizing:border-box;border:1px solid #d8ddc9;border-radius:10px;padding:8px 10px;background:#f8f5e6!important;color:#101810!important;-webkit-text-fill-color:#101810!important;font:900 .70rem/1 system-ui;color-scheme:light}.m2-r5-filterbar input::placeholder{color:#596258;opacity:1}.m2-r5-filterbar select{padding-right:34px}.m2-r5-result-count{grid-column:2/4;font:750 .54rem/1.2 system-ui;color:#aeb8ad}.m2-r5-event-actions{display:flex;gap:7px;align-items:center}.m2-r5-reuse{min-height:38px;border:1px solid rgba(205,171,92,.32);border-radius:10px;padding:8px 10px;background:rgba(205,171,92,.10);color:#f2ddb0;font:900 .58rem/1 system-ui;cursor:pointer}.m2-r5-reuse:disabled{opacity:.42;cursor:not-allowed}.m2-r5-new-note{padding:12px;border:1px solid rgba(255,255,255,.09);border-radius:13px;background:#141d15;color:#c7d0c4;font:650 .68rem/1.4 system-ui}.m2-r5-new-main{margin-top:10px;width:100%;min-height:48px;border:0;border-radius:13px;background:#edf0df;color:#172018;font:950 .72rem/1 system-ui;cursor:pointer}
    @media(max-width:600px){.m2-r5-choice{grid-template-columns:1fr 1fr}.m2-r5-choice.is-admin-context{grid-template-columns:repeat(3,minmax(0,1fr))}.m2-r5-choice button{min-height:58px;padding:7px;grid-template-columns:27px minmax(0,1fr);gap:5px}.m2-r5-choice-icon{width:27px;height:27px;font-size:.9rem}.m2-r5-choice strong{font-size:.57rem}.m2-r5-choice small{display:none}.m2-r5-filterbar{grid-template-columns:1fr}.m2-r5-filterbar label{grid-column:1}.m2-r5-filterbar input,.m2-r5-filterbar select{font-size:16px!important}.m2-r5-result-count{grid-column:1}.m2-r5-event-actions{width:100%;justify-content:flex-end;flex-wrap:wrap}}
    /* R9D · CARGAR / CREAR CARRERA · responsive PWA profesional. */
    body.m2-cloud-picker-open{overflow:hidden!important;overscroll-behavior:none!important}
    .m2-cloud-recovery-overlay{overflow:hidden;overscroll-behavior:contain}
    .m2-cloud-recovery-panel{overflow-x:hidden!important;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
    .m2-r5-choice button,.m2-r5-filterbar>*{min-width:0}
    @media(max-width:760px){
      .m2-cloud-recovery-panel{padding:12px 12px max(14px,env(safe-area-inset-bottom))}
      .m2-cloud-recovery-head{top:-12px;margin:-12px -12px 10px;padding:calc(12px + env(safe-area-inset-top)) 12px 10px}
      .m2-r5-choice{gap:6px;margin-bottom:9px}
      .m2-r5-choice button{min-height:54px;padding:6px 7px;grid-template-columns:26px minmax(0,1fr);gap:6px;border-radius:12px}
      .m2-r5-choice-icon{width:26px;height:26px;border-radius:8px;font-size:.84rem}
      .m2-r5-choice strong{font-size:.55rem}.m2-r5-choice small{display:none}
      .m2-r5-filterbar{grid-template-columns:minmax(0,1.35fr) minmax(116px,.65fr);gap:6px;padding:8px;margin:7px 0 10px}
      .m2-r5-filterbar label{grid-column:1/-1}.m2-r5-filterbar input,.m2-r5-filterbar select{min-width:0;min-height:44px;font-size:16px!important}
      .m2-r5-result-count{grid-column:1/-1}
      .m2-r3-summary{gap:5px;margin-bottom:8px}.m2-r3-summary-card{padding:8px 4px}
      .m2-cloud-event{padding:11px 10px;border-radius:14px}.m2-r3-event-title h3{font-size:.94rem}
      .m2-r3-event-metrics{gap:4px}.m2-r3-event-metric{padding:6px 3px}
      .m2-cloud-recovery-list{padding-bottom:max(4px,env(safe-area-inset-bottom))}
    }
    @media(max-width:430px){
      .m2-r5-choice.is-admin-context{grid-template-columns:repeat(3,minmax(0,1fr))}
      .m2-r5-choice button{grid-template-columns:1fr;place-items:center;align-content:center;text-align:center;min-height:60px;padding:6px 4px;gap:4px}
      .m2-r5-choice-icon{width:24px;height:24px}.m2-r5-choice strong{font-size:.48rem;line-height:1.08;white-space:normal;text-align:center}
      .m2-r5-filterbar{grid-template-columns:1fr}.m2-r5-filterbar label,.m2-r5-result-count{grid-column:1}
      .m2-r3-summary-card strong{font-size:1rem}.m2-r3-summary-card span{font-size:.49rem;letter-spacing:.05em}
      .m2-r3-event-title{gap:7px}.m2-cloud-event-status{font-size:.63rem;padding:3px 6px}
      .m2-r3-event-metric span{font-size:.44rem;letter-spacing:.02em}
      .m2-r3-event-footer{display:grid;grid-template-columns:1fr;gap:7px;align-items:stretch}
      .m2-r5-event-actions{display:grid;grid-template-columns:1fr 1fr;width:100%;gap:6px}
      .m2-cloud-event-open,.m2-r5-reuse{width:100%;min-width:0;min-height:40px;padding:8px 6px}
      .m2-r3-event-updated{order:2;text-align:right}
    }
    /* R9E · buscar / filtrar: más ancho útil y un punto menos de altura. */
    .m2-r5-filterbar{width:100%;max-width:none;box-sizing:border-box}
    .m2-r5-filterbar input,.m2-r5-filterbar select{min-height:28px;height:28px;padding:0 8px;line-height:28px}
    @media(max-width:760px){
      .m2-r5-filterbar{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px;padding:6px 4px;margin:6px 0 9px;border-left:0;border-right:0;border-radius:9px}
      .m2-r5-filterbar label,.m2-r5-result-count{grid-column:1/-1}
      .m2-r5-filterbar input,.m2-r5-filterbar select{width:100%;min-height:28px!important;height:28px!important;padding:0 8px;font-size:16px!important;line-height:28px!important}
    }
    @media(max-width:430px){
      .m2-r5-filterbar{grid-template-columns:1fr;padding-left:2px;padding-right:2px}
      .m2-r5-filterbar label,.m2-r5-result-count{grid-column:1}
    }
  `;
  document.head.appendChild(style);
}

function paintStatus(text, kind = "warn") {
  ensureLauncher();
  if (!state.status) return;
  state.status.className = `status ${kind}`;
  state.status.textContent = text;
}

function ensureLauncher() {
  ensureStyles();
  const step = document.getElementById("step1");
  if (!step) return null;
  let row = document.getElementById("m2CloudRecoveryRow");
  if (!row) {
    row = document.createElement("div");
    row.id = "m2CloudRecoveryRow";
    row.className = "m2-cloud-recovery-row";
    row.innerHTML = `
      <button type="button" id="m2CloudRecoveryOpen" class="m2-cloud-recovery-btn">☁️ ABRIR EVENTO DESDE NUBE</button>
      <button type="button" id="m2OrganizerHistoryOpen" class="m2-cloud-recovery-btn m2-cloud-history-btn">📚 HISTÓRICO DEL ORGANIZADOR</button>
      <span id="m2CloudRecoveryMini" style="font-size:.85rem;opacity:.78">Firestore · eventos e histórico</span>
    `;
    const nav = step.querySelector(".nav-row");
    if (nav) nav.insertAdjacentElement("beforebegin", row);
    else step.appendChild(row);
    row.querySelector("#m2CloudRecoveryOpen")?.addEventListener("click", openCloudPicker);
    row.querySelector("#m2OrganizerHistoryOpen")?.addEventListener("click", openHistoryPicker);
  }
  let status = document.getElementById("m2CloudRecoveryStatus");
  if (!status) {
    status = document.createElement("div");
    status.id = "m2CloudRecoveryStatus";
    status.className = "status warn";
    status.style.margin = "8px 0 12px";
    status.textContent = "☁️ Recuperación nube preparada.";
    row.insertAdjacentElement("afterend", status);
  }
  state.status = status;
  return row;
}

function ensureOverlay() {
  if (state.overlay?.isConnected) return state.overlay;
  const overlay = document.createElement("div");
  overlay.className = "m2-cloud-recovery-overlay";
  overlay.hidden = true;
  overlay.style.display = "none";
  overlay.innerHTML = `
    <section class="m2-cloud-recovery-panel" role="dialog" aria-modal="true" aria-labelledby="m2CloudRecoveryTitle">
      <div class="m2-cloud-recovery-head">
        <div class="m2-r3-head-copy">
          <h2 id="m2CloudRecoveryTitle" style="margin:0">CARGAR / CREAR CARRERA</h2>
          <p id="m2CloudRecoverySubtitle">Elige cómo quieres empezar</p>
        </div>
        <div class="m2-r3-head-actions">
          <button type="button" id="m2R3Refresh" class="m2-r3-head-btn">↻ ACTUALIZAR</button>
          <button type="button" class="m2-cloud-recovery-close" aria-label="Cerrar">×</button>
        </div>
      </div>
      <div class="m2-r5-choice" role="tablist" aria-label="Opciones de carrera">
        <button type="button" class="is-active" data-r5-race-choice="existing" role="tab" aria-selected="true"><span class="m2-r5-choice-icon">☁</span><span><strong>CARRERA EXISTENTE</strong><small>Cargar o reutilizar una carrera guardada</small></span></button>
        <button type="button" data-r5-race-choice="new" role="tab" aria-selected="false"><span class="m2-r5-choice-icon">＋</span><span><strong>NUEVA DESDE CERO</strong><small>Crear un borrador completamente vacío</small></span></button>
        <button type="button" class="m2-r5-admin-return" data-r8-admin-return hidden><span class="m2-r5-choice-icon">‹</span><span><strong>VOLVER A ADMIN</strong><small>Regresar a Supervisión global</small></span></button>
      </div>
      <div class="m2-r5-existing-wrap" id="m2R5ExistingWrap">
        <div id="m2R3RaceSummary" class="m2-r3-summary"></div>
        <div id="m2R3RaceFilters" class="m2-r3-filters"></div>
        <div id="m2CloudRecoveryList" class="m2-cloud-recovery-list"></div>
      </div>
      <div id="m2R5NewWrap" hidden>
        <div class="m2-r5-new-note"><strong>NUEVA CARRERA DESDE CERO</strong><br>Se creará un BORRADOR nuevo con otro identificador. La carrera que tengas abierta permanecerá guardada.</div>
        <button type="button" id="m2R5CreateFromZero" class="m2-r5-new-main">CREAR CARRERA NUEVA</button>
      </div>
    </section>
  `;
  const choose = mode => {
    const existing = mode !== "new";
    overlay.querySelector("#m2R5ExistingWrap")?.toggleAttribute("hidden", !existing);
    overlay.querySelector("#m2R5NewWrap")?.toggleAttribute("hidden", existing);
    overlay.querySelectorAll("[data-r5-race-choice]").forEach(button => {
      const active = button.dataset.r5RaceChoice === (existing ? "existing" : "new");
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
  };
  overlay.querySelectorAll("[data-r5-race-choice]").forEach(button => button.addEventListener("click", () => choose(button.dataset.r5RaceChoice)));
  overlay.querySelector("[data-r8-admin-return]")?.addEventListener("click", () => {
    closeOverlay();
    globalThis.dispatchEvent(new CustomEvent("militopo:r8-return-admin", { detail:{ tab:"events" } }));
  });
  overlay.querySelector("#m2R5CreateFromZero")?.addEventListener("click", () => {
    globalThis.dispatchEvent(new CustomEvent("militopo:r3-new-race"));
  });
  overlay.querySelector(".m2-cloud-recovery-close")?.addEventListener("click", closeOverlay);
  overlay.querySelector("#m2R3Refresh")?.addEventListener("click", () => {
    if (state.overlayMode === "history") openHistoryPicker();
    else openCloudPicker(false, { returnToAdmin:state.adminReturn });
  });
  overlay.addEventListener("click", event => {
    if (event.target === overlay) closeOverlay();
  });
  document.body.appendChild(overlay);
  state.overlay = overlay;
  state.list = overlay.querySelector("#m2CloudRecoveryList");
  return overlay;
}
let pickerSequence=0;
function closeOverlay() {
  pickerSequence++;
  if (!state.overlay) return;
  state.overlay.hidden = true;
  state.overlay.style.display = "none";
  document.body.classList.remove("m2-cloud-picker-open");
  /* R8E: el retorno a Administración es contextual. Al cerrar el centro
     nunca debe quedarse visible al abrir CARGAR CARRERA desde la pantalla principal. */
  state.adminReturn = false;
  state.overlay.querySelector(".m2-r5-choice")?.classList.remove("is-admin-context");
  const adminReturn = state.overlay.querySelector("[data-r8-admin-return]");
  if (adminReturn) adminReturn.hidden = true;
}

function normalizeHeader(id, data = {}) {
  return {
    eventId: cleanString(data.eventId || id, 120),
    eventName: cleanString(data.eventName || "ENTRENAMIENTO ORIENTACIÓN", 140) || "ENTRENAMIENTO ORIENTACIÓN",
    participantCount: Math.max(1, Math.trunc(Number(data.participantCount) || 10)),
    maxUniqueRoutes: Math.max(1, Math.trunc(Number(data.maxUniqueRoutes) || 15)),
    controlCount: Math.max(0, Math.trunc(Number(data.controlCount) || 0)),
    controlsPerRoute: Math.max(0, Math.trunc(Number(data.controlsPerRoute) || 0)),
    maxControlReuse: Math.max(1, Math.trunc(Number(data.maxControlReuse) || 6)),
    planContourLegend:data.planContourLegend||null,
    planMask: data.planMask || null,
    planScale: Number(data.planScale) === 7500 ? 7500 : 10000,
    printMarginMm: Math.min(15,Math.max(5,Number(data.printMarginMm)||5)),
    pdfPlanCenterManual: data.pdfPlanCenterManual && data.pdfPlanCenterManual.lat != null && data.pdfPlanCenterManual.lon != null && data.pdfPlanCenterManual.lat !== "" && data.pdfPlanCenterManual.lon !== "" &&
      Number.isFinite(Number(data.pdfPlanCenterManual.lat)) && Number.isFinite(Number(data.pdfPlanCenterManual.lon)) &&
      Math.abs(Number(data.pdfPlanCenterManual.lat)) <= 85 && Math.abs(Number(data.pdfPlanCenterManual.lon)) <= 180
      ? {lat:Number(data.pdfPlanCenterManual.lat),lon:Number(data.pdfPlanCenterManual.lon)} : null,
    planEquidistanceM: Math.max(0.5, Number(data.planEquidistanceM) || 5),
    // Solo configuracion de diseno, nunca invitaciones, miembros, sesiones o resultados.
    scoreRules:data.scoreRules||null,courseFormat: cleanString(data.courseFormat || "linear", 30),

    punchMethod: cleanString(data.punchMethod || "mobile", 30),
    raceType: cleanString(data.raceType || "training", 30),
    description: cleanString(data.description || "", 500),
    mapSelection: data.mapSelection && typeof data.mapSelection === "object" ? data.mapSelection : null,
    mixedCourses: Array.isArray(data.mixedCourses)?data.mixedCourses:[],
    premiumItineraries: data.premiumItineraries && typeof data.premiumItineraries === "object" ? data.premiumItineraries : {},
    meetingPoint: data.meetingPoint && typeof data.meetingPoint === "object" ? data.meetingPoint : null,
    timeZone: cleanString(data.timeZone || "Europe/Madrid", 60),
    premiumRouteCount: Math.max(0, Math.trunc(Number(data.premiumRouteCount) || 0)),
    premiumControlsPerRoute: Math.max(0, Math.trunc(Number(data.premiumControlsPerRoute) || 0)),
    cloudStage: cleanString(data.cloudStage, 20),
    status: String(data.status || "draft").toLowerCase() === "archived" ? "finished" : cleanString(data.status || "draft", 30),
    ownerUid: cleanString(data.ownerUid, 160),
    updatedAt: data.updatedAt || data.structureUpdatedAt || data.createdAt || null,
    finishedAt: data.finishedAt || null,
    archivedAt: data.archivedAt || null,
    resultCount: Math.max(0, Math.trunc(Number(data.resultCount) || 0)),
    resultFinishedCount: Math.max(0, Math.trunc(Number(data.resultFinishedCount) || 0)),
    resultIncompleteCount: Math.max(0, Math.trunc(Number(data.resultIncompleteCount) || 0)),
    resultNotStartedCount: Math.max(0, Math.trunc(Number(data.resultNotStartedCount) || 0)),
    checkpointSyncedCount: Math.max(0, Math.trunc(Number(data.checkpointSyncedCount) || 0)),
    courseSyncedCount: Math.max(0, Math.trunc(Number(data.courseSyncedCount) || 0))
  };
}
function normalizeCheckpoint(id, data = {}) {
  return {
    checkpointId: cleanString(data.checkpointId || id, 80),
    type: ["SALIDA", "LLEGADA", "BALIZA"].includes(String(data.type || "")) ? String(data.type) : "BALIZA",
    description: cleanString(data.description ?? data.desc, 240),
    utm: cleanString(data.utm, 120),
    lat: finiteOrNull(data.lat),
    lon: finiteOrNull(data.lon),
    elevationM: finiteOrNull(data.elevationM ?? data.elevation),
    iof: data.iof && typeof data.iof === "object" ? {
      c: cleanString(data.iof.c, 80), d: cleanString(data.iof.d, 80), e: cleanString(data.iof.e, 80),
      f: cleanString(data.iof.f, 80), g: cleanString(data.iof.g, 80), h: cleanString(data.iof.h, 80),
      combo: cleanString(data.iof.combo, 80), text: cleanString(data.iof.text, 240), complete: data.iof.complete === true
    } : {}
  };
}
function normalizeCourse(id, data = {}) {
  const routeId = cleanString(data.routeId || data.courseId || id, 80);
  return {
    courseId: routeId,
    routeId,
    routeDesignIndex: Math.max(0, Math.trunc(Number(data.routeDesignIndex) || 0)),
    points: Array.isArray(data.points) ? data.points.map(x => cleanString(x, 80)).filter(Boolean).slice(0, 120) : [],
    assignedParticipantIds: Array.isArray(data.assignedParticipantIds)
      ? [...new Set(data.assignedParticipantIds.map(x => cleanString(x, 80)).filter(Boolean))].slice(0, 300)
      : [],
    metrics: data.metrics && typeof data.metrics === "object" ? {
      distanceKm: finiteOrNull(data.metrics.distanceKm),
      longestKm: finiteOrNull(data.metrics.longestKm),
      positiveM: finiteOrNull(data.metrics.positiveM),
      negativeM: finiteOrNull(data.metrics.negativeM),
      difficulty: cleanString(data.metrics.difficulty, 40),
      quality: cleanString(data.metrics.quality, 160),
      qualityCode: cleanString(data.metrics.qualityCode, 40),
      routeMode: cleanString(data.metrics.routeMode, 40)
    } : {}
  };
}

async function loadEventList() {
  if (!canManage()) throw new Error("Necesitas una cuenta de ORGANIZADOR o SÚPER ADMINISTRADOR verificada.");
  if (!navigator.onLine) throw new Error("No hay conexión. El evento local sigue disponible.");
  const context = recoveryContext(), uid = String(state.auth.uid);
  const { firestore } = await services();
  assertRecoveryContext(context);
  const eventsRef = collection(firestore, "events");
  const snap = await getDocsFromServer(isSuperAdmin()?eventsRef:query(eventsRef, where("ownerUid", "==", uid)));
  assertRecoveryContext(context);
  const rows = [];
  snap.forEach(docSnap => {
    const data = docSnap.data() || {};
    if (!data.ownerUid || (!isSuperAdmin() && data.ownerUid !== uid) || (data.eventId && data.eventId !== docSnap.id)) return;
    if (String(data.kind || "orientation") !== "orientation") return;
    rows.push(normalizeHeader(docSnap.id, data));
  });
  rows.sort((a,b) => timestampMs(b.updatedAt) - timestampMs(a.updatedAt) || a.eventName.localeCompare(b.eventName, "es"));
  state.events = rows;
  return rows;
}

function renderEventList(rows) {
  if (!state.list) return;
  const summary = document.getElementById("m2R3RaceSummary");
  const filters = document.getElementById("m2R3RaceFilters");
  const statuses = ["draft","prepared","published","live","finished"];
  const counts = Object.fromEntries(statuses.map(key => [key, 0]));
  rows.forEach(row => { const key = String(row.status || "draft"); if (key in counts) counts[key] += 1; });
  if (summary) {
    summary.hidden = false;
    summary.innerHTML = [
      [rows.length,"TOTAL"],[counts.draft,"BORRADOR"],[counts.prepared,"PREPARADO"],
      [counts.published,"PUBLICADO"],[counts.live,"EN DIRECTO"],[counts.finished,"CERRADAS"]
    ].map(([value,label]) => `<div class="m2-r3-summary-card"><strong>${value}</strong><span>${label}</span></div>`).join("");
  }
  const filterDefs = [
    ["all","TODAS"],["draft","BORRADOR"],["prepared","PREPARADO"],["published","PUBLICADO"],
    ["live","EN DIRECTO"],["finished","FINALIZADO"]
  ];
  const queryKey = searchKey(state.query);
  const byStatus = state.filter === "all" ? rows : rows.filter(row => String(row.status || "draft") === state.filter);
  const visible = !queryKey ? byStatus : byStatus.filter(row => {
    const haystack = [row.eventName,row.eventId,statusLabel(row.status),row.ownerUid].map(searchKey).join(" ");
    return haystack.includes(queryKey)||matchesRace(row,queryKey);
  });
  if (filters) {
    filters.hidden = false;
    const options = filterDefs.map(([key,label]) => `<option value="${key}"${state.filter === key ? " selected" : ""}>${label} · ${key === "all" ? rows.length : (counts[key] || 0)}</option>`).join("");
    filters.innerHTML = `<div class="m2-r5-filterbar"><label for="m2R5Search">BUSCAR / FILTRAR</label><input id="m2R5Search" type="search" value="${esc(state.query)}" placeholder="Nombre o ID de carrera" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Buscar carreras"><select id="m2R5FilterSelect" aria-label="Filtrar carreras por estado">${options}</select><span class="m2-r5-result-count">${visible.length} de ${rows.length} carrera${rows.length === 1 ? "" : "s"}</span></div>`;
    filters.querySelector("#m2R5FilterSelect")?.addEventListener("change", event => {
      state.filter = event.target.value || "all";
      renderEventList(rows);
    });
    filters.querySelector("#m2R5Search")?.addEventListener("input", event => {
      state.query = event.target.value || "";
      const caret = event.target.selectionStart ?? state.query.length;
      renderEventList(rows);
      const next = document.getElementById("m2R5Search");
      if (next) { next.focus({preventScroll:true}); try { next.setSelectionRange(caret,caret); } catch (_) {} }
    });
  }
  state.list.classList.add("m2-r3-grid");
  if (!visible.length) {
    state.list.innerHTML = `<div class="m2-cloud-recovery-empty">No hay carreras que coincidan con la búsqueda o el filtro.</div>`;
    return;
  }
  state.list.innerHTML = visible.map(row => {
    const own = String(row.ownerUid || "") === String(state.auth?.uid || "");
    const routeCount = Math.max(Number(row.courseSyncedCount || 0), 0);
    const pointCount = Math.max(Number(row.checkpointSyncedCount || 0), Number(row.controlCount || 0) + (row.controlCount ? 2 : 0));
    return `
      <article class="m2-cloud-event" data-status="${esc(row.status || "draft")}">
        <div class="m2-r3-event-title">
          <h3>${esc(row.eventName)}</h3>
          <span class="m2-cloud-event-status">${esc(statusLabel(row.status))}</span>
        </div>
        <div class="m2-r3-event-id">${esc(row.eventId)}${isSuperAdmin() ? ` · ${own ? "PROPIO" : "OTRO ORGANIZADOR"}` : ""}</div>
        ${modeBadges(row)}<div class="m2-r3-event-metrics">
          <div class="m2-r3-event-metric"><strong>${row.participantCount}</strong><span>PARTICIPANTES</span></div>
          <div class="m2-r3-event-metric"><strong>${row.controlCount}</strong><span>BALIZAS</span></div>
          <div class="m2-r3-event-metric"><strong>${routeCount || "—"}</strong><span>RECORRIDOS</span></div>
          <div class="m2-r3-event-metric is-route-controls"><strong>${Math.max(0, Number(row.controlsPerRoute || 0)) || "—"}</strong><span>BALIZAS POR RECORRIDO</span></div>
        </div>
        <div class="m2-r3-event-footer">
          <div class="m2-r3-event-updated">Actualizada · ${esc(formatDate(row.updatedAt))}</div>
          <div class="m2-r5-event-actions">
            <button type="button" class="m2-r5-reuse" data-reuse-event="${esc(row.eventId)}" ${row.status === "live" ? 'disabled title="No se puede reutilizar mientras esté EN DIRECTO"' : ""}>REUTILIZAR</button>
            <button type="button" class="m2-cloud-event-open" data-event-id="${esc(row.eventId)}">CARGAR</button>
          </div>
        </div>
      </article>`;
  }).join("");
  state.list.querySelectorAll(".m2-cloud-event-open").forEach(button => {
    button.addEventListener("click", () => recoverEvent(button.dataset.eventId));
  });
  state.list.querySelectorAll("[data-reuse-event]").forEach(button => {
    button.addEventListener("click", () => recoverEvent(button.dataset.reuseEvent, { reuse:true }));
  });
}
async function loadHistorySummary(row,context=recoveryContext()) {
  assertRecoveryContext(context);
  if(!row.ownerUid||(!isSuperAdmin()&&row.ownerUid!==state.auth.uid))throw new Error("Carrera fuera de tu cuenta.");
  const { firestore } = await services();
  assertRecoveryContext(context);
  const snap = await getDocsFromServer(collection(firestore, "events", row.eventId, "results"));
  assertRecoveryContext(context);
  const results = snap.docs.map(d => ({ id:d.id, ...(d.data() || {}) }));
  const counts = { total: results.length, finished:0, incomplete:0, notStarted:0 };
  const routes=new Set(),scoreMode=row.courseFormat==="score";
  let best=null,topScore=null;
  for (const result of results) {
    const status = String(result.status || "not_started").toLowerCase();
    if(status==="finished"&&result.classicOutcome&&result.classicOutcome!=="valid"){
      counts.incomplete+=1;continue;
    }
    if (status === "finished") {
      counts.finished += 1;
      routes.add(cleanString(result.routeId,40));
      if(scoreMode){
        const points=historyNumber([result.score?.net]);
        if(Number.isFinite(points)&&(topScore===null||points>topScore))topScore=points;
        continue;
      }
      const durationMs = officialDurationMs(result);
      if (Number.isFinite(durationMs) && durationMs >= 0 && (!best || durationMs < best.durationMs)) {
        best = { durationMs, name: resultName(result), routeId: cleanString(result.routeId, 40) };
      }
    } else if (status === "incomplete") counts.incomplete += 1;
    else counts.notStarted += 1;
  }
  if (!counts.total && row.resultCount) {
    counts.total = row.resultCount; counts.finished = row.resultFinishedCount;
    counts.incomplete = row.resultIncompleteCount; counts.notStarted = row.resultNotStartedCount;
  }
  const byRoute=row.premiumRouteCount>1||row.courseSyncedCount>1||routes.size>1||routes.has("");
  return { ...row, counts, byRoute, best:byRoute?null:best, topScore:byRoute?null:topScore };
}

async function loadHistoryRows() {
  const context = recoveryContext();
  const rows = (await loadEventList()).filter(row => String(row.status || "").toLowerCase() === "finished");
  const out = [];
  const concurrency = 6;
  for (let offset = 0; offset < rows.length; offset += concurrency) {
    const group = rows.slice(offset, offset + concurrency);
    const summaries = await Promise.all(group.map(row => loadHistorySummary(row,context).catch(error => {
      assertRecoveryContext(context);
      console.warn("[MILITOPO H7] resumen", row.eventId, error);
      return { ...row, counts:{ total:row.resultCount, finished:row.resultFinishedCount, incomplete:row.resultIncompleteCount, notStarted:row.resultNotStartedCount }, best:null, summaryError:true };
    })));
    assertRecoveryContext(context);
    out.push(...summaries);
  }
  out.sort((a,b) => timestampMs(b.finishedAt || b.archivedAt || b.updatedAt) - timestampMs(a.finishedAt || a.archivedAt || a.updatedAt));
  return out;
}

function renderHistoryList(rows = state.historyRows) {
  if (!state.list) return;
  const source = Array.isArray(rows) ? rows : [];
  const filtered = source.filter(row => state.historyFilter === "all" || String(row.status || "").toLowerCase() === state.historyFilter);
  if (!source.length) {
    state.list.innerHTML = `<div class="m2-cloud-recovery-empty">Todavía no hay carreras FINALIZADAS para esta cuenta.</div>`;
    return;
  }
  const aggregate = filtered.reduce((acc,row) => {
    acc.results += Number(row.counts?.total || 0);
    acc.finished += Number(row.counts?.finished || 0);
    acc.incomplete += Number(row.counts?.incomplete || 0);
    acc.notStarted += Number(row.counts?.notStarted || 0);
    return acc;
  }, { results:0, finished:0, incomplete:0, notStarted:0 });
  state.list.innerHTML = `
    <div class="m2-r4-history-tools">
      <label>FILTRAR HISTÓRICO
        <select id="m2R4HistoryFilter" aria-label="Filtrar histórico">
          <option value="all"${state.historyFilter === "all" ? " selected" : ""}>TODAS</option>
          <option value="finished"${state.historyFilter === "finished" ? " selected" : ""}>FINALIZADAS</option>
        </select>
      </label>
      <span>${filtered.length} carrera${filtered.length === 1 ? "" : "s"} · más recientes primero</span>
    </div>
    <div class="m2-cloud-history-summary">
      <div class="m2-cloud-history-stat"><strong>${filtered.length}</strong><span>CARRERAS</span></div>
      <div class="m2-cloud-history-stat"><strong>${aggregate.finished}</strong><span>FINALIZADOS</span></div>
      <div class="m2-cloud-history-stat"><strong>${aggregate.incomplete}</strong><span>INCOMPLETOS</span></div>
      <div class="m2-cloud-history-stat"><strong>${aggregate.notStarted}</strong><span>NO SALIERON</span></div>
    </div>` + (filtered.length ? filtered.map(row => {
      const counts = row.counts || { total:0, finished:0, incomplete:0, notStarted:0 };
      const date = row.finishedAt || row.archivedAt || row.updatedAt;
      const best = row.summaryError ? '<div class="m2-cloud-history-best">Resumen no disponible. Vuelve a abrir el histórico.</div>'
        : row.byRoute ? '<div class="m2-cloud-history-best">Consulta los resultados por recorrido.</div>'
        : row.courseFormat==="score" ? '<div class="m2-cloud-history-best">'+(Number.isFinite(row.topScore)?'MÁXIMA PUNTUACIÓN · <strong>'+row.topScore+' pts</strong>':'Sin puntuación disponible.')+'</div>'
        : row.best ? `<div class="m2-cloud-history-best">MEJOR TIEMPO OFICIAL · <strong>${esc(formatDuration(row.best.durationMs))}</strong> · ${esc(row.best.name)}${row.best.routeId ? ` · ${esc(row.best.routeId)}` : ""}</div>` : `<div class="m2-cloud-history-best">Sin tiempo oficial finalizado disponible.</div>`;
      return `
        <article class="m2-cloud-event" data-status="${esc(row.status)}">
          <div class="m2-cloud-history-card-head"><h3>${esc(row.eventName)}</h3><span class="m2-cloud-event-status">${esc(statusLabel(row.status))}</span></div>
          <div class="m2-cloud-event-meta"><span>${esc(row.eventId)}</span><span>${esc(formatDate(date))}</span></div>
          <div class="m2-cloud-history-metrics">
            <div class="m2-cloud-history-metric"><strong>${counts.total}</strong><span>RESULTADOS</span></div>
            <div class="m2-cloud-history-metric"><strong>${counts.finished}</strong><span>FINALIZADOS</span></div>
            <div class="m2-cloud-history-metric"><strong>${counts.incomplete}</strong><span>INCOMPLETOS</span></div>
            <div class="m2-cloud-history-metric"><strong>${counts.notStarted}</strong><span>NO SALIERON</span></div>
            <div class="m2-cloud-history-metric"><strong>${row.participantCount}</strong><span>PLAZAS</span></div>
          </div>
          ${best}
          <button type="button" class="m2-cloud-event-open m2-history-open-results" data-event-id="${esc(row.eventId)}">ABRIR RESULTADOS Y CLASIFICACIÓN</button>
        </article>`;
    }).join("") : `<div class="m2-cloud-recovery-empty">No hay carreras con este estado.</div>`);
  state.list.querySelector("#m2R4HistoryFilter")?.addEventListener("change", event => { state.historyFilter = event.target.value || "all"; renderHistoryList(); });
  state.list.querySelectorAll(".m2-history-open-results").forEach(button => {
    button.addEventListener("click", () => recoverEvent(button.dataset.eventId, { openResults:true }));
  });
}

async function openHistoryPicker() {
  const launcher = document.getElementById("m2OrganizerHistoryOpen");
  if (state.busy||!canManage()) return;
  const context=recoveryContext(),request=++pickerSequence;
  const current=()=>request===pickerSequence&&context.epoch===state.authEpoch&&context.identity===recoveryIdentity();
  ensureOverlay();
  state.overlayMode = "history";
  state.historyFilter = "all";
  const title = document.getElementById("m2CloudRecoveryTitle");
  const subtitle = document.getElementById("m2CloudRecoverySubtitle");
  if (title) title.textContent = "HISTÓRICO DEL ORGANIZADOR";
  if (subtitle) subtitle.textContent = "Carreras finalizadas · resultados y clasificación oficial.";
  state.overlay?.querySelector(".m2-r5-choice")?.setAttribute("hidden", "");
  document.getElementById("m2R5ExistingWrap")?.removeAttribute("hidden");
  document.getElementById("m2R5NewWrap")?.setAttribute("hidden", "");
  document.getElementById("m2R3RaceSummary")?.setAttribute("hidden", "");
  document.getElementById("m2R3RaceFilters")?.setAttribute("hidden", "");
  const newRaceButton = document.getElementById("m2R3NewRace"); if (newRaceButton) newRaceButton.hidden = true;
  state.list?.classList.remove("m2-r3-grid");
  state.overlay.hidden = false; state.overlay.style.display = "grid";
  document.body.classList.add("m2-cloud-picker-open");
  if (state.list) state.list.innerHTML = `<div class="m2-cloud-recovery-empty">Construyendo histórico y resultados…</div>`;
  if (launcher) launcher.disabled = true;
  try {
    const rows = await loadHistoryRows();
    assertRecoveryContext(context);
    if(!current())return;
    state.historyRows = rows;
    renderHistoryList(rows);
    paintStatus(`📚 Histórico: ${rows.length} carrera${rows.length === 1 ? "" : "s"} finalizada${rows.length === 1 ? "" : "s"}.`, "ok");
  } catch (error) {
    if(!current())return;
    console.error("[MILITOPO H7] histórico", error);
    if (state.list) state.list.innerHTML = `<div class="m2-cloud-recovery-empty">⚠️ ${esc(error?.message || "No se pudo cargar el histórico.")}</div>`;
    paintStatus("⚠️ No se pudo cargar el histórico del organizador.", "warn");
  } finally {
    if (launcher) launcher.disabled = !canManage();
  }
}

async function openCloudPicker(resetFilter = true, options = {}) {
  const launcher = document.getElementById("m2CloudRecoveryOpen");
  if (state.busy||!canManage()) return;
  const context=recoveryContext(),request=++pickerSequence;
  const current=()=>request===pickerSequence&&context.epoch===state.authEpoch&&context.identity===recoveryIdentity();
  ensureOverlay();
  if (resetFilter) { state.filter = "all"; state.query = ""; }
  state.adminReturn = options?.returnToAdmin === true;
  if (typeof options?.query === "string") state.query = options.query;
  state.overlayMode = "events";
  const title = document.getElementById("m2CloudRecoveryTitle");
  const subtitle = document.getElementById("m2CloudRecoverySubtitle");
  if (title) title.textContent = "CARGAR / CREAR CARRERA";
  if (subtitle) subtitle.textContent = "Abre una carrera, reutiliza su diseño o crea una nueva desde cero.";
  const choice = state.overlay?.querySelector(".m2-r5-choice");
  choice?.removeAttribute("hidden");
  choice?.classList.toggle("is-admin-context", state.adminReturn);
  const adminReturn = state.overlay?.querySelector("[data-r8-admin-return]");
  if (adminReturn) adminReturn.hidden = !state.adminReturn;
  document.getElementById("m2R5ExistingWrap")?.removeAttribute("hidden");
  document.getElementById("m2R5NewWrap")?.setAttribute("hidden", "");
  state.overlay?.querySelectorAll("[data-r5-race-choice]").forEach(button=>{const active=button.dataset.r5RaceChoice==="existing";button.classList.toggle("is-active",active);button.setAttribute("aria-selected",String(active))});
  const summary = document.getElementById("m2R3RaceSummary"); if (summary) summary.hidden = false;
  const filters = document.getElementById("m2R3RaceFilters"); if (filters) filters.hidden = false;
  const newRaceButton = document.getElementById("m2R3NewRace"); if (newRaceButton) newRaceButton.hidden = false;
  state.list?.classList.add("m2-r3-grid");
  state.overlay.hidden = false;
  state.overlay.style.display = "grid";
  document.body.classList.add("m2-cloud-picker-open");
  if (state.list) state.list.innerHTML = `<div class="m2-cloud-recovery-empty">Consultando tus carreras en Firestore…</div>`;
  if (launcher) launcher.disabled = true;
  try {
    const rows = await loadEventList();
    if(!current())return;
    renderEventList(rows);
    paintStatus(`☁️ ${rows.length} carrera${rows.length === 1 ? "" : "s"} disponible${rows.length === 1 ? "" : "s"}.`, "ok");
  } catch (error) {
    if(!current())return;
    console.error("[MILITOPO R3A] list", error);
    if (state.list) state.list.innerHTML = `<div class="m2-cloud-recovery-empty">⚠️ ${esc(error?.message || "No se pudo consultar Firestore.")}</div>`;
    paintStatus("⚠️ No se pudo consultar la lista de carreras. El guardado local no se ha tocado.", "warn");
  } finally {
    if (launcher) launcher.disabled = !canManage();
  }
}
// F2.43: una recuperación/copia usa una revisión comprobada del servidor.
const recoveryProofs = new WeakMap();
// Lista de campos permitidos para la copia privada.
// Se normaliza tanto al exportar como al leer, sin importar objetos de cuenta.
function publicDesign(packet,title){
  const check=(ok,message="Revisa los controles y recorridos antes de compartir el diseño.")=>{if(!ok)throw Error(message)};
  const h=packet.header, xy=p=>{
    check(Number.isFinite(p?.lat)&&Math.abs(p.lat)<=85.05113&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180);
    return {lat:p.lat,lon:p.lon};
  };
  check(typeof title==="string"&&title.trim()&&title.length<=80,"Escribe un nombre del diseño de hasta 80 caracteres.");
  check(h.status!=="live","No se puede compartir una carrera en directo.");
  check(["linear","free","score","mixed"].includes(h.courseFormat)&&["mobile","classic"].includes(h.punchMethod));
  const layer=h.mapSelection?.layer;
  check(["mapant","ign","pnoa","custom"].includes(layer),"Guarda el plano en el paso 3 antes de compartir.");
  const custom=layer==="custom";
  if(custom)check(typeof h.mapSelection.customMap?.id==="string"&&h.mapSelection.customMap.id,"Guarda el plano propio en el paso 3.");
  const source=custom?"custom:"+h.mapSelection.customMap.id:"ign";
  const metres=h.planContourLegend?.metres;
  const planContourLegend=(custom||layer==="ign")&&h.planContourLegend?.source===source&&Number.isFinite(metres)&&metres>0?
    {metres,source:custom?"custom:attached":"ign"}:null;
  const checkpoints=packet.checkpoints.map(p=>{
    const id=p.checkpointId;
    check(typeof id==="string"&&/^(START|FINISH|B\d{2})$/.test(id));
    const utm=String(p.utm||"").trim().toUpperCase().replace(/\s+/g," ");
    check(/^([1-9]|[1-5][0-9]|60)[C-HJ-NP-X] \d{6} \d{7}$/.test(utm),"Revisa las coordenadas UTM de "+id+".");
    const iof={complete:p.iof?.complete===true};
    for(const k of ["c","d","e","f","g","h","combo"]){
      const code=p.iof?.[k]||"";
      check(typeof code==="string"&&/^[a-zA-Z0-9_:.,-]{0,80}$/.test(code),"Revisa la descripción IOF de "+id+".");
      iof[k]=code;
    }
    return {checkpointId:id,utm,type:id==="START"?"SALIDA":id==="FINISH"?"LLEGADA":"BALIZA",...xy(p),elevationM:finiteOrNull(p.elevationM),iof};
  });
  const ids=new Set(checkpoints.map(p=>p.checkpointId)),controlCount=ids.size-2;
  check(ids.size===checkpoints.length&&ids.has("START")&&ids.has("FINISH")&&controlCount===h.controlCount&&controlCount>=1&&controlCount<=80);
  const routes=new Set(),mixedCourses=[],premiumItineraries={};
  const courses=packet.courses.map(c=>{
    const id=c.routeId,a=c.points;
    check(typeof id==="string"&&/^R\d{2}$/.test(id)&&!routes.has(id)&&Array.isArray(a)&&a.length>2&&a[0]==="START"&&a.at(-1)==="FINISH"&&a.every(k=>ids.has(k))&&new Set(a).size===a.length);
    routes.add(id);
    if(h.courseFormat==="mixed"){
      const row=h.mixedCourses?.find(r=>r.id===id);
      check(Array.isArray(row?.blocks)&&row.blocks.length>=2);
      const blocks=row.blocks.map(b=>{
        check(["linear","free"].includes(b.type)&&Array.isArray(b.controls)&&b.controls.length);
        return {type:b.type,controls:b.controls.slice()};
      });
      check(JSON.stringify(blocks.flatMap(b=>b.controls))===JSON.stringify(a.slice(1,-1)),"Los bloques de "+id+" no coinciden con el recorrido.");
      mixedCourses.push({id,blocks});
    }
    const it=h.premiumItineraries?.[id];
    if(it?.saved){
      check(Array.isArray(it.points)&&it.points.length<=5000);
      premiumItineraries[id]={saved:true,points:it.points.map(p=>({...xy(p),anchorId:ids.has(p.anchorId)?p.anchorId:null})),
        direct:finiteOrNull(it.direct),real:finiteOrNull(it.real),diff:finiteOrNull(it.diff)};
    }
    const metrics={};
    for(const k of ["distanceKm","longestKm","positiveM","negativeM"])metrics[k]=finiteOrNull(c.metrics?.[k]);
    return {courseId:id,routeId:id,routeDesignIndex:Math.max(0,Math.trunc(Number(c.routeDesignIndex)||0)),points:a.slice(),metrics};
  });
  check(courses.length>0&&courses.length<=30&&courses.every(c=>c.points.length===courses[0].points.length));
  for(let n=1;n<=courses.length;n++)check(routes.has("R"+String(n).padStart(2,"0")));
  let scoreRules=null,planMask=null;
  if(h.courseFormat==="score"){
    const r=h.scoreRules;
    check(Number.isInteger(r?.minutes)&&r.minutes>=1&&r.minutes<=1440&&Number.isInteger(r.penalty)&&r.penalty>=0&&r.penalty<=9999);
    const points={};
    for(const k of ids)if(k.startsWith("B")){
      const value=r.points?.[k];check(Number.isInteger(value)&&value>=1&&value<=9999);points[k]=value;
    }
    scoreRules={minutes:r.minutes,penalty:r.penalty,tie:r.tie==="controls"?"controls":"time",points};
  }
  if(h.planMask){
    const mask=globalThis.MilitopoPlanMask.normalize(h.planMask);
    if(mask)planMask={version:1,hidden:mask.hidden,shapes:mask.shapes.map(s=>({type:s.type,width:s.width,reveal:s.reveal,points:s.points.map(p=>({lat:p.lat,lng:p.lng}))}))};
  }
  const ctr=h.mapSelection?.workCenter||checkpoints.find(p=>p.checkpointId==="START");
  const controlsPerRoute=courses[0].points.length-2;
  return {header:{eventName:title.trim(),courseFormat:h.courseFormat,punchMethod:h.punchMethod,raceType:h.raceType==="competition"?"competition":"training",
    participantCount:Math.min(100,Math.max(courses.length,Math.trunc(Number(h.participantCount)||10))),controlCount,controlsPerRoute,
    maxUniqueRoutes:courses.length,premiumRouteCount:courses.length,premiumControlsPerRoute:controlsPerRoute,
    maxControlReuse:Math.min(100,Math.max(1,Math.trunc(Number(h.maxControlReuse)||6))),
    planScale:h.planScale===7500?7500:10000,printMarginMm:Math.max(5,Math.min(15,Number(h.printMarginMm)||5)),
    planEquidistanceM:Math.max(.5,Number(h.planEquidistanceM)||5),pdfPlanCenterManual:h.pdfPlanCenterManual?xy(h.pdfPlanCenterManual):null,
    planContourLegend,mapSelection:{layer,...(custom?{customMap:{id:"attached"}}:{}),workCenter:{...xy(ctr),zoom:Math.min(25,Math.max(5,Number(ctr.zoom)||13))}},
    mixedCourses,scoreRules,planMask,premiumItineraries},checkpoints,courses};
}
// Cada diseño es una instantánea privada, independiente de la carrera original.
// Solo la ficha se descarga al listar. Los bloques se validan antes de guardar el plano.
const designBlock=524288,designRoot="orientationDesigns";
const designKey=id=>{if(!/^[a-f0-9]{64}$/.test(id))throw Error("Identificador de diseño incorrecto.");return id};
async function fingerprint(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
}
function designRow(id,m){
  return {id:designKey(id),revision:recoveryJson(m.createdAt??null),size:m.size,count:m.count,header:{eventName:m.title,courseFormat:m.format,
    punchMethod:m.punch,controlCount:m.controls,planScale:m.scale,mapSelection:{layer:m.layer}}};
}
async function readDesigns(){
  const ctx=recoveryContext();assertRecoveryContext(ctx);
  const {firestore}=await services();
  const result=await getDocsFromServer(query(collection(firestore,designRoot),where("status","==","ready")));
  assertRecoveryContext(ctx);
  return result.docs.map(s=>designRow(s.id,s.data())).sort((a,b)=>a.header.eventName.localeCompare(b.header.eventName,"es"));
}
async function prepareDesign54(id,title){
  if(localStorage.getItem("mt54:pending:"+encodeURIComponent(state.auth?.uid)+":"+encodeURIComponent(id)))throw Error("Sincroniza primero la copia local en Guardar y salir.");
  if(!isSuperAdmin())throw Error("Solo el súper administrador puede compartir diseños.");
  const ctx=recoveryContext(),packet=await fetchCloudEvent(id);
  assertRecoveryContext(ctx);
  const design=publicDesign(packet,title),h=design.header,layer=h.mapSelection.layer;
  const image=layer==="custom"?await globalThis.MILITOPO_ORIENTATION_CUSTOM_MAP.share(packet.header.mapSelection.customMap.id):null;
  const meta=new TextEncoder().encode(JSON.stringify({version:1,design,raster:image?.meta||null}));
  const prefix=new Uint8Array(4);new DataView(prefix.buffer).setUint32(0,meta.length);
  const blob=new Blob(image?[prefix,meta,image.blob]:[prefix,meta]);
  if(blob.size>33554432)throw Error("El diseño con plano supera 32 MiB. Reduce la resolución del plano.");
  const bytes=new Uint8Array(await blob.arrayBuffer()),key=await fingerprint(bytes);
  assertRecoveryContext(ctx);
  return {ctx,design,image:image?.blob||null,key,bytes,packet};
}
async function previewDesign(id,title){
  const {design,key,image}=await prepareDesign54(id,title);
  return {design,key,image};
}
async function publishDesign(id,title,progress=()=>{},approved=""){
  const {ctx,design,key,bytes,packet}=await prepareDesign54(id,title);
  if(!approved||key!==approved)throw Error("El diseño ha cambiado. Revisa la versión actual antes de compartir.");
  const h=design.header,layer=h.mapSelection.layer;
  const {firestore}=await services(),ref=doc(firestore,designRoot,key);
  const count=Math.ceil(bytes.length/designBlock);
  assertRecoveryContext(ctx);
  const previous=await getDocFromServer(ref);
  assertRecoveryContext(ctx);
  if(previous.exists()&&previous.data().status==="ready")return false;
  if(previous.exists()&&previous.data().status==="retired")await eraseDesign(ref,count,ctx);
  if(!previous.exists()||previous.data().status==="retired"){
    await setDoc(ref,{status:"staging",title:h.eventName,format:h.courseFormat,punch:h.punchMethod,
      controls:h.controlCount,scale:h.planScale,layer,count,size:bytes.length,createdAt:serverTimestamp()});
  }
  for(let i=0;i<count;i++){
    assertRecoveryContext(ctx);progress(i+1,count);
    const part=doc(ref,"chunks",String(i)),payload=Bytes.fromUint8Array(bytes.subarray(i*designBlock,(i+1)*designBlock));
    if(previous.data()?.status==="staging"){
      const old=await getDocFromServer(part);
      if(old.exists()&&old.data().payload.isEqual(payload))continue;
      if(old.exists())await deleteDoc(part);
    }
    assertRecoveryContext(ctx);await setDoc(part,{payload});
  }
  assertRecoveryContext(ctx);
  await runTransaction(firestore,async tx=>{
    await verifyRecoverySource(tx,firestore,recoveryProofs.get(packet),true);
    const current=await tx.get(ref);
    if(!current.exists()||current.data().status!=="staging")throw Error("El catálogo cambió. Vuelve a revisar.");
    assertRecoveryContext(ctx);
    tx.update(ref,{status:"ready"});
  });
  return true;
}
async function eraseDesign(ref,count,ctx){
  const batch=writeBatch(ref.firestore);
  for(let i=0;i<count;i++)batch.delete(doc(ref,"chunks",String(i)));
  batch.delete(ref);assertRecoveryContext(ctx);await batch.commit();
}
async function retireDesign(selected){
  if(!isSuperAdmin())throw Error("Solo el súper administrador puede retirar diseños.");
  const ctx=recoveryContext(),{firestore}=await services(),ref=doc(firestore,designRoot,designKey(selected.id));
  const snap=await runTransaction(firestore,async tx=>{
    const current=await tx.get(ref);assertRecoveryContext(ctx);
    if(!current.exists()||current.data().status!=="ready"||recoveryJson(designRow(current.id,current.data()))!==recoveryJson(selected))throw Error("El catálogo ha cambiado. Vuelve a abrir la lista.");
    tx.update(ref,{status:"retired"});
    return current;
  });
  try{await eraseDesign(ref,snap.data().count,ctx)}catch(_){throw Error("Retirado. Quedan archivos privados pendientes de limpieza.")}
}
async function verifyDesign(ref,row,ctx){
  const s=await getDocFromServer(ref);assertRecoveryContext(ctx);
  if(!s.exists()||s.data().status!=="ready"||recoveryJson(designRow(s.id,s.data()))!==recoveryJson(row))throw Error("El catálogo ha cambiado. Ábrelo de nuevo.");
}
async function loadDesign(selected,ctx,progress=()=>{}){
  const {firestore}=await services(),key=designKey(selected.id),ref=doc(firestore,designRoot,key);
  await verifyDesign(ref,selected,ctx);
  const {size,count}=selected;
  if(!Number.isInteger(size)||size<=4||size>33554432||count!==Math.ceil(size/designBlock))throw Error("Tamaño del diseño incorrecto.");
  const data=new Uint8Array(size);
  for(let i=0;i<count;i++){
    progress(i+1,count);
    const s=await getDocFromServer(doc(ref,"chunks",String(i)));assertRecoveryContext(ctx);
    const part=s.data()?.payload?.toUint8Array();
    if(part?.length!==Math.min(designBlock,size-i*designBlock))throw Error("Descarga incompleta. Vuelve a intentarlo.");
    data.set(part,i*designBlock);
  }
  if(await fingerprint(data)!==key)throw Error("El diseño no ha superado la comprobación de integridad.");
  const end=4+new DataView(data.buffer).getUint32(0);
  const packet=JSON.parse(new TextDecoder().decode(data.subarray(4,end)));
  if(packet.version!==1||end>size)throw Error("Formato de diseño incorrecto.");
  const d=publicDesign(packet.design,selected.header.eventName);
  if(d.header.mapSelection.layer==="custom"){
    assertRecoveryContext(ctx);
    const custom=await globalThis.MILITOPO_ORIENTATION_CUSTOM_MAP.receive("shared-"+key,d.header.eventName,packet.raster,new Blob([data.subarray(end)],{type:"image/png"}));
    d.header.mapSelection.customMap=custom;
    if(d.header.planContourLegend)d.header.planContourLegend.source="custom:"+custom.id;
  }
  await verifyDesign(ref,selected,ctx);
  return d;
}
async function restoreSharedPlan(id){
  const ctx=recoveryContext(),key=designKey(id.slice(7)),{firestore}=await services();
  assertRecoveryContext(ctx);
  const snap=await getDocFromServer(doc(firestore,designRoot,key));
  if(!snap.exists()||snap.data().status!=="ready")throw Error("El plano compartido ya no está disponible en este dispositivo.");
  await loadDesign(designRow(key,snap.data()),ctx);
}
async function useDesign(selected,progress){
  if(state.busy||state.confirming||!canManage())return false;
  const context=recoveryContext(),previous=String(globalThis.MILITOPO_V2_EVENT_STATUS?.eventId||"");
  state.busy=true;
  try{
    const d=await loadDesign(selected,context,progress);
    const sourceEventId="CAT_"+selected.id;
    assertRecoveryContext(context);
    if(previous!==String(globalThis.MILITOPO_V2_EVENT_STATUS?.eventId||""))throw Error("La carrera abierta ha cambiado.");
    const packet={header:normalizeHeader(sourceEventId,{...d.header,ownerUid:state.auth.uid}),
      checkpoints:d.checkpoints.map(p=>normalizeCheckpoint(p.checkpointId,p)),courses:d.courses.map(c=>normalizeCourse(c.routeId,c))};
    recoveryProofs.set(packet,{context,packet:recoveryJson(packet),header:recoveryJson(d),documents:new Map(),catalog:true,key:selected.id});
    const copy=await createIndependentRaceCopy(packet);
    assertRecoveryContext(context);
    if(previous!==String(globalThis.MILITOPO_V2_EVENT_STATUS?.eventId||""))throw Error("La copia está en Mis carreras. La selección actual ha cambiado.");
    globalThis.dispatchEvent(new CustomEvent("militopo:v2-cloud-event-loaded",{detail:{
      ...packet,header:{...packet.header,...copy.designMeta,eventId:copy.eventId,eventName:copy.eventName,status:"draft"},
      requestId:crypto.randomUUID(),sourceEventId:"catalog",reuseAsNew:true
    }}));
    return true;
  }finally{state.busy=false}
}

function recoveryJson(value) {
  const stable = v => Array.isArray(v) ? v.map(stable) : v && typeof v === "object"
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v;
  return JSON.stringify(stable(value));
}
function recoveryIdentity(auth = state.auth) {
  return JSON.stringify([auth?.uid || "", auth?.role || "", auth?.emailVerified === true]);
}
function recoveryContext() {
  return {identity: recoveryIdentity(), epoch: state.authEpoch};
}
function assertRecoveryContext(context) {
  if (!navigator.onLine || !canManage() || context.epoch !== state.authEpoch || context.identity !== recoveryIdentity()) {
    throw new Error("La conexión o la sesión han cambiado. No se aplicará esta recuperación. Vuelve a intentarlo con la cuenta correcta.");
  }
}
async function verifyRecoverySource(tx, firestore, proof, forCopy = false) {
  assertRecoveryContext(proof.context);
  const ref = doc(firestore, "events", proof.eventId);
  const paths = [...proof.documents.keys()];
  const reads=()=>Promise.all([
    tx.get(ref),
    proof.punchKey!==undefined?tx.get(doc(ref,"private","classicPunches")):null,
    Promise.all(paths.map(path => tx.get(doc(firestore,"events",proof.eventId,...path.split("/")))))
  ]);
  // La consulta de origen ya validó la cuenta. Las transacciones de copia
  // conservan la comprobación secuencial antes de leer los documentos.
  const group=forCopy?null:await reads();
  const header = group?group[0]:await tx.get(ref);
  if (!header.exists() || recoveryJson(header.data()) !== proof.header) throw new Error("La carrera cambió mientras se preparaba. Vuelve a cargarla antes de continuar.");
  if (!header.data().ownerUid || (!isSuperAdmin() && header.data().ownerUid !== state.auth.uid)) throw new Error("La carrera pertenece a otra cuenta.");
  if (forCopy && String(header.data().status).toLowerCase() === "live") throw new Error("No se puede copiar una carrera EN DIRECTO.");
  if(proof.punchKey!==undefined){
    const snap=group?group[1]:await tx.get(doc(ref,"private","classicPunches"));
    if(recoveryJson(snap.data()??null)!==proof.punchKey)throw new Error("Las pinzas cambiaron. Vuelve a cargar la carrera.");
  }
  const snapshots = group?group[2]:await Promise.all(paths.map(path => tx.get(doc(firestore, "events", proof.eventId, ...path.split("/")))));
  snapshots.forEach((snap, i) => {
    if (!snap.exists() || recoveryJson(snap.data()) !== proof.documents.get(paths[i])) throw new Error("Las balizas o recorridos cambiaron mientras se preparaba la carrera. Vuelve a cargarla.");
  });
  assertRecoveryContext(proof.context);
}

async function fetchCloudEvent(eventId) {
  const context = recoveryContext();
  assertRecoveryContext(context);
  const { firestore } = await services();
  const eventRef = doc(firestore, "events", eventId);
  assertRecoveryContext(context);
  const eventSnap = await getDocFromServer(eventRef);
  assertRecoveryContext(context);
  if (!eventSnap.exists()) throw new Error("El evento ya no existe en Firestore.");
  if (String(eventSnap.data().kind || "orientation") !== "orientation") throw new Error("La carrera no es de orientación.");
  if (eventSnap.data().eventId && eventSnap.data().eventId !== eventId) throw new Error("La identificación de la carrera es inconsistente.");
  const header = normalizeHeader(eventSnap.id, eventSnap.data() || {});
  if (!header.ownerUid || (!isSuperAdmin() && header.ownerUid !== state.auth.uid)) {
    throw new Error("Este evento no pertenece a la cuenta actual.");
  }
  const [checkpointSnap, courseSnap, secret] = await Promise.all([
    getDocsFromServer(collection(firestore, "events", eventId, "checkpoints")),
    getDocsFromServer(collection(firestore, "events", eventId, "courses")),
    header.punchMethod==="classic"?getDocFromServer(doc(eventRef,"private","classicPunches")):null
  ]);
  assertRecoveryContext(context);
  const checkpoints = [];
  const courses = [];
  checkpointSnap.forEach(snap => checkpoints.push(normalizeCheckpoint(snap.id, snap.data() || {})));
  courseSnap.forEach(snap => courses.push(normalizeCourse(snap.id, snap.data() || {})));
  checkpoints.sort((a, b) => {
    const order = id => id === "START" ? -2 : id === "FINISH" ? 999999 : Number(String(id).replace(/\D+/g, "")) || 0;
    return order(a.checkpointId) - order(b.checkpointId);
  });
  courses.sort((a, b) => a.routeDesignIndex - b.routeDesignIndex || a.routeId.localeCompare(b.routeId, "es"));
  for (const [key, count] of [["checkpointSyncedCount", checkpoints.length], ["courseSyncedCount", courses.length]]) {
    if (eventSnap.data()[key] != null && Number(eventSnap.data()[key]) !== count) throw new Error("El diseño no está completamente sincronizado. Espera a que termine de guardarse antes de recuperarlo.");
  }
  const proof = {context, eventId, header: recoveryJson(eventSnap.data()), documents: new Map()};
  if(header.punchMethod==="classic"){

    const entries=secret.exists()?secret.data().assignments:eventSnap.data().classicPunchAssignments;
    if(secret.exists()&&!Array.isArray(entries))throw new Error("Revisa la plantilla privada antes de editar.");
    header.classicPunchAssignments=Array.isArray(entries)?entries:[];
    proof.punchKey=recoveryJson(secret.data()??null);
  }
  checkpointSnap.forEach(snap => proof.documents.set(`checkpoints/${snap.id}`, recoveryJson(snap.data())));
  courseSnap.forEach(snap => proof.documents.set(`courses/${snap.id}`, recoveryJson(snap.data())));
  // No aceptar dos documentos que se conviertan en el mismo identificador local.
  if (new Set(checkpoints.map(p => p.checkpointId)).size !== checkpoints.length ||
      new Set(courses.map(c => c.courseId)).size !== courses.length) throw new Error("La carrera contiene identificadores duplicados.");
  await runTransaction(firestore, tx => verifyRecoverySource(tx, firestore, proof));
  assertRecoveryContext(context);
  const packet = { header, checkpoints, courses };
  proof.packet = recoveryJson(packet);
  recoveryProofs.set(packet, proof);
  return packet;
}

// F2.24: duplicacion MATERIAL en Firestore. No recupera ni publica primero
// el estado original en el organizador: asi la carrera FINALIZADA no se abre
// temporalmente como si fuera la nueva. No se copian miembros ni resultados.
function copyWithoutTimes(data){const {createdAt,updatedAt,...rest}=data;return rest;}
function copyTargetMatches(data,payload){
  if(!["C1","C2"].includes(data.cloudStage))return false;
  const clean=copyWithoutTimes(data);
  if(data.cloudStage==="C2")for(const key of ["checkpointSyncedCount","locatedCheckpointCount","courseSyncedCount","structureUpdatedAt"])delete clean[key];
  clean.cloudStage="C1";
  return recoveryJson(clean)===recoveryJson(payload);
}
async function createIndependentRaceCopy(packet) {
  if (!navigator.onLine) throw new Error("Necesitas conexion para crear y guardar la copia en Firebase.");
  if (!canManage()) throw new Error("Inicia sesion como organizador verificado.");
  const {firestore} = await services();
  const proof = recoveryProofs.get(packet);
  if (!proof || proof.packet !== recoveryJson(packet)) throw new Error("Vuelve a cargar el diseño antes de crear una copia.");
  assertRecoveryContext(proof.context);
  const source = packet.header;
  if (String(source.status || "").toLowerCase() === "live") throw new Error("No se puede reutilizar una carrera EN DIRECTO.");
  if (!packet.checkpoints.some(p => p.checkpointId === "START") || !packet.checkpoints.some(p => p.checkpointId === "FINISH")) {
    throw new Error("La carrera de origen no tiene SALIDA y LLEGADA completas.");
  }
  if (!packet.courses.length ||
      Number(source.courseSyncedCount||0)>packet.courses.length ||
      Number(source.checkpointSyncedCount||0)>packet.checkpoints.length) {
    throw new Error("El diseño de origen no esta completamente sincronizado. Revisa sus recorridos y balizas antes de reutilizarlo.");
  }
  if (packet.checkpoints.length > 150 || packet.courses.length > 120) {
    throw new Error("El diseño supera el limite de copia segura. No se ha cambiado la carrera actual.");
  }
  // Persist only an operation identity, never the race content or credentials.
  const digestBytes=await globalThis.crypto.subtle.digest("SHA-256",new TextEncoder().encode(recoveryJson([proof.header,[...proof.documents],...(proof.punchKey!==undefined?[proof.punchKey]:[])])));
  const sourceDigest=Array.from(new Uint8Array(digestBytes),n=>n.toString(16).padStart(2,"0")).join("");
  assertRecoveryContext(proof.context);
  const pendingKey="militopo_pending_race_copy_v1:"+encodeURIComponent(state.auth.uid)+":"+encodeURIComponent(source.eventId);
  let pending;
  try{pending=JSON.parse(localStorage.getItem(pendingKey)||"null")}catch(_){throw new Error("No se puede leer el registro de copia pendiente. No se ha creado otra carrera.")}
  if(pending&&(!/^ORI_\d{8}_[A-F0-9]{16}$/.test(pending.id)||!pending.token||pending.sourceDigest!==sourceDigest))throw new Error("Hay una copia pendiente y el origen ha cambiado. Conserva el borrador pendiente y revisa su diseño antes de volver a copiar.");
  if(!pending){
    const token=globalThis.crypto.randomUUID();
    pending={id:`ORI_${new Date().toISOString().slice(0,10).replaceAll("-","")}_${token.replaceAll("-","").slice(0,16).toUpperCase()}`,token,sourceDigest};
    try{localStorage.setItem(pendingKey,JSON.stringify(pending))}catch(_){throw new Error("No se puede guardar el registro de recuperación en este dispositivo. No se ha creado ninguna copia.")}
  }
  const id=pending.id;
  if(id===source.eventId)throw new Error("La nueva carrera no puede tener el identificador original.");
  const name = cleanString(`${source.eventName} · COPIA`,140);
  const ownerUid = String(state.auth.uid);
  const ref = doc(firestore,"events",id);
  const checkedCount=packet.checkpoints.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)).length;
  // Las referencias a plano propio pueden depender de una biblioteca local:
  // conservar metadata, nunca fingir que el raster se ha subido a Firestore.
  const designMeta = {
    planContourLegend:source.planContourLegend||null,planMask:source.planMask || null, courseFormat:source.courseFormat,scoreRules:source.scoreRules||null, punchMethod:source.punchMethod,
    raceType:source.raceType, description:source.description,
    ...(source.mapSelection ? {mapSelection:source.mapSelection} : {}),
    mixedCourses:source.mixedCourses||[],
    premiumItineraries:source.premiumItineraries || {},
    ...(source.meetingPoint ? {meetingPoint:source.meetingPoint} : {}),
    timeZone:source.timeZone,
    premiumRouteCount:source.premiumRouteCount,
    premiumControlsPerRoute:source.premiumControlsPerRoute,
    premiumSchemaVersion:4
  };
  const targetPayload = {
      eventId:id,eventName:name,ownerUid,kind:"orientation",status:"draft",
      schemaVersion:1,cloudStage:"C1",copyOperationToken:pending.token,copySourceDigest:sourceDigest,
      participantCount:source.participantCount,maxUniqueRoutes:source.maxUniqueRoutes,
      controlCount:source.controlCount,controlsPerRoute:source.controlsPerRoute,
      maxControlReuse:source.maxControlReuse,planScale:source.planScale,
      planEquidistanceM:source.planEquidistanceM,printMarginMm:source.printMarginMm,pdfPlanCenterManual:source.pdfPlanCenterManual,
      ...designMeta
  };
  // La creacion es exclusiva. Un ID existente jamas se sobrescribe.
  await runTransaction(firestore,async tx=>{
    if(!proof.catalog)await verifyRecoverySource(tx, firestore, proof, true);
    else if((await tx.get(doc(firestore,designRoot,proof.key))).data()?.status!=="ready")throw Error("El diseño se ha retirado.");
    else assertRecoveryContext(proof.context);
    const previous = await tx.get(ref);
    assertRecoveryContext(proof.context);
    if(previous.exists()){
      if(!copyTargetMatches(previous.data(),targetPayload))throw new Error("El borrador de destino cambió; no se sobrescribe.");
      return;
    }
    tx.set(ref,{...targetPayload,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
  });
  // Las reglas de Firestore consultan el documento padre ya existente.
  // Por ello los puntos/recorridos se guardan en una segunda escritura.
  try {
    assertRecoveryContext(proof.context);
    const target = await getDocFromServer(ref);
    assertRecoveryContext(proof.context);
    if (!target.exists()) throw new Error("El borrador de destino ya no existe.");
    if (!copyTargetMatches(target.data(),targetPayload)) throw new Error("El borrador de destino cambió antes de completar la copia.");
    const targetVersion = recoveryJson(target.data());
    await runTransaction(firestore, async batch => {
    if(!proof.catalog)await verifyRecoverySource(batch, firestore, proof, true);
    else assertRecoveryContext(proof.context);
    const freshTarget = await batch.get(ref);
    if (!freshTarget.exists() || recoveryJson(freshTarget.data()) !== targetVersion ||
        freshTarget.data().ownerUid !== ownerUid || freshTarget.data().status !== "draft" || !copyTargetMatches(freshTarget.data(),targetPayload)) throw new Error("El borrador de destino cambió; no se sobrescribe.");
    const targetRefs = [...packet.checkpoints.map(p => doc(firestore,"events",id,"checkpoints",p.checkpointId)), ...packet.courses.map(c => doc(firestore,"events",id,"courses",c.courseId))];
    const targetDocs = await Promise.all(targetRefs.map(r => batch.get(r)));
    if(source.punchMethod==="classic"){
      const pinRef=doc(ref,"private","classicPunches");
      const prior=await batch.get(pinRef);
      const key={version:1,assignments:source.classicPunchAssignments||[]};
      if(prior.exists()&&recoveryJson(prior.data())!==recoveryJson(key))throw new Error("La plantilla de la copia ha cambiado. No se sobrescribe.");
      if(!prior.exists()&&freshTarget.data().cloudStage==="C2")throw new Error("La copia no tiene plantilla. Revisa el borrador.");
      if(!prior.exists())batch.set(pinRef,key);
    }
    if(freshTarget.data().cloudStage==="C2"){
      const expected=[...packet.checkpoints.map(p=>({...p,schemaVersion:1})),...packet.courses.map(c=>({...c,assignedParticipantIds:[],schemaVersion:1}))];
      if(freshTarget.data().checkpointSyncedCount!==packet.checkpoints.length||freshTarget.data().courseSyncedCount!==packet.courses.length||freshTarget.data().locatedCheckpointCount!==checkedCount||targetDocs.some((d,i)=>!d.exists()||recoveryJson(copyWithoutTimes(d.data()))!==recoveryJson(expected[i])))throw new Error("La copia ya contiene cambios. No se sobrescribe ni se confirma como recuperada.");
      assertRecoveryContext(proof.context);return;
    }
    if (targetDocs.some(d => d.exists())) throw new Error("El destino ya contiene estructura; no se sobrescribe.");
    assertRecoveryContext(proof.context);
    for (const point of packet.checkpoints) {
      batch.set(doc(firestore,"events",id,"checkpoints",point.checkpointId),{
        ...point,schemaVersion:1,createdAt:serverTimestamp(),updatedAt:serverTimestamp()
      });
    }
    for (const course of packet.courses) {
      batch.set(doc(firestore,"events",id,"courses",course.courseId),{
        ...course,assignedParticipantIds:[],schemaVersion:1,
        createdAt:serverTimestamp(),updatedAt:serverTimestamp()
      });
    }
    batch.set(ref,{
      cloudStage:"C2",checkpointSyncedCount:packet.checkpoints.length,
      locatedCheckpointCount:checkedCount,courseSyncedCount:packet.courses.length,
      structureUpdatedAt:serverTimestamp(),updatedAt:serverTimestamp()
    },{merge:true});
    });
    assertRecoveryContext(proof.context);
  } catch(error) {
    throw new Error(`Se creo el borrador ${id}, pero NO se pudo copiar toda la estructura. No lo publiques. Recupera la conexión y vuelve a reutilizar el mismo origen desde este dispositivo para completar esta misma copia: ${String(error?.message||error)}`);
  }
  try{if(JSON.parse(localStorage.getItem(pendingKey)||"null")?.token===pending.token)localStorage.removeItem(pendingKey)}catch(_){/* Keep receipt for a verified retry; never create another ID on uncertainty. */}
  return {eventId:id,eventName:name,designMeta};
}

// Solo se limita la espera de lecturas. Una respuesta tardía no confirma,
// aplica ni crea una carrera. No interrumpir escrituras ni la copia local.
async function waitForRaceRead(read,ms){
  let timer;
  try{
    return await Promise.race([read,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Object.assign(Error("La conexión está tardando demasiado. Conservas tu carrera anterior. Comprueba la cobertura y vuelve a intentarlo."),{raceReadTimeout:true})),ms);
    })]);
  }finally{clearTimeout(timer)}
}
async function recoverEvent(eventId, options = {}, selected = null) {
  if (state.busy || state.confirming) return false;
  const row = selected || state.events.find(item => item.eventId === eventId);
  if (!row || !canManage() || !row.ownerUid || (!isSuperAdmin() && row.ownerUid !== state.auth.uid)) return;
  const openResults = options?.openResults === true;
  const reuse = options?.reuse === true;
  state.openResultsAfterRecover = openResults ? eventId : "";
  const message = reuse
    ? `Se creará una CARRERA NUEVA usando el diseño de “${row.eventName}”.

Se copiarán configuración, balizas y recorridos. NO se copiarán participantes, invitaciones, tiempos ni resultados. La nueva carrera quedará en BORRADOR.

¿Continuar?`
    : openResults
      ? `Se va a abrir “${row.eventName}” y después RESULTADOS Y CLASIFICACIÓN.

¿Continuar?`
      : `Se va a abrir “${row.eventName}” (${row.eventId}) desde Firestore.

MILITOPO guardará primero una copia duradera del evento que tengas abierto en este dispositivo. Después cargará la configuración, balizas y recorridos de la nube.

¿Continuar?`;
  const context = recoveryContext();
  const previousEventId = String(globalThis.MILITOPO_V2_EVENT_STATUS?.eventId || "");
  options.progress?.("confirm");
  state.confirming = true;
  let ok;
  try {
    ok = await globalThis.MILITOPO_CONFIRM(modeText(row)+"\n\n"+message, {
    title: reuse ? "REUTILIZAR CARRERA" : "ABRIR CARRERA",
    confirmText: reuse ? "CREAR COPIA" : "CONTINUAR"
  });
  } finally { state.confirming = false; }
  if (!ok) { state.openResultsAfterRecover = ""; return false; }

  state.busy = true;
  state.list?.querySelectorAll("button").forEach(button => { button.disabled = true; });
  paintStatus(`☁️ Descargando ${row.eventId}…`, "warn");
  try {
    assertRecoveryContext(context);
    options.progress?.("design");
    const packet = selected ? await waitForRaceRead(fetchCloudEvent(eventId),40000) : await fetchCloudEvent(eventId);
    assertRecoveryContext(context);
    // F2.23: el estado de la lista puede estar desactualizado. Una carrera
    // que acaba de entrar EN DIRECTO no puede reutilizarse aunque su botón
    // estuviera habilitado cuando se abrió el selector.
    if (reuse && String(packet.header.status || "").toLowerCase() === "live") {
      throw new Error("La carrera ha pasado a EN DIRECTO. Actualiza la lista antes de reutilizarla.");
    }
    if (!packet.checkpoints.some(point => point.checkpointId === "START") || !packet.checkpoints.some(point => point.checkpointId === "FINISH")) {
      throw new Error("La copia de nube no contiene salida y llegada completas.");
    }
    if(reuse)options.progress?.("copy");
    const copy = reuse ? await createIndependentRaceCopy(packet) : null;
    assertRecoveryContext(context);
    if (String(globalThis.MILITOPO_V2_EVENT_STATUS?.eventId || "") !== previousEventId) throw new Error("La carrera abierta cambió. No se sustituirá su diseño.");
    if(!copy&&packet.header.ownerUid===state.auth.uid){
      const uid=state.auth.uid,proof=recoveryProofs.get(packet);
      const applied=e=>{
        if(e.detail?.eventId!==eventId)return;
        cleanup();
        if(!e.detail.ok||e.detail.reusedAsNew||!proof||state.auth?.uid!==uid||context.epoch!==state.authEpoch)return;
        globalThis.dispatchEvent(new CustomEvent("militopo:verified-design-applied",{detail:{uid,eventId,documents:proof.documents,revision:JSON.parse(proof.header).updatedAtLocal||""}}));
      };
      const cleanup=()=>{clearTimeout(timer);globalThis.removeEventListener("militopo:v2-cloud-event-applied",applied)};
      const timer=setTimeout(cleanup,60000);
      globalThis.addEventListener("militopo:v2-cloud-event-applied",applied);
    }
    options.progress?.("apply");
    const requestId = `c3_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    globalThis.dispatchEvent(new CustomEvent("militopo:v2-cloud-event-loaded", {
      detail: {
        ...packet, requestId,
        ...(copy ? {
          header:{...packet.header,ownerUid:state.auth.uid,eventId:copy.eventId,eventName:copy.eventName,status:"draft",...copy.designMeta},
          reuseAsNew:true,sourceEventId:eventId
        } : {})
      }
    }));
    paintStatus(copy ? `✅ Copia creada como BORRADOR · ${copy.eventId}` : `☁️ Aplicando ${eventId} en el organizador…`, "ok");
    closeOverlay();
    return true;
  } catch (error) {
    state.openResultsAfterRecover = "";
    console.error("[MILITOPO C3] recover", error);
    if(selected && options?.reportFailure===true){
      if(error?.raceReadTimeout)throw error;
      if(reuse){
        if(/EN DIRECTO/i.test(error?.message||""))throw Error("La carrera está en directo. No se puede reutilizar ahora.");
        if(/origen ha cambiado|destino cambió|destino ya contiene/i.test(error?.message||""))
          throw Error("El diseño ha cambiado. Conserva el borrador y revisa la carrera antes de volver a copiar.");
        throw Error("Copia sin confirmar. No publiques el borrador. Comprueba la conexión y vuelve a reutilizar la misma carrera desde este dispositivo.");
      }
      throw Error("No se pudo abrir la carrera. Conservas la anterior. Actualiza la lista y vuelve a intentarlo.");
    }
    paintStatus(`⚠️ ${error?.message || "No se pudo recuperar el evento."} El evento local sigue intacto.`, "warn");
    state.list?.querySelectorAll("button").forEach(button => { button.disabled = false; });
    return false;
  } finally {
    state.busy = false;
  }
}

let sessionIdentity = recoveryIdentity();
function onAuthReady(event) {
  state.auth = event?.detail || globalThis.MILITOPO_V2_AUTH || null;
  if (sessionIdentity !== recoveryIdentity()) {
    sessionIdentity = recoveryIdentity();
    state.authEpoch += 1;
    state.events = [];
    state.historyRows = [];
    state.query = "";
    state.historyFilter = state.filter = "all";
    state.openResultsAfterRecover = "";
    state.list?.replaceChildren();
    if (state.overlay) {
      closeOverlay();
      state.overlay.querySelector("#m2R3RaceSummary")?.replaceChildren();
      state.overlay.querySelector("#m2R3RaceFilters")?.replaceChildren();
    }
  }
  const button = document.getElementById("m2CloudRecoveryOpen");
  const historyButton = document.getElementById("m2OrganizerHistoryOpen");
  if (button) button.disabled = !canManage();
  if (historyButton) historyButton.disabled = !canManage();
  if (!canManage()) paintStatus("🔒 Recuperación en nube disponible para ORGANIZADOR o SÚPER ADMINISTRADOR con correo verificado.", "warn");
}
function onApplied(event) {
  const detail = event?.detail || {};
  if (detail.ok) {
    const eventId = cleanString(detail.eventId, 120);
    paintStatus(`✅ Evento recuperado desde Firestore · ${eventId}`, "ok");
    if (detail.reusedAsNew === true) {
      paintStatus(`✅ Carrera nueva BORRADOR · ${eventId} · origen: ${cleanString(detail.sourceEventId,120)}`, "ok");
      try { globalThis.dispatchEvent(new CustomEvent("militopo:r5-reuse-draft-ready", {detail})); } catch (_) {}
    }
    if (state.openResultsAfterRecover && state.openResultsAfterRecover === eventId) {
      state.openResultsAfterRecover = "";
      // R4F: después de recuperar desde HISTÓRICO, abrir directamente el
      // módulo profesional de RESULTADOS Y CLASIFICACIÓN del shell.
      const context=recoveryContext();
      setTimeout(() => {
        if(context.epoch!==state.authEpoch||context.identity!==recoveryIdentity()||!canManage())return;
        if(globalThis.MILITOPO_V2_EVENT_STATUS?.eventId&&globalThis.MILITOPO_V2_EVENT_STATUS.eventId!==eventId)return;
        globalThis.dispatchEvent(new CustomEvent("militopo:r4-open-results-after-load", { detail:{ eventId } }));
      }, 180);
    }
  } else {
    state.openResultsAfterRecover = "";
    paintStatus(`⚠️ ${cleanString(detail.error || "No se pudo aplicar el evento descargado.", 300)}`, "warn");
  }
}

globalThis.MILITOPO_V2_ORGANIZER_CENTER = Object.freeze({
  readDesigns, previewDesign, publishDesign, retireDesign, restoreSharedPlan, useDesign,
  recoverDirect: async (eventId, options = {}) => {
    if (!canManage()) return false;
    const id = String(eventId || "");
    if (!id || id.includes("/") || state.busy || state.confirming) return false;
    const context = recoveryContext();
    const snap = await waitForRaceRead((async()=>{
      const {firestore}=await services();
      assertRecoveryContext(context);
      return getDocFromServer(doc(firestore,"events",id));
    })(),16000);
    assertRecoveryContext(context);
    const data = snap.exists() ? snap.data() : null;
    if (!data?.ownerUid || (!isSuperAdmin() && data.ownerUid !== state.auth.uid) ||
        (data.eventId && data.eventId !== id) || String(data.kind || "orientation") !== "orientation")
      throw new Error("La carrera no está disponible para tu cuenta.");
    // Solo la cabecera para confirmar. Tras aceptar, se vuelve a verificar el origen.
    return recoverEvent(id, options, normalizeHeader(id, data));
  },
  open: (options = {}) => openCloudPicker(true, options),
  refresh: () => openCloudPicker(false, { returnToAdmin:state.adminReturn }),
  close: closeOverlay
});

function init() {
  ensureLauncher();
  globalThis.addEventListener("militopo:v2-auth-ready", onAuthReady);
  globalThis.addEventListener("militopo:v2-auth-signed-out", () => onAuthReady({detail:{uid:""}}));
  globalThis.addEventListener("militopo:v2-cloud-event-applied", onApplied);
  globalThis.addEventListener("militopo:v2-event-status-changed", () => {
    if (state.overlayMode === "events" && state.overlay && !state.overlay.hidden) {
      setTimeout(() => openCloudPicker(false, { returnToAdmin:state.adminReturn }), 180);
    }
  });
  globalThis.addEventListener("online", () => {
    if (canManage()) paintStatus("☁️ Recuperación nube preparada.", "ok");
  });
  globalThis.addEventListener("offline", () => paintStatus("📴 Sin conexión: los eventos locales siguen disponibles.", "warn"));
  if (globalThis.MILITOPO_V2_AUTH) onAuthReady({ detail: globalThis.MILITOPO_V2_AUTH });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
else init();
