import {openGuide} from "./private-support.js?v=2.1.82";
import {resultLabel,rankExplanation} from "../../../js/v2/data/result-labels.js?v=2.1.36";
import {modeBadges,measures} from "../core/race-modes.js?v=2.1.53";
import {eventTimestampMs as tsMs} from "../core/race-facts.js?v=2.0.107";
/* MILITOPO · R8J · SÚPER ADMINISTRADOR
   Administración global: usuarios/roles, fichas profesionales y supervisión de carreras.
   R8I compacta la ficha seleccionada en una pantalla fija sin scroll e integra foto de perfil. */
import { collection, getDocs, getDocsFromServer, getDocFromServer, doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { openProfilePhotoMenu, openProfilePhotoViewer } from "../../../js/v2/profile/profile-photo-ui.js?v=v2-r8l-profile-lines-20261009";

const EVENT_PAGE_SIZE=5;
const USER_PAGE_SIZE=10;
const state={
  auth:null,overlay:null,users:[],events:[],tab:"summary",services:null,loading:false,
  userQuery:"",roleFilter:"all",usersVisible:USER_PAGE_SIZE,
  eventQuery:"",eventStatusFilter:"all",eventsVisible:EVENT_PAGE_SIZE,
  selectedUserId:"",userDetail:null,userDetailLoading:false,userDetailError:"",usersScrollTop:0
};
let sessionEpoch=0;
let detailEpoch=0;
const $=(s,r=document)=>r.querySelector(s);
const esc=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const searchKey=value=>String(value??"").toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
const cleanRole=value=>["runner","organizer","super_admin"].includes(String(value||""))?String(value):"runner";
const roleLabel=value=>({runner:"CORREDOR",organizer:"ORGANIZADOR",super_admin:"SÚPER ADMIN"}[cleanRole(value)]||"CORREDOR");
const statusLabel=value=>({draft:"BORRADOR",prepared:"PREPARADO",published:"PUBLICADO",live:"EN DIRECTO",finished:"FINALIZADO",archived:"FINALIZADO"}[String(value||"draft").toLowerCase()]||String(value||"BORRADOR").toUpperCase());
const resultStatusLabel=value=>({finished:"FINALIZADA",incomplete:"ABANDONO",not_started:"NO SALIÓ"}[String(value||"not_started").toLowerCase()]||String(value||"—").toUpperCase());

const statusKeys=["draft","prepared","published","live","finished"];
const eventStatus = value => String(value || "draft").toLowerCase() === "archived" ? "finished" : String(value || "draft").toLowerCase();

function toast(message){try{if(typeof globalThis.toast==="function")globalThis.toast(message);else console.info("[MILITOPO R8]",message)}catch(_){}}
function isSuperAdmin(){return cleanRole(state.auth?.role||globalThis.MILITOPO_V2_AUTH?.role)==="super_admin"}
function formatDate(value){const ms=tsMs(value);if(!ms)return "Sin fecha";try{return new Intl.DateTimeFormat("es-ES",{day:"2-digit",month:"2-digit",year:"2-digit",hour:"2-digit",minute:"2-digit"}).format(ms)}catch(_){return new Date(ms).toLocaleString("es-ES")}}
function formatDateOnly(value){const ms=tsMs(value);if(!ms)return "—";try{return new Intl.DateTimeFormat("es-ES",{day:"2-digit",month:"2-digit",year:"numeric"}).format(ms)}catch(_){return new Date(ms).toLocaleDateString("es-ES")}}
function formatKm(meters){const km=Math.max(0,Number(meters||0))/1000;return `${km.toLocaleString("es-ES",{minimumFractionDigits:km>=100?0:1,maximumFractionDigits:1})} km`}
function formatPenalty(ms){const total=Math.max(0,Math.round(Number(ms||0)/60000));const h=Math.floor(total/60),m=total%60;return h?`+${h} h ${String(m).padStart(2,"0")} min`:`+${m} min`}
function icon(name,cls=""){
  const paths={
    help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .4-1 1-1 2M12 17h.01"/>',
    message:'<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2Z"/><path d="M7 9h10M7 13h6"/>',
    close:'<path d="M6 6l12 12M6 18 18 6"/>',
    draft:'<path d="M4 20l5-1L21 7l-4-4L5 15zM14 6l4 4"/>',
    trash:'<path d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/>',
    user:'<path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="7" r="4"/>',
    eye:'<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.5"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    alert:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 17h.01"/>',
    shield:'<path d="M12 3 4.5 6v5.5c0 4.4 3.1 7.5 7.5 9.5 4.4-2 7.5-5.1 7.5-9.5V6L12 3Z"/>',
    mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    refresh:'<path d="M20 6v5h-5M4 18v-5h5"/><path d="M18 9a7 7 0 0 0-12-2L4 11M6 15a7 7 0 0 0 12 2l2-4"/>',
    flag:'<path d="M5 21V4m0 1h10l-2 3 2 3H5"/>',
    trophy:'<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 21h8M9 17h6"/>',
    route:'<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h3a3 3 0 0 0 3-3v-6a3 3 0 0 1 3-3h-1"/>',
    mountain:'<path d="m3 19 6-10 4 6 2-3 6 7H3Z"/><path d="m8 11 2 2 2-2"/>',
    target:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    discard:'<circle cx="12" cy="12" r="9"/><path d="m8 8 8 8M16 8l-8 8"/>',
    penalty:'<path d="M13 2 5 14h6l-1 8 9-13h-6V2Z"/>',
    race:'<path d="M4 20V5m0 1h11l-2 3 2 3H4"/><path d="M18 13v7M15 20h6"/>',
    lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    activity:'<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    back:'<path d="m15 18-6-6 6-6"/><path d="M9 12h11"/>'
  };
  return `<svg class="r8-icon r8-icon-${esc(name)} ${esc(cls)}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name]||paths.activity}</svg>`;
}
function detailMetric(iconName,value,label,sub=""){
  return `<div class="r8-visual-metric"><span class="r8-visual-metric-icon">${icon(iconName)}</span><div><strong>${esc(value)}</strong><span>${esc(label)}</span>${sub?`<small>${esc(sub)}</small>`:""}</div></div>`;
}
function detailPill(iconName,value,label,kind=""){
  return `<div class="r8-detail-pill ${esc(kind)}"><span>${icon(iconName)}</span><div><strong>${esc(value)}</strong><small>${esc(label)}</small></div></div>`;
}
function profilePhoto(photoURL,role,className=""){
  const url=String(photoURL||"").trim();
  return `<span class="r8-user-profile-photo ${esc(className)}" data-role="${esc(role)}">${url?`<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:icon("user")}</span>`;
}
function ensureUi(){
  if(state.overlay?.isConnected)return state.overlay;
  const overlay=document.createElement("div");overlay.id="r8AdminOverlay";overlay.className="r8-admin-overlay";overlay.innerHTML=`
    <section class="r8-admin-shell" role="dialog" aria-modal="true" aria-labelledby="r8AdminTitle">
      <header class="r8-admin-head"><div class="r8-admin-head-copy"><span>MILITOPO · CONTROL GLOBAL</span><h2 id="r8AdminTitle">SÚPER ADMINISTRADOR</h2><small>Usuarios, roles y supervisión general de carreras</small></div><button class="r8-admin-close" type="button" data-r8-close aria-label="Cerrar">✕</button></header>
      <nav class="r8-admin-tabs" role="tablist" aria-label="Administración"><button class="is-active" type="button" role="tab" data-r8-tab="summary">Resumen</button><button type="button" role="tab" data-r8-tab="events">Carreras</button><button type="button" role="tab" data-r8-tab="users">Usuarios y roles</button></nav>
      <main class="r8-admin-body">
        <div id="r8AdminStatus" class="r8-admin-status" role="status">Preparado.</div>
        <section class="r8-admin-view" data-r8-view="summary"></section>
        <section class="r8-admin-view" data-r8-view="users" hidden></section>
        <section class="r8-admin-view" data-r8-view="events" hidden></section>
      </main>
    </section>`;
  document.body.appendChild(overlay);state.overlay=overlay;
  overlay.addEventListener("click",onClick);
  overlay.addEventListener("input",onInput);
  overlay.addEventListener("change",onChange);
  return overlay;
}
function setStatus(message,error=false){const el=$("#r8AdminStatus",ensureUi());if(!el)return;el.textContent=String(message||"");el.classList.toggle("is-error",Boolean(error))}
function setTab(tab){
  if(tab!=="users"){state.selectedUserId="";state.userDetail=null;state.overlay?.classList.remove("has-user-profile");}
  state.tab=["summary","users","events"].includes(tab)?tab:"summary";
  if(state.tab==="users")state.usersVisible=USER_PAGE_SIZE;
  if(state.tab==="events")state.eventsVisible=EVENT_PAGE_SIZE;
  const overlay=ensureUi();
  overlay.querySelectorAll("[data-r8-tab]").forEach(btn=>{const active=btn.dataset.r8Tab===state.tab;btn.classList.toggle("is-active",active);btn.setAttribute("aria-selected",String(active))});
  overlay.querySelectorAll("[data-r8-view]").forEach(view=>view.hidden=view.dataset.r8View!==state.tab);
  render();
}
function userRole(row){return cleanRole(row.role||row.roleMirror)}
function ownerLabel(uid){const user=state.users.find(row=>row.uid===uid);return user?String(user.displayName||user.username||user.email||uid):uid||"Sin organizador"}
function metrics(){const roles={runner:0,organizer:0,super_admin:0};state.users.forEach(row=>roles[userRole(row)]++);const live=state.events.filter(row=>String(row.status)==="live").length;return {users:state.users.length,...roles,events:state.events.length,live}}
function renderSummary(){
  const view=$("[data-r8-view='summary']",ensureUi());if(!view)return;const m=metrics();
  const counts=eventCounts();const closed=(counts.finished||0);
  const recent=state.events.slice().sort((a,b)=>tsMs(b.updatedAt)-tsMs(a.updatedAt)).slice(0,5);
  view.innerHTML=`<div class="r8-admin-metrics">
    <div class="r8-admin-metric"><strong>${m.users}</strong><span>USUARIOS</span></div><div class="r8-admin-metric"><strong>${m.runner}</strong><span>CORREDORES</span></div><div class="r8-admin-metric"><strong>${m.organizer}</strong><span>ORGANIZADORES</span></div><div class="r8-admin-metric"><strong>${m.super_admin}</strong><span>SÚPER ADMIN</span></div><div class="r8-admin-metric"><strong>${m.events}</strong><span>CARRERAS</span></div><div class="r8-admin-metric"><strong>${m.live}</strong><span>EN DIRECTO</span></div>
  </div>
  <section class="r8-admin-section r8-ops-section"><div class="r8-admin-section-head"><div><strong>ESTADO OPERATIVO</strong><small>Pulsa un estado para ir directamente a las carreras correspondientes</small></div></div><div class="r8-ops-grid">
    <button type="button" class="militopo-nav-target" data-r8-summary-filter="live"><strong>${counts.live||0}</strong><span>EN DIRECTO</span><small>Seguimiento activo</small></button>
    <button type="button" class="militopo-nav-target" data-r8-summary-filter="published"><strong>${counts.published||0}</strong><span>PUBLICADAS</span><small>Listas para competir</small></button>
    <button type="button" class="militopo-nav-target" data-r8-summary-filter="prepared"><strong>${counts.prepared||0}</strong><span>PREPARADAS</span><small>Pendientes de publicar</small></button>
    <button type="button" class="militopo-nav-target" data-r8-summary-filter="draft"><strong>${counts.draft||0}</strong><span>BORRADORES</span><small>En preparación</small></button>
    <button type="button" class="militopo-nav-target" data-r8-summary-filter="closed"><strong>${closed}</strong><span>CERRADAS</span><small>Finalizadas</small></button>
  </div></section>
  <section class="r8-admin-section"><div class="r8-admin-section-head"><div><strong>ACTIVIDAD DE CARRERAS</strong><small>Las 5 carreras actualizadas más recientemente</small></div></div><div class="r8-event-list">${recent.length?recent.map(eventRowHtml).join(""):'<div class="r8-admin-empty">Todavía no hay carreras.</div>'}</div><button type="button" class="r8-admin-open-events militopo-nav-target" data-r8-open-events>VER TODAS</button></section>`;
}
function filteredUsers(){const q=searchKey(state.userQuery.trim().replace(/^@/,""));return state.users.filter(row=>{if(state.roleFilter!=="all"&&userRole(row)!==state.roleFilter)return false;if(!q)return true;return [row.displayName,row.username,row.usernameKey,row.email].some(value=>searchKey(value).includes(q))})}
function userRoleCounts(){const counts={runner:0,organizer:0,super_admin:0};state.users.forEach(row=>counts[userRole(row)]++);return counts}
const badges={
  runner:['Corredor','<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="16" cy="4" r="1.65" fill="currentColor"/><path d="m5 10 4-4 5 2-3 6 5 2-2 6M4 19l4-1 3-4m3-6 3 4 4-1" stroke-width="2.25"/></svg>'],
  organizer:['Organizador','<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 22V3m0 1c5-5 9 4 15-1v11c-6 5-10-4-15 1z" fill="currentColor" fill-opacity=".24"/><path d="m9 9 2 2 5-4"/></svg>'],
  super_admin:['Súper admin','<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16 2 6l6 4 4-7 4 7 6-4-2 10H4Z" fill="currentColor" fill-opacity=".32"/><path d="M5 20h14"/></svg>']
};
function renderUserSummary(){
  const counts=userRoleCounts();
  const chips=[["all","Total",state.users.length],["runner","Corredores",counts.runner],["organizer","Organizadores",counts.organizer],["super_admin","Súper admin",counts.super_admin]];
  return `<div class="mt75-filters" role="group" aria-label="Filtrar usuarios por rol">${chips.map(([key,label,count])=>`<button type="button" data-r8-user-chip="${key}" data-badge="${key}" aria-pressed="${state.roleFilter===key}">${badges[key]?.[1]||'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 8.5 3v6q0 7-8.5 11Q3.5 18 3.5 11V5z" fill="currentColor" fill-opacity=".18"/><circle cx="12" cy="9" r="2.4" fill="currentColor" fill-opacity=".6"/><path d="M8 15q4-5 8 0"/></svg>'}<strong>${count}</strong><span>${label}</span></button>`).join("")}</div>`;
}
function userRowHtml(row){
  const role=userRole(row),self=row.uid===state.auth?.uid,uid=esc(row.uid);
  const username=String(row.usernameKey||row.username||"").replace(/^@/,"");
  const display=String(row.displayName||username||row.email||"Usuario");
  const secondary=username?`@${username}`:String(row.email||"");
  const [label,art]=badges[role];
  return `<article class="mt75-person" data-r8-user-row="${uid}" data-badge="${role}">
    <button type="button" class="mt75-photo" data-r8-list-photo="${uid}" aria-label="Ver foto de ${esc(display)}">${profilePhoto(row.photoURL,role,"r8-user-avatar")}</button>
    <button type="button" class="mt75-open" data-r8-user-view="${uid}" aria-label="Abrir ficha de ${esc(display)} · ${label}">
      <strong>${esc(display)}${self?' <em>· Tú</em>':""}</strong>
      ${secondary?`<span>${esc(secondary)}</span>`:""}
    </button>
    <button type="button" class="mt75-badge" data-r8-role-editor ${self?'disabled aria-label="Tu rol actual, '+label+'"':'aria-expanded="false" aria-label="Cambiar rol de '+esc(display)+', '+label+'"'}>${art}<span>${label}</span>${self?"":'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'}</button>
    ${self?"":`<button type="button" class="mt75-chat" data-support-user="${uid}" aria-label="Chat con ${esc(display)}"><svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16q2 0 2 2v10q0 2-2 2h-9l-6 4v-4q-3 0-3-2V6q0-2 2-2Z" fill="currentColor" fill-opacity=".16"/><path d="M7 9h10m-10 4h6"/></svg></button>
    <div class="mt75-edit" hidden>
      <select data-r8-role aria-label="Nuevo rol de ${esc(display)}">${Object.entries(badges).map(([key,[name]])=>`<option value="${key}" ${key===role?"selected":""}>${name}</option>`).join("")}</select>
      <button type="button" data-r8-apply-role disabled>Aplicar</button>
    </div>`}
  </article>`;
}
function renderUserDetail(){
  const uid=state.selectedUserId;
  const row=uid&&state.users.find(item=>item.uid===uid);
  if(!row)return "";
  const d=state.userDetailLoading||state.userDetailError?null:state.userDetail;
  const account=d?.account,profile=d?.profile||{},runner=d?.runner||{},org=d?.organizer||{};
  const self=uid===state.auth?.uid;
  const role=cleanRole(account?.role||userRole(row));
  const username=String(profile.username||row.usernameKey||row.username||"").replace(/^@/,"");
  const display=profile.displayName||row.displayName||username||row.email||"Usuario";
  const photo=profile.photoURL||account?.photoURL||row.photoURL||"";
  const identity=`<section class="mp79-id">
    <button type="button" class="mp79-photo" data-r8-profile-photo-action="${esc(uid)}" aria-label="${self?"Ver o cambiar mi foto":"Ver foto de perfil"}">
      ${photo?`<img alt="" src="${esc(photo)}" referrerpolicy="no-referrer">`:icon("user")}
    </button>
    <div><h3>${esc(display)}</h3><span>${username?"@"+esc(username):"Sin nombre de usuario"}</span></div>
    <div class="mp79-badges">
      <span data-badge="${role}">${badges[role][1]}${esc(badges[role][0])}</span>
      ${account?`<span data-tone="${account.disabled?"coral":"mint"}">${icon(account.disabled?"lock":"shield")}${account.disabled?"Bloqueada":"Activa"}</span>`:""}
    </div>
    ${self?"":`<button class="mp79-contact" type="button" data-support-user="${esc(uid)}">${icon("message")} Mensaje privado</button>`}
  </section>`;
  const frame=body=>`<section class="r8-user-profile-full mp79" data-r8-user-detail-card aria-label="Perfil de usuario">
    <div class="mp79-head"><div><small>MILITOPO</small><h2>Perfil de usuario</h2></div>
      <button type="button" data-r8-close-user-detail aria-label="Cerrar perfil">${icon("close")}</button>
    </div>
    <div class="mp79-scroll"><div class="mp79-body">${identity}${body}
      ${self?"":`<div class="mp79-admin"><button type="button" data-r8-delete="${esc(uid)}">${icon("trash")} Eliminar cuenta</button></div>`}
    </div></div></section>`;
  if(state.userDetailLoading)return frame(`<div class="mp79-empty" role="status">${icon("activity")} Cargando actividad…</div>`);
  if(state.userDetailError||!d)return frame(`<div class="mp79-empty" role="alert">${icon("alert")}${esc(state.userDetailError||"Ficha no disponible.")}</div>`);
  const num=n=>Math.max(0,Number(n)||0);
  const title=(symbol,text)=>`<h4>${icon(symbol)}${esc(text)}</h4>`;
  const stat=(symbol,label,value,tone,status="")=>`<div data-tone="${tone}"${status?` data-status="${status}"`:""}>
      ${icon(symbol)}<strong>${esc(value)}</strong><span>${esc(label)}</span></div>`;
  const dateRow=(symbol,label,value,short=false)=>{
    const ms=tsMs(value);
    return ms?`<div class="mp79-date">${icon(symbol)}<span>${label}</span><b>${esc(short?formatDateOnly(ms):formatDate(ms))}</b></div>`:"";
  };
  const verified=account?.emailVerified===true;
  const contact=`<section class="mp79-card">
      ${title("mail","Cuenta")}
      <div class="mp79-email">${esc(account?.email||row.email||"Sin correo")}</div>
      <div class="mp79-verification" data-tone="${verified?"mint":"gold"}">${icon(verified?"check":"alert")}${verified?"Correo verificado":"Verificación pendiente"}</div>
      ${dateRow("calendar","Registro",account?.creationTimeMs||profile.createdAtMs,true)}
      ${dateRow("clock","Último acceso",account?.lastSignInTimeMs)}
      ${dateRow("refresh","Actualización del perfil",profile.updatedAtMs)}
    </section>`;
  const starts=num(runner.started),finishes=num(runner.finished),hits=num(runner.controlDetectedCount);
  const rate=starts?Math.round(finishes*100/starts):null;
  const last=runner.lastRace;
  const lastMs=tsMs(last?.atMs);
  const lastResult=last?.status==="incomplete"?"Incompleta":last?.status==="finished"?"Finalizada":last?.status==="not_started"?"No salió":"Sin estado";
  const hasRuns=num(runner.participations)>0||starts>0||num(runner.trackDistanceM)>0;
  const activity=hasRuns?`<section class="mp79-card">
    ${title("activity","Actividad como corredor")}
    ${rate===null?'<div class="mp79-no-start">Sin salidas registradas</div>':`<div class="mp79-rate"><b>${rate}%</b><span>Finalizadas · ${finishes} de ${starts} salidas</span></div>
      <div class="mp79-meter" aria-hidden="true"><i style="width:${Math.min(100,rate)}%"></i></div>`}
    <div class="mp79-stats">
      ${stat("race","Participaciones",num(runner.participations),"blue")}
      ${stat("alert","No salió",num(runner.notStarted),"lilac")}
      ${stat("route","Distancia GPS",formatKm(runner.trackDistanceM),"mint")}
      ${stat("mountain","Desnivel positivo",num(runner.positiveM).toLocaleString("es-ES",{maximumFractionDigits:0})+" m","blue")}
      ${stat("target","Controles",hits,"gold")}
      ${stat("activity","Controles por salida",starts?(hits/starts).toLocaleString("es-ES",{maximumFractionDigits:1}):"—","mint")}
      ${stat("discard","Descartes",num(runner.discardedControlCount),"coral")}
      ${stat("flag","Incompletas",num(runner.incomplete),"lilac")}
    </div>
    <div class="mp79-date">${icon("penalty")}<span>Penalización acumulada</span><b>${esc(formatPenalty(runner.penaltyMs))}</b></div>
    ${last?.eventName?`<div class="mp79-last"><small>Última participación</small><strong>${esc(last.eventName)}</strong><span>${lastResult}${lastMs?" · "+esc(formatDate(lastMs)):""}</span></div>`:""}
  </section>`:`<section class="mp79-empty">${icon("route")}<div><strong>Como corredor</strong><span>Sin participaciones registradas</span></div></section>`;
  const organization=num(org.total)>0||role!=="runner"?`<section class="mp79-card">
    ${title("flag","Actividad como organizador")}
    <div class="mp79-stats">
      ${stat("race","Creadas",num(org.total),"blue")}
      ${stat("activity","En directo",num(org.live),"mint","live")}
      ${stat("flag","Publicadas",num(org.published),"gold","published")}
      ${stat("target","Preparadas",num(org.prepared),"blue","prepared")}
      ${stat("draft","Borradores",num(org.draft),"lilac","draft")}
      ${stat("check","Cerradas",num(org.finished)+num(org.archived),"coral","finished")}
    </div>
  </section>`:"";
  return frame(contact+(role==="runner"?activity+organization:organization+activity));
}

function renderUsers(){
  const view=$("[data-r8-view='users']",ensureUi());if(!view)return;
  state.overlay?.classList.toggle("has-user-profile",Boolean(state.selectedUserId));
  const rows=filteredUsers(),visible=rows.slice(0,state.usersVisible),remaining=Math.max(0,rows.length-visible.length);
  view.innerHTML=`${renderUserSummary()}<div class="mt75-search">
    <label><svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></svg><input type="search" value="${esc(state.userQuery)}" data-r8-user-search placeholder="Nombre, @usuario o correo" aria-label="Buscar usuarios" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <button type="button" data-r8-refresh aria-label="Actualizar usuarios y carreras"><svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6v5h-5m5-1a8 8 0 1 0-1 6"/></svg></button>
    </div><div class="mt75-directory">${visible.length?visible.map(userRowHtml).join(""):'<div class="r8-admin-empty">No hay usuarios que coincidan con el filtro.</div>'}</div>${remaining?`<div class="r8-load-more-wrap"><button type="button" class="r8-load-more" data-r8-user-load-more><span>CARGAR MÁS USUARIOS</span><small>${Math.min(USER_PAGE_SIZE,remaining)} de ${remaining} restantes</small></button></div>`:""}${renderUserDetail()}`;
}
function eventRowHtml(row){
  const participantCount=Math.max(0,Math.trunc(Number(row.participantCount)||0));
  const controlCount=Math.max(0,Math.trunc(Number(row.controlCount)||0));
  const routeCount=Math.max(0,Math.trunc(Number(row.courseSyncedCount)||0));
  const name=esc(row.eventName||row.name||row.eventId||"Carrera");
  const status=esc(eventStatus(row.status));
  return `<button type="button" class="mt78-event militopo-nav-target" data-status="${status}" data-r8-event-detail="${esc(row.eventId)}" aria-haspopup="dialog" aria-expanded="false">
    <span class="mt78-top"><strong>${name}</strong><b>${esc(statusLabel(row.status))}</b><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></span>
    <span class="mt78-owner"><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0"/></svg><span>${esc(ownerLabel(String(row.ownerUid||"")))}</span></span>
    <span class="mt78-facts">
      <span><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0"/></svg>${participantCount} ${participantCount===1?"plaza":"plazas"}</span><span><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22V4c5-5 9 4 15-1v11c-6 5-10-4-15 1"/></svg>${controlCount} ${controlCount===1?"baliza":"balizas"}</span><span><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M7 6h9a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h9M7 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0m14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0"/></svg>${routeCount} ${routeCount===1?"recorrido":"recorridos"}</span>
    </span>
    <small><span>${esc(row.eventId||"")}</span><span>Actualizada · ${esc(formatDate(row.updatedAt||row.createdAt))}</span></small>
  </button>`;
}
// Supervisión de una carrera. La consulta nunca cambia el evento de trabajo.
let desk=null;
const deskTabs=[["Resumen","activity"],["Recorridos","route"],["Resultados","clock"],["Clasificación","trophy"]];
const numeric=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
const decimal80=n=>n.toLocaleString("es-ES",{maximumFractionDigits:2});
function clock80(ms){
  if(!numeric(ms))return "—";
  const sec=Math.floor(ms/1000);
  return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,"0")).join(":");
}
function stat80(symbol,name,value){
  return `<div class="d80-stat">${icon(symbol)}<strong>${esc(value??"—")}</strong><span>${esc(name)}</span></div>`;
}
const note80=t=>`<p class="d80-note">${esc(t)}</p>`;
const keys80=items=>`<dl>${items.filter(([,v])=>v!=null&&v!=="").map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
const active80=d=>desk===d&&d.epoch===sessionEpoch&&isSuperAdmin();
function done80(){
  const d=desk;if(!d)return;
  desk=null;
  if(d.helpOpen)document.getElementById("mtGuide")?.close();
  d.trigger?.setAttribute("aria-expanded","false");
  if(d.el.open)d.el.close();
  d.el.remove();
}
function openDesk80(trigger){
  const id=trigger.dataset.r8EventDetail;
  const row=state.events.find(item=>item.eventId===id);
  if(!isSuperAdmin()||!row||!id||id.includes("/")||trigger.disabled)return;
  done80();
  const el=document.createElement("dialog");
  el.id="mt80RaceDesk";el.setAttribute("aria-labelledby","d80-name");
  const d=desk={el,trigger,id,row,epoch:sessionEpoch,tab:0,route:"",query:"",limit:30,serial:0};
  trigger.setAttribute("aria-expanded","true");
  el.innerHTML=`<div class="d80-head"><div><small>Supervisión de carrera</small><h2 id="d80-name"></h2></div>
    <button type="button" data-finish aria-label="Cerrar ficha de supervisión" autofocus>${icon("close")}</button></div>
    <nav aria-label="Secciones de la carrera">${deskTabs.map(([name,s],i)=>`<button type="button" data-page="${i}">${icon(s)}${name}</button>`).join("")}</nav>
    <div class="d80-body" tabindex="0"></div>
    <div class="d80-actions"><button type="button" data-go="reuse">${icon("refresh")} Reutilizar</button><button type="button" data-go="open">${icon("race")} Abrir carrera</button></div>`;
  el.addEventListener("close",()=>{if(desk===d)done80()});
  el.addEventListener("click",e=>{
    if(!active80(d))return;
    const b=e.target.closest("button");if(!b||b.disabled)return;
    const a=b.dataset;
    if("finish" in a)return done80();
    if(a.go){
      const home=globalThis.MILITOPO_PREMIUM?.get?.("organizer-home");
      if(!home?.loadSupervised){$(".d80-body",el).innerHTML=note80("El centro de carreras todavía está cargando. Vuelve a intentarlo.");return}
      const reuse=a.go==="reuse";
      if(reuse&&eventStatus(d.row.status)==="live")return;
      done80();
      if(!state.overlay?.classList.contains("r8-embedded"))close();
      const trigger=d.trigger;
      if(trigger.isConnected){
        trigger.setAttribute("aria-busy","true");
        trigger.disabled=true;
      }
      Promise.resolve(home.loadSupervised(id,reuse)).finally(()=>{
        if(trigger.isConnected){trigger.removeAttribute("aria-busy");trigger.disabled=false}
      });
      return;
    }
    if("help" in a){
      d.helpOpen=true;
      openGuide({topic:"supervision",origin:b,getServices:services,valid:()=>active80(d)&&el.open});
      document.getElementById("mtGuide")?.addEventListener("close",()=>{d.helpOpen=false},{once:true});
      return;
    }
    if("retry" in a){void readDesk80(d);return}
    if("more" in a){d.limit+=30;paintRanks80(d);return}
    if("page" in a){
      d.tab=Number(a.page);
      if("route" in a){d.route=a.route;d.query=""}
      d.limit=30;
      showDesk80(d);$(".d80-body",el).scrollTop=0;
    }
  });
  el.addEventListener("change",e=>{
    if(!active80(d)||!e.target.matches("[data-filter]"))return;
    d.route=e.target.value;d.limit=30;showDesk80(d);
    $("[data-filter]",el)?.focus({preventScroll:true});
  });
  el.addEventListener("input",e=>{
    if(!active80(d)||!e.target.matches("[data-find]"))return;
    d.query=e.target.value;d.limit=30;paintRanks80(d);
  });
  document.body.append(el);
  el.showModal();
  void readDesk80(d);
}
async function readDesk80(d){
  const request=++d.serial,valid=()=>active80(d)&&request===d.serial;
  Object.assign(d,{loading:true,error:"",data:null,courses:null,courseError:false,fetching:false,route:"",query:"",limit:30});
  showDesk80(d);
  try{
    const svc=await services();if(!valid())return;
    const snap=await getDocFromServer(doc(svc.firestore,"events",d.id));
    if(!valid())return;
    const row=snap.exists()?snap.data():null;
    if(!row||snap.id!==d.id||(row.eventId&&row.eventId!==d.id)||(row.kind||"orientation")!=="orientation")throw Error("event");
    d.row={...row,eventId:d.id};
    $("[data-go=reuse]",d.el).disabled=eventStatus(row.status)==="live";
    if(["live","finished"].includes(eventStatus(row.status))){
      const {data}=await svc.callable("getEventClassification",{eventId:d.id,clientVersion:"2.1.82"});
      if(!valid())return;
      if(data?.event?.eventId!==d.id||!Array.isArray(data.general)||!data.byRoute)throw Error("classification");
      d.data=data;
      d.row.status=data.event.status||row.status;
    }
  }catch(err){
    if(!valid())return;
    d.error=String(err?.code).includes("permission")?"Sin permiso para consultar esta carrera.":"No se pudo actualizar la ficha completa. Comprueba la conexión y vuelve a intentarlo.";
  }
  if(valid()){d.loading=false;showDesk80(d)}
}
async function readCourses80(d){
  const serial=d.serial;
  d.fetching=true;
  try{
    const svc=await services();
    if(!active80(d)||serial!==d.serial)return;
    const docs=await getDocsFromServer(collection(svc.firestore,"events",d.id,"courses"));
    if(!active80(d)||serial!==d.serial)return;
    const rows=[];
    docs.forEach(s=>{const r=s.data();rows.push({...r,routeId:String(r.routeId||r.courseId||s.id)})});
    d.courses=rows.sort((a,b)=>a.routeId.localeCompare(b.routeId,"es",{numeric:true}));
  }catch(err){if(!active80(d)||serial!==d.serial)return;d.courseError=true}
  d.fetching=false;
  if(d.tab===1)showDesk80(d);
}
function measurements80(rows,event){
  return measures(rows.map(r=>({...r,courseFormat:event.courseFormat,punchMethod:event.punchMethod})));
}
function totals80(rows,event,stats=measurements80(rows,event)){
  const done=stats.finished,partial=stats.starts-done,absent=rows.length-stats.starts;
  return `<div class="d80-box"><div class="d80-line"><h3>Finalizadas</h3><strong>${stats.rate}</strong></div>
    <div class="d80-meter" aria-hidden="true"><i style="width:${stats.starts?100*done/stats.starts:0}%"></i></div>
    ${note80(`${done} de ${stats.starts} salidas registradas`)}
    <div class="d80-split"><span>${done} completadas</span><span>${partial} incompletas</span><span>${absent} ${event.provisional?"sin resultado":"sin salida"}</span></div></div>`;
}
function overview80(d){
  const r=d.row,owner=state.users.find(u=>u.uid===r.ownerUid);
  const items=[["Creada",formatDate(r.createdAt)],["Actualizada",formatDate(r.updatedAt||r.createdAt)],["Escala",r.planScale?`1:${Number(r.planScale).toLocaleString("es-ES")}`:null],["Equidistancia",r.planEquidistanceM?`${r.planEquidistanceM} m`:null],["Reutilización máx. por baliza",r.maxControlReuse],["Revisión de resultados",d.data?.event.resultsRevision||null]];
  return `<div class="d80-box"><div class="d80-line"><span>${esc(d.id)}</span><b>${esc(statusLabel(r.status))}</b></div>
    <h3>${icon("user")}${esc(ownerLabel(r.ownerUid))}</h3>${owner?.email?note80(owner.email):""}
    <div class="d80-mode">${modeBadges(r)}</div></div>
    <div class="d80-grid">${stat80("user","Plazas previstas",r.participantCount)}${stat80("target","Balizas",r.controlCount)}${stat80("route","Recorridos",r.courseSyncedCount)}${stat80("flag","Balizas por recorrido",r.controlsPerRoute)}</div>
    ${d.data?.general.length?totals80(d.data.general,d.data.event):""}
    <div class="d80-box"><h3>${icon("calendar")} Datos de la carrera</h3>${keys80(items)}</div>`;
}
function courses80(d){
  const routes=new Map((d.courses||[]).map(r=>[r.routeId,r]));
  for(const r of d.data?.routes||[])routes.set(r.routeId,{...routes.get(r.routeId),...r});
  const list=[...routes.values()];
  const linear=(d.row.courseFormat||d.data?.event.courseFormat)==="linear";
  return (d.courseError?note80("No se pudo leer el diseño. Actualiza para volver a intentarlo."):"")+
    (list.length?list.map(r=>{
      const points=(Array.isArray(r.points)?r.points:[]).filter(p=>!["START","FINISH","SALIDA","LLEGADA"].includes(String(p).toUpperCase()));
      const km=r.routeDistanceKm??r.metrics?.distanceKm,up=r.routePositiveM??r.metrics?.positiveM;
      const stats=[["Balizas",r.routeControlCount??(r.points?points.length:null)],["Participantes",r.participantCount],["Finalizadas",r.finishedCount]];
      if(linear)stats.push(["Distancia",numeric(km)?decimal80(km)+" km":null],["Desnivel +",numeric(up)?decimal80(up)+" m":null],["Desnivel −",numeric(r.metrics?.negativeM)?decimal80(r.metrics.negativeM)+" m":null],["Tramo más largo",numeric(r.metrics?.longestKm)?decimal80(r.metrics.longestKm)+" km":null],["Dificultad",r.routeDifficulty||r.metrics?.difficulty]);
      return `<div class="d80-box"><h3>${icon("route")} ${esc(r.routeId)}</h3>${keys80(stats)}
       ${points.length?`<details><summary>Balizas del diseño</summary><p>${points.map(esc).join(" · ")}</p></details>`:""}
       ${r.participantCount?`<button type="button" data-page="3" data-route="${esc(r.routeId)}">${icon("trophy")} Ver clasificación</button>`:""}</div>`;
    }).join(""):d.courseError?"":note80("Aún no hay recorridos sincronizados."));
}
function resultStats80(rows,event){
  const stats=measurements80(rows,event);
  const times=rows.filter(r=>r.status==="finished"&&numeric(r.officialDurationMs)).map(r=>r.officialDurationMs).sort((a,b)=>a-b);
  const count=times.length,mid=Math.floor(count/2),canTime=!event.byRouteOnly||Boolean(rows[0]?.routeId)&&rows.every(r=>r.routeId===rows[0].routeId);
  const items=[];
  if(count&&canTime){
    items.push(["Mejor tiempo",clock80(times[0])],["Tiempo medio",clock80(times.reduce((a,b)=>a+b,0)/count)],["Mediana",clock80((times[mid]+times[Math.floor((count-1)/2)])/2)],["Último tiempo",clock80(times[count-1])]);
  }
  const metrics=[];
  if(event.punchMethod==="classic"){
    metrics.push(["check","Tarjetas válidas",rows.filter(r=>r.classicOutcome==="valid").length],["alert","Tarjetas incorrectas",rows.filter(r=>r.classicOutcome==="invalid").length]);
  }
  if(stats.expected)metrics.push(["target","Controles detectados",stats.detected+" / "+stats.expected]);
  if(stats.gps)metrics.push(["route","GPS guardado · "+stats.gps+" trazas",decimal80(stats.km)+" km"]);
  if(stats.timed)metrics.push(["penalty","Penalización total",clock80(stats.penalty)]);
  if(stats.discards)metrics.push(["discard","Descartados",stats.discarded]);
  if(stats.scores)metrics.push(["trophy","Puntos netos · finalistas",stats.net+" / "+stats.max],["penalty","Descuento en puntos",stats.loss]);
  const warnings=rows.filter(r=>r.syncWarning).length;
  return totals80(rows,event,stats)+(metrics.length?`<div class="d80-grid">${metrics.map(x=>stat80(...x)).join("")}</div>`:"")+
    (items.length?`<div class="d80-box"><h3>${icon("clock")} Tiempos oficiales</h3>${note80("Finalistas con tiempo · "+count)}${keys80(items)}</div>`:!canTime?note80("Selecciona un recorrido para comparar los tiempos."):"")+
    (warnings?note80(`Resultados con aviso de sincronización · ${warnings}`):"");
}
function rows80(d){
  return d.route?(Object.hasOwn(d.data.byRoute,d.route)?d.data.byRoute[d.route]:[]):d.data.general;
}
function ranking80(d){
  const q=searchKey(d.query.trim().replace(/^@/,""));
  const rows=rows80(d).filter(r=>!q||[r.displayName,r.username,r.participantId,r.routeId].some(v=>searchKey(v).includes(q)));
  const e=d.data.event;
  return note80(rows.length+" resultados") + rows.slice(0,d.limit).map(r=>{
    const absent=r.status==="not_started",classic=e.punchMethod==="classic",score=e.courseFormat==="score";
    const rank=!d.route&&e.byRouteOnly?null:r.rank;
    const label=absent&&e.provisional?"Sin resultado":resultLabel(r);
    const name=r.displayName||(r.username?"@"+r.username:r.participantId)||"Participante";
    const details=[["Usuario",r.username?"@"+r.username:null],["Dorsal / ID",r.participantId],["Recorrido",r.routeId]];
    if(!absent){
      details.push(["Salida",r.startedAtMs?formatDate(r.startedAtMs):null],["Llegada",r.finishedAtMs?formatDate(r.finishedAtMs):null],["Tiempo real",clock80(r.durationMs)],["Tiempo oficial",clock80(r.officialDurationMs)]);
      if(rank!=null&&!score&&r.gapToLeaderMs>0)details.push(["Al líder","+"+clock80(r.gapToLeaderMs)]);
      if(score&&r.score)details.push(["Aciertos",r.score.hits],["Puntos brutos",r.score.gross],["Límite",numeric(r.score.minutes)?r.score.minutes+" min":null],["Demora",numeric(r.score.late)?r.score.late+" min":null],["Descuento",r.score.deduction],["Puntos netos",r.score.net]);
      if(!score&&!classic)details.push(["Penalización",clock80(r.penaltyMs)],["Pendientes",r.pendingControlCount],["Descartados",r.discardedControlCount]);
      if(r.controlExpectedCount>0)details.push(["Controles",r.controlDetectedCount+" / "+r.controlExpectedCount]);
      if(!classic&&r.trackDistanceM>0)details.push(["GPS guardado",decimal80(r.trackDistanceM/1000)+" km"]);
      if(r.syncWarning)details.push(["Sincronización","Revisar"]);
    }
    const value=!absent&&score&&numeric(r.score?.net)?r.score.net+" pts":clock80(r.officialDurationMs);
    return `<details class="d80-runner"><summary><b>${rank==null?"—":esc(rank)+"º"}</b><span>${esc(name)}<small>${esc([r.routeId,label].filter(Boolean).join(" · "))}</small></span><strong>${esc(value)}</strong>${icon("back")}</summary>${keys80(details)}</details>`;
  }).join("")+(rows.length>d.limit?'<button type="button" data-more>Mostrar más</button>':"");
}
function paintRanks80(d){$("[data-ranking]",d.el).innerHTML=ranking80(d)}
function pane80(d){
  if(d.tab===0)return overview80(d);
  if(d.loading||d.error)return "";
  if(d.tab===1){
    if(d.courses===null&&!d.courseError){
      if(!d.fetching)void readCourses80(d);
      return note80("Consultando recorridos…");
    }
    return courses80(d);
  }
  if(!d.data)return note80("Los resultados aparecerán cuando haya registros de carrera.");
  if(!d.data.general.length)return note80("Aún no hay resultados para esta carrera.");
  const e=d.data.event;
  const routes=Object.keys(d.data.byRoute);
  return (routes.length?`<select data-filter aria-label="Filtrar por recorrido"><option value="">General</option>${routes.map(id=>`<option value="${esc(id)}" ${id===d.route?"selected":""}>${esc(id)}</option>`).join("")}</select>`:"")+
    (d.tab===2?resultStats80(rows80(d),e):
      note80(rankExplanation(e,!d.route))+`<input data-find type="search" aria-label="Buscar en la clasificación" placeholder="Nombre, usuario o dorsal" value="${esc(d.query)}"><div data-ranking>${ranking80(d)}</div>`);
}
function showDesk80(d){
  const el=d.el;
  el.dataset.status=eventStatus(d.row.status);
  $("#d80-name",el).textContent=d.row.eventName||d.row.name||d.id;
  el.querySelectorAll("[data-page]").forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset.page)===d.tab)));
  const live=el.dataset.status==="live";
  $("[data-go=reuse]",el).disabled=live;
  const status=d.loading?"Consultando carrera…":d.error||(!d.data?"Ficha de supervisión":d.data.event.provisional?"Resultados provisionales":d.data.general.length?"Resultados oficiales":"Sin resultados");
  $(".d80-body",el).innerHTML=`<div class="d80-line"><span role="status">${esc(status)}</span>
    <button type="button" data-help aria-label="Ayuda de supervisión">${icon("help")}</button>
    <button type="button" data-retry aria-label="Actualizar ficha" ${d.loading?"disabled":""}>${icon("refresh")}</button></div>`+
    (live?note80("Reutilizar se habilita al finalizar la carrera."):"")+pane80(d);
}

