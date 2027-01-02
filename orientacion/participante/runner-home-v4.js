import {mixedHits,modeText,modeBadges,runnerModes,measures} from "../js/core/race-modes.js?v=2.1.95";
import {resultLabel,rankExplanation,gpsNote,optionalCount} from "../../js/v2/data/result-labels.js?v=2.1.36";
import {watchMessages,updateAlerts} from "../js/ui/private-support.js?v=2.1.95";
import {raceFactsHtml} from "../js/core/race-facts.js?v=2.0.107";
import { endSession } from "../../js/v2/auth/end-session.js?v=2.1.70";
import {itineraryAnalysisHtml} from "../../js/v2/race/itinerary-analysis-ui.js?v=2.0.42";
import {bindPowerMenu} from "../../js/v2/ui/power-menu.js?v=2.0.42";
import {raceInfoHtml,setRaceInfoContext,clearRaceInfo} from "../../js/v2/race/race-info-ui.js?v=2.0.78";
import {personalProfileHtml,openPersonalProfileEditor} from "../../js/v2/profile/personal-profile-ui.js?v=2.1.26";
/* MILITOPO V2 · R8J/R8K · Runner: perfil fotográfico profesional y clasificación histórica visual. */
import { loadRunnerRecovery } from "./runner-live-loader.js?v=2.1.95";
import "./runner-history-v2.js?v=2.1.84";
// El historial también muestra el plano en carrera y debe estar disponible al iniciar.
// El análisis individual sólo se ejecuta al pedir un resultado o su reproducción.
async function loadPersonalAnalysis() {
  try { return await import("./runner-analysis.js?v=2.1.95"); }
  catch (error) {
    console.warn("[MILITOPO] Análisis individual", error);
    throw new Error("No se pudo cargar el análisis. Comprueba la conexión y vuelve a abrir el resultado.");
  }
}
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import {
  initializeAuth,getAuth,indexedDBLocalPersistence,browserLocalPersistence,browserSessionPersistence,
  onAuthStateChanged,signOut,updateProfile
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import { getFirestore, doc, getDoc, collection, query, where, onSnapshot, updateDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js";
import { openProfilePhotoMenu, openProfilePhotoViewer } from "../../js/v2/profile/profile-photo-ui.js?v=v2-r8l-profile-photo-square-20261009";

const VERSION="v2-r9n-provisional-classification-20261011";
const REGION="europe-west1";
const APP_NAME="militopo-v2";
const HISTORY_PAGE=6;
function raceDescriptionHtml(event){
  const description=String(event?.description||"").trim().slice(0,500);
  return description?`<p class="race-description">${esc(description)}</p>`:"";
}
function paintRaceDescription(node,event){
  if(!node)return;
  node.textContent=String(event?.description||"").trim().slice(0,500);
  node.hidden=!node.textContent;
}

window.__MILITOPO_RUNNER_HOME_V4_BOOTED=true;
try{clearTimeout(window.__MILITOPO_RUNNER_HOME_V4_WATCHDOG);}catch(_){ }

const els={
  name:document.getElementById("rhName"),meta:document.getElementById("rhMeta"),avatar:document.getElementById("rhAvatar"),roleBadge:document.getElementById("rhRoleBadge"),
  logoutBtn:document.getElementById("rhPowerBtn"),photoBtn:document.getElementById("rhPhotoBtn"),photoStatus:document.getElementById("rhPhotoStatus"),
  status:document.getElementById("rhStatus"),activeEvents:document.getElementById("rhActiveEvents"),historyEvents:document.getElementById("rhHistoryEvents"),
  activeCount:document.getElementById("rhActiveCount"),historyCount:document.getElementById("rhHistoryCount"),retry:document.getElementById("rhRetry"),
  headerUser:document.getElementById("rhHeaderUser"),headerHandle:document.getElementById("rhHeaderHandle"),hero:document.getElementById("rhDashboardHero"),
  dashActive:document.getElementById("rhDashActive"),dashFinished:document.getElementById("rhDashFinished"),dashTotal:document.getElementById("rhDashTotal"),dashKm:document.getElementById("rhDashKm"),
  historyMore:document.getElementById("rhHistoryMore"),histAll:document.getElementById("rhHistAll"),histFinished:document.getElementById("rhHistFinished"),histIncomplete:document.getElementById("rhHistIncomplete"),histNotStarted:document.getElementById("rhHistNotStarted"),resultModal:document.getElementById("rhResultModal"),resultTitle:document.getElementById("rhResultTitle"),resultDescription:document.getElementById("rhResultDescription"),resultBody:document.getElementById("rhResultBody"),resultClose:document.getElementById("rhResultClose"),
  inviteEvents:document.getElementById("rhInviteEvents"),inviteCount:document.getElementById("rhInviteCount"),raceNotice:document.getElementById("rhRaceNotice"),
  upcomingCard:document.getElementById("rhUpcomingCard"),recentCard:document.getElementById("rhRecentCard"),
  raceModal:document.getElementById("rhRaceModal"),raceTitle:document.getElementById("rhRaceTitle"),raceDescription:document.getElementById("rhRaceDescription"),raceBody:document.getElementById("rhRaceBody"),raceClose:document.getElementById("rhRaceClose"),
  profileParticipations:document.getElementById("rhProfileParticipations"),profileFinished:document.getElementById("rhProfileFinished"),profileIncomplete:document.getElementById("rhProfileIncomplete"),profileKm:document.getElementById("rhProfileKm"),profileControls:document.getElementById("rhProfileControls"),profileElevation:document.getElementById("rhProfileElevation"),profilePenalty:document.getElementById("rhProfilePenalty"),profileDiscarded:document.getElementById("rhProfileDiscarded"),profileCompletion:document.getElementById("rhProfileCompletion"),profileBestRank:document.getElementById("rhProfileBestRank"),
  performanceHeadline:document.getElementById("rhPerformanceHeadline"),performanceSub:document.getElementById("rhPerformanceSub"),performanceRing:document.getElementById("rhPerformanceRing"),perfKmAvg:document.getElementById("rhPerfKmAvg"),perfPenaltyAvg:document.getElementById("rhPerfPenaltyAvg"),perfStreak:document.getElementById("rhPerfStreak"),perfDiscardAvg:document.getElementById("rhPerfDiscardAvg"),performanceList:document.getElementById("rhPerformanceList"),performanceCount:document.getElementById("rhPerformanceCount"),profileHistoryBtn:document.getElementById("rhProfileHistoryBtn"),
  recordDistance:document.getElementById("rhRecordDistance"),recordDistanceEvent:document.getElementById("rhRecordDistanceEvent"),recordElevation:document.getElementById("rhRecordElevation"),recordElevationEvent:document.getElementById("rhRecordElevationEvent"),recordControls:document.getElementById("rhRecordControls"),recordControlsEvent:document.getElementById("rhRecordControlsEvent"),recordBestRank:document.getElementById("rhRecordBestRank"),recordBestRankEvent:document.getElementById("rhRecordBestRankEvent"),
  resumeRace:document.getElementById("rhResumeRace"),network:document.querySelector(".online")
};

let auth=null,currentUser=null,profile=null,currentRaceTab="active",currentMainTab="home";
let functions=null,historyRows=[],activeRows=[],inviteRows=[],historyVisible=HISTORY_PAGE,historyFilter="all",inviteBusy=false;
let invitationSession=null,inviteEmailRows=new Map(),inviteUidRows=new Map();
let activeEventUnsubs=new Map(),activeRefreshTimer=0,activeRefreshRequest=null,lastActiveRefreshAt=0,currentApp=null;
const completedEventIds=new Set();
let postRaceRefreshTimer=0,eventsRequest=null;
// P1.6: una recuperación de cuenta a la vez, sin recargar la página ni tocar GPS.
let accountRefreshPromise=null,accountRecoveryTimer=0,accountRecoveryAttempts=0;
let accountRecoveryPending=true,accountRecoveryGeneration=0,accountClosing=false;
const classificationCache=new Map();
let recoveryAccountUid=null;

function text(el,v){if(el)el.textContent=String(v??"");}
function esc(v){return String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));}
function setStatus(message,type=""){text(els.status,message);if(els.status)els.status.className=`status${type?` ${type}`:""}`;}
function initials(name){const p=String(name||"").trim().split(/\s+/).filter(Boolean);return ((p[0]?.[0]||"")+(p[1]?.[0]||"")).toUpperCase()||"M";}
function withTimeout(promise,ms,label){
  let timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label||"TIMEOUT")),ms);});
  return Promise.race([promise,timeout]).finally(()=>clearTimeout(timer));
}
function config(){const cfg=globalThis.MILITOPO_V2_CONFIG;if(!cfg?.configured||!cfg.firebase?.apiKey)throw new Error("La configuración Firebase V2 no está disponible.");return cfg.firebase;}
function findApp(){return getApps().find(a=>a.name===APP_NAME)||null;}
async function initFirebase(){
  setStatus("Inicializando tu sesión MILITOPO…");
  if(globalThis.MILITOPO_V2?.firebase){
    try{const svc=await globalThis.MILITOPO_V2.firebase();auth=svc.auth;functions=svc.functions;return svc.app;}catch(error){console.warn("[MILITOPO runner singleton]",error);}
  }
  const app=findApp()||initializeApp(config(),APP_NAME);
  try{auth=initializeAuth(app,{persistence:[indexedDBLocalPersistence,browserLocalPersistence,browserSessionPersistence]});}catch(error){if(String(error?.code||"").includes("already-initialized"))auth=getAuth(app);else throw error;}
  functions=getFunctions(app,REGION);return app;
}
async function waitForUser(){
  setStatus("Recuperando tu sesión MILITOPO…");
  if(auth.currentUser)return auth.currentUser;
  let unsubscribe;
  try{
    const session=new Promise((resolve,reject)=>{
      unsubscribe=onAuthStateChanged(auth,resolve,reject);
    });
    return await withTimeout(session,10000,"No se detectó una sesión activa en este dispositivo.");
  }finally{
    unsubscribe?.();
  }
}
function runnerAuthContext(){
  if(!currentUser?.uid)return null;
  const username=String(profile?.usernameKey||profile?.username||"").replace(/^@/,"").trim().toLowerCase();
  return {uid:String(currentUser.uid),email:currentUser.email||null,displayName:String(profile?.displayName||currentUser.displayName||currentUser.email||"Corredor"),username:username||null,role:"runner",photoURL:String(profile?.photoURL||currentUser.photoURL||"")||null};
}
function publishRunnerAuth(){
  const ctx=runnerAuthContext();if(!ctx)return;
  globalThis.MILITOPO_V2_AUTH={...ctx};
  if(auth && functions){watchMessages({auth,callable:(name,data)=>httpsCallable(functions,name)(data)});refreshRunnerAlerts()}
  try{globalThis.dispatchEvent(new CustomEvent("militopo:v2-auth-ready",{detail:{...ctx}}));}catch(_){}
}
function updateConnectivity(){
  if(!els.network)return;const online=navigator.onLine!==false;
  els.network.innerHTML=`<i></i>${online?"EN LÍNEA":"SIN COBERTURA"}`;
  els.network.classList.toggle("is-offline",!online);
}

function paintRunnerAvatar(name,photoURL=""){
  if(!els.avatar)return;
  const url=String(photoURL||"").trim();
  els.avatar.replaceChildren();
  if(url){const img=document.createElement("img");img.src=url;img.alt="";img.decoding="async";img.referrerPolicy="no-referrer";img.addEventListener("error",()=>{els.avatar.textContent=initials(name)},{once:true});els.avatar.appendChild(img);}else els.avatar.textContent=initials(name);
}
function runnerPhotoMessage(message,type=""){
  if(!els.photoStatus)return;els.photoStatus.textContent=String(message||"");els.photoStatus.className=`profile-photo-status${type?` ${type}`:""}`;
}
async function saveRunnerPhotoBlob(blob){
  if(!currentUser||!currentApp||!blob)return;if(navigator.onLine===false){runnerPhotoMessage("Necesitas conexión para cambiar la foto.","err");return;}
  if(els.photoBtn)els.photoBtn.disabled=true;runnerPhotoMessage("Subiendo foto…");
  try{const sdk=await import("https://www.gstatic.com/firebasejs/12.19.0/firebase-storage.js");const storage=sdk.getStorage(currentApp),target=sdk.ref(storage,`avatars/${currentUser.uid}/profile.jpg`);await sdk.uploadBytes(target,blob,{contentType:"image/jpeg",cacheControl:"public,max-age=3600"});const basePhotoURL=await sdk.getDownloadURL(target);const photoURL=`${basePhotoURL}${basePhotoURL.includes("?")?"&":"?"}v=${Date.now()}`;await updateProfile(currentUser,{photoURL});const db=getFirestore(currentApp);await setDoc(doc(db,"users",currentUser.uid),{photoURL,updatedAt:serverTimestamp()},{merge:true});profile={...(profile||{}),photoURL};classificationCache.clear();paintRunnerAvatar(String(profile?.displayName||currentUser.displayName||currentUser.email||"Usuario"),photoURL);publishRunnerAuth();runnerPhotoMessage("Foto actualizada.","ok");}
  catch(error){console.error("[MILITOPO runner photo]",error);const code=String(error?.code||"");runnerPhotoMessage(code.includes("storage/unauthorized")?"Falta desplegar las reglas de Storage de este bloque.":String(error?.message||"No se pudo actualizar la foto."),"err");throw error}
  finally{if(els.photoBtn)els.photoBtn.disabled=false;}
}
function openRunnerPhotoMenu(){
  if(!currentUser)return;const name=String(profile?.displayName||currentUser.displayName||currentUser.email||"Usuario"),photoURL=String(profile?.photoURL||currentUser.photoURL||"");
  openProfilePhotoMenu({photoURL,name,canChange:true,onSave:saveRunnerPhotoBlob});
}

async function editRunnerPersonal(){
 if(!currentUser||!currentApp)return;
 try{await openPersonalProfileEditor({app:currentApp,firestore:getFirestore(currentApp),user:currentUser,onSaved:saved=>{if(!saved)return loadProfile(currentApp,currentUser);profile={...profile,displayName:saved.displayName,preferences:{...profile?.preferences,personalProfile:saved.personal}};paintRunnerProfile(currentUser,profile);publishRunnerAuth();}});}catch(error){runnerPhotoMessage(error?.message||String(error),"error");}
}
function paintRunnerProfile(user,data={}){
  const personal=document.getElementById("rhPersonalProfile");if(personal){personal.innerHTML=personalProfileHtml(data,user.email);personal.querySelector("[data-personal-edit]")?.addEventListener("click",editRunnerPersonal);}
  const displayName=String(data.displayName||user.displayName||user.email||"Usuario").trim();
  const username=String(data.usernameKey||data.username||"").trim().toLowerCase().replace(/^@/,"");
  text(els.name,displayName);text(els.headerUser,displayName);text(els.headerHandle,username?`@${username}`:"");text(els.meta,`${username?`@${username} · `:""}${user.email||""}`);
  const roleKey=String(data.role||"runner").toLowerCase();const roleLabel=roleKey==="super_admin"?"SÚPER ADMIN":roleKey==="organizer"?"ORGANIZADOR":"CORREDOR";text(els.roleBadge,roleLabel);if(els.roleBadge)els.roleBadge.dataset.badge=["organizer","super_admin"].includes(roleKey)?roleKey:"runner";text(document.getElementById("rhHeaderRole"),roleLabel);
  paintRunnerAvatar(displayName,data.photoURL||user.photoURL||"");
  if(els.logoutBtn)els.logoutBtn.disabled=false;
}

async function loadProfile(app,user){
  const db=getFirestore(app);let data=profile||{},loaded=false;
  try{const snap=await withTimeout(getDoc(doc(db,"users",user.uid)),8000,"El perfil tardó demasiado en responder.");data=snap.exists()?(snap.data()||{}):{};loaded=true;}catch(error){console.warn("[MILITOPO runner profile]",error);}
  if(accountClosing||auth?.currentUser?.uid!==user.uid)return false;
  profile=data;
  paintRunnerProfile(user,data);
  publishRunnerAuth();
  await enableOrganizerModeIfAuthorized(user);
  return loaded;
}

