import {eventTimestampMs as tsMs} from "../core/race-facts.js?v=2.0.107";
/* MILITOPO · R8J · SÚPER ADMINISTRADOR
   Administración global: usuarios/roles, fichas profesionales y supervisión de carreras.
   R8I compacta la ficha seleccionada en una pantalla fija sin scroll e integra foto de perfil. */
import { collection, getDocs, doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { openProfilePhotoMenu, openProfilePhotoViewer } from "../../../js/v2/profile/profile-photo-ui.js?v=v2-r8l-profile-lines-20261009";

const EVENT_PAGE_SIZE=5;
const USER_PAGE_SIZE=10;
const state={
  auth:null,overlay:null,users:[],events:[],tab:"summary",services:null,loading:false,
  userQuery:"",roleFilter:"all",usersVisible:USER_PAGE_SIZE,
  eventQuery:"",eventStatusFilter:"all",eventsVisible:EVENT_PAGE_SIZE,selectedEventId:"",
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
function detailLine(iconName,label,value,sub="",kind=""){
  return `<div class="r8-profile-line ${esc(kind)}"><span class="r8-profile-line-icon">${icon(iconName)}</span><div class="r8-profile-line-copy"><small>${esc(label)}</small>${sub?`<span>${esc(sub)}</span>`:""}</div><strong>${esc(value)}</strong></div>`;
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
function setTab(tab, eventId=""){
  state.selectedEventId=eventId;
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
  if(!state.selectedUserId)return "";
  const row=state.users.find(item=>item.uid===state.selectedUserId);if(!row)return "";
  const username=String(row.usernameKey||row.username||"").replace(/^@/,"");
  const role=userRole(row);
  const display=String(row.displayName||row.email||"Usuario");
  const headPhoto=profilePhoto(row.photoURL,role,"");
  const messageAction=row.uid===state.auth?.uid?"":`<button type="button" class="mp-contact-card" data-support-user="${esc(row.uid)}"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 3 3 5-2 2c1 3 4 6 7 7l2-2 5 3c-1 5-5 4-9 2C7 17 2 11 2 6c0-2 2-3 4-3Z"/></svg><span><b>Contactar</b><small>Mensaje privado</small></span></button>`;
  const deleteAction=row.uid===state.auth?.uid?"":`<button type="button" class="r8-delete-account" data-r8-delete="${esc(row.uid)}">Eliminar cuenta</button>`;
  const profileHead=`<header class="r8-user-profile-head"><div class="r8-user-profile-head-inner"><div class="r8-user-profile-title">${headPhoto}<div><small>PERFIL DE USUARIO</small><strong>${esc(display)}</strong><span>${username?`@${esc(username)} · `:""}${esc(roleLabel(role))}</span></div></div><button type="button" class="mp-profile-close" data-r8-close-user-detail aria-label="Cerrar perfil">×</button></div>${messageAction}</header>`;
  if(state.userDetailLoading)return `<section class="r8-user-profile-full" data-r8-user-detail-card>${profileHead}<main class="r8-user-profile-main"><div class="r8-user-profile-content"><div class="r8-user-detail-loading r8-user-profile-state">${icon("activity")}<span>Cargando actividad MILITOPO…</span></div></div></main>${deleteAction}</section>`;
  if(state.userDetailError)return `<section class="r8-user-profile-full" data-r8-user-detail-card>${profileHead}<main class="r8-user-profile-main"><div class="r8-user-profile-content"><div class="r8-user-detail-error r8-user-profile-state">${icon("alert")}<span>${esc(state.userDetailError)}</span></div></div></main>${deleteAction}</section>`;
  const d=state.userDetail;if(!d)return "";
  const account=d.account||{},profile=d.profile||{},runner=d.runner||{},organizer=d.organizer||{};
  const verified=account.emailVerified===true,active=!account.disabled;
  const completion=runner.started?`${Math.round((Number(runner.finished||0)/Math.max(1,Number(runner.started||0)))*100)}%`:"0%";
  const organizerVisible=Number(organizer.total||0)>0||["organizer","super_admin"].includes(role);
  const createdMs=tsMs(account.creationTimeMs||profile.createdAtMs),lastSignInMs=tsMs(account.lastSignInTimeMs),updatedMs=tsMs(profile.updatedAtMs);
  const accountMeta=[
    createdMs?`<div><small>REGISTRO</small><strong>${esc(formatDateOnly(createdMs))}</strong></div>`:"",
    lastSignInMs?`<div><small>ÚLTIMO ACCESO</small><strong>${esc(formatDate(lastSignInMs))}</strong></div>`:"",
    updatedMs?`<div><small>PERFIL ACTUALIZADO</small><strong>${esc(formatDate(updatedMs))}</strong></div>`:""
  ].filter(Boolean).join("");
  const runnerLines=[
    detailLine("race","PARTICIPACIONES",Number(runner.participations||0)),
    detailLine("trophy","FINALIZADAS",Number(runner.finished||0)),
    detailLine("route","KM RECORRIDOS",formatKm(runner.trackDistanceM),"Distancia GPS acumulada"),
    detailLine("mountain","DESNIVEL + ACUMULADO",`${Math.round(Number(runner.positiveM||0)).toLocaleString("es-ES")} m`,"Suma de ascensos positivos"),
    detailLine("target","CONTROLES",Number(runner.controlDetectedCount||0)),
    detailLine("discard","DESCARTES",Number(runner.discardedControlCount||0)),
    detailLine("flag","CARRERAS INICIADAS",Number(runner.started||0)),
    detailLine("activity","ABANDONOS",Number(runner.incomplete||0),"","is-warn"),
    detailLine("alert","NO SALIÓ",Number(runner.notStarted||0),"","is-muted"),
    detailLine("trophy","TASA DE FINALIZACIÓN",completion,"","is-good"),
    detailLine("penalty","PENALIZACIÓN ACUMULADA",formatPenalty(runner.penaltyMs),"","is-warn")
  ].join("");
  const organizerLines=organizerVisible?[
    detailLine("race","CARRERAS CREADAS",Number(organizer.total||0)),
    detailLine("activity","EN DIRECTO",Number(organizer.live||0)),
    detailLine("flag","PUBLICADAS",Number(organizer.published||0)),
    detailLine("target","PREPARADAS",Number(organizer.prepared||0)),
    detailLine("refresh","BORRADORES",Number(organizer.draft||0)),
    detailLine("check","CERRADAS",Number(organizer.finished||0)+Number(organizer.archived||0))
  ].join(""):"";
  const hasRunnerActivity=Number(runner.participations||0)>0||Number(runner.trackDistanceM||0)>0;
  const lastRaceDate=tsMs(runner.lastRace?.atMs);
  const photoURL=profile.photoURL||row.photoURL||account.photoURL||"";
  return `<section class="r8-user-profile-full" data-r8-user-detail-card>${profileHead}<main class="r8-user-profile-main"><div class="r8-user-profile-content">
    <section class="r8-user-profile-hero"><div class="r8-user-profile-identity"><button type="button" class="r8-user-profile-photo-action" data-r8-profile-photo-action="${esc(row.uid)}" aria-label="Ver foto de perfil">${profilePhoto(photoURL,role,"r8-user-profile-photo-large")}</button><div><small>USUARIO SELECCIONADO</small><h3>${esc(display)}</h3><p>${username?`@${esc(username)}`:"Sin nombre de usuario"}</p></div></div><div class="r8-user-profile-badges"><span class="r8-profile-role" data-badge="${cleanRole(account.role||role)}">${badges[cleanRole(account.role||role)][1]} ${esc(roleLabel(account.role||role))}</span><span class="r8-profile-status ${active?"is-active":"is-disabled"}">${icon(active?"shield":"lock")} ${active?"ACTIVA":"BLOQUEADA"}</span></div></section>
    <section class="r8-user-detail r8-user-detail-visual r8-user-detail-fullscreen r8-user-detail-lines">
      <div class="r8-profile-account-line"><span class="r8-profile-line-icon">${icon("mail")}</span><div><small>CORREO</small><strong>${esc(account.email||row.email||"Sin correo")}</strong></div><span class="r8-mail-state ${verified?"is-ok":"is-pending"}" title="${verified?"Correo verificado":"Correo pendiente de verificar"}">${icon(verified?"check":"alert")}</span></div>
      ${accountMeta?`<div class="r8-profile-date-line">${accountMeta}</div>`:""}
      <div class="r8-user-activity-layout ${organizerVisible?"has-organizer":""}">
        <div class="r8-user-detail-section r8-runner-activity-section"><div class="r8-user-detail-label"><strong>ACTIVIDAD COMO CORREDOR</strong><small>Resumen acumulado en MILITOPO</small></div>${hasRunnerActivity?`<div class="r8-profile-line-list">${runnerLines}</div>${runner.lastRace?.eventName?`<div class="r8-profile-last-line"><span class="r8-profile-line-icon">${icon("flag")}</span><div><small>ÚLTIMA PARTICIPACIÓN</small><strong>${esc(runner.lastRace.eventName)}</strong><span>${esc(resultStatusLabel(runner.lastRace.status))}${lastRaceDate?` · ${esc(formatDate(lastRaceDate))}`:""}</span></div></div>`:""}`:`<div class="r8-user-empty-visual">${icon("route")}<div><strong>SIN PARTICIPACIONES</strong><span>Todavía no hay actividad como corredor.</span></div></div>`}</div>
        ${organizerVisible?`<div class="r8-user-detail-section r8-organizer-activity"><div class="r8-user-detail-label"><strong>ACTIVIDAD COMO ORGANIZADOR</strong><small>Resumen de carreras creadas</small></div><div class="r8-profile-line-list r8-organizer-line-list">${organizerLines}</div></div>`:""}
      </div>
    </section>
  </div></main>${deleteAction}</section>`;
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
  return `<button type="button" class="mt78-event militopo-nav-target" data-status="${status}" data-r8-event-detail="${esc(row.eventId)}" aria-expanded="${state.tab==="events" && state.selectedEventId===row.eventId}">
    <span class="mt78-top"><strong>${name}</strong><b>${esc(statusLabel(row.status))}</b><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></span>
    <span class="mt78-owner"><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0"/></svg><span>${esc(ownerLabel(String(row.ownerUid||"")))}</span></span>
    <span class="mt78-facts">
      <span><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0"/></svg>${participantCount} plazas</span><span><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22V4c5-5 9 4 15-1v11c-6 5-10-4-15 1"/></svg>${controlCount} balizas</span><span><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M7 6h9a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h9M7 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0m14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0"/></svg>${routeCount} recorridos</span>
    </span>
    <small><span>${esc(row.eventId||"")}</span><span>Actualizada · ${esc(formatDate(row.updatedAt||row.createdAt))}</span></small>
  </button>`;
}
function renderEventDetail(){
  if(!state.selectedEventId)return "";
  const row=state.events.find(item=>item.eventId===state.selectedEventId);if(!row)return "";
  const owner=state.users.find(user=>user.uid===String(row.ownerUid||""));
  const participantCount=Math.max(0,Math.trunc(Number(row.participantCount)||0));
  const controlCount=Math.max(0,Math.trunc(Number(row.controlCount)||0));
  const routeCount=Math.max(0,Math.trunc(Number(row.courseSyncedCount)||0));
  const controlsPerRoute=Math.max(0,Math.trunc(Number(row.controlsPerRoute)||0));
  return `<section class="mt78-sheet" data-status="${esc(eventStatus(row.status))}" tabindex="-1" aria-label="Ficha de supervisión" data-r8-event-detail-card>
    <div class="mt78-top"><small>Ficha de supervisión</small><button type="button" data-r8-close-event-detail aria-label="Cerrar ficha"><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M6 18 18 6"/></svg></button></div>
    <h3>${esc(row.eventName||row.name||row.eventId||"Carrera")}</h3>
    <div class="mt78-top"><small>${esc(row.eventId||"")}</small><b>${esc(statusLabel(row.status))}</b></div>
    <div class="mt78-data">
      <div><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0"/></svg><strong>${participantCount}</strong><span>Participantes</span></div>
      <div><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22V4c5-5 9 4 15-1v11c-6 5-10-4-15 1"/></svg><strong>${controlCount}</strong><span>Balizas</span></div>
      <div><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M7 6h9a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h9M7 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0m14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0"/></svg><strong>${routeCount||"—"}</strong><span>Recorridos</span></div>
      <div><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3zM9 3v15M15 6v15"/></svg><strong>${controlsPerRoute||"—"}</strong><span>Balizas por recorrido</span></div>
    </div>
    <div class="mt78-by"><small>Organizador</small><strong>${esc(ownerLabel(String(row.ownerUid||"")))}</strong>${owner?.email?`<span>${esc(owner.email)}</span>`:""}
    <small>Actualizada · ${esc(formatDate(row.updatedAt||row.createdAt))}</small></div>
    <button type="button" class="militopo-nav-target" data-r8-open-organizer-center="${esc(row.eventId)}"><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6"/></svg> Localizar en Cargar carrera</button></section>`;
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
  view.innerHTML=`${renderEventSummary()}<div class="mt78-search"><label><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6"/></svg><input type="search" value="${esc(state.eventQuery)}" data-r8-event-search placeholder="Carrera, ID u organizador" aria-label="Buscar carreras"></label><label><svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h8m4 0h6M3 17h3m4 0h11M15 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0"/></svg><select data-r8-event-status aria-label="Filtrar carreras por estado">${statusOptions.map(([key,label])=>`<option value="${key}" ${state.eventStatusFilter===key?"selected":""}>${label}</option>`).join("")}</select></label></div>${renderEventDetail()}<section class="r8-admin-section"><div class="r8-admin-section-head"><div><strong>Supervisión global</strong><small>${rows.length===state.events.length?`${rows.length} carreras accesibles como súper administrador`:`${rows.length} de ${state.events.length} carreras coinciden con el filtro`}</small></div><button type="button" class="r8-admin-open-events militopo-nav-target" data-r8-open-organizer-center>Cargar carrera <svg class="mt78-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></button></div><div class="r8-event-list">${visible.length?visible.map(eventRowHtml).join(""):'<div class="r8-admin-empty">No hay carreras que coincidan con la búsqueda o el filtro.</div>'}</div>${remaining?`<div class="r8-load-more-wrap"><button type="button" class="r8-load-more" data-r8-load-more><span>CARGAR MÁS</span><small>${Math.min(EVENT_PAGE_SIZE,remaining)} de ${remaining} restantes</small></button></div>`:""}</section>`;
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
    state.events=[];eventsSnap.forEach(doc=>{const data=doc.data()||{};if(String(data.kind||"orientation")!=="orientation")return;state.events.push({eventId:doc.id,...data})});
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
function openOrganizerCenter(query=""){
  const center=globalThis.MILITOPO_V2_ORGANIZER_CENTER;
  if(!center?.open){toast("CARGAR CARRERA todavía se está iniciando.");return}
  const embedded=state.overlay?.classList.contains("r8-embedded");
  state.tab="events";if(!embedded)close();
  setTimeout(()=>{try{center.open({returnToAdmin:true,query:String(query||"")})}catch(error){console.error("[MILITOPO R8 center]",error);toast("No se pudo abrir CARGAR CARRERA.");if(!embedded)open()}},60);
}
async function contactUser(uid){
  const row=state.users.find(user=>user.uid===uid);
  if(!row||!isSuperAdmin())return;
  try{
    const {openSupport}=await import("./private-support.js?v=2.1.78");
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
  const openCenter=event.target.closest("[data-r8-open-organizer-center]");if(openCenter){openOrganizerCenter(openCenter.dataset.r8OpenOrganizerCenter||"");return}
  const detail=event.target.closest("[data-r8-event-detail]");if(detail){state.selectedEventId=detail.dataset.r8EventDetail||"";if(state.tab!=="events")setTab("events",state.selectedEventId);else renderEvents();requestAnimationFrame(()=>{const card=$("[data-r8-event-detail-card]",state.overlay);card?.focus({preventScroll:true});card?.scrollIntoView({block:"nearest",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});});return}
  if(event.target.closest("[data-r8-close-event-detail]")){
    const id=state.selectedEventId;state.selectedEventId="";renderEvents();
    $(`[data-r8-view="events"] [data-r8-event-detail="${CSS.escape(id)}"]`,state.overlay)?.focus();
    return;
  }
  const chip=event.target.closest("[data-r8-event-chip]");if(chip){const key=chip.dataset.r8EventChip;state.selectedEventId="";state.eventStatusFilter=key==="closed"?"closed":key;state.eventsVisible=EVENT_PAGE_SIZE;renderEvents();return}
  if(event.target.closest("[data-r8-load-more]")){state.eventsVisible+=EVENT_PAGE_SIZE;renderEvents();return}
}
function onInput(event){
  if(event.target.matches("[data-r8-user-search]")){state.userQuery=event.target.value;state.usersVisible=USER_PAGE_SIZE;renderUsers();const next=$("[data-r8-user-search]",state.overlay);if(next){next.focus({preventScroll:true});try{next.setSelectionRange(state.userQuery.length,state.userQuery.length)}catch(_){}}return}
  if(event.target.matches("[data-r8-event-search]")){state.selectedEventId="";state.eventQuery=event.target.value;state.eventsVisible=EVENT_PAGE_SIZE;renderEvents();const next=$("[data-r8-event-search]",state.overlay);if(next){next.focus();try{next.setSelectionRange(state.eventQuery.length,state.eventQuery.length)}catch(_){}}}
}
function onChange(event){
  if(event.target.matches("[data-r8-role]")){
    const row=event.target.closest("[data-r8-user-row]");
    if(row)$("[data-r8-apply-role]",row).disabled=event.target.value===row.dataset.badge;
    return;
  }
  if(event.target.matches("[data-r8-event-status]")){state.selectedEventId="";state.eventStatusFilter=event.target.value||"all";state.eventsVisible=EVENT_PAGE_SIZE;renderEvents()}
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
function close(){if(state.overlay?.classList.contains("r8-embedded")){unmount();return;}if(!state.overlay?.classList.contains("is-open"))return;detailEpoch++;state.selectedUserId="";state.userDetail=null;state.overlay.classList.remove("has-user-profile");state.overlay.classList.remove("is-open");document.body.style.overflow=""}
function onAuth(detail){
  if(state.auth?.uid!==detail?.uid||detail?.role!=="super_admin"){
    sessionEpoch++;detailEpoch++;
    close();
    Object.assign(state,{users:[],events:[],selectedUserId:"",selectedEventId:"",userDetail:null,userDetailError:"",userDetailLoading:false,userQuery:"",eventQuery:"",roleFilter:"all",tab:"summary",loading:false});
    state.overlay?.remove();state.overlay=null;
  }
  state.auth=detail||null;
}

globalThis.MILITOPO_R8_SUPER_ADMIN=Object.freeze({open,close,refresh,mount,unmount});
globalThis.addEventListener("militopo:r8-open-admin",open);
globalThis.addEventListener("militopo:v2-auth-ready",event=>onAuth(event.detail));
globalThis.addEventListener("militopo:r8-return-admin",()=>{if(state.overlay?.classList.contains("r8-embedded")){setTab("events");return;}state.tab="events";setTimeout(()=>open(),30)});
if(globalThis.MILITOPO_V2_AUTH)onAuth(globalThis.MILITOPO_V2_AUTH);