function eventCounts(rows=state.events){const counts=Object.fromEntries(statusKeys.map(key=>[key,0]));rows.forEach(row=>{const key=eventStatus(row.status);if(key in counts)counts[key]++});return counts}
function filteredEvents(){
  const q=searchKey(state.eventQuery.trim());
  return state.events.slice().filter(row=>{
    if(state.eventStatusFilter!=="all"&&eventStatus(row.status)!==state.eventStatusFilter)return false;
    if(!q)return true;
    const owner=ownerLabel(String(row.ownerUid||""));
    return [row.eventName,row.name,row.eventId,owner,row.ownerUid,statusLabel(row.status)].some(value=>searchKey(value).includes(q));
  }).sort((a,b)=>tsMs(b.updatedAt)-tsMs(a.updatedAt));
}
function renderEventSummary(){
  const counts=eventCounts();
  const selected=state.eventStatusFilter==="finished"?"closed":state.eventStatusFilter;
  const filters=[
    ["all","Total",state.events.length,'<svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/></svg>'],["draft","Borrador",counts.draft,'<svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l5-1L21 7l-4-4L5 15zM14 6l4 4"/></svg>'],
    ["prepared","Preparado",counts.prepared,'<svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M20 5v15H4V5h4m8 0h4M8 3h8v4H8zM8 13l3 3 5-6"/></svg>'],["published","Publicado",counts.published,'<svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-8-7 18-3-7zM11 14 21 3"/></svg>'],
    ["live","En directo",counts.live,'<svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M8 7a6.6 6.6 0 0 0 0 10m8-10a6.6 6.6 0 0 1 0 10M5 4a11 11 0 0 0 0 16M19 4a11 11 0 0 1 0 16"/></svg>'],["closed","Cerradas",counts.finished,'<svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3.5 3.5 6.5-7"/></svg>']
  ];
  return `<div class="mt78-summary" role="group" aria-label="Filtrar por estado">${filters.map(([id,label,n,icon])=>
    `<button type="button" data-r8-event-chip="${id}" data-status="${id}" aria-pressed="${selected===id}">${icon}<strong>${n||0}</strong><span>${label}</span></button>`).join("")}</div>`;
}
function renderEvents(){
  const view=$("[data-r8-view='events']",ensureUi());if(!view)return;
  let rows=filteredEvents();
  if(state.eventStatusFilter==="closed")rows=state.events.slice().filter(row=>eventStatus(row.status)==="finished").filter(row=>{const q=searchKey(state.eventQuery.trim());if(!q)return true;return [row.eventName,row.name,row.eventId,ownerLabel(String(row.ownerUid||"")),row.ownerUid].some(value=>searchKey(value).includes(q))}).sort((a,b)=>tsMs(b.updatedAt)-tsMs(a.updatedAt));
  const visible=rows.slice(0,state.eventsVisible);const remaining=Math.max(0,rows.length-visible.length);
  const statusOptions=[["all","TODOS LOS ESTADOS"],["draft","BORRADOR"],["prepared","PREPARADO"],["published","PUBLICADO"],["live","EN DIRECTO"],["closed","CERRADAS"],["finished","FINALIZADO"]];
  view.innerHTML=`${renderEventSummary()}<div class="mt78-search"><label><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6"/></svg><input type="search" value="${esc(state.eventQuery)}" data-r8-event-search placeholder="Carrera, ID u organizador" aria-label="Buscar carreras"></label><label><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h8m4 0h6M3 17h3m4 0h11M15 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0"/></svg><select data-r8-event-status aria-label="Filtrar carreras por estado">${statusOptions.map(([key,label])=>`<option value="${key}" ${state.eventStatusFilter===key?"selected":""}>${label}</option>`).join("")}</select></label></div><section class="r8-admin-section"><div class="r8-admin-section-head"><div><strong>Supervisión global</strong><small>${rows.length===state.events.length?`${rows.length} carreras accesibles como súper administrador`:`${rows.length} de ${state.events.length} carreras coinciden con el filtro`}</small></div><button type="button" class="r8-admin-open-events militopo-nav-target" data-r8-open-organizer-center>Cargar carrera <svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></button></div><div class="r8-event-list">${visible.length?visible.map(eventRowHtml).join(""):'<div class="r8-admin-empty">No hay carreras que coincidan con la búsqueda o el filtro.</div>'}</div>${remaining?`<div class="r8-load-more-wrap"><button type="button" class="r8-load-more" data-r8-load-more><span>CARGAR MÁS</span><small>${Math.min(EVENT_PAGE_SIZE,remaining)} de ${remaining} restantes</small></button></div>`:""}</section>`;
}
function render(){if(!state.overlay)return;if(state.tab==="summary")renderSummary();else if(state.tab==="users")renderUsers();else renderEvents()}
async function services(){if(state.services)return state.services;if(!globalThis.MILITOPO_V2?.firebase)throw new Error("Backend de MILITOPO no disponible.");state.services=await globalThis.MILITOPO_V2.firebase();return state.services}
async function loadAccounts(svc, epoch) {
  const rows=[];
  let pageToken=null;
  do {
    const {data}=await svc.callable("listAdminAccounts",{pageToken});
    if(epoch!==sessionEpoch)return [];
    rows.push(...data.users);
    pageToken=data.nextPageToken;
  } while(pageToken);
  return rows;
}