const switchExperience = document.getElementById("rhSwitchOrganizer");
let picker = null;
let organizerUid = "";
let runnerStarted = false;
const updateReturn=globalThis.MILITOPO_UPDATE_RETURN;
const returningToRun=uid=>updateReturn?.mode==="runner"&&(!updateReturn.uid||updateReturn.uid===uid);
let wantsPicker = new URLSearchParams(location.search).get("experiencia") === "1";

// El icono de la PWA participante abre la raíz sin parámetros.
let checkLaunchExperience = (!document.referrer || performance.getEntriesByType("navigation")[0]?.type === "reload") &&
  !location.search && !location.hash &&
  (navigator.standalone === true || matchMedia("(display-mode: standalone)").matches);

function clearPickerRequest() {
  if (!wantsPicker) return;
  wantsPicker = false;
  const url = new URL(location.href);
  url.searchParams.delete("experiencia");
  history.replaceState(history.state, "", url);
}

function closeRunnerPicker() {
  closeOrganizerFrame();
  picker?.resetChoice();
  picker?.remove();
  picker = null;
  document.body.classList.remove("runner-choosing");
}

function openRunnerPicker(user = auth?.currentUser) {
  if (picker || !organizerUid || organizerUid !== auth?.currentUser?.uid || accountClosing) return;
  picker = window.createMilitopoExperiencePicker(mode => {
    if (accountClosing) return false;
    if (organizerUid !== auth?.currentUser?.uid) {
      reportPickerError(new Error("La sesión ha cambiado. Vuelve a iniciar sesión."));
      return false;
    }
    if (mode === "runner") {
      const source = picker;
      const reveal = async signal => {
        if (!runnerStarted) {
          const ready = await boot();
          if (signal.aborted || !picker || user.uid !== auth?.currentUser?.uid) return;
          if (!ready && !globalThis.MILITOPO_RUNNER_OFFLINE_READY)
            throw new Error("No se pudo preparar Correr. Vuelve a intentarlo.");
          runnerStarted = true;
        }
        if (source !== picker || user.uid !== auth?.currentUser?.uid) return;
        const shown = await source.revealChoice(signal, () => {
          if (source !== picker || user.uid !== auth?.currentUser?.uid) return false;
          document.body.classList.remove("runner-choosing");
          window.scrollTo({top:0,behavior:"instant"});
        });
        if (!shown || source !== picker) return;
        closeRunnerPicker();
        clearPickerRequest();
        switchExperience.focus({preventScroll:true});
      };
      const button = picker.querySelector('[data-mor-choice="runner"]');
      void globalThis.MILITOPO_TRANSITION.runInline(button, reveal).then(ok=>{if(!ok)source.resetChoice()}).catch(reportPickerError);
    } else if (mode === "organizer") {
      void enterOrganizer(picker, user.uid).catch(reportPickerError);
    }
  });
  picker.querySelector("[data-mor-user]").textContent = profile?.displayName || user?.displayName || "";
  picker.hidden = false;
  const entering = globalThis.MILITOPO_TRANSITION?.isEntering("runner");
  if (entering) picker.setAttribute("data-mp-landed", "");
  document.body.append(picker);
  document.body.classList.add("runner-choosing");
  window.scrollTo({top:0,behavior:"instant"});
  if (!entering) picker.querySelector("[data-mor-choice]").focus({preventScroll:true});
}

// La PWA de corredor tiene su propio ámbito. Su documento superior no cambia.
let center = null;
function closeOrganizerFrame() {
  const active = center;
  if (!active) return;
  center = null;
  clearTimeout(active.timeout);
  active.controller.abort();
  active.frame.remove();
  document.body.classList.remove("runner-organizing");
  if(typeof refreshOwnSlots==="function")refreshOwnSlots();
  if (picker === active.source) {
    picker.hidden = false;
    picker.resetChoice();
    picker.querySelector('[data-mor-choice="organizer"]')?.focus({preventScroll:true});
  }
}

function checkOrganizerSession(uid) {
  if (accountClosing || !uid || uid !== auth?.currentUser?.uid || uid !== organizerUid)
    throw new Error("La sesión ha cambiado. Vuelve a iniciar sesión.");
  if (document.querySelector("#m2RaceV2.m2race-is-racing,[data-militopo-runner-active='true']"))
    throw new Error("Finaliza tu carrera antes de cambiar de modo para mantener el seguimiento GPS.");
}

async function enterOrganizer(source, uid) {
  if (center || !source || source !== picker) return;
  checkOrganizerSession(uid);
  const frame = document.createElement("iframe");
  frame.id = "runnerOrganizerFrame";
  frame.title = "Centro de carreras";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.src = new URL("../centro.html?v=2.1.95&militopo_mode=organizer", location.href).href;
  const controller = new AbortController();
  const {signal} = controller;
  const active = center = {frame, source, controller};
  const fail = message => {
    if (center !== active) return;
    closeOrganizerFrame();
    if (source === picker) reportPickerError(new Error(message));
  };
  const incomplete = "No se ha podido abrir el Centro de carreras. Vuelve a pulsar Organizar.";
  active.timeout = setTimeout(() => fail(incomplete), 32000);
  frame.onerror = () => fail(incomplete);
  try {
    document.body.append(frame);
    // No esperar a load, a las teselas del mapa ni a una segunda animación.
    const child = await window.MILITOPO_TRANSITION.waitFor(() => {
      checkOrganizerSession(uid);
      const win = frame.contentWindow;
      if (!win?.MILITOPO_EMBEDDED_CENTER || !win.MILITOPO_ENTRY_AUTH_READY) return false;
      const session = win.MILITOPO_V2_AUTH;
      if (!session?.emailVerified || session.uid !== uid)
        throw new Error("No se pudo confirmar tu sesión de organizador. Comprueba tu conexión y vuelve a entrar.");
      if (!["organizer","super_admin"].includes(session.role))
        throw new Error("Esta cuenta no tiene permiso para organizar carreras.");
      return win.MILITOPO_ORIENTATION_MODES?.canOrganize() &&
        win.MILITOPO_PREMIUM?.get("organizer-home") && win.MILITOPO_PREMIUM.get("event-builder") && win;
    }, signal);
    if (signal.aborted) return;
    // El documento interior puede recibir un inset de cero en iOS.
    // Medir la zona segura del contenedor también al rotar el dispositivo.
    const syncTop = () => {
      if (center !== active || signal.aborted) return;
      const inset = getComputedStyle(frame).getPropertyValue("--mp-device-top").trim();
      child.document.documentElement.style.setProperty("--mp-host-top", inset || "0px");
    };
    syncTop();
    window.addEventListener("resize", syncTop, {signal});
    window.visualViewport?.addEventListener("resize", syncTop, {signal});
    const home = await child.MILITOPO_ORIENTATION_MODES.prepareEntry(signal);
    const ready = () => {
      if (signal.aborted || source !== picker || center !== active) return false;
      checkOrganizerSession(uid);
      // El Centro prepara su propia vista. Sus accesos pueden cambiar de pestaña.
      return child.MILITOPO_V2_AUTH?.uid === uid && child.MILITOPO_ORIENTATION_MODES?.canOrganize() &&
        child.MILITOPO_PREMIUM.get("organizer-home")?.isOpen() &&
        home && child.document.getElementById("militopoPremiumHome") === home &&
        home.classList.contains("is-open") && home.getBoundingClientRect().width > 0 &&
        !!home.querySelector("[data-mpp-view]")?.firstElementChild;
    };
    if (!ready()) return fail(incomplete);
    const shown = await source.revealChoice(signal, () => {
      if (!ready()) return false;
      document.body.classList.add("runner-organizing");
      if(typeof refreshOwnSlots==="function")refreshOwnSlots();
      frame.removeAttribute("aria-hidden");
    });
    if (!shown || !ready()) return fail(incomplete);
    clearTimeout(active.timeout);
    source.hidden = true;
    source.resetChoice();
    frame.tabIndex = 0;
    frame.focus({preventScroll:true});
  } catch (error) {
    if (!signal.aborted) {
      console.warn("[MILITOPO] Centro de carreras", error);
      fail(/^(La sesión|Finaliza tu|No se pudo confirmar|Esta cuenta)/.test(error?.message) ? error.message : incomplete);
    }
  }
}

window.MILITOPO_ORGANIZER_HOST = Object.freeze({
  accepts(child) {
    if (!center || child !== center.frame.contentWindow) return false;
    // Una recarga del centro (actualización) no debe mostrar el editor de base.
    if (center.document && center.document !== child.document) {
      closeOrganizerFrame();
      return true;
    }
    center.document = child.document;
    return true;
  },
  leave(child) {
    if (!center || child !== center.frame.contentWindow) return false;
    closeOrganizerFrame();
    return true;
  }
});
window.addEventListener("pagehide", closeOrganizerFrame);

function reportPickerError(error) {
  picker?.resetChoice();
  if(picker)document.body.classList.add("runner-choosing");
  if (picker) picker.querySelector("[data-mor-error]").textContent = error.message;
}

async function prepareRunnerEntry() {
  if (!wantsPicker) return boot();
  try {
    await initFirebase();
    const user = await waitForUser();
    if (user?.emailVerified) {
      if(returningToRun(user.uid)){clearPickerRequest();return boot()}
      const token = await withTimeout(user.getIdTokenResult(), 8000, "No se pudo comprobar tu cuenta.");
      if (auth.currentUser?.uid === user.uid && ["organizer","super_admin"].includes(token.claims.role)) {
        organizerUid = user.uid;
        openRunnerPicker(user);
        return true;
      }
    }
  } catch (error) {
    console.warn("MILITOPO: se recupera el acceso habitual de Orientación", error);
    location.replace("../");
    return false;
  }
  clearPickerRequest();
  return boot();
}

async function enableOrganizerModeIfAuthorized(user){
  const button=switchExperience;if(!button)return;
  try{
    const claim=String((await withTimeout(user.getIdTokenResult(),8000,"No se pudo comprobar el modo organizador."))?.claims?.role||"runner");
    /* Un botón de navegación no concede privilegios. La entrada Organizer
       vuelve a pasar por Auth/Firestore y sus reglas reales. */
    if(accountClosing || user.uid!==auth?.currentUser?.uid)return;
    if(claim!=="organizer"&&claim!=="super_admin"){
      checkLaunchExperience=false;organizerUid="";button.hidden=true;closeRunnerPicker();clearPickerRequest();return;
    }
    organizerUid=user.uid;
    button.hidden=false;
  }catch(error){console.warn("MILITOPO modo organizador: no se pudo verificar el rol",error)}
}

function statusES(s){return ({draft:"BORRADOR",prepared:"PREPARADO",published:"PUBLICADA",live:"EN DIRECTO",finished:"FINALIZADA",archived:"FINALIZADA",incomplete:"INCOMPLETO",not_started:"NO SALIÓ"})[String(s||"").toLowerCase()]||String(s||"").toUpperCase();}
function formatDuration(ms){const n=Number(ms);if(!Number.isFinite(n)||n<0)return "—";const total=Math.floor(n/1000),h=Math.floor(total/3600),m=Math.floor((total%3600)/60),s=total%60;return h>0?`${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`:`${m}:${String(s).padStart(2,"0")}`;}
let shortDate;
function formatDate(ms){const n=Number(ms);if(!Number.isFinite(n)||n<=0)return "";try{return (shortDate??=new Intl.DateTimeFormat("es-ES",{day:"2-digit",month:"short",year:"numeric"})).format(new Date(n));}catch(_){return "";}}
function formatKm(m){const n=Number(m);return Number.isFinite(n)&&n>0?`${(n/1000).toFixed(2)} km`:"0.00 km";}
function formatKmCompact(km){const n=Number(km);if(!Number.isFinite(n)||n<=0)return "0 km";const digits=n>=100?0:1;return `${n.toFixed(digits).replace(".",",")} km`;}
function formatPenalty(ms){const n=Math.max(0,Number(ms||0));return n>0?`+${formatDuration(n)}`:"0:00";}
function stateClass(s){const v=String(s||"").toLowerCase();return ["live","published","finished","incomplete","not_started"].includes(v)?v:"";}
function metric(label,value){return `<div class="metric"><small>${esc(label)}</small><b>${esc(value)}</b></div>`;}
function historyEventIdSet(){return new Set(historyRows.map(row=>String(row?.eventId||"")).filter(Boolean));}
function inviteSeenStorageKey(scope="invites"){return `militopo_v2_runner_${scope}_seen_${String(currentUser?.uid||"guest")}`;}
function readSeenInviteIds(scope="invites"){try{const raw=JSON.parse(localStorage.getItem(inviteSeenStorageKey(scope))||localStorage.getItem(inviteSeenStorageKey())||"[]");return new Set(Array.isArray(raw)?raw.map(String):[]);}catch(_){return new Set();}}
function markInvitesSeen(scope){
  if (!currentUser?.uid || !inviteRows.length) return;
  const seen = readSeenInviteIds(scope);
  const previousSize = seen.size;
  for (const row of inviteRows) seen.add(String(row.id));
  if (seen.size === previousSize) return;
  try { localStorage.setItem(inviteSeenStorageKey(scope), JSON.stringify([...seen].slice(-120))); } catch (_) {}
}
function markVisibleInvitesSeen(){
  markInvitesSeen("races");
  if (currentRaceTab === "invites") markInvitesSeen("invites");
}
function updateInviteNotifications(){
 refreshRunnerAlerts();
 const seen=readSeenInviteIds(),racesSeen=readSeenInviteIds("races"),unseen=inviteRows.filter(row=>!seen.has(String(row.id))).length;
 const inviteTab=document.querySelector('[data-race-tab="invites"]');
 if(els.raceNotice)els.raceNotice.hidden=!inviteRows.some(row=>!racesSeen.has(String(row.id)));
 inviteTab?.classList.toggle("has-notification",unseen>0);
 // El contador refleja las pendientes. El acento naranja señala las nuevas.
 if(inviteTab)inviteTab.setAttribute("aria-label",inviteRows.length?`Invitaciones, ${inviteRows.length} pendiente${inviteRows.length===1?"":"s"}${unseen?`, ${unseen} nueva${unseen===1?"":"s"}`:""}`:"Invitaciones");
}

function markTab(button,selected){
  button.classList.toggle("is-active",selected);
  button.setAttribute("aria-pressed",String(selected));
  if(selected)button.parentElement.style.setProperty("--tab-index",Array.prototype.indexOf.call(button.parentElement.children,button));
}
function setMainTab(tab){
  const previous=currentMainTab;
  currentMainTab=["home","races","profile"].includes(tab)?tab:"home";
  document.querySelectorAll("[data-runner-tab]").forEach(btn=>markTab(btn,btn.dataset.runnerTab===currentMainTab));
  document.querySelectorAll("[data-runner-panel]").forEach(panel=>panel.classList.toggle("is-active",panel.dataset.runnerPanel===currentMainTab));
  if(previous!==currentMainTab)globalThis.MILITOPO_TRANSITION?.soft(document.querySelector(`[data-runner-panel="${currentMainTab}"]`));
  if(currentMainTab==="races"){markVisibleInvitesSeen();updateInviteNotifications();}
  hydrateVisibleRanks();
  if(currentMainTab==="profile"){renderProfileStats();}
  window.scrollTo({top:0,behavior:"auto"});
}
function setRaceTab(tab){
  const previous=currentRaceTab;
  currentRaceTab=["active","invites","history"].includes(tab)?tab:"active";
  document.querySelectorAll("[data-race-tab]").forEach(btn=>markTab(btn,btn.dataset.raceTab===currentRaceTab));
  document.querySelectorAll("[data-race-panel]").forEach(panel=>panel.classList.toggle("is-active",panel.dataset.racePanel===currentRaceTab));
  hydrateVisibleRanks();
  if(currentMainTab==="races"&&currentRaceTab==="invites"){markVisibleInvitesSeen();updateInviteNotifications();}
  if(previous!==currentRaceTab)globalThis.MILITOPO_TRANSITION?.soft(document.querySelector(`[data-race-panel="${currentRaceTab}"]`));
}

