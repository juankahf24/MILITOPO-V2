import {modeBadges, matchesRace, organizerModes, runnerModes} from "../core/race-modes.js?v=2.1.53";
import {watchMessages,updateAlerts,openCommunity} from "../ui/private-support.js?v=2.1.92";
import {raceFactsHtml,eventTimestampMs} from "../core/race-facts.js?v=2.0.107";
import {bindPowerMenu,powerIcon} from "../../../js/v2/ui/power-menu.js?v=2.0.42";
import {raceInfoHtml} from "../../../js/v2/race/race-info-ui.js?v=2.0.78";
import {personalProfileHtml,openPersonalProfileEditor,openPersonalPhoto} from "../../../js/v2/profile/personal-profile-ui.js?v=2.1.26";
/* MILITOPO R5 · Centro de carreras, nuevo organizador a pantalla completa.
 * El mapa histórico queda como motor interno; solo se muestran pantallas del nuevo centro.
 * Roles/permisos vienen del auth real de Firebase, no del modo de navegación. */
import {collection,getDocsFromServer,getCountFromServer,getDocFromServer,doc,query,where,orderBy,limit,startAfter} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import {fetchOrganizerUnifiedProfile} from "./organizer-profile-data.js?v=2.1.53";
const premium=globalThis.MILITOPO_PREMIUM;
if(!premium)throw new Error("MILITOPO Premium core no disponible");
const ROLES=new Set(["organizer","super_admin"]);
const LABELS={draft:"BORRADOR",prepared:"PREPARADO",published:"PUBLICADA",live:"EN DIRECTO",finished:"FINALIZADA"};
const state={auth:globalThis.MILITOPO_V2_AUTH||null,root:null,opened:false,screen:"home",rows:[],rowsLoaded:false,rowsError:"",lastFetch:0,busy:false,pendingRecoveryId:"",filter:"all",search:"",raceLimit:10,notice:"",profile:{uid:"",busy:false,loadedAt:0,user:null,history:null,profileError:"",historyError:""},profileRequest:0,operationKind:"publish",packageBusy:false};
const $=(sel,root=document)=>root.querySelector(sel);
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;");
const role=()=>String(state.auth?.role||globalThis.MILITOPO_V2_AUTH?.role||"").toLowerCase();
const canManage=()=>Boolean(state.auth?.uid&&state.auth.emailVerified&&ROLES.has(role()));
const bridge=()=>premium.get("legacy-bridge");
const current=()=>bridge()?.shell?.current?.()||{};
const status=s=>{const raw=String(s||"draft").toLowerCase();return raw==="archived"?"finished":raw};
const statusLabel=s=>LABELS[status(s)]||"BORRADOR";
const isEditable=s=>["draft","prepared"].includes(status(s));
function icon(name){const p={switch:'<path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4"/>',lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/>',plus:'<path d="M12 5v14M5 12h14"/>',arrow:'<path d="m5 12 14 0m-6-6 6 6-6 6"/>',back:'<path d="m15 18-6-6 6-6"/>',calendar:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',chart:'<path d="M4 19V5m0 14h16M8 15v-5m5 5V7m5 8V4"/>',users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m14-17a4 4 0 0 1 0 8m6 9v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',radio:'<circle cx="12" cy="12" r="2"/><path d="M7 7a7 7 0 0 0 0 10m10-10a7 7 0 0 1 0 10M4 4a11 11 0 0 0 0 16m16-16a11 11 0 0 1 0 16"/>',route:'<circle cx="6" cy="4" r="2"/><circle cx="18" cy="20" r="2"/><path d="M6 6v7a5 5 0 0 0 5 5h5m-5-13h5a4 4 0 0 1 0 8h-5"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4"/>',flag:'<path d="M5 21V4m0 0c5-2 9 2 14 0v12c-5 2-9-2-14 0"/>',refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 9a8 8 0 0 1 14 3m-2 3a8 8 0 0 1-14-3"/>',search:'<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/>',shield:'<path d="M12 2 4 6v6c0 5 3 8 8 10 5-2 8-5 8-10V6z"/><path d="m9 12 2 2 4-4"/>'};return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p[name]||p.arrow}</svg>`}
function message(text){
  state.notice=String(text||"");
  const node=$("[data-mpp-notice]",state.root);
  if(!node)return;
  node.textContent=state.notice;node.hidden=!state.notice;
  if(state.rowsError && state.notice===state.rowsError){
    const retry=document.createElement("button");
    retry.type="button";retry.dataset.mppAction="refresh";retry.textContent="Reintentar";
    node.append(" ",retry);
  }
}
function primary(ctx){if(!ctx.eventId)return {label:"Crear mi primera carrera",action:"create",icon:"plus"};const s=status(ctx.status);if(isEditable(s))return {label:"Continuar asistente",action:"builder",icon:"route"};if(s==="published"&&globalThis.MILITOPO_PACKAGE?.ready()&&globalThis.MILITOPO_PACKAGE.isClassic?.(ctx.eventId))return {label:"Control de meta",action:"classic-finish",icon:"flag"};if(s==="published")return globalThis.MILITOPO_PACKAGE?.ready()?{label:"Iniciar carrera",action:"launch-live",icon:"radio"}:{label:"Invitar participantes",action:"participants",icon:"users"};if(s==="live")return {label:"Abrir LIVE",action:"live",icon:"radio"};return {label:"Ver resultados",action:"results",icon:"chart"}}
// La barra permanece fuera de la vista que se vuelve a pintar con los datos de carrera.
function organizerTabs(){
  return `<nav class="mt-main-tabs" aria-label="Organizar">
      <button type="button" class="is-active" data-organizer-tab="home" aria-label="Inicio" aria-pressed="true">
        <svg class="runner-nav-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 10.1 12 3.6l7.8 6.5v9a1.8 1.8 0 0 1-1.8 1.8H6a1.8 1.8 0 0 1-1.8-1.8z" fill="#ecaa46" fill-opacity=".52"/><path d="m2 11 9-7.7q1-.9 2 0L22 11" stroke="#fff1bc" stroke-width="2.1"/><path d="M9.6 20.7v-7.2h4.8v7.2" fill="#273228"/></svg><span>Inicio</span>
      </button>
      <button type="button" data-organizer-tab="races" aria-label="Mis carreras" aria-pressed="false">
        <svg class="runner-nav-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V3" stroke="#eaf7eb" stroke-width="2.1"/><path d="M5 4c5-4 9 4 16 0v11c-6 4-11-4-16 0Z" fill="#2f8169"/><path d="M5 4q2-1.7 5.3-.5V9Q7 7.8 5 9.5Zm5.3 5 5.3 1.5V16l-5.3-1.5Zm5.3-4q3 .7 5.4-1v5.5q-2.4 1.6-5.4 1Z" stroke="none" fill="#acf8d9"/></svg><span>Carreras</span>
      </button>
      <button type="button" data-organizer-tab="community" aria-pressed="false" aria-haspopup="dialog"><svg class="runner-nav-art" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#adacf9" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="8" r="3.7" fill="#8379cb"/><path d="M2 20c0-7.9 14-7.9 14 0m-1-16c4.8.4 4.8 7 0 7.3M18 14c3 1 4 3 4 5"/></svg>Comunidad</button>
      <button type="button" data-organizer-tab="profile" aria-label="Mi perfil y estadísticas" aria-pressed="false">
        <svg class="runner-nav-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7" r="4.25" fill="#628fca" stroke="#bce1ff"/><path d="M3.3 20.2c0-4.1 3.7-6.7 8.7-6.7s8.7 2.6 8.7 6.7q0 .9-1.1.9H4.4q-1.1 0-1.1-.9Z" fill="#446fb0"/><path d="M6.5 18.1q1.6-2 5.5-2" stroke="#c6e8ff"/></svg><span>Perfil</span>
      </button>
    </nav>`;
}
function paintOrganizerTabs(){
  const bar=state.bar;
  const screen=["races","profile"].includes(state.screen)?state.screen:"home";
  for(const [index,button] of [...bar.children].entries()){
    const selected=button.dataset.organizerTab===screen;
    button.classList.toggle("is-active",selected);
    if(!bar.closest("#mtCommunity"))button.setAttribute("aria-pressed",String(selected));
    if(selected)bar.style.setProperty("--tab-index",index);
  }
}
function selectOrganizerTab(event){
  const button=event.target.closest("[data-organizer-tab]");
  if(!button||!state.opened||!canManage())return;
  const action=button.dataset.organizerTab;
  if(action===state.screen){++navigationRequest;return}
  void run(action);
}
function ensure(){if(state.root?.isConnected)return state.root;
  const root=document.createElement("section");root.id="militopoPremiumHome";root.className="mpp-home";root.setAttribute("aria-label","Centro de carreras MILITOPO");
  root.innerHTML=`<div class="mpp-home-scroll"><div class="mpp-home-inner">
    <header class="mpp-r3-header"><div class="mpp-r3-identity"><img src="../icons/militopo-512.png" alt="" width="48" height="48"><div><span>ORIENTACIÓN / MILITOPO</span><strong>Centro de carreras</strong></div></div>
    <div class="mpp-r3-tools"><button type="button" data-mpp-action="mode-choice" aria-label="Cambiar modo" title="Cambiar modo">${icon("switch")}</button><button type="button" id="mppPowerBtn" class="mp-power-trigger" aria-label="Opciones de sesión">${powerIcon}</button></div></header>
    <div class="mp-message-access" data-version-row><button type="button" class="mt-bell" data-mt-bell aria-label="Avisos" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7zm5 10q2 3 4 0M12 2V1"/></svg><i></i></button><button type="button" class="mp-help-shortcut" data-mpp-action="contact-help"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5Q8 2 2 4v15q6-2 10 1 4-3 10-1V4q-6-2-10 1v15M5 8l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1"/></svg>Ayuda</button><button type="button" class="mp-message-entry" data-message-entry data-mpp-action="help"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 7h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3v3l-5-3H9a3 3 0 0 1-3-3v-7z" fill="#579fdd"/><path d="M4 2h12a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H9l-6 4v-4a4 4 0 0 1-3-4V6a4 4 0 0 1 4-4z" fill="#5ed59a"/><path d="M5 7h10M5 11h7" stroke="#124637" stroke-width="1.8" stroke-linecap="round"/></svg>Chat<i class="mp-entry-dot" aria-hidden="true"></i></button></div>
    <button class="mc64-incoming" type="button" hidden data-mpp-action="incoming"><span></span>${icon("arrow")}</button>
    <div class="mpp-r3-notice" data-mpp-notice role="status" hidden></div>
    <main data-mpp-view class="mpp-r3-view"></main>
    <footer class="mpp-r3-footer"><span>MILITOPO ORIENTACIÓN</span><span>Una cuenta · Dos experiencias</span></footer>
  </div></div>${organizerTabs()}`;
  state.bar=root.querySelector(".mt-main-tabs");
  state.bar.addEventListener("click",selectOrganizerTab);
  root.addEventListener("click",onClick);root.addEventListener("input",onInput);root.addEventListener("change",onInput);document.body.appendChild(root);state.root=root;
  state.powerMenu=bindPowerMenu(root.querySelector('#mppPowerBtn'),{onLogout:()=>run('logout'),onError:error=>message('No se pudo cerrar sesión. '+String(error?.message||error))});return root;
}
function statCounts(){const stats={draft:0,published:0,live:0,closed:0};for(const row of state.rows){const s=status(row.status);if(isEditable(s))stats.draft++;if(s==="published")stats.published++;if(s==="live")stats.live++;if(s==="finished")stats.closed++}return stats}
const metricArt={draft:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 15 12-12 5 5L9 20l-6 1zM14 5l5 5" fill="currentColor" fill-opacity=".15"/></svg>',
organizer:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 22V3m0 1c5-5 9 4 15-1v11c-6 5-10-4-15 1z" fill="currentColor" fill-opacity=".24"/><path d="m9 9 2 2 5-4"/></svg>',
live:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.3" fill="currentColor"/><path d="M7 7q-5 5 0 10m10-10q5 5 0 10M5 3Q-3 12 5 21M19 3q8 9 0 18"/></svg>',
finish:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity=".14"/><path d="m8 12 3 3 5-6"/></svg>',
runner:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="16" cy="4" r="1.65" fill="currentColor"/><path d="m5 10 4-4 5 2-3 6 5 2-2 6M4 19l4-1 3-4m3-6 3 4 4-1" stroke-width="2.25"/></svg>',
route:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M8 6h9q6 3 0 6H7q-6 3 0 6h9"/></svg>',
summary:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke-opacity=".38"/><path d="M12 3a9 9 0 0 1 9 9h-9z" fill="currentColor" fill-opacity=".6"/><path d="M8 4a9 9 0 1 0 12 12M12 12l-6 6"/></svg>',
incomplete:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 5a9 9 0 1 0 3 8M9 12h6M21 8v1"/></svg>',
target:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/></svg>',
time:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M10 2h4m-2 3V2m0 11 4-4"/></svg>',
organization:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3z" fill="currentColor" fill-opacity=".15"/><path d="M8 3v15l8 3V6z" fill="currentColor" fill-opacity=".27"/><path d="m5 14 6-5 3 4 5-4" stroke="#f8f6df" stroke-dasharray="2 3"/></svg>',
personal:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="4" fill="currentColor" fill-opacity=".12"/><circle cx="8.5" cy="10" r="2" fill="currentColor" fill-opacity=".5"/><path d="M5 16q3.5-5 7 0M15 9h4m-4 4h3"/></svg>',
performance:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 19V9l6 5 5-8 7 6v7z" fill="currentColor" fill-opacity=".21" stroke="none"/><path d="M2 14h5l3-9 4 14 3-8 2 3h3" stroke-width="2.2"/></svg>',
admin:'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 8.5 3v6q0 7-8.5 11Q3.5 18 3.5 11V5z" fill="currentColor" fill-opacity=".18"/><circle cx="12" cy="9" r="2.4" fill="currentColor" fill-opacity=".6"/><path d="M8 15q4-5 8 0"/></svg>'};
function profileMetric(value,label,art){
  return `<article class="mt75-stat" data-ink="${art}">${metricArt[art]}<small>${esc(label)}</small><strong>${esc(value)}</strong></article>`;
}
function statCards(){
  const stats=statCounts(),n=value=>state.rowsLoaded?value:"—";
  const total=state.rows.length;
  const items=[[stats.draft,"En preparación","draft"],[stats.published,"Publicadas","organizer"],[stats.live,"En directo","live"],[stats.closed,"Finalizadas","finish"]];
  const strip=total&&state.rowsLoaded?`<div class="mt75-strip" aria-hidden="true">${items.filter(([count])=>count).map(([count,,art])=>`<i data-ink="${art}" style="flex:${count}"></i>`).join("")}</div>`:"";
  return `${strip}<div class="mt75-grid">${items.map(([count,label,art])=>profileMetric(n(count),label,art)).join("")}</div>`;
}
function actionEmblem(kind){
 const inside=kind==='builder'?'<path d="m8 12 9-4 9 4 9-4v24l-9 4-9-4-9 4V12Z" fill="#cfe5cf"/><path d="M17 8v24m9-20v24" stroke="#78a486" stroke-width="1.5"/><path d="m13 27 7-10 8 8" stroke="#df9f35" stroke-width="3" fill="none"/><circle cx="28" cy="25" r="3" fill="#ca4939"/>':'<path d="M11 10h22v26H11z" fill="#e9dfbf"/><path d="M17 8h10v5H17z" fill="#d5b567"/><path d="m16 20 2 2 4-5m-6 11 2 2 4-5" stroke="#5a683a" stroke-width="2.5" fill="none"/><path d="M25 21h4m-4 8h4" stroke="#81805c" stroke-width="2"/>';
 return `<span class="mpp-action-emblem" aria-hidden="true"><svg viewBox="0 0 44 44"><rect x="1" y="1" width="42" height="42" rx="13" fill="#343a24" stroke="#b8a16a"/>${inside}</svg></span>`;
}
function pending55(id){
  if(!id||!canManage())return "";
  try{
    const key="mt54:pending:"+encodeURIComponent(state.auth.uid)+":"+encodeURIComponent(id);
    const conflict="militopo_c2_confirmed_"+encodeURIComponent(state.auth.uid)+"_"+encodeURIComponent(id)+"_conflict";
    const note=localStorage.getItem(conflict)?"Cambios en otra copia · revisa el borrador":navigator.onLine?"Guardado en este dispositivo · pendiente de sincronizar":"Guardado aquí · sin conexión";
    return localStorage.getItem(key)?'<span style="display:block;color:#ffda8b;font-size:14px;line-height:1.45;margin:6px 0">' + note + '</span>':"";
  }catch{return ""}
}
function currentCard(){const ctx=current(),id=String(ctx.eventId||"").trim(),s=status(ctx.status),name=id?ctx.eventName||"Carrera sin nombre":"Todavía no hay carrera activa";const p=primary({eventId:id,status:s});
  return `<article class="mpp-r3-current"><div class="mpp-r3-current-top"><small>CARRERA ACTUAL</small><span class="mpp-r3-status" data-status="${esc(s)}">${id?statusLabel(s):"SIN CARRERA"}</span></div><h2>${esc(name)}</h2><div class="mpp-r3-sub">${id?esc(id):"Tu próxima carrera empieza con un asistente guiado."}</div>${pending55(id)}${id?modeBadges(activeHeader(id))+raceInfoHtml({eventId:id,status:s},"dark"):""}
    <div class="mpp-r3-current-bottom"><p>${!id?"Diseña una carrera desde cero. MILITOPO guarda lo que avances.":isEditable(s)?"Diseño en curso · Revisa cada paso antes de publicar.":s==="published"?(p.action==="classic-finish"?"Registra salidas, llegadas y revisa las tarjetas.":p.action==="launch-live"?"Inscripciones cerradas · En Gestionar carrera puedes preparar los turnos y descargar el ZIP.":"Carrera publicada · Gestiona las invitaciones y participantes."):s==="live"?"Carrera en directo · Prioriza el seguimiento.":"Carrera completada · Consulta resultados e histórico."}</p>
    <button type="button" class="mpp-r5-open-flow" data-mpp-action="operations">${actionEmblem("manage")}<span class="mpp-current-label">Gestionar carrera</span>${icon("arrow")}</button>
    ${id&&!isEditable(s)?`<button type="button" class="mp-group-entry" data-mpp-action="race-chat" data-race-chat="${esc(id)}"><span class="mp-group-art" aria-hidden="true"></span><span class="mpp-current-label">Chat de la carrera</span>${icon("arrow")}</button>`:""}
    <button type="button" class="mpp-r3-main-action ${p.action==="launch-live"?"is-start-ready":""}" data-mpp-action="${p.action}">${p.action==="builder"?actionEmblem("builder"):icon(p.icon)}<span class="mpp-current-label">${p.label}</span>${icon("arrow")}</button>
    ${s==="published"&&p.action!=="launch-live"&&!globalThis.MILITOPO_PACKAGE?.isClassic?.(id)?`<button type="button" class="mpp-r3-live-entry" data-mpp-action="launch-live">${icon("radio")}<span class="mpp-current-label">Ir a LIVE para iniciar</span>${icon("arrow")}</button>`:""}</div></article>`;
}
function homeHtml(){return `<section class="mpp-r3-main-grid">${currentCard()}</section>`}
// F2.26: usar EXCLUSIVAMENTE createdAt de Firestore. La última edición/publicación
// nunca debe presentarse como fecha de creación. Registros legacy sin campo: al final.
function createdLabel(ms){return ms?new Intl.DateTimeFormat("es-ES",{day:"2-digit",month:"short",year:"numeric",timeZone:"Europe/Madrid"}).format(ms):"Fecha de creación no disponible"}
function filteredRows(){
  const search=state.search.toLocaleLowerCase("es");
  return state.rows.filter(row=>{
    const value=status(row.status);
    const matches=!search||matchesRace(row,search);
    return matches&&(state.filter==="all"||state.filter==="draft"&&isEditable(value)||value===state.filter||state.filter==="closed"&&value==="finished");
  });
}
function raceListHtml(){const all=filteredRows(),rows=all.slice(0,state.raceLimit);const cards=rows.map(row=>`<article><div><span class="mpp-r3-status" data-status="${esc(status(row.status))}">${statusLabel(row.status)}</span><h3>${esc(row.eventName||"Carrera")}</h3><small>${esc(row.eventId)}${role()==="super_admin"?(row.own?" · PROPIA":" · OTRO ORGANIZADOR"):""}</small><span class="mpp-r3-created">${icon("calendar")} Creada: ${esc(createdLabel(row.createdMs))}</span></div>${pending55(row.eventId)}${modeBadges(row)}${raceFactsHtml(row)}<div class="mpp-r5-race-actions"><button type="button" data-mpp-reuse="${esc(row.eventId)}" ${status(row.status)==="live"?"disabled":""}>REUTILIZAR</button><button type="button" data-mpp-load="${esc(row.eventId)}">ABRIR</button></div>${(row.own||role()==="super_admin")?`<button type="button" class="mp86-remove" data-remove-race="${esc(row.eventId)}" ${status(row.status)==="live"?"disabled":""}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round"/></svg>${status(row.status)==="live"?"Finaliza antes de eliminar":"Eliminar carrera"}</button>`:""}${role()==="super_admin"&&status(row.status)!=="live"?`<button style="grid-column:1/-1;width:100%;padding:11px;color:#f1d68c;border:1px solid #92783f;background:#14251a;border-radius:12px;font-weight:700" type="button" data-mt-design="${esc(row.eventId)}">Compartir plano y recorridos</button>`:""}</article>`).join("");
  const loading=state.busy||!!searchTimer,more=all.length>rows.length;
  const empty=loading?"Buscando carreras…":!navigator.onLine?"Sin conexión. La carrera local sigue disponible.":
    state.rowsError?"Listado pendiente de actualizar.":!page.done?"Cargando carreras…":state.rows.length?
    "No hay carreras con esos filtros.":"Aún no hay carreras disponibles. Puedes empezar con el asistente.";
  if(!rows.length)return `<div class="mpp-r3-empty" role="status">${empty}</div>`;
  const total=page.done?" de "+all.length:"";
  const note=loading&&!page.done?" · Buscando…":!page.done&&!navigator.onLine?" · Sin conexión":state.rowsError?" · Lista parcial":"";
  return cards+`<p class="mpp-r3-page-count" role="status">Mostrando ${rows.length}${total} ${(page.done?all.length:rows.length)===1?"carrera":"carreras"}${note}</p>`+
    (more?`<button type="button" class="mpp-r3-show-more" data-mpp-action="more-races" ${loading?"disabled":""}>MOSTRAR ${page.done?Math.min(all.length-rows.length,10):10} MÁS</button>`:"");
}
// Refrescar solo las tarjetas: Firebase, eventos LIVE y guardado del asistente
// NO pueden sustituir el input enfocado ni cerrar el teclado virtual en Safari.
let lastListTarget=null,lastListHtml="";
function refreshRaceList(){const target=$(".mpp-r3-race-list",state.root);if(target){
  const html=raceListHtml();
  if(target===lastListTarget&&html===lastListHtml)return;
  target.innerHTML=html;paintOpening();lastListTarget=target;lastListHtml=html;
}}

function eraseKey(){return "mt86:deletion:"+encodeURIComponent(state.auth.uid)}
function unfinished(){
  try{return JSON.parse(localStorage.getItem(eraseKey())||"null")}catch{return null}
}
function eraseDialog(row,retry=false){
  if(!row||!canManage()||(!row.own&&role()!=="super_admin")||row.status==="live"||state.pendingRecoveryId)return;
  const uid=state.auth.uid,id=row.eventId,key=eraseKey(),dlg=document.createElement("dialog");
  dlg.className="mp86-dialog";dlg.setAttribute("aria-label","Eliminar carrera");
  dlg.innerHTML=`<header><strong>Eliminar carrera</strong><button type="button" aria-label="Cancelar" data-close>×</button></header>
   <b>${esc(row.eventName)}</b><small>${esc(id)} · ${row.own?"Tu carrera":"De otro organizador"}</small>
   <p>Se borrarán el diseño de la carrera, inscripciones, invitaciones, chat, recorridos, fichajes, trazas GPS, PDF asociado y resultados para todos. Se conservan las cuentas y los planos independientes de la biblioteca.</p>
   <p>Es irreversible. Escribe <b>ELIMINAR</b> para confirmar.</p>
   <input aria-label="Escribe ELIMINAR" autocomplete="off" autocapitalize="characters" spellcheck="false">
   <p role="status"></p><button type="button" data-erase disabled>Eliminar definitivamente</button><button type="button" data-cancel>Cancelar</button>`;
  document.body.append(dlg);dlg.onclose=()=>dlg.remove();dlg.showModal();
  const field=$("input",dlg),confirm=$("[data-erase]",dlg),note=$("[role=status]",dlg);
  let busy=false;
  dlg.oncancel=e=>{if(busy)e.preventDefault()};
  $("[data-cancel]",dlg).onclick=$("[data-close]",dlg).onclick=()=>{if(!busy)dlg.close()};
  field.oninput=()=>{confirm.disabled=busy||field.value.trim().toUpperCase()!=="ELIMINAR"};
  confirm.onclick=async()=>{
    if(busy||field.value.trim().toUpperCase()!=="ELIMINAR"||!canManage()||state.auth.uid!==uid)return;
    if(!navigator.onLine){note.textContent="Necesitas conexión para eliminar.";return}
    if(!retry&&unfinished()&&unfinished().eventId!==id){note.textContent="Resuelve primero la eliminación pendiente.";return}
    busy=true;field.disabled=confirm.disabled=true;note.textContent="Verificando y eliminando…";
    try{
      const {auth,callable}=await globalThis.MILITOPO_V2.firebase();
      if(auth.currentUser?.uid!==uid||state.auth?.uid!==uid)throw Error();
      const packet={eventId:id,owner:row.owner,own:row.own,rawStatus:row.rawStatus,status:row.status,version:row.version,eventName:row.eventName};
      localStorage.setItem(key,JSON.stringify(packet));
      const {data}=await callable("mtEliminarCarrera",{eventId:id,owner:row.owner,name:row.eventName,status:row.rawStatus,version:row.version,confirm:"ELIMINAR"});
      if(!data?.deleted||data.eventId!==id)throw Error();
      localStorage.removeItem(key);
      if(state.auth?.uid!==uid){dlg.close();return}
      let cleaned=true;
      try{
        await globalThis.MILITOPO_CLEAR_DELETED?.(id);
        for(const k of ["militopo_premium_builder_event_draft_v3:"+id,"militopo_premium_event_meta_v1:"+id,"mt54:pending:"+encodeURIComponent(uid)+":"+encodeURIComponent(id)])localStorage.removeItem(k);
      }catch{cleaned=false}
      state.rows=state.rows.filter(r=>r.eventId!==id);cover=null;invalidateList();
      dlg.close();setScreen("races");render(true);void fetchRows(true);
      message(cleaned?"Carrera eliminada.":"Eliminada en Firebase. Reabre la aplicación para actualizar la vista.");
    }catch(err){
      const code=String(err?.code||"").split("/").pop();
      if(["failed-precondition","permission-denied","aborted","not-found","invalid-argument","unauthenticated"].includes(code))localStorage.removeItem(key);
      note.textContent=({"permission-denied":"Solo puedes eliminar carreras propias, salvo si eres súper administrador.","failed-precondition":"No se puede eliminar esta carrera en su estado actual.","not-found":"Revisa la activación del borrado en Firebase y actualiza la lista.","aborted":"El estado o los datos han cambiado. Actualiza la lista antes de eliminar."})[code]||"Sin confirmación. Revisa la conexión y la activación de Firebase. Puedes reintentar la misma operación.";
      busy=false;field.disabled=confirm.disabled=false;if(state.opened)render(true);
    }
  };
}
function pendingLocal86(){
  const id=current().eventId;
  if(!id||!pending55(id)||state.rows.some(r=>r.eventId===id)||!isEditable(status(current().status)))return "";
  return `<button type="button" class="mpp-r3-wide-create" data-mpp-action="builder">Continuar borrador local · ${esc(current().eventName||id)}</button>`;
}
function racesHtml(){return `<section class="mpp-r3-page-head" data-mpp-races-head>
  <h1>${role()==="super_admin"?"Todas las carreras":"Mis carreras"}</h1>
</section>
<section class="mpp-r3-section mpp-r3-races">
  <button class="mpp-r3-wide-create" type="button" data-mpp-action="create">${icon("plus")} Crear nueva carrera</button>
  ${premium.get("event-builder")?.hasRecoverableDraft?.()?'<button type="button" class="mpp-r3-wide-create" data-recover-previous>Recuperar borrador local anterior</button>':""}
  ${unfinished()?'<button type="button" class="mpp-r3-wide-create" data-retry-delete>Revisar eliminación pendiente</button>':""}
  ${pendingLocal86()}
  <div class="mpp-r3-filters"><div class="mt-search" role="search">${icon("search")}<input data-mpp-search type="search" enterkeyhint="search" autocorrect="off" spellcheck="false" autocapitalize="off" aria-label="Buscar por nombre, código, modalidad o fichaje" placeholder="Nombre, modo o fichaje" value="${esc(state.search)}" autocomplete="off"><button type="button" aria-label="Borrar búsqueda" data-clear-search ${state.search?"":"hidden"}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m7 7 10 10M17 7 7 17"/></svg></button></div><select data-mpp-filter aria-label="Filtrar carreras">${[["all","Todas"],["draft","En preparación"],["published","Publicadas"],["live","En directo"],["closed","Finalizadas"]].map(([value,label])=>`<option value="${value}" ${state.filter===value?"selected":""}>${label}</option>`).join("")}</select><button type="button" data-mpp-action="refresh" aria-label="Actualizar carreras">${icon("refresh")}</button></div><button class="mpp-catalogue" type="button" data-mt-design="">${icon("route")} Planos y recorridos compartidos</button><p class="mpp-r3-sort-note">Más recientes primero · Prueba a buscar «mixta pinzas»</p><div class="mpp-r3-race-list">${raceListHtml()}</div></section>`}
function formatDistance(m){const km=Math.max(0,Number(m)||0)/1000;return `${km.toLocaleString("es-ES",{minimumFractionDigits:1,maximumFractionDigits:1})} km`}
function formatDuration(ms){if(ms==null||!Number.isFinite(Number(ms)))return "—";const seconds=Math.round(Math.max(0,Number(ms))/1000),hours=Math.floor(seconds/3600),mins=Math.floor(seconds%3600/60),secs=seconds%60;return hours?`${hours}:${String(mins).padStart(2,"0")}:${String(secs).padStart(2,"0")}`:`${mins}:${String(secs).padStart(2,"0")}`}
function formatProfileDate(ms){const d=new Date(Number(ms)||0);return Number(ms)>0&&!Number.isNaN(d.getTime())?new Intl.DateTimeFormat("es-ES",{day:"2-digit",month:"short",year:"numeric"}).format(d):"—"}
function profileAvatar(user,a){const url=String(a.photoURL||user?.photoURL||"").trim();if(/^https:\/\//i.test(url))return `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;const name=String(user?.displayName||a.displayName||a.email||"M").trim(),parts=name.split(/\s+/);return esc(((parts[0]?.[0]||"")+(parts[1]?.[0]||"")).toUpperCase()||"M")}
function runnerProfileSection(){
  const p=state.profile,h=p.history;
  const stateText=p.busy?"Consultando histórico deportivo…":p.historyError||"";
  if(!h)return `<div class="mpp-r4-runner-empty" role="status">${icon(p.busy?"refresh":"shield")}<div><strong>${p.busy?"Cargando estadísticas":"Estadísticas no disponibles"}</strong><p>${esc(stateText||"Aún no se han podido consultar los resultados de esta cuenta.")}</p></div></div>`;
  return `${p.historyError?`<p class="mpp-r4-inline-note" role="status">No se pudo actualizar el histórico. Se muestran los últimos datos cargados. ${esc(p.historyError)}</p>`:""}<div class="mt75-grid">
      ${profileMetric(h.started,"Participaciones","runner")}${profileMetric(h.finished,"Finalizadas","finish")}
      ${profileMetric(h.distanceM?formatDistance(h.distanceM):"—","Distancia GPS","route")}${profileMetric(h.started?`${h.completion}%`:"—","Finalización","summary")}
      ${profileMetric(h.incomplete,"Incompletas","incomplete")}${profileMetric(h.discarded,"Controles descartados","target")}
      ${profileMetric(formatDuration(h.penaltyMs),"Penalización de tiempo","time")}
    </div>
    ${runnerModes(h.modes||[])}<div class="mpp-r4-recent-head"><strong>Últimas actuaciones</strong><small>${h.recent.length} RECIENTES</small></div>
    <div class="mpp-r4-recent-list">${h.recent.length?h.recent.map(row=>`<div class="mpp-r4-recent-row"><div><strong>${esc(row.eventName)}</strong>${modeBadges(row)}<small>${esc(formatProfileDate(row.dateMs))}${row.distanceM?" · "+esc(formatDistance(row.distanceM)):""}</small></div><span data-result="${esc(row.status)}">${esc(row.label)}</span></div>`).join(""):`<p class="mpp-r3-muted">Aún no hay resultados consolidados en tu cuenta.</p>`}</div>
    ${h.limited?'<p class="mpp-r3-muted">Se muestran métricas de los últimos 200 resultados disponibles; pueden existir participaciones anteriores.</p>':""}`;
}
let profileTab="personal";
function profileHtml(){
  const a=state.auth||{},p=state.profile,u=p.user||{},username=String(u.usernameKey||u.username||a.username||"").replace(/^@/,"").trim();
  const tabs=[["personal","Mis datos"],["organization","Organización","Organizar"],["performance","Rendimiento"]];
  if(role()==="super_admin")tabs.push(["admin","Usuarios y roles","Usuarios"]);
  const active=tabs.some(([id])=>id===profileTab)?profileTab:"personal";
  let content;
  switch(active){
    case "organization": content=`<article class="mpp-r3-section mpp-r4-profile-card"><div class="mpp-r4-section-title"><div class="mpp-r4-section-icon is-gold">${metricArt.organization}</div><div><small>COMO ORGANIZADOR</small><h2>${role()==="super_admin"?"Todas las carreras":"Mis carreras organizadas"}</h2></div></div>${statCards()}${state.rowsLoaded?organizerModes(state.rows):""}<p class="mpp-r3-muted">${state.rowsLoaded?`${state.rows.length} ${state.rows.length===1?"carrera":"carreras"} ${role()==="super_admin"?"de todos los organizadores":state.rows.length===1?"propia":"propias"} en MILITOPO.`:state.rowsError||"Actualizando las estadísticas de organización…"}</p><button type="button" class="mpp-r4-secondary-action" data-mpp-action="races">VER MIS CARRERAS</button></article>`;break;
    case "performance": content=`<article class="mpp-r3-section mpp-r4-profile-card"><div class="mpp-r4-section-title"><div class="mpp-r4-section-icon">${metricArt.performance}</div><div><small>COMO CORREDOR</small><h2>Mi rendimiento deportivo</h2></div></div>${runnerProfileSection()}<div class="mpp-r4-actions"><button type="button" class="mpp-r4-reload" data-mpp-action="profile-refresh">${icon("refresh")} ACTUALIZAR</button><button type="button" class="mpp-r4-secondary-action" data-mpp-action="runner-profile">VER PERFIL DE CORREDOR</button></div></article>
<p class="mpp-r4-footnote">Las estadísticas deportivas proceden del histórico de la cuenta autenticada. El perfil es único y mantiene tus datos al cambiar de modo.</p>`;break;
    case "admin": content='<div data-profile-admin></div>';break;
    default: content=`<article class="mpp-r4-identity"><button type="button" class="mpp-r4-avatar" data-mpp-action="profile-photo" aria-label="Ver o editar foto">${profileAvatar(u,a)}</button><div class="mpp-r4-identity-main"><h2>${esc(u.displayName||a.displayName||a.email||"Usuario MILITOPO")}</h2>${username?`<strong>@${esc(username)}</strong>`:""}<small>${esc(a.email||"")}</small></div><span class="mpp-r4-role" data-badge="${role()==="super_admin"?"super_admin":"organizer"}">${role()==="super_admin"?'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16 2 6l6 4 4-7 4 7 6-4-2 10H4Z" fill="currentColor" fill-opacity=".32"/><path d="M5 20h14"/></svg> Súper admin':'<svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 22V3m0 1c5-5 9 4 15-1v11c-6 5-10-4-15 1z" fill="currentColor" fill-opacity=".24"/><path d="m9 9 2 2 5-4"/></svg> Organizador'}</span></article>
${personalProfileHtml(u,a.email||"")}
<button type="button" class="mt-privacy-link" data-mpp-action="privacy">Solicitar eliminación de cuenta</button>

${p.profileError?`<p class="mpp-r4-inline-note">${esc(p.profileError)}</p>`:""}`;
  }
  return `<section class="mpp-r3-page-head mpp-profile-head"><h1>Mi perfil</h1></section>
    <nav class="mt75-nav" aria-label="Secciones de mi perfil" style="--cols:${tabs.length};--tab-index:${tabs.findIndex(([id])=>id===active)}">
      ${tabs.map(([id,label,short])=>`<button type="button" data-mpp-profile-tab="${id}" aria-label="${label}" aria-pressed="${id===active}">${metricArt[id]}<span>${label}</span>${short?`<span class="mt75-short">${short}</span>`:""}</button>`).join("")}
    </nav>
    <section class="mpp-r3-profile mpp-r4-profile">${content}</section>`;
}
async function loadProfile(force=false){
  if(!canManage()||!state.opened||state.screen!=="profile")return;
  const uid=String(state.auth.uid),p=state.profile;
  if(p.busy)return;
  if(!force&&p.uid===uid&&p.loadedAt&&Date.now()-p.loadedAt<45000)return;
  const request=++state.profileRequest,auth={...state.auth};
  const current=()=>request===state.profileRequest&&canManage()&&listIdentity(state.auth)===listIdentity(auth);
  state.profile={...p,uid,busy:true,profileError:"",historyError:""};render(true);
  try{
    const services=await globalThis.MILITOPO_V2.firebase();
    if(!current())return;
    const result=await fetchOrganizerUnifiedProfile(auth,services);
    if(!current())return;
    state.profile={uid,busy:false,loadedAt:Date.now(),...result};
  }catch(error){
    if(!current())return;
    state.profile={uid,busy:false,loadedAt:0,user:p.uid===uid?p.user:null,history:p.uid===uid?p.history:null,profileError:"",historyError:String(error?.message||"No se pudo consultar el histórico.")};
  }
  if(state.opened&&state.screen==="profile")render(true);
}
const R5_OPERATIONS=[
  {kind:"publish",label:"Preparar y publicar",description:"Revisa el diseño y completa la comprobación final."},
  {kind:"field",label:"Montaje y recogida",description:"Localiza los puntos y registra el material y las incidencias."},
  {kind:"participants",label:"Invitar participantes",description:"Comparte la invitación, revisa las plazas y cierra las inscripciones."},
  {kind:"starts",label:"Turnos de salida",description:"Organiza los horarios y comprueba la asistencia."},
  {kind:"package",label:"Paquete del organizador",description:"Descarga los planos y la documentación de la carrera."},
  {kind:"live",label:"Seguimiento LIVE",description:"Autoriza las salidas y sigue a los corredores en el mapa."},
  {kind:"results",label:"Resultados",description:"Consulta los tiempos y la clasificación por recorrido."},
  {kind:"analysis",label:"Análisis de carrera",description:"Revisa balizas y recorridos. Compara hasta 10 corredores en el mapa."}
];
const stepArt={
 publish:["#ffae79",'<path d="M7 27V5" stroke="#fff1cd"/><path d="M8 5h19l-5 7 5 7H8z" fill="#ff985b"/><path d="M8 5h11L8 16z" fill="#fff3ce"/>'],
 field:["#f5cb6c",'<path fill="#f3dc98" d="M3 9l8-4 10 4 8-4v18l-8 4-10-4-8 4z"/><path d="M11 5v18l10 4V9z" fill="#acbd81"/><path d="M7 19l7-7 6 6 5-6" fill="none" stroke="#495e48"/><circle cx="25" cy="12" r="3" fill="#d64f37"/>'],
 participants:["#82dfc4",'<circle cx="21" cy="11" r="5" fill="#f3d9a1"/><path d="M14 25a7 8 0 0 1 15 0z" fill="#5aaf9f"/><circle cx="11" cy="10" r="6" fill="#ffd29d"/><path d="M2 27a9 9 0 0 1 18 0z" fill="#89edd3"/>'],
 starts:["#91c8ff",'<circle cx="16" cy="17" r="12" fill="#78b8f5"/><circle cx="16" cy="17" r="9" fill="#e1f3ff"/><path stroke="#183954" fill="none" d="M16 11v6l5 3"/><path stroke="#f8d883" d="M12 2h8"/>'],
 package:["#efc36c",'<path d="M3 6h11l3 4h12v17H3z" fill="#d28a3d"/><path d="M6 9h19v12H6z" fill="#fff5da"/><path d="M2 13h28l-3 14H5z" fill="#f7cf71"/><path d="M16 15v8m-3-3 3 3 3-3" stroke="#69421a" fill="none"/>'],
 live:["#ff9086",'<g fill="none" stroke="#ff9d8b"><path d="M10 10q-6 6 0 12m12-12q6 6 0 12M6 6q-10 10 0 20M26 6q10 10 0 20"/></g><circle cx="16" cy="16" r="5" fill="#ff665b"/>'],
 "classic-finish":["#a8dcc1",'<rect x="5" y="5" width="22" height="24" rx="4" fill="#b5e5cf"/><rect x="10" y="2" width="12" height="6" rx="2" fill="#efb967"/><path d="m10 17 4 4 8-9" stroke="#1b5b40" fill="none"/>'],
 results:["#f9d977",'<path d="M9 8H3q0 11 11 10m9-10h6q0 11-11 10M16 18v8M10 27h12" stroke="#e0a347" fill="none"/><path d="M8 5h16q0 15-8 15T8 5" fill="#f7d56d"/><path stroke="#fff5d4" d="M12 8l1 5"/>'],
 analysis:["#cbb7ff",'<path d="M5 26V9m0 17h23" stroke="#c1baf4" fill="none"/><path d="m9 20 5-7 5 4 8-12" stroke="#ad9dff" fill="none"/><circle cx="26" cy="6" r="3" fill="#ffd084"/>']
};
function stepIcon(kind){
  const art=kind==="lock"?'<path d="M9 15V11a7 7 0 0 1 14 0v4" stroke="#ffe8ac" stroke-width="3" fill="none"/><rect x="5" y="13" width="22" height="16" rx="4" fill="#f2b549"/><path d="M16 19v4" stroke="#643812" stroke-width="3"/>':stepArt[kind][1];
  return `<svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${art}</svg>`;
}
function operationAllowed(kind,ctx=current()){
  const s=status(ctx.status);
  if(!ctx.eventId)return {ok:false,reason:"Selecciona una carrera de Mis carreras antes de continuar."};
  if(kind==="publish"&&isEditable(s)&&!navigator.onLine)return {ok:false,reason:"Sin conexión. Recupera Internet para revisar y publicar. Puedes seguir consultando el diseño guardado."};
  if(kind==="publish")return isEditable(s)?{ok:true,action:"open-publish",label:"ABRIR PREFLIGHT Y PUBLICACIÓN"}:{ok:false,reason:"Esta carrera ya está publicada o cerrada. No necesita volver a publicarse."};
  if(kind==="participants")return ["published","live","finished"].includes(s)?{ok:true,action:"launch-participants",label:"ABRIR INVITACIONES Y PARTICIPANTES"}:{ok:false,reason:"Publica la carrera para enviar invitaciones."};
  if(kind==="starts"){
    if (!["published","live","finished"].includes(s)) return {ok:false,reason:"Publica la carrera y cierra las inscripciones para organizar los turnos."};
    if (s==="published" && !globalThis.MILITOPO_PACKAGE?.ready()) return {ok:false,reason:"En Invitar participantes, cierra las inscripciones para preparar los turnos."};
    if (!navigator.onLine) return {ok:false,reason:"Conéctate para consultar la parrilla actualizada."};
    return {ok:true,action:"open-start-grid"};
  }
  if(kind==="field")return ["published","live","finished"].includes(s)
    ?{ok:true,action:"open-field"}
    :{ok:false,reason:"Publica la carrera para activar la ayuda de montaje y recogida de balizas."};
  if(kind==="live")return ["published","live","finished"].includes(s)?{ok:true,action:"launch-live",label:"ABRIR CENTRO LIVE"}:{ok:false,reason:"El seguimiento LIVE solo se habilita tras publicar la carrera."};
  if(kind==="results")return ["published","live","finished"].includes(s)?{ok:true,action:"launch-results",label:"VER RESULTADOS"}:{ok:false,reason:"Los resultados estarán disponibles cuando la carrera se publique y comience a recibir actividad."};
  if(kind==="analysis")return s==="finished"?{ok:true,action:"launch-analysis"}:{ok:false,reason:"Finaliza la carrera para consultar el análisis."};
  if(kind==="classic-finish")return {ok:Boolean(globalThis.MILITOPO_PACKAGE?.ready()),action:"classic-finish",reason:s==="finished"?"Control cerrado. Consulta los resultados oficiales.":"Publica la carrera y cierra las inscripciones para abrir el control de meta."};
  if(kind==="package")return {ok:Boolean(globalThis.MILITOPO_PACKAGE?.ready()),action:"download-package",label:"DESCARGAR ZIP DEL ORGANIZADOR",reason:globalThis.MILITOPO_PACKAGE?.reason()||"Publica la carrera y cierra participantes para habilitar el ZIP."};
  return {ok:false,reason:"Operación no disponible"};
}
function managementCard(row,ctx,index){
  const kind=row.kind, gate=operationAllowed(kind,ctx);
  const done=kind==="publish" && ctx.eventId && !isEditable(status(ctx.status));
  const locked=!gate.ok && !done;
  const phase=status(ctx.status), closed=phase==="live"||phase==="finished"||globalThis.MILITOPO_PACKAGE?.ready();
  const beforeStart=kind==="live"&&phase!=="live"&&phase!=="finished";
  const title=beforeStart?"Iniciar carrera y LIVE":kind==="participants" && closed ? "Participantes" : row.label;
  let note=gate.ok?row.description:gate.reason;
  if(beforeStart&&gate.ok)note=closed?"Abre el panel y confirma el inicio cuando todos estén preparados.":"Cierra las inscripciones en el paso 03. Aquí podrás iniciar la carrera y seguir a los corredores.";
  if(done)note="Diseño cerrado. La carrera ya está publicada.";
  if(gate.ok && kind==="participants" && closed)note="Inscripciones cerradas. Consulta los corredores y sus recorridos.";
  if(gate.ok && kind==="starts" && phase!=="published")note="Consulta la parrilla guardada. La edición está cerrada.";
  if(gate.ok && kind==="live" && phase==="finished")note="Carrera finalizada. Consulta el seguimiento registrado.";
  if(kind==="analysis"&&gate.ok&&globalThis.MILITOPO_PACKAGE?.isClassic?.(ctx.eventId))note="Consulta las tarjetas, las perforaciones y los resultados por recorrido.";
  const action={
    publish:"Revisar y publicar", field:"Abrir mapa y lista", participants:closed?"Ver participantes":"Gestionar invitaciones",
    starts:"Ver turnos", package:"Descargar ZIP", live:beforeStart?"Ir al inicio de carrera":"Abrir LIVE", "classic-finish":"Abrir control de meta",
    results:"Ver resultados",analysis:"Abrir análisis"
  }[kind];
  const first=kind==="publish" && ctx.eventId && isEditable(status(ctx.status));
  return `<article class="mp-step" data-management-kind="${kind}" style="--step:${stepArt[kind][0]}">
    <div class="mp-step-head"><span class="mp-step-num">${String(index+1).padStart(2,"0")}</span><span class="mp-step-art">${stepIcon(kind)}</span><h2>${title}</h2></div>
    <p id="mpp-reason-${kind}">${esc(note)}</p>
    <div class="mp-step-actions">${first?'<button type="button" class="mp-step-edit" data-mpp-action="builder">Editar diseño</button>':""}
    <button type="button" aria-label="${esc(done?"Publicada":locked?title+" · Bloqueado":action)}" aria-describedby="mpp-reason-${kind}" data-mpp-action="${gate.action||"unavailable"}" aria-disabled="${!gate.ok}" ${gate.ok?"":"disabled"} class="${done?"mp-step-ok":""}">
      ${done?"✓ Publicada":locked?stepIcon("lock")+" Bloqueado":action+icon("arrow")}</button>
    ${kind==="field"&&gate.ok?`<button type="button" class="mp-field-download" data-mpp-action="field-pdf">${icon("download")} Descargar plano PDF</button>`:""}</div></article>`;
}
function operationsHtml(){
  const ctx=current(), s=status(ctx.status), classic=globalThis.MILITOPO_PACKAGE?.isClassic?.(ctx.eventId);
  const rows=R5_OPERATIONS
    .map(row=>classic && row.kind==="live"?{kind:"classic-finish",label:"Control de meta",description:"Registra horas de salida y llegada y revisa las tarjetas."}:row);
  return `<section class="mpp-management"><nav class="mpp-manage-nav" aria-label="Navegación de gestión"><button type="button" data-mpp-action="home">${icon("back")} Centro de carreras</button></nav><header class="mpp-manage-header"><div class="mpp-manage-title"><small>GESTIONAR CARRERA</small><h1>${esc(ctx.eventId?ctx.eventName||"Carrera":"Selecciona una carrera")}</h1>${ctx.eventId?`<p class="mpp-manage-identity"><strong>ID DE CARRERA</strong><code>${esc(ctx.eventId)}</code></p>`:""}</div><span class="mpp-r3-status" data-status="${esc(s)}">${ctx.eventId?statusLabel(s):"SIN CARRERA"}</span></header><p class="mpp-manage-connection" data-online="${navigator.onLine}" role="status" aria-live="polite">${navigator.onLine?"Con conexión · Elige una herramienta.":"Sin conexión. La publicación está bloqueada. Los datos no guardados en este dispositivo pueden no estar disponibles."}</p><div class="mpp-manage-grid">${rows.map((row,i)=>managementCard(row,ctx,i)).join("")}</div></section>`;
}
// Keep legacy entry points without restoring the old numbered wizard.
function operationHtml(){return operationsHtml()}
async function exportPackage(){return globalThis.MILITOPO_PACKAGE?.download();}

let renderedView="",renderedScreen="";
function organizerAlerts(){
  if(!state.opened||!canManage())return;
  const own=ownChatRooms();
  if(cover?.own&&cover.eventId===current().eventId&&["published","live","finished","archived"].includes(cover.status))own.unshift(cover);
  const rooms=[...new Map(own.map(r=>[r.eventId,r])).values()];
  updateAlerts(state.auth.uid,{manager:true,rooms,active:rooms,go:(_,id)=>{
   if(!canManage()||!rooms.some(r=>r.eventId===id))return;
   if(id===current().eventId)setScreen("operations");else void loadRace(id);
  }});
}
function render(preserve=false){ensure();paintOrganizerTabs();const body=$('[data-mpp-view]',state.root),scroll=document.scrollingElement,y=scroll?.scrollTop||0;
  // La red puede responder segundos después de abrir el buscador. Nunca desmontar
  // los filtros si seguimos en "Mis carreras"; solo actualizar las tarjetas.
  if(state.screen==="races"&&body.querySelector("[data-mpp-races-head]")&&body.querySelector(".mpp-r3-race-list")){
    refreshRaceList();organizerAlerts();if(preserve&&scroll)scroll.scrollTop=y;return;
  }
  const html=state.screen==="races"?racesHtml():state.screen==="profile"?profileHtml():state.screen==="operations"?operationsHtml():state.screen==="operation"?operationHtml():homeHtml();
  if(html!==renderedView||state.screen!==renderedScreen){
    const oldPhoto=body.querySelector(".mpp-r4-avatar img");
    const template=document.createElement("template");template.innerHTML=html;
    const newPhoto=template.content.querySelector(".mpp-r4-avatar img");
    if(oldPhoto&&newPhoto&&oldPhoto.getAttribute("src")===newPhoto.getAttribute("src"))newPhoto.replaceWith(oldPhoto);
    globalThis.MILITOPO_R8_SUPER_ADMIN?.unmount?.();
    body.replaceChildren(template.content);paintOpening();
    const host=body.querySelector("[data-profile-admin]");
    if(host && !globalThis.MILITOPO_R8_SUPER_ADMIN?.mount?.(host))host.textContent="El panel de usuarios aún no está disponible.";
    renderedView=html;renderedScreen=state.screen;
  }
  organizerAlerts();if(preserve&&scroll)scroll.scrollTop=y;else if(scroll)scroll.scrollTop=0;
}
function activateScreen(){
  if(state.screen==="profile")void loadProfile();
  if(needsRaces())void fetchRows(Date.now()-state.lastFetch>=30000);
  if(state.screen==="home")void updateCover();
}
function setScreen(screen){
  ++navigationRequest;
  if(screen==="races"&&state.screen!=="races")state.raceLimit=10;
  state.screen=screen;render();activateScreen();
  globalThis.MILITOPO_TRANSITION?.soft($("[data-mpp-view]",state.root));
}
// Cada consulta y su cursor pertenecen a una única sesión. No persistir los listados.
let rowsEpoch=0,searchTimer=0,cover=null,coverTask=null;
function emptyPage(){return {cursor:null,totalRead:0,done:false}}
let page=emptyPage();
const statsVisible=()=>state.screen==="profile"&&profileTab==="organization";
const needsRaces=()=>state.opened&&canManage()&&(state.screen==="races"||statsVisible());
function rowFromHeader(snap,uid,admin){
  const data=snap.data()||{};
  if(!data.ownerUid||(!admin&&data.ownerUid!==uid)||(data.eventId&&data.eventId!==snap.id)||String(data.kind||"orientation")!=="orientation")return null;
  return {owner:data.ownerUid,rawStatus:data.status,version:Math.floor(eventTimestampMs(data.updatedAt)||0),own:data.ownerUid===uid,eventId:snap.id,eventName:String(data.eventName||data.name||"Carrera"),
    status:status(data.status),liveRunId:data.liveRunId||"",createdMs:eventTimestampMs(data.createdAt),courseFormat:data.courseFormat,
    punchMethod:data.punchMethod,participantCount:data.participantCount,controlCount:data.controlCount,
    courseSyncedCount:data.courseSyncedCount,controlsPerRoute:data.controlsPerRoute};
}
function activeHeader(id){
  return cover?.eventId===id?cover:state.rows.find(row=>row.eventId===id);
}
// La portada solo necesita la modalidad y el método de la carrera activa.
async function updateCover(){
  const id=String(current().eventId||"").trim(),uid=state.auth?.uid,admin=role()==="super_admin";
  if(!id||id.includes("/")||!canManage()||!navigator.onLine||!state.opened||state.screen!=="home"||
     activeHeader(id)||coverTask===id)return;
  const epoch=rowsEpoch;
  coverTask=id;
  const valid=()=>epoch===rowsEpoch&&canManage()&&state.auth.uid===uid&&admin===(role()==="super_admin")&&coverTask===id&&current().eventId===id;
  try{
    const {firestore}=await globalThis.MILITOPO_V2.firebase();
    if(!valid())return;
    const snap=await getDocFromServer(doc(firestore,"events",id));
    if(!valid())return;
    cover=snap.exists()?rowFromHeader(snap,uid,admin):null;
    if(state.opened&&state.screen==="home")render(true);
  }catch{/* La ficha local sigue disponible sin conexión. */}
  finally{if(epoch===rowsEpoch&&coverTask===id)coverTask=null}
}
function wantsNext(){
  if(!needsRaces()||page.done||searchTimer)return false;
  if(statsVisible())return true;
  const matches=filteredRows();
  if(matches.length<=state.raceLimit)return true;
  // Completar los empates de fecha antes de cerrar una página ordenada por nombre.
  return matches[state.raceLimit-1].createdMs===state.rows.at(-1)?.createdMs;
}
const recentFirst=(a,b)=>b.createdMs-a.createdMs||a.eventName.localeCompare(b.eventName,"es")||a.eventId.localeCompare(b.eventId);
async function readPage(ref,uid,admin,prev,valid){
  // Los organizadores tienen un índice de propietario, sin índice compuesto de fecha.
  if(!admin){
    const snap=await getDocsFromServer(query(ref,where("ownerUid","==",uid)));
    return {docs:snap.docs,next:{...emptyPage(),done:true}};
  }
  const size=statsVisible()||state.filter!=="all"||state.search.trim()?50:prev.cursor?10:11;
  const constraints=[orderBy("createdAt","desc")];
  if(prev.cursor)constraints.push(startAfter(prev.cursor));
  const snap=await getDocsFromServer(query(ref,...constraints,limit(size)));
  if(!valid())return null;
  const totalRead=prev.totalRead+snap.size,done=snap.size<size;
  // orderBy omite las cabeceras antiguas sin fecha. Verificar el total al llegar
  // al final. Solo en caso de discrepancia se hace una lectura sin orden.
  if(done){
    const count=await getCountFromServer(ref);
    if(!valid())return null;
    if(totalRead!==count.data().count){
      const full=await getDocsFromServer(ref);
      return {docs:full.docs,replace:true,next:{...emptyPage(),done:true}};
    }
  }
  return {docs:snap.docs,next:{cursor:done?null:snap.docs.at(-1),totalRead,done}};
}
function fetchRows(force=false){
  if(!needsRaces())return Promise.resolve();
  if(state.rowsTask)return state.rowsTask;
  if(!navigator.onLine){
    message("Sin conexión. Puedes continuar la carrera que tienes abierta.");
    return Promise.resolve();
  }
  const restart=force||!state.lastFetch;
  if(!restart&&!wantsNext())return Promise.resolve();
  const epoch=rowsEpoch,uid=state.auth.uid,admin=role()==="super_admin";
  const valid=()=>epoch===rowsEpoch&&state.auth?.uid===uid&&admin===(role()==="super_admin")&&canManage();
  state.busy=true;
  if(state.rowsError&&state.notice===state.rowsError)message("");
  state.rowsError="";
  if(state.screen==="races")refreshRaceList();
  const task=(async()=>{
    try{
      const {firestore}=await globalThis.MILITOPO_V2.firebase();
      if(!valid()||!needsRaces())return;
      const ref=collection(firestore,"events");
      let reset=restart;
      do{
        const result=await readPage(ref,uid,admin,reset?emptyPage():page,valid);
        if(!valid()||!result)return;
        const byId=new Map(reset||result.replace?[]:state.rows.map(row=>[row.eventId,row]));
        for(const snap of result.docs){
          const row=rowFromHeader(snap,uid,admin);
          if(row)byId.set(row.eventId,row);
        }
        page=result.next;
        state.rows=[...byId.values()].sort(recentFirst);
        state.rowsLoaded=page.done;
        state.lastFetch=Date.now();
        reset=false;
        if(cover)cover=byId.get(cover.eventId)||(page.done?null:cover);
        if(needsRaces()&&state.screen==="races")refreshRaceList();
      }while(wantsNext());
    }catch(error){
      if(!valid())return;
      if(String(error?.code||"").endsWith("permission-denied")){
        state.rows=[];page=emptyPage();state.rowsLoaded=false;cover=null;
      }
      state.rowsError="No se pudo completar la lista. Revisa la conexión y vuelve a intentarlo.";
      if(needsRaces())message(state.rowsError);
    }
  })();
  state.rowsTask=task;
  const finish=()=>{
    if(state.rowsTask!==task)return;
    state.busy=false;state.rowsTask=null;
    if(state.opened)render(true);
  };
  void task.then(finish,finish);
  return task;
}
function changeFilter(delay=0){
  clearTimeout(searchTimer);
  searchTimer=0;
  if(delay&&!page.done)searchTimer=setTimeout(()=>{searchTimer=0;void fetchRows();if(needsRaces()&&state.screen==="races")refreshRaceList()},delay);
  else void fetchRows();
  refreshRaceList();
}
function invalidateList(){
  rowsEpoch++;state.rowsTask=null;state.busy=false;state.lastFetch=0;coverTask=null;
  clearTimeout(searchTimer);searchTimer=0;
}
async function getBuilder(){for(let i=0;i<22;i++){const builder=premium.get("event-builder");if(builder?.open)return builder;await new Promise(r=>setTimeout(r,90))}return null}
async function openBuilder(fresh=false,requestedStep=null){if(!canManage())return false;const builder=await getBuilder();if(!builder){message("El asistente no está disponible. Comprueba que todos los archivos Premium están subidos.");return false}
  if(!fresh&&!current().eventId){setScreen("races");message("Primero selecciona una carrera o crea una nueva.");return false}
  const result=fresh?await builder.createNow():builder.open({resumeCurrent:true,...(Number.isInteger(requestedStep)?{step:requestedStep}:{})});if(result===false){message("No se pudo abrir el asistente.");return false}close();return true}
let pendingOpen=null;
function paintOpening(){
  if(!state.root||!pendingOpen)return;
  const {id,reuse,label,step}=pendingOpen;
  for(const button of state.root.querySelectorAll("[data-mpp-load],[data-mpp-reuse]")){
    const match=(reuse?button.dataset.mppReuse:button.dataset.mppLoad)===id;
    if(!button.disabled)button.dataset.openLock="1";
    button.disabled=true;
    if(!match)continue;
    button.setAttribute("aria-busy","true");
    if(button.textContent!==label)button.textContent=label;
    const actions=button.closest(".mpp-r5-race-actions");
    if(!actions)continue;
    let line=actions.parentElement.querySelector("[data-opening-note]");
    if(!line){
      line=document.createElement("small");
      line.dataset.openingNote="";
      line.setAttribute("role","status");
      line.style.cssText="grid-column:1/-1;color:#f3d787;font-size:14px;line-height:1.4";
      actions.after(line);
    }
    line.hidden=!step;line.textContent=step;
  }
}
function finishOpening(){
  if(!pendingOpen)return;
  clearTimeout(pendingOpen.timer);
  pendingOpen=null;
  for(const button of state.root?.querySelectorAll("[data-open-lock]")||[]){
    button.disabled=false;delete button.dataset.openLock;
    if(button.hasAttribute("aria-busy")){
      button.removeAttribute("aria-busy");button.textContent=button.dataset.mppReuse?"REUTILIZAR":"ABRIR";
    }
  }
  state.root?.querySelectorAll("[data-opening-note]").forEach(node=>node.remove());
}
async function loadRace(id,options={}){
  if(!canManage()||!id||state.pendingRecoveryId)return false;
  const api=globalThis.MILITOPO_V2_ORGANIZER_CENTER;
  if(!api?.recoverDirect){message("El cargador de carreras aún no está listo.");return false}
  if(!navigator.onLine){message("Sin conexión. Puedes continuar la carrera que tienes abierta.");return false}
  state.pendingRecoveryId=id;
  const task=pendingOpen={id,reuse:!!options.reuse,label:"ABRIENDO…",step:""};
  function progress(phase){
    if(task!==pendingOpen)return;
    clearTimeout(task.timer);
    const [label,step]={
      header:["CONSULTANDO…","Comprobando el acceso a la carrera…"],
      confirm:["CONFIRMAR",""],
      design:["CARGANDO…","Cargando el plano, las balizas y los recorridos…"],
      copy:["COPIANDO…","Creando tu borrador independiente…"],
      apply:["ABRIENDO…","Guardando la carrera anterior y abriendo la seleccionada…"]
    }[phase];
    task.label=label;task.step="";paintOpening();
    if(step)task.timer=setTimeout(()=>{
      if(task===pendingOpen){task.step=step;paintOpening()}
    },650);
  }
  message("");progress("header");
  try{
    const result=await api.recoverDirect(id,{...options,reportFailure:true,progress});
    if(!result&&pendingOpen===task){
      finishOpening();state.pendingRecoveryId="";message("Selección cancelada. Tu carrera sigue igual.");
    }
    return !!result;
  }catch(error){
    if(task!==pendingOpen)return false;
    finishOpening();state.pendingRecoveryId="";
    message(String(error?.message||"No se pudo abrir la carrera."));
    if(state.opened&&state.screen==="races")$("[data-mpp-notice]",state.root)?.scrollIntoView?.({block:"nearest"});
    return false;
  }
}
async function editPersonal(photo=false){
 try{const services=await globalThis.MILITOPO_V2.firebase();const options={app:services.app,firestore:services.firestore,user:services.auth.currentUser,onSaved:async saved=>{const user=services.auth.currentUser;if(!user||state.auth?.uid!==user.uid)return;if(saved){const data=state.profile.user||{};state.profile.user={...data,displayName:saved.displayName,preferences:{...data.preferences,personalProfile:saved.personal}};}else{const fresh=await getDoc(doc(services.firestore,"users",user.uid));if(state.auth?.uid!==user.uid)return;state.profile.user=fresh.data()||{};}if(state.opened&&state.screen==="profile")render(true);}};
 await (photo?openPersonalPhoto(options):openPersonalProfileEditor(options));
 }catch(error){message(String(error?.message||error));}
}
const ownChatRooms=()=>[...state.rows,current()].filter(r=>r?.eventId&&(r.own===true||r.ownerUid===state.auth?.uid)&&["published","live","finished","archived"].includes(r.status));
let navigationRequest=0;
async function run(action){
  if(action==="community"||action==="incoming"){
    const uid=state.auth?.uid,request=++navigationRequest;
    try{
      const services=await globalThis.MILITOPO_V2.firebase();
      if(request===navigationRequest&&state.opened&&canManage()&&state.auth.uid===uid&&uid===services.auth?.currentUser?.uid)openCommunity({...services,manager:true,raceRooms:ownChatRooms()},()=>run("help"),action==="incoming");
    }catch{if(request===navigationRequest&&state.opened&&state.auth?.uid===uid)message("No se pudo abrir Comunidad. Comprueba tu sesión.");}
    return true;
  }
  if(action==="logout"){
    if(state.logoutBusy)return false;state.logoutBusy=true;
    try{if(typeof globalThis.MILITOPO_V2_LOGOUT!=="function")throw new Error("El acceso todavía está cargando. Vuelve a intentarlo.");await globalThis.MILITOPO_V2_LOGOUT();}
    catch(error){message("No se pudo cerrar sesión. "+String(error?.message||error));}
    finally{state.logoutBusy=false;}return true;
  }
  if(action==="contact-help"||action==="privacy"){
    const uid=state.auth?.uid,screen=state.screen;
    try{
     const {openGuide}=await import("../ui/private-support.js?v=2.1.92");
     openGuide({topic:action==="privacy"?"privacy":({races:"calendar",operations:"manage",operation:"manage",profile:"organizerProfile"})[screen]||"organize",
      getServices:()=>globalThis.MILITOPO_V2.firebase(),valid:()=>state.opened&&state.auth?.uid===uid&&state.screen===screen});
    }catch{message("No se pudo abrir la ayuda. Vuelve a intentarlo.")}
    return true;
  }
  if(action==="help" || action==="race-chat"){
    const race=action==="race-chat"?current():null;
    try{const {openSupport}=await import("../ui/private-support.js?v=2.1.92");await openSupport({...await globalThis.MILITOPO_V2.firebase(),manager:true,raceRooms:ownChatRooms()},race?{eventId:race.eventId,name:race.eventName||"Carrera"}:null,"messages");}
    catch(error){message(error.message||"No se pudo abrir Ayuda.");}
    return true;
  }
  if(action==="profile-photo"){void editPersonal(true);return true}
  if(!canManage())return false;
  if(action==="more-races"){if(!state.busy){state.raceLimit+=10;changeFilter()}return true}
  if(action==="mode-choice"){
    if(window.frameElement?.id==="runnerOrganizerFrame" && parent.MILITOPO_ORGANIZER_HOST?.leave(window))return true;
    close();
    return globalThis.MILITOPO_ORIENTATION_MODES?.open?.();
  }
  if(action==="home"){setScreen("home");return true}
  if(action==="races"){setScreen("races");return true}
  if(action==="operations"){setScreen("operations");return true}
  if(action==="refresh"){
    if(state.rowsError&&state.notice===state.rowsError)message("Cargando carreras…");
    await fetchRows(true);
    if(state.notice==="Cargando carreras…")message(state.rowsError);
    return true;
  }
  if(action==="profile"){profileTab="personal";setScreen("profile");return true}
  if(action==="profile-refresh"){void loadProfile(true);void fetchRows(true);return true}
  if(action==="runner-profile"){state.powerMenu?.close();const url=new URL("./participante/",location.href);url.searchParams.set("militopo_tab","profile");if(globalThis.MILITOPO_TRANSITION)await globalThis.MILITOPO_TRANSITION.navigate(url.href);else location.assign(url.href);return true}
  if(action==="create")return openBuilder(true);
  if(action==="open-publish"){
    const gate=operationAllowed("publish");if(!gate.ok){message(gate.reason);return false}
    return openBuilder(false,8);
  }
  if(action==="open-start-grid"){
    const ctx=current(),uid=state.auth.uid,id=ctx.eventId;
    const valid=()=>canManage()&&state.opened&&state.auth.uid===uid&&current().eventId===id;
    if(!valid()||!operationAllowed("starts").ok)return false;
    try{
      const {openStartGrid}=await import("./start-grid.js?v=2.1.48");
      if(valid())await openStartGrid({id,uid,name:ctx.eventName,valid});
    }catch(error){if(valid())globalThis.alert(error.message||"No se pudo abrir la parrilla.");}
    return true;
  }
  if(action==="field-pdf"){
    if(state.fieldPdfBusy||!canManage()||!operationAllowed("field").ok)return false;
    const id=current().eventId,uid=state.auth.uid;
    const valid=()=>canManage()&&state.opened&&state.auth.uid===uid&&current().eventId===id&&operationAllowed("field").ok;
    const button=state.root.querySelector('[data-mpp-action="field-pdf"]');
    const original=button.innerHTML;state.fieldPdfBusy=true;button.disabled=true;button.textContent="Preparando plano…";
    try{
      const blob=await globalThis.MILITOPO_R2_BRIDGE.fieldPlanPdf(id,valid);
      if(!valid())return false;
      const link=document.createElement("a");
      link.download="MILITOPO_Montaje_"+id+".pdf";
      link.href=URL.createObjectURL(blob);
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      return true;
    }catch(error){if(valid())globalThis.alert(error.message||"No se pudo generar el plano.");return false}
    finally{state.fieldPdfBusy=false;button.disabled=false;button.innerHTML=original}
  }
  if(action==="open-field"){
    const ctx=current(),uid=state.auth.uid,id=ctx.eventId;
    const valid=()=>canManage()&&state.opened&&state.auth.uid===uid&&current().eventId===id&&operationAllowed("field").ok;
    if(!valid())return false;
    try{
      const {openField}=await import("./field-operations.js?v=2.1.92");
      if(valid())await openField({uid,id,name:ctx.eventName,phase:status(ctx.status),valid});
    }catch(error){if(valid())globalThis.alert(error.message||"No se pudo abrir el montaje.");}
    return true;
  }
  if(action==="classic-finish"){
    try{await globalThis.MILITOPO_PACKAGE.openFinish(current().eventId);}catch(error){message(error.message||"No se pudo abrir el control de meta.");}
    return true;
  }
  if(action==="download-package")return exportPackage();
  if(action==="publish"||action==="package"||["participants","live","results"].includes(action)){
    state.operationKind=action;setScreen("operation");return true;
  }
  if(["launch-participants","launch-live","launch-results","launch-analysis"].includes(action)){
    const kind=action.slice(7);const gate=operationAllowed(kind);if(!gate.ok){message(gate.reason);return false}
    const openTool=bridge()?.shell?.premiumModule;
    if(typeof openTool!=="function"){message("Esta herramienta todavía se está inicializando. Vuelve a intentarlo.");return false}
    const ok=openTool(kind);if(ok!==true){message("No se pudo abrir la herramienta seleccionada.");return false}
    close();return true;
  }
  if(action==="builder"){if(!current().eventId){setScreen("races");message("Selecciona o crea una carrera para continuar.");return false}if(!isEditable(current().status)){setScreen("operations");message("El diseño de una carrera publicada está cerrado. La edición debe respetar sus bloqueos de seguridad.");return false}return openBuilder(false)}
  return false;
}
async function openDesignPanel(id){
  const api=globalThis.MILITOPO_V2_ORGANIZER_CENTER,uid=state.auth?.uid,admin=role()==="super_admin";
  if(!canManage()||(id&&!admin)||document.getElementById("mt-designs"))return;
  if(!api?.readDesigns){message("Espera a que termine de cargar el catálogo.");return}
  const dialog=document.createElement("dialog");dialog.id="mt-designs";
  dialog.setAttribute("aria-labelledby","mt-design-title");
  dialog.innerHTML=`<style>
  #mt-designs{background:linear-gradient(145deg,#24382c,#0b1710 66%);border:1px solid #ae955b;border-radius:22px;color:#faf7e9;width:min(92vw,480px);max-height:84dvh;box-sizing:border-box;padding:22px;font:500 16px/1.45 system-ui;overflow:auto}
  #mt-designs::backdrop{background:#010a06bc;backdrop-filter:blur(6px)}
  #mt-designs h2{color:#fff7de;line-height:1.12;font-size:26px;margin:6px 0 15px}
  #mt-designs small{color:#efd389;letter-spacing:1.6px;font-size:11px;font-weight:800}
  #mt-designs p{margin:10px 0 14px;font-size:15px;overflow-wrap:anywhere}
  #mt-designs input,#mt-designs button,#mt-designs a{box-sizing:border-box;width:100%;display:block;padding:13px;border-radius:13px;min-height:46px;font:inherit;color:inherit;background:#0d1e16;border:1px solid #8e825a;margin:9px 0;white-space:normal;overflow-wrap:anywhere}
  #mt-designs button{text-align:left;cursor:pointer}
  #mt-designs button span{display:block;color:#cedacf;font-size:13px}
  #mt-designs [data-primary],#mt-designs a{background:#f1ca75;color:#132016;font-weight:750;text-align:center;text-decoration:none}
  #mt-designs button:disabled{opacity:.55}
  #mt-designs summary{padding:12px 0;color:#ffe1a0;cursor:pointer;border-top:1px solid #ffffff25}
  #mt-designs [data-exit]{text-align:center;background:none}
  </style><small>MILITOPO · RECORRIDOS</small><h2 id="mt-design-title">${id?"Compartir plano y recorridos":"Planos y recorridos"}</h2><section></section><p role="status" aria-live="polite"></p><button type="button" data-exit>Cerrar</button>`;
  const body=dialog.querySelector("section"),note=dialog.querySelector("[role=status]"),exit=dialog.querySelector("[data-exit]");
  const valid=()=>dialog.open&&state.auth?.uid===uid&&canManage()&&admin===(role()==="super_admin");
  let busy=false;
  const cancel=()=>{if(!valid())dialog.close()};
  addEventListener("militopo:v2-auth-ready",cancel);
  addEventListener("militopo:v2-auth-signed-out",exitDesign);
  function exitDesign(){dialog.close()}
  dialog.addEventListener("close",()=>{

    removeEventListener("militopo:v2-auth-signed-out",exitDesign);removeEventListener("militopo:v2-auth-ready",cancel);dialog.remove();
  },{once:true});
  exit.onclick=()=>dialog.close();document.body.append(dialog);dialog.showModal();
  const issue=e=>e?.code==="permission-denied"?"Catálogo no disponible. Comprueba los permisos y las reglas de la versión 2.1.52.":e?.message||"No se pudo completar la operación.";
  const progress=(i,n)=>{note.textContent="Transfiriendo el diseño · "+i+" / "+n};
  function block(on){
    busy=on;exit.disabled=on;
    dialog.oncancel=on?e=>e.preventDefault():null;
    body.querySelectorAll("button").forEach(b=>b.disabled=on);
  }
  if(id){
    const source=state.rows.find(r=>r.eventId===id)?.eventName||id;
    let url="";
    const clearImage=()=>{if(url)URL.revokeObjectURL(url);url=""};
    dialog.addEventListener("close",clearImage,{once:true});
    function form(name=""){
      clearImage();
      body.innerHTML=`<p>Origen · ${esc(source)}</p>
      <p>Revisa el plano, las coordenadas y los recorridos que podrán copiar los organizadores.</p>
      <label>Nombre del diseño<input type="text" maxlength="80" autocomplete="off" placeholder="Ej. Sierra norte · 15 balizas"></label>
      <button data-primary type="button">Revisar antes de compartir</button>`;
      body.querySelector("input").value=name;
      body.querySelector("button").onclick=async()=>{
        if(!valid()||busy)return;
        const title=body.querySelector("input").value.trim();
        if(!title){note.textContent="Indica un nombre para el diseño.";return}
        block(true);note.textContent="Comprobando la versión guardada…";
        try{
          const info=await api.previewDesign(id,title);
          if(!valid())return;
          const {header:h,checkpoints:points,courses}=info.design;
          const layer=({custom:"Plano propio",mapant:"MapAnt",ign:"IGN",pnoa:"PNOA"})[h.mapSelection.layer];
          const coords=p=>p.lat.toFixed(5)+" · "+p.lon.toFixed(5);
          const center=h.pdfPlanCenterManual||h.mapSelection.workCenter;
          const extra=Object.values(h.premiumItineraries).reduce((n,r)=>n+r.points.length,0);
          if(info.image)url=URL.createObjectURL(info.image);
          body.innerHTML=`<small>REVISIÓN · ${info.key.slice(0,10)}</small>
          <h3 style="overflow-wrap:anywhere">${esc(title)}</h3>
          <p>${layer} · 1:${h.planScale===7500?"7.500":"10.000"} · ${h.controlCount} balizas · ${courses.length} rec.</p>
          ${url?`<img alt="Plano completo que se compartirá" style="width:100%;max-height:200px;object-fit:contain" src="${url}"><p>Se incluye toda la imagen, incluso las zonas ocultas.</p>`:"<p>Se conserva el encuadre. La cartografía se consulta al proveedor.</p>"}
          <p>Centro ${h.pdfPlanCenterManual?"del PDF":"de trabajo"} · ${coords(center)}</p>
          <details><summary>Coordenadas · ${points.length} puntos</summary>${points.map(p=>`<p><b>${esc(p.checkpointId)}</b> · ${coords(p)}<br>${esc(p.utm)}</p>`).join("")}</details>
          <details><summary>Recorridos · ${courses.length}</summary>${courses.map(c=>`<p><b>${esc(c.routeId)}</b><br>${esc(c.points.join(h.courseFormat==="linear"?" → ":" · "))}</p>`).join("")}</details>
          <p>Todos los organizadores podrán copiar este diseño, incluidos sus símbolos IOF${extra?" y "+extra+" puntos de itinerario":""}. No incluye participantes, horarios, resultados, notas libres ni plantillas de pinzas.</p>
          <p>Comparte solo ubicaciones y planos que puedas distribuir. Retirarlos después conserva las copias ya descargadas.</p>
          <button type="button" data-primary>Compartir con organizadores</button>
          <button type="button" data-edit>Volver a revisar</button>`;
          dialog.scrollTop=0;note.textContent="";
          body.querySelector("[data-edit]").onclick=()=>{note.textContent="";form(title)};
          body.querySelector("[data-primary]").onclick=async()=>{
            if(!valid()||busy)return;
            block(true);note.textContent="Verificando que el diseño sigue igual…";
            try{
              const added=await api.publishDesign(id,title,progress,info.key);
              if(!valid())return;
              clearImage();body.textContent=added?"Diseño compartido. Cada organizador podrá crear su propio borrador.":"Este diseño ya está en el catálogo.";
              note.textContent="";
            }catch(e){if(valid()){form(title);note.textContent=issue(e)}}finally{block(false)}
          };
        }catch(e){if(valid())note.textContent=issue(e)}finally{block(false)}
      };
    }
    form();
    return;
  }
  note.textContent="Consultando catálogo…";
  try{
    const rows=await api.readDesigns();
    if(!valid())return;
    note.textContent="";
    if(!rows.length){note.textContent="Todavía no hay diseños compartidos.";return}
    const list=()=>{
      body.innerHTML="<p>Elige un plano con sus recorridos. Tu copia se guardará en Mis carreras y podrás editarla sin cambiar el original.</p>";
      for(const row of rows){
        const h=row.header,button=document.createElement("button");
        const layer=({custom:"Plano propio",mapant:"MapAnt",ign:"IGN",pnoa:"PNOA"})[h.mapSelection.layer];
        button.type="button";button.innerHTML=`<b>${esc(h.eventName)}</b><span>Versión · ${esc(row.id.slice(0,10))}</span><span>${layer} · 1:${Number(h.planScale).toLocaleString("es-ES")} · ${(row.size/1048576).toFixed(2)} MiB</span><span>${({free:"Libre",mixed:"Mixta",score:"Score",linear:"Lineal"})[h.courseFormat]} · ${Number(h.controlCount)} balizas · ${h.punchMethod==="classic"?"Pinzas":"Móvil"}</span>`;
        body.append(button);
        button.onclick=()=>{
          if(!valid()||busy)return;
          note.textContent="";
          body.innerHTML=`<p>Crear un borrador de <b>${esc(h.eventName)}</b> con el plano y los recorridos. Revisa las plazas, la fecha, la ubicación y el fichaje.${h.punchMethod==="classic"?" Asigna tus propias pinzas.":""}</p>
          <button type="button" data-primary>Crear mi copia</button>
          ${admin?'<button type="button" data-retire style="color:#ffb6a8">Retirar del catálogo</button>':""}
          <button type="button" data-back>Volver a la lista</button>`;
          body.querySelector("[data-back]").onclick=()=>{note.textContent="";list()};
          if(admin)body.querySelector("[data-retire]").onclick=async e=>{
            if(!valid()||busy)return;
            if(!e.target.dataset.confirm){
              e.target.dataset.confirm="1";e.target.textContent="Confirmar retirada";
              note.textContent="Se cerrará la descarga para todos. Se mantienen los borradores y los planos ya descargados.";return;
            }
            block(true);
            try{await api.retireDesign(row);body.textContent="Diseño retirado del catálogo.";note.textContent=""}
            catch(err){note.textContent=issue(err)}finally{block(false)}
          };
          body.querySelector("[data-primary]").onclick=async()=>{
            if(!valid()||busy)return;
            block(true);note.textContent="Creando tu borrador…";state.pendingRecoveryId="catalog";
            try{
              if(!await api.useDesign(row,progress))throw Error("Hay otra operación en curso. Vuelve a intentarlo.");
              dialog.close();
            }catch(error){state.pendingRecoveryId="";note.textContent=issue(error)}
            finally{block(false)}
          };
        };
      }
    };
    list();
  }catch(e){note.textContent=issue(e)}
}

function onClick(e){
  const remove=e.target.closest("[data-remove-race]");
  if(remove){eraseDialog(state.rows.find(r=>r.eventId===remove.dataset.removeRace));return}
  if(e.target.closest("[data-retry-delete]")){eraseDialog(unfinished(),true);return}
  if(e.target.closest("[data-recover-previous]")){
    const b=premium.get("event-builder");
    if(b?.hasRecoverableDraft()&&b.open({fresh:false}))close();return;
  }
  const catalogue=e.target.closest("[data-mt-design]");
  if(catalogue){void openDesignPanel(catalogue.dataset.mtDesign);return}
  const search=e.target.closest(".mt-search");
  if(search){
    const input=search.querySelector("input");
    if(e.target.closest("[data-clear-search]")){input.value="";onInput({target:input});}
    input.focus({preventScroll:true});return;
  }
  const tab=e.target.closest("[data-mpp-profile-tab]");
  if(tab){
    const previous=tab.parentElement.style.getPropertyValue("--tab-index");
    profileTab=tab.dataset.mppProfileTab;
    if(statsVisible())void fetchRows(Date.now()-state.lastFetch>=30000);
    render(true);
    const selected=state.root.querySelector("[data-mpp-profile-tab][aria-pressed=true]");
    const nav=selected?.parentElement;
    if(nav&&previous&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
      const target=nav.style.getPropertyValue("--tab-index");
      if(target!==previous){
        nav.style.setProperty("--tab-index",previous);
        void nav.offsetWidth;
        nav.style.setProperty("--tab-index",target);
      }
    }
    selected?.focus({preventScroll:true});
    return;
  }
if(e.target.closest("[data-personal-edit]")){void editPersonal(false);return}const op=e.target.closest("[data-mpp-operation]");if(op){if(op.disabled)return;state.operationKind=op.dataset.mppOperation;setScreen("operation");return}const reuse=e.target.closest("[data-mpp-reuse]");if(reuse&&!reuse.disabled){loadRace(reuse.dataset.mppReuse,{reuse:true});return}const load=e.target.closest("[data-mpp-load]");if(load){loadRace(load.dataset.mppLoad);return}const button=e.target.closest("[data-mpp-action]");if(button&&!button.disabled)run(button.dataset.mppAction)}
function onInput(e){
  if(e.target.matches("[data-mpp-filter]")){if(state.filter===e.target.value)return;state.filter=e.target.value;state.raceLimit=10;changeFilter();return;}
  if(e.type!=="change"&&e.target.matches("[data-mpp-search]")){
    // Nunca reconstruir el input al teclear: iOS Safari perdería teclado y foco.
    if(state.search===e.target.value)return;
    state.search=e.target.value;state.raceLimit=10;
    const clear=state.root.querySelector("[data-clear-search]");
    if(clear)clear.hidden=!state.search;
    changeFilter(state.search.trim()?300:0);
  }
}
function open(screen){if(!canManage())return false;ensure();document.body.classList.add("mor-organizer-shell");globalThis.MILITOPO_V2_ORGANIZER_CENTER?.close?.();if(screen)state.screen=screen;state.root.classList.add("is-open");state.root.setAttribute("aria-hidden","false");document.body.classList.add("militopo-premium-home-open");render();state.opened=true;globalThis.MILITOPO_V2.firebase().then(svc=>{if(state.opened&&state.auth?.uid===svc.auth?.currentUser?.uid){watchMessages(svc);organizerAlerts()}}).catch(()=>{});activateScreen();return true}
async function prepare(){
  if(open("home")!==true)throw new Error("No se pudo abrir el Centro de Carreras. Revisa tu sesión y el permiso de organizador.");
  return state.root;
}
function close(){++navigationRequest;document.getElementById("mtCommunity")?.close();document.getElementById("mtAlerts")?.close();if(state.root?.querySelector("[data-profile-admin]")){globalThis.MILITOPO_R8_SUPER_ADMIN?.unmount?.();renderedView="";}state.powerMenu?.close();if(!state.root)return;state.root.classList.remove("is-open");state.root.setAttribute("aria-hidden","true");document.body.classList.remove("militopo-premium-home-open");state.opened=false}
function refresh(){if(state.opened)render(true)}
function onDraftSaved({eventId,eventName,courseFormat,punchMethod}={}){
  const id=String(eventId||"").trim(),name=String(eventName||"").trim();
  if(!id)return;
  const row=state.rows.find(item=>item.eventId===id);
  if(row&&name)row.eventName=name;
  if(row&&courseFormat&&punchMethod)Object.assign(row,{courseFormat,punchMethod});
  invalidateList();
  if(courseFormat&&punchMethod&&String(current().eventId||"")===id)cover={eventId:id,courseFormat,punchMethod};
  if(state.opened){render(true);void fetchRows(true);}
}
premium.register("organizer-home",Object.freeze({open,close,prepare,refresh,onDraftSaved,
  loadSupervised(id,reuse=false){
    if(role()!=="super_admin"||!canManage())return false;
    if(!state.opened&&!open("home"))return false;
    return loadRace(id,{reuse:reuse===true}).then(ok=>{
      if(!ok&&state.opened&&state.screen==="profile"&&state.notice&&!state.notice.startsWith("Selección cancelada"))
        $("[data-mpp-notice]",state.root)?.scrollIntoView?.({block:"nearest"});
      return ok;
    });
  },async afterPublication(id,uid,showMap){
    if(!canManage()||state.auth?.uid!==uid||current().eventId!==id)return false;
    ++navigationRequest;
    state.notice="";
    if(!open("operations"))return false;
    if(showMap)await run("open-field");
    return true;
  },isOpen:()=>state.opened,showRaces:()=>open("races"),showOperations:(kind)=>{if(kind){state.operationKind=kind;return open("operation")}return open("operations")},showOperation:(kind)=>{state.operationKind=kind||"publish";return open("operation")}}),{version:"r5",purpose:"r5-guided-operations-workspaces-and-official-engines"});
const listIdentity=a=>JSON.stringify([a?.uid,a?.role,a?.emailVerified===true]);
let lastIdentity=listIdentity(state.auth);
function switchAccount(auth){
  state.auth=auth;
  if(listIdentity(auth)!==lastIdentity){
    ++navigationRequest;document.getElementById("mtCommunity")?.close();
    finishOpening();lastIdentity=listIdentity(auth);invalidateList();
    profileTab="personal";state.profileRequest++;
    state.profile={uid:"",busy:false,loadedAt:0,user:null,history:null,profileError:"",historyError:""};
    page=emptyPage();cover=null;state.rows=[];state.rowsLoaded=false;state.rowsError="";
    state.pendingRecoveryId=state.search=state.notice="";state.filter="all";state.raceLimit=10;
    renderedView=lastListHtml="";lastListTarget=null;
    if(state.root){
      globalThis.MILITOPO_R8_SUPER_ADMIN?.unmount?.();
      $("[data-mpp-view]",state.root)?.replaceChildren();message("");
    }
    if(canManage()&&state.opened){render(true);activateScreen()}
  }
  if(!canManage())close();else if(state.opened&&state.screen==="profile")render(true);
}
addEventListener("militopo:v2-auth-ready",e=>switchAccount(e.detail||globalThis.MILITOPO_V2_AUTH||null));
addEventListener("militopo:v2-auth-signed-out",()=>switchAccount(null));
addEventListener("militopo:v2-cloud-event-applied",e=>{const id=String(e.detail?.eventId||"");if(!e.detail?.ok){if(pendingOpen&&id&&pendingOpen.id!==id&&!pendingOpen.reuse)return;finishOpening();if(state.pendingRecoveryId)message("No se pudo recuperar la carrera; la anterior permanece guardada.");state.pendingRecoveryId="";return}
  const previousSelection=state.pendingRecoveryId;
  if(!previousSelection||!(previousSelection===id||(e.detail?.reusedAsNew===true&&previousSelection===String(e.detail.sourceEventId||"")))){refresh();return}
  finishOpening();state.pendingRecoveryId="";invalidateList();cover=null;setScreen("home");
  message(e.detail?.reusedAsNew===true?`BORRADOR NUEVO CREADO: ${id}. Diseño copiado, sin participantes ni resultados.`:"Carrera cargada correctamente. Ya puedes continuar.")});
["militopo:registration-state","militopo:v2-event-status","militopo:v2-event-status-changed","militopo:r5-reuse-complete","militopo:premium-builder-p2c-complete"].forEach(ev=>addEventListener(ev,()=>setTimeout(refresh,120)));
addEventListener("offline",()=>{invalidateList();if(needsRaces())message("Sin conexión. Puedes continuar la carrera que tienes abierta.");refresh()});
addEventListener("online",()=>{if(state.notice.startsWith("Sin conexión"))message("");refresh();if(needsRaces())void fetchRows(true);else void updateCover()});
if(globalThis.MILITOPO_V2_AUTH)state.auth=globalThis.MILITOPO_V2_AUTH;

// Reintentar la cola también al volver al Centro sin abrir el mapa.
function resumeFieldQueue(){
  if(!canManage()||!navigator.onLine)return;
  const uid=state.auth.uid;
  try{
    if(Object.keys(localStorage).some(k=>k.startsWith("militopo:field:1:"+encodeURIComponent(uid)+":")))
      import("./field-store.js?v=2.1.48").then(m=>m.resumePending(uid)).catch(()=>{});
  }catch(_){ /* El diálogo avisará si el almacenamiento no está disponible. */ }
}
addEventListener("online",resumeFieldQueue);
addEventListener("militopo:v2-auth-ready",resumeFieldQueue);
resumeFieldQueue();