async function refresh(){
  if(state.loading)return;if(!isSuperAdmin()){setStatus("Acceso reservado a SÚPER ADMINISTRADOR.",true);return}
  const epoch=sessionEpoch;state.loading=true;setStatus("Actualizando usuarios y carreras…");
  try{
    const svc=await services();const [users,eventsSnap]=await Promise.all([loadAccounts(svc,epoch),getDocs(collection(svc.firestore,"events"))]);
    if(epoch!==sessionEpoch)return;
    state.users=users;
    state.events=[];eventsSnap.forEach(doc=>{const data=doc.data()||{};if(String(data.kind||"orientation")!=="orientation")return;if(!data.eventId||data.eventId===doc.id)state.events.push({...data,eventId:doc.id})});
    state.users.sort((a,b)=>String(a.displayName||a.email||a.uid).localeCompare(String(b.displayName||b.email||b.uid),"es"));
    setStatus(`Actualizado · ${state.users.length} usuarios · ${state.events.length} carreras`);render();
  }catch(error){if(epoch!==sessionEpoch)return;console.error("[MILITOPO R8]",error);setStatus(`No se pudo cargar administración: ${String(error?.message||error)}`,true)}finally{if(epoch===sessionEpoch)state.loading=false}
}
async function applyRole(button){
  const row=button.closest("[data-r8-user-row]");if(!row)return;const uid=row.dataset.r8UserRow,select=$("[data-r8-role]",row),role=cleanRole(select?.value);const user=state.users.find(item=>item.uid===uid);if(!user||uid===state.auth?.uid)return;
  const epoch=sessionEpoch,expectedRole=userRole(user);if(expectedRole===role)return;
  const name=user.displayName||user.email||uid;const question=`Cambiar el rol de ${name} a ${roleLabel(role)}.\n\nEste cambio modifica sus permisos de MILITOPO.`;let accepted=true;
  if(typeof globalThis.MILITOPO_CONFIRM==="function")accepted=await globalThis.MILITOPO_CONFIRM(question,{title:"CAMBIAR ROL",confirmText:"APLICAR ROL"});else accepted=window.confirm(question);if(!accepted||epoch!==sessionEpoch)return;
  button.disabled=true;setStatus(`Aplicando rol ${roleLabel(role)}…`);
  try{const svc=await services();await svc.callable("setUserRole",{uid,role,expectedRole});if(epoch!==sessionEpoch)return;user.role=role;if(state.selectedUserId===uid&&state.userDetail?.account)state.userDetail.account.role=role;setStatus(`Rol actualizado: ${name} · ${roleLabel(role)}`);render()}catch(error){if(epoch!==sessionEpoch)return;console.error("[MILITOPO R8 role]",error);setStatus(`No se pudo cambiar el rol: ${String(error?.message||error)}`,true);button.disabled=false}
}
async function deleteAccount(button) {
  const uid=button.dataset.r8Delete;
  const user=state.users.find(row=>row.uid===uid);
  if(!user||uid===state.auth?.uid||uid!==state.selectedUserId)return;
  const epoch=sessionEpoch;
  const label=user.email||user.username||uid;
  const message=`¿Eliminar definitivamente la cuenta de ${label}? Perderá el acceso y se borrarán su perfil y su foto. Sus carreras y resultados históricos se conservarán.`;
  button.disabled=true;
  try {
    const ok=globalThis.MILITOPO_CONFIRM
      ? await globalThis.MILITOPO_CONFIRM(message,{title:"Eliminar cuenta",confirmText:"Eliminar definitivamente",danger:true})
      : window.confirm(message);
    if(!ok||epoch!==sessionEpoch||uid!==state.selectedUserId)return;
    const svc=await services();
    await svc.callable("deleteAdminAccount",{uid,confirmUid:uid,expectedRole:userRole(user)});
    if(epoch!==sessionEpoch)return;
    state.users=state.users.filter(row=>row.uid!==uid);
    if(state.selectedUserId===uid){state.selectedUserId="";state.userDetail=null;}
    setStatus(`Cuenta eliminada · ${label}`);
    render();
  } catch(error) {
    if(epoch!==sessionEpoch)return;
    state.selectedUserId="";
    setStatus(`No se pudo completar la baja de ${label}. ${error.message||error}`,true);
    render();
  } finally {button.disabled=false;}
}