async function enterRace(eventId){
  const id=String(eventId||"").trim();if(!id||!currentUser?.uid)return;
  let ev=activeRows.find(row=>String(row.eventId)===id);
  if(!ev){setStatus("No se encontró esta carrera en tu sesión.","err");return;}
  if(String(ev.status||"").toLowerCase()!=="live"){setStatus("La carrera todavía no está EN DIRECTO.","err");return;}
  try{
    setStatus(`Conectando con ${ev.eventName||"la carrera"}…`);
    functions=functions||getFunctions(currentApp||findApp(),REGION);
    const join=httpsCallable(functions,"runnerJoinLive");
    const response=await withTimeout(join({mixedVersion:1,eventId:id,clientVersion:VERSION}),12000,"No se pudo abrir la sesión Live V2.");
    const data=response?.data||{};const runId=String(data.runId||ev.liveRunId||"").trim();
    if(!runId)throw new Error("La sesión Live todavía no está preparada. Inténtalo de nuevo en unos segundos.");
    ev={...ev,...data,status:"live",liveRunId:runId};
    activeRows=activeRows.map(row=>String(row.eventId)===id?ev:row);
    renderActiveEvents(activeRows);renderDashboard();closeRaceModal();publishRunnerAuth();
    const authCtx=runnerAuthContext();
    globalThis.dispatchEvent(new CustomEvent("militopo:v2-open-runner-race",{detail:{event:{...ev},runId,auth:{...authCtx}}}));
    setStatus(`${ev.eventName||"Carrera"} · conectado a Live V2.`,"ok");
  }catch(error){console.error("[MILITOPO runner enter race]",error);setStatus(`No se pudo entrar en la carrera. ${String(error?.message||error)}`,"err");}
}

function routeMetric(ev,label,value){return value?`<div class="race-mini"><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`:"";}
function activeRaceDetails(ev){
  const distance=Number(ev.routeDistanceKm),positive=Number(ev.routePositiveM),controls=Math.max(0,Number(ev.routeControlCount||0));
  return [
    routeMetric(ev,"PLAZA",ev.participantId||"—"),routeMetric(ev,"RECORRIDO",ev.routeId||"—"),
    ev.scoreRules?routeMetric(ev,"SCORE",ev.scoreRules.maximum+" pts · "+ev.scoreRules.minutes+" min"):ev.courseFormat==="mixed"?routeMetric(ev,"MODALIDAD","Mixta"):ev.courseFormat==="free"?routeMetric(ev,"MODALIDAD","Orden libre"):routeMetric(ev,"DISTANCIA",Number.isFinite(distance)&&distance>0?`${distance.toFixed(2).replace(".",",")} km`:""),
    ["score","free","mixed"].includes(ev.courseFormat)?"":routeMetric(ev,"DESNIVEL +",Number.isFinite(positive)&&positive>=0?`${Math.round(positive)} m`:""),
    routeMetric(ev,"CONTROLES",controls?String(controls):""),["score","free","mixed"].includes(ev.courseFormat)?"":routeMetric(ev,"DIFICULTAD",ev.routeDifficulty||"")
  ].join("");
}
function openRaceDetail(ev){
  if(!ev||!els.raceModal)return;text(els.raceTitle,ev.eventName||"Carrera");paintRaceDescription(els.raceDescription,ev);
  const state=String(ev.status||"").toLowerCase(),live=state==="live";
  const free=["free","score"].includes(ev.courseFormat);
  const points=Array.isArray(ev.routePoints)?ev.routePoints.filter(id=>id&&(!free||(id!=="START"&&id!=="FINISH"))):[];
  if(free)points.sort();
  els.raceBody.innerHTML=`${modeBadges(ev)}${slotLine(ev.eventId)}<div class="race-detail-status"><span class="pill ${esc(stateClass(state))}">${esc(statusES(state))}</span><strong>${live?"LISTA PARA COMPETIR":"PLAZA CONFIRMADA"}</strong></div><div class="race-detail-grid">${activeRaceDetails(ev)||'<div class="empty-card"><strong>Asignación confirmada</strong><span>La organización completará los datos del recorrido.</span></div>'}</div>${ev.courseFormat==="mixed"?(ev.mixedBlocks||[]).map((b,i)=>`<div class="route-sequence"><small>BLOQUE ${i+1} · ${b.type==="free"?"LIBRE · TODAS OBLIGATORIAS":"LINEAL"}</small><div>${b.controls.map(c=>`<span>${esc(c)}</span>`).join(b.type==="free"?"":" → ")}</div></div>`).join(""):points.length?`<div class="route-sequence"><small>${ev.scoreRules?`SCORE · −${Number(ev.scoreRules.penalty)} pts/min iniciado · Desempate por ${ev.scoreRules.tie==="controls"?"aciertos y tiempo":"tiempo"}`:free?"ORDEN LIBRE · TODAS OBLIGATORIAS":"SECUENCIA DE CONTROLES"}</small><div>${points.map(p=>`<span>${esc(p)}${ev.scoreRules?" · "+Number(ev.scoreRules.points[p])+" pts":""}</span>`).join("")}</div></div>`:""}<div class="race-detail-action">${ev.punchMethod==="classic"?'<div class="waiting">Recoge tu plano y tu tarjeta. La organización anotará tu salida, llegada y perforaciones.'+(ev.courseFormat==="mixed"?" Completa cada bloque antes del siguiente. Las marcas por sí solas no acreditan el orden.":"")+'</div>':live?`<button class="btn primary" type="button" data-modal-enter="${esc(ev.eventId)}">ENTRAR EN LA CARRERA</button>`:`<div class="waiting">El acceso a competición se habilitará cuando la organización ponga la carrera EN DIRECTO.</div>`}</div>`;
  refreshOwnSlots();
  els.raceModal.classList.add("is-open");els.raceModal.setAttribute("aria-hidden","false");
  els.raceBody.querySelector("[data-modal-enter]")?.addEventListener("click",()=>enterRace(ev.eventId));
}
async function withdrawEntry(ev,row){
  if(inviteBusy||!currentUser?.uid||!functions)return;
  const uid=currentUser.uid,button=row.querySelector("button");
  const question=`¿Quieres salir de ${ev.eventName||"esta carrera"}? Liberarás tu plaza ${ev.participantId} y tu asignación ${ev.routeId}. Para volver tendrás que inscribirte de nuevo si quedan plazas.`;
  row.querySelector("[role=alert]")?.remove();
  inviteBusy=true;button.disabled=true;
  try{
    const ok=globalThis.MILITOPO_CONFIRM?await globalThis.MILITOPO_CONFIRM(question,{title:"CANCELAR MI PLAZA",confirmText:"SÍ, SALIR",danger:true}):confirm(question);
    if(!ok||currentUser?.uid!==uid||!row.isConnected)return;
    const {data}=await httpsCallable(functions,"withdrawOrientationEntry")({eventId:ev.eventId,invitationId:ev.invitationId,participantId:ev.participantId});
    if(currentUser?.uid!==uid)return;
    if(!data?.ok||data.eventId!==ev.eventId)throw Error("Actualiza tus carreras para confirmar la baja.");
    if(els.raceModal?.classList.contains("is-open"))closeRaceModal();
    ownSlots.delete(ev.eventId);
    activeRows=activeRows.filter(r=>r.invitationId!==ev.invitationId);
    renderActiveEvents(activeRows);renderDashboard();
    setStatus("Plaza cancelada. El recorrido vuelve a estar disponible.","ok");
    try{
      if(activeRefreshRequest)await activeRefreshRequest.promise;
      if(currentUser?.uid===uid&&currentApp)await loadEvents(currentApp);
    }catch(_){if(currentUser?.uid===uid)setStatus("Plaza cancelada. Actualiza la lista cuando recuperes conexión.","ok");}
  }catch(error){
    if(currentUser?.uid===uid){
      const msg=String(error?.message||"No se pudo confirmar la baja. Comprueba tu conexión.");
      let note=row.querySelector("[role=alert]");
      if(!note){note=document.createElement("p");note.setAttribute("role","alert");row.appendChild(note)}
      note.textContent=msg;setStatus(msg,"err");
    }
  }finally{inviteBusy=false;button.disabled=false}
}
function closeRaceModal(){els.raceModal?.classList.remove("is-open");els.raceModal?.setAttribute("aria-hidden","true");}

function raceEmpty(section,title,hint){
  const symbol=document.querySelector(`[data-race-tab="${section}"] svg.mt75-art`);
  return `<div class="empty-card">${symbol?.outerHTML||""}<strong>${esc(title)}</strong><span>${esc(hint)}</span></div>`;
}
function renderActiveEvents(events){
  const list=els.activeEvents;if(!list)return;list.innerHTML="";text(els.activeCount,events.length);
  if(!events.length){list.innerHTML=raceEmpty("active","Sin carreras activas","Aquí verás las carreras publicadas o en directo en las que tengas plaza.");return;}
  list.innerHTML=events.map(ev=>{
    const state=String(ev.status||"").toLowerCase(),live=state==="live";
    const assignment=[["Plaza",ev.participantId],["Recorrido",ev.routeId]].filter(([,v])=>v).map(([label,v])=>`<span><small>${label}</small><b>${esc(v)}</b></span>`).join("");
    const summary=[Number(ev.routeDistanceKm)>0?`${Number(ev.routeDistanceKm).toFixed(2).replace(".",",")} km`:"",Number(ev.routePositiveM)>=0&&ev.routePositiveM!==null?`+${Math.round(Number(ev.routePositiveM))} m`:"",ev.routeControlCount?`${ev.routeControlCount} controles`:""].filter(Boolean).join(" · ");
    const withdrawal=state!=="published"||!ev.invitationId?"":ev.registrationClosed?
      '<div class="waiting">Inscripciones cerradas. Para comunicar una baja, contacta con la organización.</div>':
      `<div class="mt-withdraw"><button class="btn" type="button" data-withdraw-id="${esc(ev.eventId)}" aria-label="Cancelar mi plaza en ${esc(ev.eventName||"esta carrera")}">Cancelar mi plaza</button></div>`;
    const actions=`<div class="event-actions"><button class="btn secondary" type="button" data-active-detail="${esc(ev.eventId)}"><svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3zM8 3v15m8-12v15" fill="currentColor" fill-opacity=".1"/></svg><span>Ver detalles</span></button>${live?`<button class="btn primary" type="button" data-enter-event="${esc(ev.eventId)}"><svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" stroke-width="2.3"/></svg><span>Entrar</span></button>`:""}</div>`;
    return `<article class="event" data-state="${esc(stateClass(state))}"><div class="event-top"><div class="event-title-wrap"><strong class="event-title">${esc(ev.eventName||"Carrera")}</strong>${raceDescriptionHtml(ev)}${slotLine(ev.eventId)}${modeBadges(ev)}<span class="event-date">${live?"Carrera en curso":"Plaza confirmada"}</span></div><span class="pill ${esc(stateClass(state))}">${esc(statusES(state))}</span></div>${raceChatButton(ev)}${assignment?`<div class="assignment">${assignment}</div>`:""}${summary?`<div class="race-summary">${esc(summary)}</div>`:""}${!live?'<div class="waiting">Consulta tu recorrido mientras esperas la salida.</div>':""}${raceFactsHtml(ev.raceDesign)}${raceInfoHtml(ev)}${actions}${withdrawal}</article>`;
  }).join("");
  refreshOwnSlots();
  list.querySelectorAll("[data-enter-event]").forEach(btn=>btn.addEventListener("click",()=>enterRace(btn.dataset.enterEvent)));
  list.querySelectorAll("[data-withdraw-id]").forEach(btn=>btn.addEventListener("click",()=>{
    const ev=events.find(item=>String(item.eventId)===btn.dataset.withdrawId);
    if(ev&&!ev.registrationClosed&&ev.invitationId)void withdrawEntry(ev,btn.parentElement);
  }));
  list.querySelectorAll("[data-active-detail]").forEach(btn=>btn.addEventListener("click",()=>{const ev=events.find(row=>String(row.eventId)===String(btn.dataset.activeDetail));if(ev)openRaceDetail(ev);}));
}

// Cada corredor ve exclusivamente su hora. En LIVE se usa su participación en RTDB.
const ownSlots=new Map();
let homeTick=0;
function slotLine(id){
  return `<div hidden data-own-slot="${esc(id)}" style="padding:10px 12px;margin:9px 0;border-radius:12px;background:#1f382b;color:#ffdb88;font:700 14px/1.45 system-ui;font-variant-numeric:tabular-nums"></div>`;
}
function refreshOwnSlots(){
  clearTimeout(homeTick);homeTick=0;
  if(document.hidden||document.body.classList.contains("runner-organizing"))return;
  let ticking=false;
  for(const node of document.querySelectorAll("[data-own-slot]")){
    const slot=ownSlots.get(node.dataset.ownSlot);
    node.hidden=!slot;
    if(!slot){node.textContent="";continue}
    const label=globalThis.MilitopoStartClock.describe(slot,true);
    if(node.textContent!==label)node.textContent=label;
    if(slot.at>globalThis.MilitopoStartClock.now())ticking=true;
  }
  if(ticking&&!document.hidden)homeTick=setTimeout(refreshOwnSlots,1000);
}
document.addEventListener("visibilitychange",refreshOwnSlots);
function followSlot(eventId,uid){
  let key="",off,epoch=0;
  const set=slot=>{
    if(slot)ownSlots.set(eventId,slot);else ownSlots.delete(eventId);
    refreshOwnSlots();
  };
  function stop(){
    epoch++;off?.();off=null;key="";set(null);
  }
  async function update(data){
    const live=data.status==="live"&&data.liveRunId;
    const next=data.punchMethod==="classic"||!data.registrationClosed?"":live?"live:"+live:
      data.status==="published"?"grid:"+(data.startGridVersion||0):"";
    if(key===next)return;
    stop();if(!next)return;
    key=next;const id=epoch,active=()=>id===epoch&&isRunnerAccount(uid);
    try{
      const svc=await globalThis.MILITOPO_V2.firebase();
      if(!active())return;
      globalThis.MilitopoStartClock.sync(svc);
      if(live){
        const api=svc.databaseApi;
        const ref=api.ref("v2/live/"+data.ownerUid+"/"+eventId+"/runs/"+live+"/participants/"+uid);
        off=api.onValue(ref,snap=>{
          if(!active())return;
          const row=snap.val();
          set(row?.active!==false&&["not_started","ready"].includes(row?.status)?row.startSlot:null);
        },()=>{if(active())stop()});
      }else{
        const result=await svc.callable("orientationStartGrid",{eventId,action:"mine"});
        if(active())set(result.data.slot);
      }
    }catch{if(active())stop()}
  }
  return {update,stop};
}

function stopActiveEventRealtime(){
  clearRaceInfo();
  ownSlots.clear();clearTimeout(homeTick);
  for(const [,unsub] of activeEventUnsubs){try{unsub?.();}catch(_){}}activeEventUnsubs.clear();
  if(activeRefreshTimer){clearTimeout(activeRefreshTimer);activeRefreshTimer=0;}
}
function scheduleActiveRefresh(app,delay=220){
  if(activeRefreshTimer)clearTimeout(activeRefreshTimer);
  activeRefreshTimer=setTimeout(()=>{activeRefreshTimer=0;void refreshActiveEvents(app);},Math.max(50,delay));
}
function bindActiveEventRealtime(app){
  const uid=currentUser?.uid;
  const db=getFirestore(app),wanted=new Set(activeRows.map(row=>String(row.eventId||"")).filter(Boolean));
  for(const [eventId,unsub] of [...activeEventUnsubs.entries()]){if(wanted.has(eventId))continue;try{unsub?.();}catch(_){}activeEventUnsubs.delete(eventId);}
  for(const ev of activeRows){
    const eventId=String(ev.eventId||"");if(!eventId||activeEventUnsubs.has(eventId))continue;
    const slot=followSlot(eventId,uid);
    // Una respuesta encolada antes de cambiar de carrera no debe revivir el turno.
    let unsub,stopped=false;
    const stop=()=>{
      if(stopped)return;
      stopped=true;
      if(activeEventUnsubs.get(eventId)===stop)activeEventUnsubs.delete(eventId);
      try{unsub?.()}finally{slot.stop()}
    };
    activeEventUnsubs.set(eventId,stop);
    try{
      unsub=onSnapshot(doc(db,"events",eventId),snap=>{
      if(stopped)return;
      if(!isRunnerAccount(uid)||!snap.exists())return;
      const data=snap.data()||{},nextStatus=String(data.status||"").toLowerCase();
      slot.update(data);
      setRaceInfoContext({...data,eventId},true);
      const idx=activeRows.findIndex(row=>String(row.eventId)===eventId);if(idx<0)return;
      const prevStatus=String(activeRows[idx].status||"").toLowerCase(),changed=prevStatus!==nextStatus;
      if(["published","live"].includes(nextStatus)){
        activeRows[idx]={...activeRows[idx],registrationClosed:data.registrationClosed===true,raceDesign:{participantCount:data.participantCount,controlCount:data.controlCount,courseSyncedCount:data.courseSyncedCount,controlsPerRoute:data.controlsPerRoute},status:nextStatus,eventName:String(data.eventName||activeRows[idx].eventName||"Carrera"),description:String(data.description??activeRows[idx].description??"").trim().slice(0,500)};
        renderActiveEvents(activeRows);renderDashboard();
        if(changed){setStatus(nextStatus==="live"?`${activeRows[idx].eventName} está EN DIRECTO.`:`${activeRows[idx].eventName} está PUBLICADA.`,"ok");}
        if(nextStatus==="live")scheduleActiveRefresh(app,180);
      }else if(["finished","archived"].includes(nextStatus)){
        stop();activeRows=activeRows.filter(row=>String(row.eventId)!==eventId);renderActiveEvents(activeRows);renderDashboard();scheduleActiveRefresh(app,250);
      }
    },error=>{
      if(stopped)return;
      stop();
      console.warn("[MILITOPO runner event realtime]",eventId,error);
    });
    }catch(error){stop();console.warn("[MILITOPO runner event realtime]",eventId,error)}
    if(stopped)unsub?.();
  }
}
function isRunnerAccount(uid){
  return Boolean(uid && !accountClosing && currentUser?.uid===uid && auth?.currentUser?.uid===uid);
}
function currentListRequest(request){
  return isRunnerAccount(request.uid) && navigator.onLine!==false &&
    request.generation===accountRecoveryGeneration;
}
function eligibleActiveRows(rows){
  const historical=historyEventIdSet();
  return rows.filter(ev=>["published","live"].includes(String(ev?.status||"").toLowerCase()) &&
    !historical.has(String(ev?.eventId||"")) && !completedEventIds.has(String(ev?.eventId||"")));
}
function refreshActiveEvents(app){
  const request={uid:currentUser?.uid,generation:accountRecoveryGeneration,promise:null};
  if(!app||!currentListRequest(request))return Promise.resolve(false);
  if(activeRefreshRequest?.uid===request.uid && activeRefreshRequest.generation===request.generation){
    return activeRefreshRequest.promise;
  }
  activeRefreshRequest=request;
  request.promise=(async()=>{
    try{
      functions=functions||getFunctions(app,REGION);
      const call=httpsCallable(functions,"getRunnerLiveEvents");
      const result=await withTimeout(call({clientVersion:VERSION}),12000,"No se pudieron actualizar las carreras activas.");
      if(!currentListRequest(request))return false;
      if(result?.data?.uid!==request.uid||!Array.isArray(result.data.events)){
        throw new Error("La respuesta de carreras activas no corresponde a la sesión.");
      }
      activeRows=eligibleActiveRows(result.data.events);
      lastActiveRefreshAt=Date.now();
      renderActiveEvents(activeRows);renderDashboard();bindActiveEventRealtime(app);
      return true;
    }catch(error){
      if(currentListRequest(request))console.warn("[MILITOPO runner active events]",error);
      return false;
    }finally{
      if(activeRefreshRequest===request)activeRefreshRequest=null;
    }
  })();
  return request.promise;
}
function stopInvitationRealtime(){
  const session = invitationSession;
  invitationSession = null;
  if (session) {
    for (const listener of session.listeners.values()) listener.unsubscribe?.();
  }
  inviteEmailRows.clear();
  inviteUidRows.clear();
}

function mergeInvitationRows(){
  // Both queries can return the same invitation. The UID query takes precedence.
  const merged = new Map([...inviteEmailRows, ...inviteUidRows]);
  inviteRows = [...merged.values()].sort((a,b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
  if (currentMainTab === "races") markVisibleInvitesSeen();
  renderInvitations();
  renderDashboard();
}
function invitationMap(snap){const map=new Map();snap.forEach(d=>{const row=d.data()||{};if(String(row.status||"pending").toLowerCase()==="pending")map.set(d.id,{id:d.id,...row});});return map;}
function renderInvitations(){
  text(els.inviteCount,inviteRows.length);updateInviteNotifications();if(!els.inviteEvents)return;
  if(!inviteRows.length){els.inviteEvents.innerHTML=raceEmpty("invites","Sin invitaciones pendientes","Las nuevas invitaciones aparecerán aquí en tiempo real.");return;}
  els.inviteEvents.innerHTML=inviteRows.map(row=>`<article class="event invite-event"><div class="event-top"><div class="event-title-wrap"><strong class="event-title">${esc(row.eventName||"Carrera de orientación")}</strong><span class="event-date">Para ${esc(row.targetUsername?`@${row.targetUsername}`:(row.targetEmail||currentUser?.email||"tu cuenta"))}</span></div><span class="pill invite">Pendiente</span></div><div class="invite-copy">Al aceptar, MILITOPO te asignará una plaza y un recorrido.</div><div class="invite-actions"><button class="btn invite-accept" type="button" data-accept-invite="${esc(row.id)}" ${inviteBusy?"disabled":""}><svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6" stroke-width="2.5"/></svg><span>Aceptar</span></button><button class="btn invite-reject" type="button" data-reject-invite="${esc(row.id)}" ${inviteBusy?"disabled":""}><svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg><span>Rechazar</span></button></div></article>`).join("");
}

els.inviteEvents?.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button || button.disabled) return;
  if (button.dataset.acceptInvite) void acceptInvitation(button.dataset.acceptInvite);
  else if (button.dataset.rejectInvite) void rejectInvitation(button.dataset.rejectInvite);
});

function startInvitationRealtime(app){
  const uid = currentUser?.uid;
  const email = String(currentUser?.email || "").trim().toLowerCase();
  if (!isRunnerAccount(uid) || !email) {
    stopInvitationRealtime();
    if (inviteRows.length) mergeInvitationRows();
    return;
  }
  if (invitationSession?.uid !== uid || invitationSession.email !== email || invitationSession.app !== app) {
    stopInvitationRealtime();
    if (inviteRows.length) mergeInvitationRows();
    invitationSession = {app, uid, email, listeners:new Map()};
  }
  const session = invitationSession;
  for (const [field, value] of [["targetEmail", email], ["targetUid", uid]]) {
    if (session.listeners.has(field)) continue;
    const listener = {};
    session.listeners.set(field, listener);
    const current = () => invitationSession === session && session.listeners.get(field) === listener && isRunnerAccount(uid);
    const onError = error => {
      if (session.listeners.get(field) !== listener) return;
      session.listeners.delete(field);
      console.warn("[MILITOPO runner invitations]", field, error);
    };
    try {
      const source = query(collection(getFirestore(app), "invitations"), where(field, "==", value));
      listener.unsubscribe = onSnapshot(source, snapshot => {
        if (!current()) return;
        if (field === "targetEmail") inviteEmailRows = invitationMap(snapshot);
        else inviteUidRows = invitationMap(snapshot);
        mergeInvitationRows();
      }, onError);
    } catch (error) {
      onError(error);
    }
  }
}
async function acceptInvitation(invitationId){
  if(inviteBusy||!invitationId||!functions)return;const row=inviteRows.find(item=>String(item.id)===String(invitationId));
  const confirmed=globalThis.MILITOPO_CONFIRM?await globalThis.MILITOPO_CONFIRM(`Vas a unirte a ${row?.eventName||"esta carrera"}. MILITOPO te asignará automáticamente una plaza y un recorrido.`,{title:"ACEPTAR INVITACIÓN",confirmText:"UNIRME"}):true;
  if(!confirmed)return;inviteBusy=true;renderInvitations();
  try{setStatus("Asignando tu plaza y recorrido…");const call=httpsCallable(functions,"acceptInvitationV2"),response=await call({invitationId,clientVersion:VERSION}),data=response?.data||{};setStatus(`Te has unido correctamente${data.routeId?` · ${data.routeId}`:""}.`,"ok");const app=findApp();if(app)await loadEvents(app);setMainTab("races");setRaceTab("active");}
  catch(error){console.error("[MILITOPO runner accept invitation]",error);setStatus(`No se pudo aceptar la invitación. ${String(error?.message||"")}`,"err");}
  finally{inviteBusy=false;renderInvitations();}
}
async function rejectInvitation(invitationId){
  if(inviteBusy||!invitationId||!currentUser?.uid)return;
  const row=inviteRows.find(item=>String(item.id)===String(invitationId));
  const confirmed=globalThis.MILITOPO_CONFIRM?await globalThis.MILITOPO_CONFIRM(`Vas a rechazar la invitación a ${row?.eventName||"esta carrera"}. El organizador verá que la has rechazado.`,{title:"RECHAZAR INVITACIÓN",confirmText:"RECHAZAR",danger:true}):true;
  if(!confirmed)return;
  inviteBusy=true;renderInvitations();
  try{
    if(!functions)throw new Error("Backend de invitaciones no disponible.");
    const call=httpsCallable(functions,"declineInvitationV2");
    await call({invitationId,clientVersion:VERSION});
    setStatus("Invitación rechazada. El organizador ha recibido tu respuesta.","ok");
    inviteEmailRows.delete(String(invitationId));
    inviteUidRows.delete(String(invitationId));
    mergeInvitationRows();
  }catch(error){console.error("[MILITOPO runner reject invitation]",error);setStatus(`No se pudo rechazar la invitación. ${String(error?.message||"")}`,"err");}
  finally{inviteBusy=false;renderInvitations();}
}

function paperState(outcome){
  return ({valid:"Tarjeta válida",invalid:"Tarjeta incorrecta",withdrawn:"Abandono",absent:"No salió"})[outcome]||"";
}
function historyCard(row){
  const state=String(row.status||"not_started").toLowerCase(),date=formatDate(row.finishedAtMs||row.startedAtMs||row.consolidatedAtMs),official=row.officialDurationMs==null?null:formatDuration(row.officialDurationMs),real=row.durationMs==null?null:formatDuration(row.durationMs),penalty=Math.max(0,Number(row.penaltyMs||0)),distance=Math.max(0,Number(row.trackDistanceM||0)),pending=Math.max(0,Number(row.pendingControlCount||0)),discarded=Math.max(0,Number(row.discardedControlCount||0));
  let primary="",secondary="",metrics="",rank="";
  if(state==="finished"){
    primary=`<div class="result-main"><small>TIEMPO OFICIAL</small><strong>${esc(official||"—")}</strong></div>`;
    secondary=`<div class="result-side"><small>ESTADO</small><strong>Completada</strong></div>`;
    metrics=[metric("TIEMPO REAL",real||"—"),metric("PENALIZACIÓN",formatPenalty(penalty)),metric("DISTANCIA",distance?formatKm(distance):"—")].join("");
    rank=`<div class="history-rank loading" data-rank-event="${esc(row.eventId)}"><small>CLASIFICACIÓN</small><strong>Consultando…</strong></div>`;
  }else if(state==="incomplete"){
    primary=`<div class="result-main"><small>TIEMPO REGISTRADO</small><strong>${esc(real||"—")}</strong></div>`;
    secondary=`<div class="result-side"><small>ESTADO</small><strong>${esc(resultLabel(row))}</strong></div>`;
    metrics=[metric(row.courseFormat==="score"?"OPCIONALES SIN VISITAR":"PENDIENTES",String(row.courseFormat==="score"?optionalCount(row):pending)),metric("DESCARTADAS",String(discarded)),metric("DISTANCIA",distance?formatKm(distance):"—")].join("");
    rank=`<div class="history-rank loading" data-rank-event="${esc(row.eventId)}"><small>CLASIFICACIÓN</small><strong>Consultando…</strong></div>`;
  }else{
    primary=`<div class="result-main"><small>RESULTADO</small><strong>NO SALIÓ</strong></div>`;
    secondary=`<div class="result-side"><small>REGISTRO</small><strong>SIN SALIDA</strong></div>`;
    metrics=metric("CARRERA",statusES(row.eventStatus)||"FINALIZADA");
  }
  if(row.classicOutcome){
    secondary='<div class="result-side"><small>'+(row.courseFormat==="mixed"?"MIXTA · PINZAS":row.score?"SCORE":row.courseFormat==="free"?"ORDEN LIBRE":"PINZAS")+'</small><strong>'+esc(paperState(row.classicOutcome))+'</strong></div>';
    metrics=metric("RECORRIDO",row.routeId)+metric("PERFORACIONES CORRECTAS",row.controlDetectedCount+" / "+row.controlExpectedCount);
  }
  const hasTrack=!row.classicOutcome&&state!=="not_started"&&Math.max(0,Number(row.trackPointCount||0))>1;
  return `<article class="event history-event" data-state="${esc(stateClass(state))}" data-history-event="${esc(row.eventId)}"><div class="event-top"><div class="event-title-wrap"><strong class="event-title">${esc(row.eventName||"Carrera")}</strong>${raceDescriptionHtml(row)}${modeBadges(row)}<span class="event-date">${row.resultRevision?"Rectificación nº "+esc(row.resultRevision)+" · ":""}${(row.score?"Score · "+Number(row.score.net)+" pts · ":"")+esc(date||statusES(row.eventStatus))}</span></div><span class="pill ${esc(stateClass(state))}">${esc(resultLabel(row))}</span></div>${raceChatButton(row)}<div class="result-hero">${primary}${secondary}</div>${rank}${raceFactsHtml(row.raceDesign)}<div class="history-metrics">${metrics}</div><div class="history-actions${hasTrack?" has-replay":""}"><button class="btn secondary" type="button" data-result-detail="${esc(row.eventId)}" data-result-name="${esc(row.eventName||"Carrera")}"><svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h10v7a5 5 0 0 1-10 0zm0 2H2q0 7 5 7m10-7h5q0 7-5 7m-5 3v5m-5 1h10" fill="currentColor" fill-opacity=".15"/></svg><span>Ver resultado</span></button>${hasTrack?`<button class="btn replay" type="button" data-result-replay="${esc(row.eventId)}" data-result-name="${esc(row.eventName||"Carrera")}"><svg class="mt75-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M10 8v8l6-4z" fill="currentColor"/></svg><span>Reproducir GPS</span></button>`:""}</div></article>`;
}