async function saveOwnProfilePhoto(blob){
  const svc=await services(),user=svc.auth?.currentUser;if(!user||!blob||user.uid!==state.selectedUserId)throw new Error("Solo puedes cambiar tu propia foto.");
  const storageSdk=await import("https://www.gstatic.com/firebasejs/12.19.0/firebase-storage.js"),authSdk=await import("https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js");
  const storage=storageSdk.getStorage(svc.app),target=storageSdk.ref(storage,`avatars/${user.uid}/profile.jpg`);
  await storageSdk.uploadBytes(target,blob,{contentType:"image/jpeg",cacheControl:"public,max-age=3600"});const base=await storageSdk.getDownloadURL(target),photoURL=`${base}${base.includes("?")?"&":"?"}v=${Date.now()}`;
  await authSdk.updateProfile(user,{photoURL});await setDoc(doc(svc.firestore,"users",user.uid),{photoURL,updatedAt:serverTimestamp()},{merge:true});
  const row=state.users.find(item=>item.uid===user.uid);if(row)row.photoURL=photoURL;if(state.userDetail){state.userDetail.profile={...(state.userDetail.profile||{}),photoURL};state.userDetail.account={...(state.userDetail.account||{}),photoURL}}renderUsers();
}
function openSelectedProfilePhoto(uid){
  const row=state.users.find(item=>item.uid===uid);if(!row)return;const detail=uid===state.selectedUserId?state.userDetail:null,photoURL=String(detail?.profile?.photoURL||detail?.account?.photoURL||row.photoURL||""),name=String(row.displayName||row.username||row.email||"Usuario"),canChange=uid===state.auth?.uid;
  if(canChange)openProfilePhotoMenu({photoURL,name,canChange:true,onSave:saveOwnProfilePhoto});
  else openProfilePhotoViewer({photoURL,name});
}
function openListProfilePhoto(uid){
  const row=state.users.find(item=>item.uid===uid);if(!row)return;openProfilePhotoViewer({photoURL:String(row.photoURL||""),name:String(row.displayName||row.username||row.email||"Usuario")});
}
async function openUserDetail(uid){
  uid=String(uid||"").trim();if(!uid)return;
  state.usersScrollTop=$(".r8-admin-body",state.overlay)?.scrollTop||0;
  const ticket=++detailEpoch;
  const current=()=>ticket===detailEpoch&&state.selectedUserId===uid;
  state.selectedUserId=uid;state.userDetail=null;state.userDetailError="";state.userDetailLoading=true;renderUsers();
  setTimeout(()=>{const card=$("[data-r8-user-detail-card]",state.overlay);if(card)card.scrollTop=0},20);
  try{const svc=await services();const result=await svc.callable("getAdminUserOverview",{uid});if(!current())return;state.userDetail=result?.data||null;if(!state.userDetail)throw new Error("La ficha no devolvió datos.");}
  catch(error){if(!current())return;console.error("[MILITOPO R8 user detail]",error);const message=String(error?.message||error||"");state.userDetailError=message.includes("not-found")?"No se encontró esta cuenta.":message.includes("permission")?"No tienes permiso para consultar esta ficha.":"No se pudo cargar la ficha completa. Comprueba que la Function getAdminUserOverview está desplegada.";}
  finally{if(current()){state.userDetailLoading=false;renderUsers();setTimeout(()=>{const card=$("[data-r8-user-detail-card]",state.overlay);if(card)card.scrollTop=0},20)}}
}
function openOrganizerCenter(){
  const home=globalThis.MILITOPO_PREMIUM?.get?.("organizer-home");
  if(!home?.showRaces){toast("El centro de carreras todavía está cargando.");return}
  if(!state.overlay?.classList.contains("r8-embedded"))close();
  home.showRaces();
}
async function contactUser(uid){
  const row=state.users.find(user=>user.uid===uid);
  if(!row||!isSuperAdmin())return;
  try{
    const {openSupport}=await import("./private-support.js?v=2.1.82");
    await openSupport(await services(),{uid,name:row.displayName||row.email||uid,photo:row.photoURL});
  }catch(error){toast(error.message||"No se pudo abrir la conversación.");}
}
function onClick(event){
  const contact=event.target.closest("[data-support-user]");if(contact){void contactUser(contact.dataset.supportUser);return;}
  if(event.target===state.overlay||event.target.closest("[data-r8-close]")){close();return}
  const tab=event.target.closest("[data-r8-tab]");if(tab){setTab(tab.dataset.r8Tab);return}
  if(event.target.closest("[data-r8-refresh]")){refresh();return}
  const userChip=event.target.closest("[data-r8-user-chip]");if(userChip){state.roleFilter=userChip.dataset.r8UserChip||"all";state.usersVisible=USER_PAGE_SIZE;renderUsers();return}
  if(event.target.closest("[data-r8-user-load-more]")){state.usersVisible+=USER_PAGE_SIZE;renderUsers();return}
  const listPhoto=event.target.closest("[data-r8-list-photo]");if(listPhoto){openListProfilePhoto(listPhoto.dataset.r8ListPhoto);return}
  const roleEditor=event.target.closest("[data-r8-role-editor]");
  if(roleEditor){
    if(roleEditor.disabled)return;
    const row=roleEditor.closest("[data-r8-user-row]"),editor=$(".mt75-edit",row);
    if(!editor)return;
    editor.hidden=!editor.hidden;
    roleEditor.setAttribute("aria-expanded",String(!editor.hidden));
    const select=$("[data-r8-role]",editor);
    select.value=row.dataset.badge;
    $("[data-r8-apply-role]",editor).disabled=true;
    return;
  }
  const userView=event.target.closest("[data-r8-user-view]") || (event.target.matches(".mt75-person") && event.target.querySelector("[data-r8-user-view]"));if(userView){openUserDetail(userView.dataset.r8UserView);return}
  const photoAction=event.target.closest("[data-r8-profile-photo-action]");if(photoAction){openSelectedProfilePhoto(photoAction.dataset.r8ProfilePhotoAction);return}
  if(event.target.closest("[data-r8-close-user-detail]")){const previous=state.selectedUserId;state.selectedUserId="";state.userDetail=null;state.userDetailError="";state.userDetailLoading=false;renderUsers();setTimeout(()=>{const body=$(".r8-admin-body",state.overlay);if(body)body.scrollTop=state.usersScrollTop||0;
    state.overlay?.querySelector(`[data-r8-user-view="${CSS.escape(previous)}"]`)?.focus({preventScroll:true})},0);return}
  const del=event.target.closest("[data-r8-delete]");if(del){void deleteAccount(del);return}
  const apply=event.target.closest("[data-r8-apply-role]");if(apply){applyRole(apply);return}
  if(event.target.closest("[data-r8-open-events]")){state.eventStatusFilter="all";setTab("events");return}
  if(event.target.closest("[data-r8-open-users]")){setTab("users");return}
  const summaryFilter=event.target.closest("[data-r8-summary-filter]");if(summaryFilter){state.eventStatusFilter=summaryFilter.dataset.r8SummaryFilter||"all";state.eventQuery="";setTab("events");return}
  if(event.target.closest("[data-r8-open-organizer-center]")){openOrganizerCenter();return}
  const detail=event.target.closest("[data-r8-event-detail]");if(detail){openDesk80(detail);return}
  const chip=event.target.closest("[data-r8-event-chip]");if(chip){const key=chip.dataset.r8EventChip;state.eventStatusFilter=key==="closed"?"closed":key;state.eventsVisible=EVENT_PAGE_SIZE;renderEvents();return}
  if(event.target.closest("[data-r8-load-more]")){state.eventsVisible+=EVENT_PAGE_SIZE;renderEvents();return}
}
function onInput(event){
  if(event.target.matches("[data-r8-user-search]")){state.userQuery=event.target.value;state.usersVisible=USER_PAGE_SIZE;renderUsers();const next=$("[data-r8-user-search]",state.overlay);if(next){next.focus({preventScroll:true});try{next.setSelectionRange(state.userQuery.length,state.userQuery.length)}catch(_){}}return}
  if(event.target.matches("[data-r8-event-search]")){state.eventQuery=event.target.value;state.eventsVisible=EVENT_PAGE_SIZE;renderEvents();const next=$("[data-r8-event-search]",state.overlay);if(next){next.focus();try{next.setSelectionRange(state.eventQuery.length,state.eventQuery.length)}catch(_){}}}
}
function onChange(event){
  if(event.target.matches("[data-r8-role]")){
    const row=event.target.closest("[data-r8-user-row]");
    if(row)$("[data-r8-apply-role]",row).disabled=event.target.value===row.dataset.badge;
    return;
  }
  if(event.target.matches("[data-r8-event-status]")){state.eventStatusFilter=event.target.value||"all";state.eventsVisible=EVENT_PAGE_SIZE;renderEvents()}
}
function mount(host){
  if(!isSuperAdmin())return false;
  const panel=ensureUi();
  host.append(panel);
  panel.classList.add("is-open","r8-embedded");
  const shell=panel.querySelector(".r8-admin-shell");
  shell.setAttribute("role","region");
  shell.removeAttribute("aria-modal");
  setTab("users");
  refresh();
  return true;
}
function unmount(){
  done80();
  const panel=state.overlay;
  if(!panel?.classList.contains("r8-embedded"))return;
  detailEpoch++;
  state.selectedUserId="";
  state.userDetail=null;
  panel.classList.remove("r8-embedded","is-open","has-user-profile");
  const shell=panel.querySelector(".r8-admin-shell");
  shell.setAttribute("role","dialog");
  shell.setAttribute("aria-modal","true");
  document.body.append(panel);
}
function open(tab){unmount();state.auth=globalThis.MILITOPO_V2_AUTH||state.auth;if(!isSuperAdmin()){toast("Esta zona requiere SÚPER ADMINISTRADOR.");return false}const overlay=ensureUi();overlay.classList.add("is-open");document.body.style.overflow="hidden";setTab(tab==="users"?tab:state.tab||"summary");refresh();return true}
function close(){done80();if(state.overlay?.classList.contains("r8-embedded")){unmount();return;}if(!state.overlay?.classList.contains("is-open"))return;detailEpoch++;state.selectedUserId="";state.userDetail=null;state.overlay.classList.remove("has-user-profile");state.overlay.classList.remove("is-open");document.body.style.overflow=""}
function onAuth(detail){
  if(state.auth?.uid!==detail?.uid||detail?.role!=="super_admin"){
    sessionEpoch++;detailEpoch++;
    close();
    Object.assign(state,{users:[],events:[],selectedUserId:"",userDetail:null,userDetailError:"",userDetailLoading:false,userQuery:"",eventQuery:"",roleFilter:"all",tab:"summary",loading:false});
    state.overlay?.remove();state.overlay=null;
  }
  state.auth=detail||null;
}

globalThis.MILITOPO_R8_SUPER_ADMIN=Object.freeze({open,close,refresh,mount,unmount});
globalThis.addEventListener("militopo:r8-open-admin",open);
globalThis.addEventListener("militopo:v2-auth-ready",event=>onAuth(event.detail));
globalThis.addEventListener("militopo:r8-return-admin",()=>{if(state.overlay?.classList.contains("r8-embedded")){setTab("events");return;}state.tab="events";setTimeout(()=>open(),30)});
if(globalThis.MILITOPO_V2_AUTH)onAuth(globalThis.MILITOPO_V2_AUTH);