// Los filtros operan sobre el histórico ya cargado de la cuenta actual.
const historySearch=document.getElementById("rhHistorySearch");
const clearHistorySearch=document.getElementById("rhHistoryClear");
const historyMatches=document.getElementById("rhHistoryMatches");
const historyKey=value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
function historyMatchesQuery(rows,query){
  const key=historyKey(query);
  if(!key)return rows;
  const terms=key.split(/\s+/);
  return rows.filter(row=>{
    const value=historyKey([row.eventName,row.eventId,row.routeId,modeText(row)].join(" "));
    return terms.every(term=>value.includes(term));
  });
}
function setHistoryFilter(value){
  historyFilter=value;
  document.querySelectorAll("[data-history-filter]").forEach(button=>markTab(button,button.dataset.historyFilter===value));
}
function resetHistoryView(){
  if(historySearch)historySearch.value="";
  setHistoryFilter("all");
}
function updateHistoryFilterCounts(rows){
  text(els.histAll,rows.length);
  text(els.histFinished,rows.filter(r=>String(r.status).toLowerCase()==="finished").length);
  text(els.histIncomplete,rows.filter(r=>String(r.status).toLowerCase()==="incomplete").length);
  text(els.histNotStarted,rows.filter(r=>String(r.status).toLowerCase()==="not_started").length);
}
let historyRankTimer=0;
function renderHistory(reset=false,typing=false){
  cancelVisibleRanks();
  const list=els.historyEvents;if(!list)return;
  if(reset)historyVisible=HISTORY_PAGE;
  text(els.historyCount,historyRows.length);
  const query=historySearch?.value||"";
  if(clearHistorySearch)clearHistorySearch.hidden=!query;
  const found=historyMatchesQuery(historyRows,query);
  updateHistoryFilterCounts(found);
  const rows=historyFilter==="all"?found:found.filter(row=>String(row.status).toLowerCase()===historyFilter);
  const visible=rows.slice(0,historyVisible);
  text(historyMatches,query.trim()?`${rows.length} ${rows.length===1?"resultado":"resultados"} en este filtro`:"");
  list.innerHTML=visible.length?visible.map(historyCard).join(""):
    !historyRows.length?raceEmpty("history","Sin resultados todavía","Tus resultados aparecerán aquí cuando se publiquen."):
    !found.length?raceEmpty("history","Sin coincidencias","Prueba otro nombre, recorrido o modalidad."):
    raceEmpty("history","Sin resultados en este filtro","Pulsa Todas para ver el resto de resultados.");
  if(els.historyMore){
    const remaining=Math.max(0,rows.length-visible.length);
    els.historyMore.style.display=remaining?"block":"none";
    els.historyMore.textContent=`Mostrar más resultados (${remaining})`;
  }
  list.querySelectorAll("[data-result-detail]").forEach(btn=>btn.addEventListener("click",()=>openResultDetail(btn.dataset.resultDetail,btn.dataset.resultName)));
  list.querySelectorAll("[data-result-replay]").forEach(btn=>btn.addEventListener("click",()=>openHistoryAnalysis(btn.dataset.resultReplay,btn.dataset.resultName)));
  // Filtrar al instante. Consultar puestos solo cuando termine de escribir.
  if(typing)historyRankTimer=setTimeout(hydrateVisibleRanks,240);
  else hydrateVisibleRanks();
}

async function getClassification(eventId,{force=false}={}){
  if(force)classificationCache.delete(eventId);
  if(classificationCache.has(eventId))return classificationCache.get(eventId);
  const promise=(async()=>{const call=httpsCallable(functions,"getEventClassification");const result=await call({eventId,clientVersion:VERSION});return result?.data||{};})();
  classificationCache.set(eventId,promise);
  try{
    const data=await promise;
    // Las tarjetas solo necesitan el puesto propio. La tabla completa vive en la ficha abierta.
    if(classificationCache.get(eventId)===promise)classificationCache.set(eventId,{my:data.my});
    return data;
  }catch(error){
    if(classificationCache.get(eventId)===promise)classificationCache.delete(eventId);
    throw error;
  }
}
function classificationIsOfficial(data={}){return !data.event?.provisional&&["finished","archived","finalized"].includes(data.event?.status)}

function classificationName(row={}){const d=String(row.displayName||'').trim(),u=String(row.username||'').replace(/^@/,'').trim();return d||u&&`@${u}`||String(row.participantId||'Corredor')}
function classificationInitials(row={}){const p=classificationName(row).replace(/^@/,'').trim().split(/\s+/).filter(Boolean);return ((p[0]?.[0]||'')+(p[1]?.[0]||'')).toUpperCase()||'M'}
function classificationStatus(row={}){return resultLabel(row)}
function classificationDistance(meters){const n=Number(meters);if(!Number.isFinite(n)||n<=0)return '—';const km=n/1000;return `${km.toLocaleString('es-ES',{minimumFractionDigits:km>=10?1:2,maximumFractionDigits:2})} km`}
function classificationControls(row={}){const done=Math.max(0,Number(row.controlDetectedCount||0)),expected=Math.max(0,Number(row.controlExpectedCount||row.routeControlCount||0));return expected?`${done}/${expected}`:(done?String(done):'—')}
function classificationRouteInfo(data,routeId){if(!routeId)return '';const route=(data?.routes||[]).find(item=>String(item.routeId||'')===String(routeId))||{};return `<div class="history-class-route-info"><div><small>RECORRIDO</small><strong>${esc(routeId)}</strong></div><div><small>PARTICIPANTES</small><strong>${esc(route.participantCount??(data?.byRoute?.[routeId]?.length||0))}</strong></div><div><small>DISTANCIA</small><strong>${route.routeDistanceKm!=null&&Number.isFinite(Number(route.routeDistanceKm))?`${Number(route.routeDistanceKm).toFixed(2)} km`:'—'}</strong></div><div><small>DESNIVEL +</small><strong>${route.routePositiveM!=null&&Number.isFinite(Number(route.routePositiveM))?`${Math.round(Number(route.routePositiveM))} m`:'—'}</strong></div></div>`}
function classificationRowsHtml(rows=[],score=false){
  if(!rows.length)return '<div class="history-class-empty">Sin corredores en esta clasificación.</div>';
  const classic=rows.some(r=>r.classicOutcome);
  const body=rows.map(row=>{
    const name=classificationName(row),username=String(row.username||'').replace(/^@/,''),me=String(row.runnerUid||'')===String(currentUser?.uid||''),photo=String((me?profile?.photoURL:'')||row.photoURL||'').trim();
    const rank=row.rank==null?'—':`${row.rank}º`,official=row.officialDurationMs==null?'—':formatDuration(row.officialDurationMs),real=row.durationMs==null?'—':formatDuration(row.durationMs),penalty=Number(row.penaltyMs||0)>0?formatDuration(row.penaltyMs):'0:00';
    const statusKey=String(row.status||'not_started').toLowerCase(),status=classificationStatus(row),participant=[username?`@${username}`:'',row.participantId||''].filter(Boolean).join(' · ');
    return `<tr class="${me?'is-me':''}"><td class="is-rank">${esc(rank)}</td><td data-sort-value="${esc(name)}"><div class="history-class-runner"><button type="button" class="history-class-photo" data-class-photo-uid="${esc(row.runnerUid||'')}" data-class-photo-url="${esc(photo)}" data-class-photo-name="${esc(name)}" aria-label="Ver foto de ${esc(name)}">${photo?`<img loading="lazy" decoding="async" src="${esc(photo)}" alt="">`:esc(classificationInitials(row))}</button><div class="history-class-runner-copy"><strong>${esc(name)}${me?' · TÚ':''}</strong><span>${esc(participant||'Corredor MILITOPO')}</span></div></div></td>${score?'<td data-sort-value="'+esc(row.score?.net??'')+'"><strong>'+esc(row.score?.net??'—')+'</strong></td><td>'+esc(row.score?.deduction??'—')+'</td>':''}<td>${esc(row.routeId||'—')}</td><td><span class="history-class-status ${esc(statusKey)}">${esc(status)}</span></td><td class="history-class-official" data-sort-value="${esc(row.officialDurationMs ?? "")}">${esc(official)}</td><td class="${Number(row.penaltyMs||0)>0?'':'history-class-zero'}" data-sort-value="${esc(row.penaltyMs ?? 0)}">${esc(penalty)}</td><td data-sort-value="${esc(row.durationMs ?? "")}">${esc(real)}</td><td>${esc(classificationControls(row))}</td>${classic?"":`<td>${esc(Number(row.discardedControlCount||0))}</td><td>${esc(score?optionalCount(row):Number(row.pendingControlCount||0))}</td><td data-sort-value="${esc(row.trackDistanceM ?? "")}">${esc(classificationDistance(row.trackDistanceM))}</td>`}</tr>`;
  }).join('');
  return `<div class="history-class-table-scroll"><table class="history-class-table"><thead><tr><th>PUESTO</th><th>CORREDOR</th>${score?"<th>PUNTOS</th><th>DESCUENTO</th>":""}<th>REC.</th><th>ESTADO</th><th>TIEMPO OFICIAL</th><th>PENAL.</th><th>TIEMPO REAL</th><th>CONTROLES</th>${classic?"":'<th>DESC.</th><th>'+(score?'OPCIONALES SIN VISITAR':'PEND.')+'</th><th>DIST. GPS</th>'}</tr></thead><tbody>${body}</tbody></table></div><div class="history-class-table-note">Desliza horizontalmente la tabla para consultar todos los datos de carrera.</div>`;
}
function renderHistoricalClassification(data,view='general'){
  if(!data)return '';
  const routeIds=(data.routes||[]).map(r=>String(r.routeId||'')).filter(Boolean),active=view==='general'?'general':(routeIds.includes(view)?view:'general');
  const rows=active==='general'?(data.general||[]):((data.byRoute||{})[active]||[]),tabs=[`<button type="button" class="${active==='general'?'is-active':''}" aria-pressed="${active==='general'}" data-history-class-view="general">General</button>`,...routeIds.map(id=>`<button type="button" class="${active===id?'is-active':''}" aria-pressed="${active===id}" data-history-class-view="${esc(id)}">${esc(id)}</button>`)].join('');
  const summary=data.summary||{},scopeSummary=active==='general'?{total:Number(summary.total??rows.length),finished:Number(summary.finished||0),incomplete:Number(summary.incomplete||0),notStarted:Number(summary.notStarted||0)}:{total:rows.length,finished:rows.filter(row=>String(row.status||'')==='finished').length,incomplete:rows.filter(row=>String(row.status||'')==='incomplete').length,notStarted:rows.filter(row=>String(row.status||'')==='not_started').length},finished=scopeSummary.finished,incomplete=scopeSummary.incomplete,notStarted=scopeSummary.notStarted,total=scopeSummary.total;
  const official=!data.event?.provisional&&classificationIsOfficial(data),phase=official?'CLASIFICACIÓN OFICIAL':'CLASIFICACIÓN PROVISIONAL';
  return `<section class="history-classification ${official?'is-official':'is-provisional'}" data-history-classification data-current-view="${esc(active)}"><div class="history-class-head"><div><small>${esc(phase)}</small><strong>${active==='general'?'GENERAL':`RECORRIDO ${esc(active)}`}</strong></div><div class="history-class-head-meta"><span class="history-class-phase ${official?'is-official':'is-provisional'}">${official?'OFICIAL':'EN DIRECTO'}</span><span>${esc(total)} participante${total===1?"":"s"} · ${esc(routeIds.length)} recorrido${routeIds.length===1?"":"s"}</span></div></div><div class="history-class-summary"><div><strong>${esc(total)}</strong><small>Total</small></div><div><strong>${esc(finished)}</strong><small>Finalizaron</small></div><div><strong>${esc(incomplete)}</strong><small>${rows.some(r=>r.classicOutcome)?"Incompletas":"Incompletos"}</small></div><div><strong>${esc(notStarted)}</strong><small>No salió</small></div></div><div class="history-class-tabs" role="group" aria-label="Clasificación por recorrido">${tabs}</div><p class="pa-note">${esc(rankExplanation(data.event,active==="general"))}</p>${active==='general'?'':classificationRouteInfo(data,active)}${classificationRowsHtml(rows,data.event?.courseFormat==="score"||rows.some(r=>r.score))}</section>`;
}
function bindHistoricalClassification(root,data){
  if(!root||!data)return;
  window.MILITOPO_TABLE_SORT?.bind(root.querySelector(".history-class-table tbody"));
  root.querySelectorAll("[data-history-class-view]").forEach(btn=>btn.addEventListener("click",()=>{
    const section=root.querySelector("[data-history-classification]");
    if(!section)return;
    section.outerHTML=renderHistoricalClassification(data,btn.dataset.historyClassView||"general");
    bindHistoricalClassification(root,data);
    root.querySelector(".history-class-tabs .is-active")?.focus({preventScroll:true});
  }));
  // Al cambiar de recorrido se recrea la barra. Mantener la selección a la vista.
  const bar=root.querySelector(".history-class-tabs"),chosen=bar?.querySelector(".is-active");
  if(chosen&&bar.scrollWidth>bar.clientWidth){
    bar.scrollLeft=chosen.offsetLeft-(bar.clientWidth-chosen.offsetWidth)/2;
  }
  root.querySelectorAll('[data-class-photo-uid]').forEach(btn=>btn.addEventListener('click',()=>{const uid=String(btn.dataset.classPhotoUid||''),photoURL=String(btn.dataset.classPhotoUrl||''),name=String(btn.dataset.classPhotoName||'Corredor');if(uid&&uid===String(currentUser?.uid||''))openProfilePhotoMenu({photoURL:profile?.photoURL||photoURL,name,canChange:true,onSave:saveRunnerPhotoBlob});else openProfilePhotoViewer({photoURL,name})}))}

// Cargar solo los puestos próximos a la ventana. Cancelar la cola al cambiar de filtro,
// cuenta o pestaña y compartir las lecturas en vuelo a través de classificationCache.
let rankObserver=null,rankGeneration=0,rankInFlight=0;
const rankQueue=[];
function cancelVisibleRanks(){
  rankGeneration++;
  clearTimeout(historyRankTimer);
  rankObserver?.disconnect();rankObserver=null;
  rankQueue.length=0;
}
function pumpRanks(){
  while(rankInFlight<3 && rankQueue.length){
    const {node,generation,uid}=rankQueue.shift();
    const eventId=node.dataset.rankEvent;
    const valid=()=>generation===rankGeneration && node.isConnected && uid===currentUser?.uid
      && currentMainTab==="races" && currentRaceTab==="history" && node.dataset.rankEvent===eventId;
    if(!eventId||!valid()||node.dataset.loaded==="1")continue;
    rankInFlight++;
    getClassification(eventId).then(data=>{
      if(!valid())return;
      node.dataset.loaded="1";
      const my=data?.my;
      if(!my){node.classList.remove("loading");node.querySelector("strong").textContent="Sin puesto";return;}
      const generalCount=my.generalRankedCount||my.generalCount||"—";
      const routeCount=my.routeRankedCount||my.routeCount||"—";
      const general=my.generalRank?`<span class="rank-line"><em>GENERAL</em><b>${esc(my.generalRank)}º de ${esc(generalCount)}</b></span>`:`<span class="rank-line"><em>GENERAL</em><b>${my.byRouteOnly?"Por recorrido":"Sin puesto"}</b></span>`;
      const route=my.routeId?`<span class="rank-line"><em>${esc(my.routeId)}</em><b>${my.routeRank?`${esc(my.routeRank)}º de ${esc(routeCount)}`:"Sin puesto"}</b></span>`:"";
      node.classList.remove("loading");node.innerHTML=`<small>CLASIFICACIÓN</small><div class="rank-lines">${general}${route}</div>`;
    }).catch(()=>{
      if(!valid())return;
      node.classList.remove("loading");
      const label=node.querySelector("strong");if(label)label.textContent="No disponible";
    }).finally(()=>{rankInFlight--;pumpRanks();});
  }
}
function hydrateVisibleRanks(){
  cancelVisibleRanks();
  const uid=currentUser?.uid,generation=rankGeneration;
  if(!uid||currentMainTab!=="races"||currentRaceTab!=="history")return;
  const nodes=document.querySelectorAll('[data-rank-event]:not([data-loaded="1"])');
  if(!nodes.length)return;
  const enqueue=node=>rankQueue.push({node,uid,generation});
  if(!globalThis.IntersectionObserver){nodes.forEach(enqueue);pumpRanks();return;}
  rankObserver=new IntersectionObserver((entries,observer)=>{
    if(generation!==rankGeneration)return;
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      observer.unobserve(entry.target);enqueue(entry.target);
    }
    pumpRanks();
  },{rootMargin:"240px 0px"});
  nodes.forEach(node=>rankObserver.observe(node));
}

function renderDashboardHighlights(){
  const latest=historyRows[0]||null;
  if(els.recentCard){
    if(latest){const official=latest.officialDurationMs==null?"":formatDuration(latest.officialDurationMs);els.recentCard.className="dashboard-highlight is-recent";els.recentCard.innerHTML=`<small>ÚLTIMA CARRERA</small><strong>${esc(latest.eventName||"Carrera")}</strong>${raceDescriptionHtml(latest)}${modeBadges(latest)}<span>${esc(statusES(latest.status))}${official?` · ${esc(official)}`:""}</span>`;els.recentCard.onclick=()=>openResultDetail(latest.eventId,latest.eventName||"Carrera");}
    else{els.recentCard.className="dashboard-highlight";els.recentCard.innerHTML='<small>ÚLTIMA CARRERA</small><strong>Sin resultados todavía</strong><span>Al finalizar una carrera aparecerá aquí automáticamente.</span>';els.recentCard.onclick=()=>{setMainTab("races");setRaceTab("history");};}
  }
}

let alertHistoryReady=false;
function refreshRunnerAlerts(){
 if(!currentUser?.uid||auth?.currentUser?.uid!==currentUser.uid)return;
 updateAlerts(currentUser.uid,{
  active:activeRows,invites:inviteRows,known:readSeenInviteIds(),history:historyRows,historyReady:alertHistoryReady,
  rooms:[...activeRows,...historyRows],
  go(tab,id){
   setRaceTab(tab);setMainTab("races");
   if(tab==="history"){
    resetHistoryView();
    const idx=historyRows.findIndex(r=>r.eventId===id);
    historyVisible=Math.max(HISTORY_PAGE,idx+1);
    renderHistory();
   }
   const key=tab==="invites"?"data-accept-invite":tab==="history"?"data-history-event":"data-active-detail";
   const entry=Array.from(document.querySelectorAll("["+key+"]")).find(b=>b.getAttribute(key)===String(id));
   const card=entry?.closest("article")||entry;
   if(card)requestAnimationFrame(()=>card.scrollIntoView({block:"center"}));
  }
 });
}


function renderDashboard(){
  refreshRunnerAlerts();
  renderDashboardHighlights();
  const stats=measures(historyRows),total=stats.starts,finished=stats.finished,totalKm=stats.km;
  text(els.dashActive,activeRows.length);text(els.dashFinished,finished);text(els.dashTotal,total);text(els.dashKm,totalKm>0?totalKm.toFixed(totalKm>=100?0:1).replace(".",","):"—");
  const live=activeRows.find(r=>String(r.status||"").toLowerCase()==="live"&&String(r.liveRunId||"").trim()),published=activeRows.find(r=>String(r.status||"").toLowerCase()==="published"),invite=inviteRows[0],latest=historyRows[0];
  if(live){els.hero.innerHTML=`<div><div class="hero-kicker">CARRERA EN DIRECTO</div><h2 class="hero-title">${esc(live.eventName||"Carrera")}</h2>${raceDescriptionHtml(live)}${modeBadges(live)}${slotLine(live.eventId)}${raceChatButton(live)}<div class="hero-sub">${esc([live.participantId,live.routeId].filter(Boolean).join(" · ")||"Tu carrera está lista")}</div>${raceInfoHtml(live)}</div><div class="hero-footer"><span class="hero-badge live">● EN DIRECTO</span><button class="hero-btn" type="button" data-hero-enter="${esc(live.eventId)}">ENTRAR</button></div>`;refreshOwnSlots();els.hero.querySelector("[data-hero-enter]")?.addEventListener("click",()=>enterRace(live.eventId));return;}
  if(published){els.hero.innerHTML=`<div><div class="hero-kicker">PRÓXIMA CARRERA</div><h2 class="hero-title">${esc(published.eventName||"Carrera")}</h2>${raceDescriptionHtml(published)}${modeBadges(published)}${slotLine(published.eventId)}${raceChatButton(published)}<div class="hero-sub">${esc([published.participantId,published.routeId].filter(Boolean).join(" · ")||"Tu plaza está confirmada")}. ${published.punchMethod==="classic"?"Recoge tu tarjeta en la salida.":"Esperando el inicio de la organización."}</div>${raceInfoHtml(published)}</div><div class="hero-footer"><span class="hero-badge published">PUBLICADA</span><button class="hero-btn" type="button" data-hero-races>VER CARRERAS</button></div>`;refreshOwnSlots();els.hero.querySelector("[data-hero-races]")?.addEventListener("click",()=>{setMainTab("races");setRaceTab("active");});return;}
  if(invite){els.hero.innerHTML=`<div><div class="hero-kicker">NUEVA INVITACIÓN</div><h2 class="hero-title">${esc(invite.eventName||"Carrera")}</h2><div class="hero-sub">Tienes una invitación pendiente. Al aceptarla MILITOPO te asignará una plaza y un recorrido.</div></div><div class="hero-footer"><span class="hero-badge published">INVITACIÓN</span><button class="hero-btn" type="button" data-hero-invite>REVISAR</button></div>`;els.hero.querySelector("[data-hero-invite]")?.addEventListener("click",()=>{setMainTab("races");setRaceTab("invites");});return;}
  if(latest){const state=String(latest.status||"").toLowerCase(),official=latest.officialDurationMs==null?"":formatDuration(latest.officialDurationMs);els.hero.innerHTML=`<div><div class="hero-kicker">ÚLTIMO RESULTADO</div><h2 class="hero-title">${esc(latest.eventName||"Carrera")}</h2>${raceDescriptionHtml(latest)}${modeBadges(latest)}<div class="hero-sub">${esc(resultLabel(latest))}${official?` · Tiempo oficial ${esc(official)}`:""}${Number(latest.trackDistanceM||0)>0?` · ${esc(formatKm(latest.trackDistanceM))}`:""}</div></div><div class="hero-footer"><span class="hero-badge">${esc(formatDate(latest.finishedAtMs||latest.startedAtMs||latest.consolidatedAtMs)||"HISTÓRICO")}</span><button class="hero-btn" type="button" data-hero-result>VER RESULTADO</button></div>`;els.hero.querySelector("[data-hero-result]")?.addEventListener("click",()=>openResultDetail(latest.eventId,latest.eventName||"Carrera"));return;}
  els.hero.innerHTML='<div><div class="hero-kicker">MILITOPO</div><h2 class="hero-title">Tu próxima carrera aparecerá aquí</h2><div class="hero-sub">Cuando aceptes una invitación publicada, tendrás acceso desde esta pantalla.</div></div><div class="hero-footer"><span class="hero-badge">SIN CARRERAS</span></div>';
}

let detailGeneration=0;
function closeResultModal(){
  ++detailGeneration;
  globalThis.MILITOPO_RUNNER_HISTORY_V2?.close();
  els.resultModal?.classList.remove("is-open");
  els.resultModal?.setAttribute("aria-hidden","true");
  els.resultBody?.replaceChildren();
  text(els.resultTitle,"Resultado");
  paintRaceDescription(els.resultDescription,null);
}
async function loadPersonalResult(eventId,uid){
  const detailCall=httpsCallable(functions,"getRunnerResultDetail");
  const [detailRes,classification,{personalAnalysis,mountPersonalAnalysis}]=await Promise.all([
    detailCall({eventId,clientVersion:VERSION}),
    getClassification(eventId,{force:true}).catch(()=>null),
    loadPersonalAnalysis()
  ]);
  const detail=detailRes?.data,r=detail?.result;
  if(!isRunnerAccount(uid)||detail?.event?.eventId!==eventId||!r||
     (r.runnerUid!==uid&&!(r.classicOutcome&&!r.runnerUid))){
    throw new Error("Este resultado no corresponde a la sesión actual.");
  }
  if(classification?.event?.eventId&&classification.event.eventId!==eventId)throw new Error("Clasificación de otra carrera.");
  const ranked=classification?.general?.find(row=>row.runnerUid===uid);
  if(ranked&&(ranked.resultRevision||0)!==(r.resultRevision||0)){
    classificationCache.delete(eventId);throw new Error("El resultado ha cambiado. Vuelve a abrirlo para ver la última revisión.");
  }
  return {detail,classification,model:personalAnalysis(detail),mountPersonalAnalysis};
}
async function openHistoryAnalysis(eventId,eventName){
  const uid=currentUser?.uid;
  if(!eventId||!functions||!isRunnerAccount(uid))return;
  const generation=++detailGeneration;
  const active=()=>generation===detailGeneration&&isRunnerAccount(uid);
  setStatus("Preparando mapa y reproductor GPS…");
  try{
    const {model,classification}=await loadPersonalResult(eventId,uid);
    if(!active())return;
    const detail=model.playback();
    if(!detail)throw new Error("Este resultado no tiene un trazado GPS reproducible. Abre Ver resultado para consultar los fichajes.");
    await globalThis.MILITOPO_RUNNER_HISTORY_V2.open({detail,classification,eventName,active});
    if(active())setStatus("Trazado histórico cargado.","ok");
  }catch(error){
    if(active())setStatus("No se pudo abrir el reproductor. "+error.message,"err");
  }
}
function personalSummary(model,my,analysis){
  const {r,paper,started,linear}=model;
  const rank=(pos,count)=>pos?pos+"º de "+(count||"—"):"Sin puesto";
  const general=my.byRouteOnly?"Por recorrido":rank(my.generalRank,my.generalRankedCount||my.generalCount);
  const route=rank(my.routeRank,my.routeRankedCount||my.routeCount);
  const status=resultLabel(r);
  const header=modeBadges({...r,punchMethod:paper?"classic":"mobile"})+'<div class="detail-status"><div class="detail-state"><small>RESULTADO</small><strong>'+esc(status)+'</strong></div><div class="detail-general"><small>GENERAL</small><strong class="detail-rank">'+esc(general)+'</strong></div></div>';
  if(!started)return header+'<div class="detail-empty-result"><strong>Sin salida registrada</strong><span>No hay tiempos ni fichajes que analizar.</span></div>';
  const duration=ms=>ms==null?"—":formatDuration(ms);
  const boxes=[
    ["RECORRIDO",my.routeId||r.courseId||"—"],["PUESTO EN RECORRIDO",route],
    ["TIEMPO REAL",duration(r.durationMs)],["TIEMPO OFICIAL",r.status==="finished"?duration(r.officialDurationMs):"—"],
    [paper?"PERFORACIONES CORRECTAS":"CONTROLES",(r.controlDetectedCount??0)+" / "+(r.controlExpectedCount??"—")]
  ];
  const parts=mixedHits(r,model.controls);
  if(parts)boxes.push(["ACIERTO LINEAL",parts.linear+" / "+parts.linearTotal],["ACIERTO LIBRE",parts.free+" / "+parts.freeTotal]);
  if(paper)boxes.push(["PLAZA",r.participantId||"—"]);
  else{
    boxes.push(["GPS GUARDADO",r.trackDistanceM>0?formatKm(r.trackDistanceM):r.gpsEvidence?.segments?"0 m":"—"],
      [r.courseFormat==="score"?"OPCIONALES SIN VISITAR":"PENDIENTES",r.courseFormat==="score"?model.controls.filter(p=>p.kind==="optional").length:r.pendingControlCount??0],
      ["DESCARTADOS",r.discardedControlCount??0]);
    if(!r.gpsEvidence?.missingMs)boxes.push(
      ["RITMO",r.paceMinKm>0?formatDuration(r.paceMinKm*60000)+" /km":"—"],
      ["VELOCIDAD MEDIA",r.avgSpeedKmh>0?Number(r.avgSpeedKmh).toFixed(2)+" km/h":"—"]);
    if(linear)boxes.push(["DESNIVEL +",r.coursePositiveM==null?"—":Math.round(r.coursePositiveM)+" m"]);
    if(!r.score||r.penaltyMs)boxes.push(["PENALIZACIÓN",formatPenalty(r.penaltyMs)]);
  }
  const notes=[];
  if(paper&&r.courseFormat==="mixed")notes.push("La tarjeta acredita las marcas, sin verificar el orden de paso.");
  if(my.legacyRanking)notes.push("Regla anterior de Lineal. Se conservan los puestos históricos.");
  if(my.byRouteOnly)notes.push("Los puestos se asignan por recorrido.");
  if(r.syncWarning)notes.push("Revisa la sincronización de tus fichajes.");
  if(r.status==="incomplete"&&r.classicOutcome!=="invalid")notes.push(status==="Abandono"?"Abandono registrado.":"Falta una llegada confirmada. Este registro no demuestra un abandono.");
  if(!paper&&r.gpsEvidence){
    notes.push(gpsNote(r.gpsEvidence)+".");
    if(r.gpsEvidence.missingMs>0)notes.push("El tiempo de carrera se conserva. Sin cobertura completa se omiten el ritmo y la velocidad media.");
    if(r.gpsEvidence.distanceM!==r.trackDistanceM&&r.trackDistanceM>0)notes.push("El GPS guardado usa el cálculo original. La cobertura se estima con los tramos verificables.");
    if(model.reduced)notes.push("El mapa se ha simplificado. La cobertura se calcula con las muestras disponibles antes de simplificar.");
  }
  const info=notes.length?'<p class="pa-note">'+esc(notes.join(" "))+'</p>':"";
  return header+info+'<div class="detail-grid">'+boxes.map(([a,b])=>'<div class="detail-box"><small>'+esc(a)+'</small><strong>'+esc(b)+'</strong></div>').join("")+'</div>'+(linear&&!paper?itineraryAnalysisHtml(analysis):"");
}
let resultListener=null;
async function openResultDetail(eventId,eventName){
  resultListener?.abort();resultListener=new AbortController();
  const uid=currentUser?.uid;
  if(!eventId||!functions||!isRunnerAccount(uid))return;
  const generation=++detailGeneration;
  const active=()=>generation===detailGeneration&&isRunnerAccount(uid);
  text(els.resultTitle,eventName||"Resultado");
  paintRaceDescription(els.resultDescription,historyRows.find(row=>row.eventId===eventId));
  els.resultBody.innerHTML='<div class="status">Cargando resultado…</div>';
  els.resultModal.classList.add("is-open");
  els.resultModal.setAttribute("aria-hidden","false");
  try{
    const {detail,classification,model,mountPersonalAnalysis}=await loadPersonalResult(eventId,uid);
    if(!active())return;
    paintRaceDescription(els.resultDescription,detail.event);
    const my=classification?.my||{};
    mountPersonalAnalysis(els.resultBody,model,{
      reviews:["finished","archived"].includes(detail.event.status)?{
        account:uid,eventId,active,
        call:async payload=>{
          if(!active())throw new Error("Sesión cerrada");
          return (await httpsCallable(functions,"orientationPunchReviews")(payload)).data;
        }
      }:null,
      esc,time:formatDuration,summary:personalSummary(model,my,detail.itineraryAnalysis),
      classification(panel){
        panel.innerHTML=classification?renderHistoricalClassification(classification,model.paper?my.routeId||model.r.courseId:"general"):
          '<p class="pa-note">Clasificación no disponible. Vuelve a abrir el resultado con conexión.</p>';
        if(classification)bindHistoricalClassification(panel,classification);
      },
      play:track=>active()&&globalThis.MILITOPO_RUNNER_HISTORY_V2.open({detail:track,classification,eventName,active})
    });
    if(!model.paper&&model.started&&detail.result.runId){
      const onVerified=e=>{
        const d=e.detail;
        if(!active())return;
        if(d.uid!==uid||d.eventId!==eventId||d.runId!==detail.result.runId)return;
        if(d.verified>Number(detail.result.trackPointCount||0)&&els.resultBody.querySelector('[data-pa-tab="summary"][aria-pressed="true"]'))
          void openResultDetail(eventId,eventName);
      };
      window.addEventListener("militopo:track-published",onVerified,{signal:resultListener.signal});
    }
  }catch(error){
    if(active())els.resultBody.innerHTML='<div class="status err">No se pudo cargar este resultado. '+esc(error.message)+'</div>';
  }
}

function setProfileStat(el,value){if(el)el.textContent=String(value??"—");}
function startedRows(){return historyRows.filter(r=>["finished","incomplete"].includes(String(r.status||"").toLowerCase()));}
function recentStreak(){let count=0;for(const row of startedRows()){const state=String(row.status||"").toLowerCase();if(state==="finished")count++;else break;}return count;}
function maxRecord(rows,getValue){let best=null,bestValue=-Infinity;for(const row of rows){const value=Number(getValue(row));if(Number.isFinite(value)&&value>bestValue){best=row;bestValue=value;}}return bestValue>0?{row:best,value:bestValue}:null;}
function renderPerformanceRecords(){
  const rows=startedRows();
  const distance=maxRecord(rows,r=>r.trackDistanceM||0),elevation=maxRecord(rows,r=>r.coursePositiveM||0),controls=maxRecord(rows,r=>r.controlDetectedCount||r.completedControlCount||0);
  setProfileStat(els.recordDistance,distance?formatKmCompact(distance.value/1000):"—");text(els.recordDistanceEvent,distance?.row?.eventName||"Sin datos");
  setProfileStat(els.recordElevation,elevation?`${Math.round(elevation.value)} m`:"—");text(els.recordElevationEvent,elevation?.row?.eventName||"Sin datos");
  setProfileStat(els.recordControls,controls?`${Math.round(controls.value)}`:"—");text(els.recordControlsEvent,controls?.row?.eventName||"Sin datos");
  if(els.recordBestRank&&!rows.length)els.recordBestRank.textContent="—";if(els.recordBestRankEvent&&!rows.length)els.recordBestRankEvent.textContent="Sin datos";
}
// El histórico llega de más reciente a más antiguo. Las ausencias no son salidas.
function recentForm(rows){
  if(!rows.length)return "";
  const done=row=>String(row.status).toLowerCase()==="finished";
  let best=0,streak=0;
  for(const row of rows){
    streak=done(row)?streak+1:0;
    best=Math.max(best,streak);
  }
  const last=rows.slice(0,10).reverse(),n=last.filter(done).length;
  const marks=last.map(r=>`<li class="${done(r)?"ok":"miss"}" aria-label="${esc(r.eventName||"Carrera")} · ${done(r)?"Finalizada":"Incompleta"}">${done(r)?"✓":"–"}</li>`).join("");
  return `<section class="mt75-form"><header><strong>${last.length===1?"Última salida":"Últimas "+last.length+" salidas"}</strong><b>${last.length===1?(n?"Finalizada":"Incompleta"):n+" de "+last.length+" finalizadas"}</b></header>
    <ol aria-label="De la más antigua a la más reciente">${marks}</ol>
    <p>✓ Finalizada · – Incompleta <span>Reciente →</span></p>
    <footer>Mejor racha del histórico <b>${best} ${best===1?"finalizada":"finalizadas"}</b></footer></section>`;
}
function renderPerformance(){
  const stats=measures(historyRows),panel=document.getElementById("mtPerformanceModes");
  if(panel)panel.innerHTML=runnerModes(historyRows);
  const started=startedRows(),finished=started.filter(r=>String(r.status||"").toLowerCase()==="finished").length;
  const kmTotal=stats.km,discardedTotal=stats.discarded;
  const completion=started.length?Math.round((finished/started.length)*100):0,streak=recentStreak();
  setProfileStat(els.perfKmAvg,stats.gps?formatKmCompact(kmTotal/stats.gps):"—");
  setProfileStat(els.perfPenaltyAvg,stats.timed?formatPenalty(Math.round(stats.penalty/stats.timed)):"—");
  setProfileStat(els.perfStreak,streak?`${streak} seguida${streak===1?"":"s"}`:"0");
  setProfileStat(els.perfDiscardAvg,stats.discards?(discardedTotal/stats.discards).toFixed(1).replace(".",","):"—");
  const form=document.getElementById("mt75Form");
  if(form){form.innerHTML=recentForm(started);form.hidden=!started.length}
  if(els.performanceRing){
    els.performanceRing.style.setProperty("--done",completion+"%");
    els.performanceRing.innerHTML=`<b>${started.length?completion+"%":"—"}</b><small>FINALIZADAS</small>`;
  }
  if(els.performanceHeadline)els.performanceHeadline.textContent=started.length?`${finished} de ${started.length} carreras finalizadas`:"Todavía sin participaciones";
  if(els.performanceSub)els.performanceSub.textContent=started.length?`${stats.gps?formatKmCompact(kmTotal)+" en "+stats.gps+" carreras con distancia GPS":"Sin distancia GPS registrada"} · ${stats.cards} con pinzas`:"Cuando completes tu primera carrera, MILITOPO empezará a construir tu rendimiento.";
  renderPerformanceRecords();
  renderRecentPerformances();
}
async function renderRecentPerformances(){
  if(!els.performanceList)return;const rows=historyRows.slice(0,5);if(els.performanceCount)els.performanceCount.textContent=rows.length?`${rows.length} RECIENTES`:"SIN DATOS";
  if(!rows.length){els.performanceList.innerHTML='<div class="empty-card"><strong>Sin actuaciones todavía</strong><span>Finaliza una carrera para empezar tu análisis.</span></div>';return;}
  els.performanceList.innerHTML=rows.map(row=>{const state=String(row.status||"not_started").toLowerCase(),official=row.officialDurationMs==null?"—":formatDuration(row.officialDurationMs),distance=Number(row.trackDistanceM||0)>0?formatKm(row.trackDistanceM):"—",penalty=formatPenalty(row.penaltyMs),date=formatDate(row.finishedAtMs||row.startedAtMs||row.consolidatedAtMs)||"—";return `<div class="performance-row is-action" data-perf-event="${esc(row.eventId||"")}" data-perf-name="${esc(row.eventName||"Carrera")}" role="button" tabindex="0" aria-label="Ver resultado de ${esc(row.eventName||"Carrera")}"><div class="performance-row-main"><strong>${esc(row.eventName||"Carrera")}</strong><span>${esc(date)} · ${modeText(row)}${state==="not_started"?"":row.score?(state==="finished"?" · "+esc(row.score.net)+" pts netos":""):row.classicOutcome?"":" · "+esc(distance)+" · PEN. "+esc(penalty)}</span><i class="perf-state ${esc(state)}">${esc(resultLabel(row))}</i></div><div class="performance-row-side"><b>${esc(official)}</b><small class="perf-rank loading">CLASIFICACIÓN…</small></div></div>`;}).join("");
  els.performanceList.querySelectorAll("[data-perf-event]").forEach(card=>{const open=()=>openResultDetail(card.dataset.perfEvent,card.dataset.perfName||"Resultado");card.addEventListener("click",open);card.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();open();}});});
  await Promise.allSettled(rows.map(async row=>{const card=[...(els.performanceList?.querySelectorAll("[data-perf-event]")||[])].find(el=>String(el.dataset.perfEvent||"")===String(row.eventId||"")),node=card?.querySelector(".perf-rank");if(!node||!row.eventId)return;try{const data=await getClassification(row.eventId),my=data?.my;if(my?.generalRank)node.textContent=`GENERAL ${my.generalRank}º de ${my.generalRankedCount||my.generalCount||"—"}`;else if(my?.routeRank)node.textContent=`${my.routeId} · ${my.routeRank}º de ${my.routeRankedCount||my.routeCount}`;else node.textContent="SIN PUESTO";}catch(_){node.textContent="CLASIFICACIÓN NO DISP.";}node.classList.remove("loading");}));
}
function renderProfileStats(){
  if(currentMainTab!=="profile")return;
  const metrics=measures(historyRows),summary=document.getElementById("mtProfileModes");
  if(summary)summary.textContent=metrics.starts?metrics.mobile+" con móvil · "+metrics.cards+" con pinzas"+(metrics.scores?" · Score "+metrics.net+" / "+metrics.max+" pts netos":""):"";
  const participations=startedRows().length;
  const finished=historyRows.filter(r=>String(r.status||"").toLowerCase()==="finished").length;
  const incomplete=historyRows.filter(r=>String(r.status||"").toLowerCase()==="incomplete").length;
  const controls=startedRows().reduce((sum,r)=>sum+Math.max(0,Number(r.controlDetectedCount||r.completedControlCount||0)),0);
  const elevation=startedRows().reduce((sum,r)=>sum+Math.max(0,Number(r.coursePositiveM||0)),0);
  const completionBase=finished+incomplete,completion=completionBase?Math.round((finished/completionBase)*100):0;
  setProfileStat(els.profileParticipations,participations);setProfileStat(els.profileFinished,finished);setProfileStat(els.profileIncomplete,incomplete);setProfileStat(els.profileKm,metrics.gps?formatKmCompact(metrics.km):"—");setProfileStat(els.profileControls,controls);setProfileStat(els.profileElevation,elevation?`${Math.round(elevation)} m`:"—");setProfileStat(els.profilePenalty,metrics.timed?formatPenalty(metrics.penalty):"—");setProfileStat(els.profileDiscarded,metrics.discards?metrics.discarded:"—");setProfileStat(els.profileCompletion,completionBase?`${completion}%`:"—");
  if(document.querySelector('[data-profile-panel="performance"].is-active'))renderPerformance();
  hydrateBestRank();
}
async function hydrateBestRank(){
  if(!functions)return;
  if(els.profileBestRank)els.profileBestRank.textContent="Calculando…";
  if(els.recordBestRank)els.recordBestRank.textContent="…";
  if(els.recordBestRankEvent)els.recordBestRankEvent.textContent="Consultando clasificaciones…";
  const rows=startedRows().filter(r=>r.eventId).slice(0,12);
  if(!rows.length){if(els.profileBestRank)els.profileBestRank.textContent="—";if(els.recordBestRank)els.recordBestRank.textContent="—";if(els.recordBestRankEvent)els.recordBestRankEvent.textContent="Sin datos";return;}
  const historyAtRequest=historyRows;
  let best=null;
  const settled=await Promise.allSettled(rows.map(async row=>({row,data:await getClassification(row.eventId)})));
  if(historyRows!==historyAtRequest)return;
  for(const item of settled){if(item.status!=="fulfilled")continue;const {row,data}=item.value||{},my=data?.my,rank=Number(my?.generalRank??my?.routeRank);if(Number.isFinite(rank)&&rank>0&&(!best||rank<best.rank))best={rank,count:my.generalRank?(my.generalRankedCount||my.generalCount):(my.routeRankedCount||my.routeCount),eventName:(row?.eventName||"Carrera")+(my.generalRank?"":" · "+my.routeId)};}
  const label=best?`${best.rank}º de ${best.count}`:"Sin puesto";
  if(els.profileBestRank)els.profileBestRank.textContent=label;
  if(els.recordBestRank)els.recordBestRank.textContent=label;
  if(els.recordBestRankEvent)els.recordBestRankEvent.textContent=best?.eventName||"Sin clasificación";
}

async function refreshRunnerHistory(app,request){
  try{
    functions=functions||getFunctions(app,REGION);
    const call=httpsCallable(functions,"getRunnerHistory");
    const result=await withTimeout(call({clientVersion:VERSION,limit:200}),18000,"No se pudo actualizar el histórico.");
    if(!currentListRequest(request))return false;
    if(result?.data?.uid!==request.uid||!Array.isArray(result.data.results)){
      throw new Error("La respuesta del histórico no corresponde a la sesión.");
    }
    const previousVersions=new Map(historyRows.map(row=>[row.eventId,row.resultsRevision||0]));
    for(const row of result.data.results){
      if((row.resultsRevision||0)!==previousVersions.get(row.eventId))classificationCache.delete(row.eventId);
    }
    historyRows=result.data.results;alertHistoryReady=true;
    // Las colas GPS antiguas se identifican únicamente con el historial de esta cuenta.
    try{globalThis.MILITOPO_RUNNER_TRACK_V2?.registerHistory?.(historyRows,request.uid)?.catch?.(()=>{});}catch(_){}
    for(const eventId of historyEventIdSet())completedEventIds.delete(eventId);
    activeRows=eligibleActiveRows(activeRows);
    renderActiveEvents(activeRows);renderHistory(false);renderDashboard();renderProfileStats();bindActiveEventRealtime(app);
    return true;
  }catch(error){
    if(currentListRequest(request))console.warn("[MILITOPO runner history]",error);
    return false;
  }
}

let trackRefreshTimer;
window.addEventListener("militopo:track-published",e=>{
  if(!currentApp||!isRunnerAccount(e.detail.uid))return;
  const uid=e.detail.uid;
  clearTimeout(trackRefreshTimer);
  trackRefreshTimer=setTimeout(()=>{
    if(isRunnerAccount(uid)&&currentApp)void loadEvents(currentApp).catch(()=>{});
  },600);
});
function loadEvents(app){
  const request={uid:currentUser?.uid,generation:accountRecoveryGeneration,promise:null};
  if(!app||!isRunnerAccount(request.uid))return Promise.resolve(false);
  if(navigator.onLine===false){
    setStatus("Sin cobertura. Tus datos se actualizarán al recuperar la conexión.");
    return Promise.resolve(false);
  }
  if(eventsRequest?.uid===request.uid && eventsRequest.generation===request.generation)return eventsRequest.promise;
  setStatus("Consultando tus carreras…");
  if(els.retry)els.retry.style.display="none";
  eventsRequest=request;
  request.promise=Promise.all([refreshActiveEvents(app),refreshRunnerHistory(app,request)]).then(([activeLoaded,historyLoaded])=>{
    if(!currentListRequest(request))return false;
    if(activeLoaded&&historyLoaded){
      if(activeRows.length+historyRows.length){
        setStatus(`${activeRows.length} activa${activeRows.length===1?"":"s"} · ${historyRows.length} en histórico`,"ok");
      }else setStatus("No encontramos carreras asociadas a esta cuenta.","ok");
      return true;
    }
    const pending=activeLoaded?"el histórico":historyLoaded?"las carreras activas":"tus carreras y el histórico";
    setStatus(`Queda pendiente actualizar ${pending}. Puedes volver a intentarlo.`,"err");
    if(els.retry)els.retry.style.display="block";
    return false;
  }).finally(()=>{if(eventsRequest===request)eventsRequest=null;});
  return request.promise;
}

function clearRunnerLists(){
  closeResultModal();
  
  stopActiveEventRealtime();stopInvitationRealtime();
  if(postRaceRefreshTimer)clearTimeout(postRaceRefreshTimer);
  postRaceRefreshTimer=0;
  accountRecoveryGeneration++;
  document.querySelectorAll("[data-profile-tab]").forEach(b=>markTab(b,b.dataset.profileTab==="personal"));
  document.querySelectorAll("[data-profile-panel]").forEach(panel=>panel.classList.toggle("is-active",panel.dataset.profilePanel==="personal"));
  resetHistoryView();
  activeRows=[];historyRows=[];inviteRows=[];alertHistoryReady=false;
  for(const id of ["mtPerformanceModes","mtProfileModes","mt75Form"])document.getElementById(id)?.replaceChildren();
  renderInvitations();
  completedEventIds.clear();classificationCache.clear();
  renderActiveEvents(activeRows);renderHistory(true);renderInvitations();renderDashboard();renderProfileStats();
}

function schedulePostRaceRefresh(eventId){
  const id=String(eventId||"").trim();if(id){completedEventIds.add(id);classificationCache.delete(id);}
  if(id){activeRows=activeRows.filter(row=>String(row.eventId||"")!==id);renderActiveEvents(activeRows);renderDashboard();if(currentApp)bindActiveEventRealtime(currentApp);}
  if(postRaceRefreshTimer)clearTimeout(postRaceRefreshTimer);
  let attempts=0;
  const refresh=async()=>{attempts++;if(!currentApp)return;try{await loadEvents(currentApp);}catch(_){}const found=!id||historyRows.some(row=>String(row.eventId||"")===id);if(!found&&attempts<3)postRaceRefreshTimer=setTimeout(refresh,attempts===1?1400:2600);};
  postRaceRefreshTimer=setTimeout(refresh,550);
}

function scheduleAccountRecovery({reset=false,delay=1000}={}){
  if(accountClosing || (wantsPicker && !currentUser))return;
  if(reset){
    accountRecoveryAttempts=0;accountRecoveryPending=true;accountRecoveryGeneration++;
    if(accountRecoveryTimer){clearTimeout(accountRecoveryTimer);accountRecoveryTimer=0;}
  }
  if(accountRecoveryTimer||accountRefreshPromise||navigator.onLine===false||!accountRecoveryPending||accountRecoveryAttempts>=3)return;
  accountRecoveryTimer=setTimeout(()=>{
    accountRecoveryTimer=0;
    // El intento en curso volverá a programar la recuperación si hace falta.
    if(accountRefreshPromise||accountClosing||navigator.onLine===false)return;
    accountRecoveryAttempts++;
    void boot();
  },delay);
}
function canResumeSavedRace(){
  const uid=auth?.currentUser?.uid;
  if(accountClosing||!uid||uid!==recoveryAccountUid)return false;
  const snapshot=globalThis.MILITOPO_RUNNER_RESILIENCE_V2?.snapshot?.()?.context;
  return Boolean(snapshot?.auth?.uid===uid && snapshot.event?.eventId &&
    snapshot.runId && snapshot.controlPlan && (snapshot.status==="closing"||Number(snapshot.participant?.startedAt)>0 &&
    ["racing","started"].includes(String(snapshot.participant?.status||snapshot.status||"").toLowerCase()) &&
    ["racing","started"].includes(String(snapshot.status||"").toLowerCase())));
}

function updateResumeRace(){
  if(els.resumeRace)els.resumeRace.hidden=!canResumeSavedRace();
}

async function prepareRunnerRecovery(user){
  if(accountClosing||auth?.currentUser?.uid!==user.uid)return false;
  if(recoveryAccountUid===user.uid)return true;
  // Los perfiles, invitaciones e históricos requieren red. El respaldo de
  // carrera y sus colas locales solo necesitan la sesión de este dispositivo.
  publishRunnerAuth();
  await loadRunnerRecovery();
  if(accountClosing||auth?.currentUser?.uid!==user.uid){
    if(globalThis.MILITOPO_V2_AUTH?.uid===user.uid)globalThis.MILITOPO_V2_AUTH={uid:null,role:null};
    return false;
  }
  recoveryAccountUid=user.uid;
  updateResumeRace();
  if(canResumeSavedRace())globalThis.MILITOPO_RUNNER_RESILIENCE_V2.restore();
  return true;
}

let showingRaceLink = false;
async function receiveRaceLink(user,app) {
  const fragment = location.hash;
  if (!fragment.startsWith("#invitacion=") || document.getElementById("rhRaceLink") || showingRaceLink || !isRunnerAccount(user.uid)) return;
  if (canResumeSavedRace() || document.querySelector("#m2RaceV2.m2race-is-racing,[data-militopo-runner-active='true']")) {
    setStatus("Tienes una carrera en curso. Abre de nuevo la invitación cuando termines.");
    return;
  }
  showingRaceLink = true;
  try {
    const {showRaceLink} = await import("./race-link.js?v=2.1.35");
    if (!isRunnerAccount(user.uid) || location.hash !== fragment) return;
    const call = httpsCallable(getFunctions(app, REGION),"orientationRaceLink");
    await showRaceLink({fragment,user,call,current:()=>isRunnerAccount(user.uid),
      async openRace(eventId,valid) {
        // A refresh already in flight may have started before acceptance.
        if (activeRefreshRequest) await activeRefreshRequest.promise;
        if (!valid()) return false;
        if (!activeRows.some(row => row.eventId === eventId)) await refreshActiveEvents(app);
        if (!valid()) return false;
        const race = activeRows.find(row => row.eventId === eventId);
        setMainTab("races");
        setRaceTab("active");
        if (!race) return false;
        openRaceDetail(race);
        return true;
      }
    });
  } catch {
    if (isRunnerAccount(user.uid)) setStatus("No se pudo cargar la invitación. Recarga la página con conexión.","err");
  } finally { showingRaceLink = false; }
}

function boot(){
  if(accountClosing)return Promise.resolve(false);
  if(accountRefreshPromise)return accountRefreshPromise;
  globalThis.MILITOPO_RUNNER_ENTRY_READY=false;globalThis.MILITOPO_RUNNER_OFFLINE_READY=false;
  let generation=accountRecoveryGeneration;
  accountRefreshPromise=(async()=>{
    try{
      const app=await initFirebase();currentApp=app;updateConnectivity();
      const user=await waitForUser();
      if(accountClosing)return false;
      if(currentUser?.uid && currentUser.uid!==user?.uid){
        closeRunnerPicker();organizerUid="";switchExperience.hidden=true;
        currentUser=null;profile=null;
        clearRunnerLists();
        generation=accountRecoveryGeneration;
      }
      if (!user) {
        if (navigator.onLine) {
          const access = new URL("./acceso.html", import.meta.url);
          if (location.hash.startsWith("#invitacion=")) access.hash = location.hash;
          location.replace(access.href);
          return false;
        }
        throw new Error("Conecta el dispositivo para iniciar sesión.");
      }
      if(currentUser?.uid!==user.uid)profile=null;
      currentUser=user;
      if(!user.emailVerified)throw new Error("Tu correo todavía no está verificado.");
      if(!await prepareRunnerRecovery(user))return false;
      if(navigator.onLine===false){
        paintRunnerProfile(user,profile||{});
        accountRecoveryPending=true;
        setStatus(canResumeSavedRace()
          ?"Sin cobertura. Puedes reanudar la carrera guardada en este dispositivo."
          :"Sin cobertura. Tus datos se actualizarán al recuperar la conexión.");
        globalThis.MILITOPO_RUNNER_OFFLINE_READY=true;return false;
      }
      globalThis.MILITOPO_RUNNER_OFFLINE_READY=false;
      if(checkLaunchExperience && !returningToRun(user.uid) && !canResumeSavedRace()){
        const token=await withTimeout(user.getIdTokenResult(),8000,"No se pudo comprobar el tipo de cuenta.");
        if(accountClosing || auth.currentUser?.uid!==user.uid)return false;
        checkLaunchExperience=false;
        if(["organizer","super_admin"].includes(token.claims.role)){
          organizerUid=user.uid;
          switchExperience.hidden=false;
          openRunnerPicker(user);
          accountRecoveryPending=false;
          globalThis.MILITOPO_RUNNER_ENTRY_READY=true;
          return true;
        }
      }
      checkLaunchExperience=false;
      const eventsPromise=loadEvents(app);
      const profileLoaded=await loadProfile(app,user);
      if(accountClosing||auth?.currentUser?.uid!==user.uid)return false;
      startInvitationRealtime(app);
      const eventsLoaded=await eventsPromise;
      if(accountClosing||auth?.currentUser?.uid!==user.uid)return false;
      accountRecoveryPending=!profileLoaded||!eventsLoaded||navigator.onLine===false||generation!==accountRecoveryGeneration;
      if(!accountRecoveryPending){accountRecoveryAttempts=0;if(accountRecoveryTimer){clearTimeout(accountRecoveryTimer);accountRecoveryTimer=0;}if(els.retry)els.retry.style.display="none";}
      else if(eventsLoaded&&navigator.onLine!==false){setStatus("El perfil sigue pendiente de actualizar. Puedes volver a intentarlo.");if(els.retry)els.retry.style.display="block";}
      globalThis.MILITOPO_RUNNER_ENTRY_READY=!accountRecoveryPending;
      if (navigator.onLine !== false) void receiveRaceLink(user,app);
      return !accountRecoveryPending;
    }catch(error){
      accountRecoveryPending=true;
      if(!accountClosing){console.error("[MILITOPO runner boot]",error);if(!profile){text(els.name,"No se pudo cargar tu cuenta");text(els.meta,"La sesión o Firebase no respondieron correctamente.");}setStatus(String(error?.message||error),"err");if(els.retry)els.retry.style.display="block";}
      return false;
    }
  })().finally(()=>{
    accountRefreshPromise=null;
    if(accountRecoveryPending)scheduleAccountRecovery({delay:[1000,3000,8000][accountRecoveryAttempts]||8000});
  });
  return accountRefreshPromise;
}

switchExperience?.addEventListener("click",()=>{
  /* Bloquear cambio si hay una carrera realmente en marcha: nunca cortar GPS por navegar. */
  if(document.querySelector("#m2RaceV2.m2race-is-racing,[data-militopo-runner-active='true']")){
    setStatus("Finaliza tu carrera antes de cambiar a ORGANIZAR, para no interrumpir el GPS.","err");return;
  }
  runnerStarted=true;
  openRunnerPicker();
});
try{const params=new URLSearchParams(location.search);if(params.get("militopo_tab")==="profile"){
  params.delete("militopo_tab");history.replaceState(history.state,"",location.pathname+(params.toString()?`?${params}`:"")+location.hash);
  setMainTab("profile");
}}catch(_){ }
els.photoBtn?.addEventListener("click",openRunnerPhotoMenu);
bindPowerMenu(els.logoutBtn,{onLogout:async()=>{
  if(!auth)throw new Error("La sesión todavía se está preparando. Vuelve a intentarlo.");
  accountClosing=true;
  try{
    const leaving = await endSession(async () => {
      await signOut(auth);
      if(accountRecoveryTimer) clearTimeout(accountRecoveryTimer);
      stopInvitationRealtime();
      stopActiveEventRealtime();
    });
    if (!leaving) accountClosing = false;
  }catch(error){accountClosing=false;scheduleAccountRecovery({reset:true,delay:250});throw error;}
},onError:error=>setStatus("No se pudo cerrar sesión. "+String(error?.message||error),"err")});
els.retry?.addEventListener("click",()=>scheduleAccountRecovery({reset:true,delay:0}));
els.resumeRace?.addEventListener("click",()=>{
  if(canResumeSavedRace())globalThis.MILITOPO_RUNNER_RESILIENCE_V2.restore();
  else updateResumeRace();
});
window.addEventListener("militopo:v2-race-local-snapshot",updateResumeRace);
window.addEventListener("militopo:v2-runner-race-closed",updateResumeRace);
window.addEventListener("militopo:v2-race-event-finished",updateResumeRace);
window.addEventListener("militopo:v2-auth-signed-out",()=>{
  closeResultModal();classificationCache.clear();
  stopInvitationRealtime();
  if(inviteRows.length) mergeInvitationRows();
  organizerUid="";
  recoveryAccountUid=null;
  updateResumeRace();
});

els.historyMore?.addEventListener("click",()=>{historyVisible+=HISTORY_PAGE;renderHistory(false);});
document.querySelectorAll("[data-history-filter]").forEach(btn=>btn.addEventListener("click",()=>{
  setHistoryFilter(btn.dataset.historyFilter||"all");
  renderHistory(true);
}));
historySearch?.addEventListener("input",()=>renderHistory(true,true));
clearHistorySearch?.addEventListener("click",()=>{
  historySearch.value="";
  renderHistory(true);
  historySearch.focus({preventScroll:true});
});
els.resultClose?.addEventListener("click",closeResultModal);
els.resultModal?.addEventListener("click",event=>{if(event.target===els.resultModal)closeResultModal();});
els.raceClose?.addEventListener("click",closeRaceModal);
els.raceModal?.addEventListener("click",event=>{if(event.target===els.raceModal)closeRaceModal();});
document.addEventListener("keydown",event=>{if(event.key==="Escape"){if(document.querySelector("#r7RunnerHistory.open")){globalThis.MILITOPO_RUNNER_HISTORY_V2.close();return}closeResultModal();closeRaceModal();}});
document.querySelectorAll("[data-runner-tab]").forEach(button=>button.addEventListener("click",()=>setMainTab(button.dataset.runnerTab||"home")));
document.querySelectorAll("[data-go-tab]").forEach(button=>button.addEventListener("click",()=>setMainTab(button.dataset.goTab||"home")));
document.querySelectorAll("[data-race-tab]").forEach(button=>button.addEventListener("click",()=>setRaceTab(button.dataset.raceTab)));
els.profileHistoryBtn?.addEventListener("click",()=>{
  resetHistoryView();renderHistory(true);setMainTab("races");setRaceTab("history");
});
document.querySelectorAll("[data-profile-tab]").forEach(button=>button.addEventListener("click",()=>{
  const tab=button.dataset.profileTab;
  document.querySelectorAll("[data-profile-tab]").forEach(b=>markTab(b,b===button));
  document.querySelectorAll("[data-profile-panel]").forEach(panel=>panel.classList.toggle("is-active",panel.dataset.profilePanel===tab));
  if(tab==="performance")renderPerformance();
}));
window.addEventListener("militopo:v2-race-participant",event=>{const detail=event?.detail||{},status=String(detail.status||detail.participant?.status||"").toLowerCase();if(status!=="finished")return;const eventId=String(detail.event?.eventId||detail.event?.id||"");schedulePostRaceRefresh(eventId);});
window.addEventListener("militopo:v2-runner-race-closed",event=>{const detail=event?.detail||{},status=String(detail.status||"").toLowerCase();if(status!=="finished")return;const eventId=String(detail.event?.eventId||detail.event?.id||"");schedulePostRaceRefresh(eventId);setMainTab("home");});
window.addEventListener("militopo:v2-runner-postrace-nav",event=>{const detail=event?.detail||{},eventId=String(detail.eventId||detail.event?.eventId||"");if(eventId)schedulePostRaceRefresh(eventId);resetHistoryView();renderHistory(true);setMainTab("races");setRaceTab("history");});
window.addEventListener("online",()=>{updateConnectivity();scheduleAccountRecovery({reset:true,delay:250});});
window.addEventListener("offline",()=>{updateConnectivity();accountRecoveryPending=true;accountRecoveryGeneration++;if(accountRecoveryTimer){clearTimeout(accountRecoveryTimer);accountRecoveryTimer=0;}});
window.addEventListener("focus",()=>{if(accountRecoveryPending)scheduleAccountRecovery({delay:250});else if(currentApp&&Date.now()-lastActiveRefreshAt>4000)scheduleActiveRefresh(currentApp,120);});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible")return;if(accountRecoveryPending)scheduleAccountRecovery({delay:250});else if(currentApp&&Date.now()-lastActiveRefreshAt>4000)scheduleActiveRefresh(currentApp,120);});

globalThis.MILITOPO_RUNNER_PREPARE=prepareRunnerEntry;
if (!wantsPicker) void boot();

function raceChatButton(row){
  return `<button type="button" class="mp-group-entry" data-race-chat="${esc(row.eventId)}" data-chat-title="${esc(row.eventName||"Carrera")}"><span class="mp-group-art" aria-hidden="true"></span><span class="mp-group-label">Chat de la carrera</span><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></button>`;
}
document.addEventListener("click",event=>{
  const button=event.target.closest("[data-race-chat]");
  if(button)void openRunnerSupport("messages",{eventId:button.dataset.raceChat,name:button.dataset.chatTitle});
});
async function openRunnerSupport(mode,room=null){
  try{
    const {openSupport}=await import("../js/ui/private-support.js?v=2.1.95");
    await openSupport({auth,raceRooms:[...activeRows,...historyRows],callable:(name,data)=>httpsCallable(functions,name)(data)},room,mode);
  }catch(error){setStatus(error.message||"No se pudo abrir Ayuda.","err");}
}
async function runnerHelp(e){
 const origin=e.currentTarget,uid=auth?.currentUser?.uid;
 try{
  const {openGuide}=await import("../js/ui/private-support.js?v=2.1.95");
  const topic=origin.id==="mtPrivacy"?"privacy":currentMainTab==="races"?currentRaceTab:currentMainTab==="profile"?"history":"run";
  openGuide({topic,origin,services:{auth,callable:(name,data)=>httpsCallable(functions,name)(data)},valid:()=>!!uid&&uid===auth?.currentUser?.uid});
 }catch{setStatus("No se pudo abrir la ayuda. Vuelve a intentarlo.","err")}
}
document.getElementById("rhHelp")?.addEventListener("click",runnerHelp);
document.getElementById("mtPrivacy")?.addEventListener("click",runnerHelp);
document.getElementById("rhMessages")?.addEventListener("click",()=>openRunnerSupport("messages"));

document.getElementById("rhCommunity")?.addEventListener("click",async()=>{
 try{
  const {openCommunity}=await import("../js/ui/private-support.js?v=2.1.95");
  openCommunity({auth,raceRooms:[...activeRows,...historyRows],callable:(name,data)=>httpsCallable(functions,name,{timeout:32000})(data)},()=>openRunnerSupport("messages"));
 }catch{setStatus("No se pudo abrir Comunidad. Comprueba tu sesión.","err");}
});
