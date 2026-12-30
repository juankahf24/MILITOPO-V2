/* MILITOPO V2 · R9E · Auth + perfil propio completo + cuenta + foto interactiva con recorte manual.
   La foto se procesa en cliente, se sube a Storage en la ruta propia del usuario
   y se refleja en Auth/Firestore sin afectar al arranque offline. */
import "../bootstrap.js?v=v2-f3b-recovery-signals-20260924";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateProfile
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { endSession } from "./end-session.js?v=2.1.70";
import { normalizeRole } from "./roles.js";
import { openProfilePhotoMenu } from "../profile/profile-photo-ui.js?v=v2-r8l-profile-photo-square-20261009";

// Public controller details supplied by the MILITOPO owner.
const LEGAL = Object.freeze({version:"2026-12-26", controller:"Juan Carlos Hurtado Fernández", contact:"Juanka.hf.24@gmail.com"});
const legalReady = () => Boolean(LEGAL.controller.trim() && LEGAL.contact.trim());
const legalEscape = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// La pantalla y la copia descargable se generan a partir de la misma edición.
const legalSections = [
  ["Condiciones de uso",[
    ["Quién ofrece MILITOPO",`MILITOPO es un servicio de orientación deportiva de ${LEGAL.controller}. Puedes escribir a ${LEGAL.contact} para pedir ayuda, comunicar un incidente o solicitar la baja. El alta es gratuita. Cualquier servicio de pago requerirá que conozcas y aceptes antes su precio y condiciones.`],
    ["Tu cuenta","Para darte de alta debes tener al menos 18 años. Usa un correo propio, facilita información veraz y revisa tus datos antes de enviar el formulario. Puedes corregirlos aquí. Elige bien tu nombre de usuario, porque quedará reservado para tu cuenta. Después tendrás que verificar el correo. No compartas tu contraseña. Si sospechas que alguien ha entrado en tu cuenta, cambia la contraseña y avísanos."],
    ["Participar u organizar","El alta permite acceder como corredor. Los permisos de organización se asignan por separado. La inscripción, las salidas, el sistema de fichaje y los criterios de clasificación dependen de cada prueba. Revisa sus instrucciones. Si organizas una carrera, comprueba los recorridos, los permisos de acceso al terreno y las medidas de seguridad. Informa a los participantes sobre el seguimiento, los resultados y su difusión."],
    ["Orientación en el terreno","Prepara la ruta y el material adecuado. Respeta las zonas restringidas, el entorno y las indicaciones de la organización. La posición GPS, los mapas y las comunicaciones pueden contener errores o interrumpirse. En la aplicación web mantén la pantalla encendida y la carrera en primer plano. Live puede mostrar una posición antigua. En una emergencia utiliza los servicios de emergencia y el protocolo de la prueba."],
    ["Juego limpio y trato a otras personas","No suplantes identidades, manipules fichajes o posiciones, acoses a otras personas ni intentes acceder a cuentas o recorridos restringidos. Puedes bloquear o denunciar conductas desde las funciones disponibles. Al revisar incidencias podremos limitar el acceso de forma proporcionada para proteger a los usuarios y el servicio. Puedes solicitar una revisión por correo."],
    ["Mapas, fotografías y mensajes","Comparte solo material y datos que tengas derecho a utilizar. No subas información clasificada, ubicaciones sensibles ni datos de terceros sin autorización. Conservas tus derechos sobre tus contenidos. Permites que se almacenen y muestren en la medida necesaria para las funciones que elijas. Si organizas, usa los datos y las exportaciones solo para fines legítimos de la prueba. Respeta las licencias y atribuciones de los mapas."],
    ["Cambios y baja","Puedes dejar de usar MILITOPO y solicitar la baja por correo. Cerrar sesión o desinstalar la aplicación deja la cuenta activa. Los cambios relevantes se comunicarán antes de aplicarlos y se solicitará una nueva aceptación cuando proceda. Se mantienen los derechos que te reconozca la legislación aplicable, incluidos los de consumo cuando correspondan."]
  ]],
  ["Información de privacidad",[
    ["Responsable y contacto",`${LEGAL.controller} es responsable del tratamiento de los datos de MILITOPO. Escribe a ${LEGAL.contact} para cualquier consulta de privacidad. Si una entidad organiza la prueba, consulta también su información sobre los usos que decide por su cuenta.`],
    ["Datos necesarios para el alta","Usamos tu nombre, usuario, correo y credenciales para crear, verificar y proteger la cuenta. Firebase Authentication gestiona la contraseña. Guardamos la versión aceptada, la fecha y las confirmaciones de alta. Sin los datos obligatorios y las confirmaciones no podemos completar el registro."],
    ["Para qué y con qué base","La ejecución del servicio que solicitas permite gestionar tu cuenta, las inscripciones, las funciones sociales que utilizas, el seguimiento necesario para la prueba elegida, los resultados y tu historial. Para prevenir abusos, resolver incidencias y acreditar el alta nos basamos en el interés legítimo de proteger a los usuarios y defender derechos. También atendemos las obligaciones legales aplicables. Cuando una función opcional requiera consentimiento, se solicitará por separado. El alta no autoriza publicidad."],
    ["De dónde proceden los datos","Además de lo que introduces y de los registros de tu dispositivo, podemos recibir del organizador o de otros usuarios datos de invitaciones, inscripciones, mensajes e incidencias. El organizador puede aportar asignaciones, fichajes y correcciones. Los tiempos, puntos y puestos se calculan con las reglas de la prueba. Consulta una discrepancia con el organizador o comunícala a soporte."],
    ["Perfil, comunidad y mensajes","Otros usuarios pueden encontrarte por tu identificador y ver tu nombre y foto. La foto y los datos adicionales del perfil son opcionales. En Comunidad puedes gestionar amistades, bloqueos y visibilidad de estadísticas. Los mensajes se muestran a sus destinatarios o al grupo de carrera correspondiente. El equipo autorizado puede atender solicitudes de soporte y revisar denuncias."],
    ["Ubicación, cámara y actividad","Crear la cuenta no activa el GPS ni la cámara. Si usas funciones de ubicación se pueden registrar coordenadas, horas, precisión, trazas y controles para el fichaje, el seguimiento en directo y el análisis posterior. La cámara sirve para leer códigos QR cuando eliges esa opción. Puedes retirar permisos en los ajustes del dispositivo. Las funciones que los necesitan dejarán de funcionar y los datos guardados previamente no se borrarán por ese cambio."],
    ["Quién puede ver una carrera","La organización y los administradores autorizados pueden consultar los datos necesarios de la prueba, incluidos la ubicación y el recorrido registrado cuando corresponda. Los participantes pueden consultar clasificaciones con nombre, usuario, foto, recorrido, tiempos, controles, puntos y puesto, según la prueba. La organización puede exportar resultados. La privacidad de tus estadísticas sociales es independiente de estas clasificaciones."],
    ["Proveedores y transferencias","Usamos servicios de Google Firebase para autenticación, datos, archivos y funciones del servicio. Firebase Authentication procesa datos en Estados Unidos. Google prevé el Marco de Privacidad de Datos UE-EE. UU. para los tratamientos cubiertos y cláusulas contractuales tipo cuando proceda. Puedes solicitar una copia de las garantías aplicables por correo. El alojamiento web y los proveedores de mapas pueden recibir la dirección IP, información técnica y, al cargar mapas, la zona solicitada. Consulta https://firebase.google.com/support/privacy y https://policies.google.com/privacy/frameworks?hl=es."],
    ["Durante cuánto tiempo","Conservamos los datos de cuenta mientras esté activa. Mantenemos las participaciones, trazas y resultados mientras sean necesarios para el historial, la clasificación y la revisión de la prueba. Los mensajes compartidos pueden permanecer en las conversaciones de sus destinatarios. Conservamos la información de incidencias y la prueba de aceptación mientras sea necesario para resolverlas o atender posibles responsabilidades durante los plazos aplicables. Después se elimina o anonimiza la información que ya no sea necesaria."],
    ["Datos en este dispositivo","Para mantener la sesión, trabajar sin cobertura y sincronizar al reconectar, el dispositivo puede guardar datos de cuenta y carrera. Usa un dispositivo de confianza. Si lo compartes, comprueba que hayas sincronizado los cambios y cierra la sesión al terminar."],
    ["Tus derechos",`Puedes solicitar acceso, rectificación, supresión, limitación del tratamiento, oposición y portabilidad cuando proceda. Puedes retirar un consentimiento sin afectar al tratamiento anterior. Escribe a ${LEGAL.contact} indicando tu solicitud y el usuario afectado. No envíes contraseñas. Podremos pedirte los datos imprescindibles para verificar tu identidad. Puedes reclamar ante la Agencia Española de Protección de Datos en https://www.aepd.es/.`]
  ]]
];
function legalCopy(){
  return ["MILITOPO · Orientación deportiva","Versión "+LEGAL.version,...legalSections.map(([title,items])=>
    [title.toUpperCase(),...items.map(([h,p])=>h+"\n"+p)].join("\n\n"))].join("\n\n");
}
function downloadLegal(){
  try{
    const url=URL.createObjectURL(new Blob([legalCopy()],{type:"text/plain;charset=utf-8"}));
    const a=document.createElement("a");
    a.href=url;a.download="MILITOPO_Condiciones_"+LEGAL.version+".txt";
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }catch{setMessage("No se pudo guardar la copia. Puedes abrir y copiar los textos desde el formulario.","error")}
}
function legalHtml(){
  const marks=['<path d="M6 3h9l4 4v14H5V3h1m8 0v5h5M9 12h6m-6 4h4"/>','<path d="M12 2 4 5v6c0 6 5 9 8 11 3-2 8-5 8-11V5zM9 12l2 2 4-5"/>'];
  return `<section id="m2AuthLegalField" hidden aria-labelledby="m2LegalHeading">
    <div class="mt81-title"><strong id="m2LegalHeading">Antes de crear tu cuenta</strong><small>Versión ${LEGAL.version.split("-").reverse().join("/")}</small></div>
    <p>Alta gratuita para mayores de 18 años. El GPS y la cámara se solicitan al usar las funciones que los necesitan.</p>
    <p><b>${legalEscape(LEGAL.controller)}</b> gestiona tus datos para prestarte el servicio, proteger las cuentas y cumplir obligaciones legales. Usamos Firebase, con tratamiento en EE. UU. Al participar, la organización puede ver tu trazado y los participantes pueden consultar la clasificación.</p>
    <p>Para ejercer tus derechos, incluido el acceso, la rectificación o la supresión, escribe a <a href="mailto:${legalEscape(LEGAL.contact)}">${legalEscape(LEGAL.contact)}</a>.</p>
    ${legalSections.map(([title,items],i)=>`<details class="mt81-text"><summary><svg aria-hidden="true" viewBox="0 0 24 24">${marks[i]}</svg>${title}</summary><div>${items.map(([h,p])=>`<h4>${legalEscape(h)}</h4><p>${legalEscape(p)}</p>`).join("")}</div></details>`).join("")}
    <button id="m2LegalDownload" type="button">Guardar una copia en TXT</button>
    <label class="m2-auth-check"><input id="m2AuthLegalAccept" type="checkbox" autocomplete="off" disabled><span>He leído y acepto las condiciones de uso.</span></label>
    <label class="m2-auth-check"><input id="m2AuthAdult" type="checkbox" autocomplete="off" disabled><span>Confirmo que tengo 18 años o más.</span></label>
    <p id="m2LegalNote">Al crear tu cuenta quedará constancia de ambas confirmaciones y de que has recibido la información de privacidad.</p>
    <p id="m2LegalError" role="alert" hidden></p>
  </section>`;
}
const legalChecks=["m2AuthLegalAccept","m2AuthAdult"];
function resetLegal(){
  for(const id of legalChecks)if(el(id)){el(id).checked=false;el(id).removeAttribute("aria-invalid")}
  const error=el("m2LegalError");if(error){error.hidden=true;error.textContent=""}
  el("m2AuthLegalField")?.querySelectorAll("details").forEach(d=>d.open=false);
}
function checkLegal(){
  const missing=legalChecks.find(id=>!el(id)?.checked);
  const error=el("m2LegalError");
  if(error){
    error.hidden=!missing;
    error.textContent=!missing?"":missing===legalChecks[0]?"Para crear la cuenta debes aceptar las condiciones de uso.":"Para crear la cuenta debes confirmar que tienes al menos 18 años.";
  }
  for(const id of legalChecks)el(id)?.setAttribute("aria-invalid",String(id===missing));
  if(!missing)return true;
  el(missing)?.focus({preventScroll:true});
  el(missing)?.closest("label")?.scrollIntoView({block:"center"});
  return false;
}

const ROOT_ICON_URL = new URL("../../../icons/militopo-512.png", import.meta.url).href;
const TRUSTED_DEVICE_KEY = "militopo_v2_trusted_device";
const KEEP_SESSION_KEY = "militopo_v2_keep_session";
const POST_LOGIN_SELECTOR_KEY = "militopo_v2_post_login_selector";
const AUTH_SNAPSHOT_KEY = "militopo_v2_auth_snapshot";
const LAST_ROLE_KEY = "militopo_v2_last_role";
let enterAppInFlight = null;
let interactiveLoginEmail = "";
let explicitLogoutInProgress = false;
let logoutInFlight = null;
let enterAppInFlightUid = "";
const RUNNER_HOME_URL = new URL("../../../orientacion/participante/", import.meta.url).href;
// Only the dedicated participant login can carry a shared invitation.
// Keep it in the URL fragment while signing up and verifying the email.
function invitationFragment() {
  return location.pathname.endsWith("/orientacion/participante/acceso.html") &&
    location.hash.startsWith("#invitacion=") ? location.hash : "";
}

async function routeRunnerToParticipant(welcomeName = null) {
  clearPostLoginSelector();
  try {
    if (document.body.dataset.screen !== "access" && /\/orientacion\/participante\//.test(window.location.pathname)) return false;
    // R5B: navegación interna de Auth. Evita que el beforeunload heredado de
    // Topografía muestre “¿Quieres salir del sitio web?” al enviar un runner
    // a su área después del login.
    window.__MILITOPO_AUTH_NAVIGATING = true;
    try { sessionStorage.setItem("militopo_v2_allow_navigation_once", "1"); } catch (_) {}
    const transition = globalThis.MILITOPO_TRANSITION;
    if (welcomeName !== null && transition?.welcomeLogin) await transition.welcomeLogin(welcomeName, RUNNER_HOME_URL);
    else if (transition) void transition.navigate(RUNNER_HOME_URL, {replace:true});
    else window.location.replace(RUNNER_HOME_URL);
    return true;
  } catch (_) {
    window.__MILITOPO_AUTH_NAVIGATING = true;
    try { sessionStorage.setItem("militopo_v2_allow_navigation_once", "1"); } catch (_) {}
    window.location.href = RUNNER_HOME_URL;
    return true;
  }
}


function readAuthSnapshot(uid = "") {
  try {
    const raw = localStorage.getItem(AUTH_SNAPSHOT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (uid && String(data?.uid || "") !== String(uid)) return null;
    return data && typeof data === "object" ? data : null;
  } catch (_) { return null; }
}
function writeAuthSnapshot(value) {
  try { localStorage.setItem(AUTH_SNAPSHOT_KEY, JSON.stringify(value || {})); } catch (_) {}
}
function clearAuthSnapshot() {
  try { localStorage.removeItem(AUTH_SNAPSHOT_KEY); } catch (_) {}
}
function paintAccountFromSnapshot(snapshot = readAuthSnapshot()) {
  if (!snapshot?.uid) return false;
  const role = normalizeRole(snapshot.role || "runner");
  const name = snapshot.displayName || snapshot.email || "Usuario";
  const username = String(snapshot.username || snapshot.usernameKey || "").replace(/^@/, "");
  const badge = el("militopoV2AccountBadge");
  const badgeName = el("m2AuthBadgeName");
  const badgeRole = el("m2AuthBadgeRole");
  if (badgeName) badgeName.textContent = name;
  if (badgeRole) badgeRole.textContent = username ? `@${username} · ${roleLabel(role)}` : roleLabel(role);
  [el("m2AuthAvatar"), el("m2AccountAvatar")].forEach(node => paintAvatar(node, name, snapshot.photoURL || ""));
  if (badge) {
    badge.hidden = false;
    badge.style.removeProperty("display");
  }
  return true;
}
function restoreAccountBadgeVisual() {
  if (state.currentUser) {
    paintAccount(state.currentUser, state.profile?.displayName || state.currentUser.displayName || null);
    if (el("militopoV2AccountBadge")) el("militopoV2AccountBadge").hidden = false;
    return true;
  }
  return paintAccountFromSnapshot();
}
function clearRunnerRestoreHint({ clearSnapshot = false } = {}) {
  try { localStorage.removeItem(LAST_ROLE_KEY); } catch (_) {}
  if (clearSnapshot) clearAuthSnapshot();
  try { document.documentElement.classList.remove("militopo-runner-restore"); } catch (_) {}
}
function isStandaloneMode() {
  try {
    return Boolean((window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true);
  } catch (_) { return false; }
}
function hasCachedAuthSnapshot() {
  const snap = readAuthSnapshot();
  return Boolean(snap?.uid && snap?.role);
}
function hasOfflineRunnerSnapshot() {
  try {
    if (navigator.onLine) return false;
    const raw = localStorage.getItem(AUTH_SNAPSHOT_KEY);
    if (!raw) return false;
    const snap = JSON.parse(raw);
    return Boolean(snap?.uid && snap?.role === "runner" && localStorage.getItem(LAST_ROLE_KEY) === "runner");
  } catch (_) { return false; }
}
async function getTokenResultReliable(user) {
  let token = await withTimeout(user.getIdTokenResult(false).catch(() => null), 8000, null);
  if (token) return token;
  token = await withTimeout(user.getIdTokenResult(true).catch(() => null), 12000, null);
  return token || null;
}
function withTimeout(promise, ms, fallback) {
  return Promise.race([
    Promise.resolve(promise),
    new Promise(resolve => setTimeout(() => resolve(fallback), ms))
  ]);
}

function markPostLoginSelector() {
  try { sessionStorage.setItem(POST_LOGIN_SELECTOR_KEY, "1"); } catch (_) {}
}
function clearPostLoginSelector() {
  try { sessionStorage.removeItem(POST_LOGIN_SELECTOR_KEY); } catch (_) {}
}
function consumePostLoginSelector() {
  try {
    if (sessionStorage.getItem(POST_LOGIN_SELECTOR_KEY) !== "1") return false;
    sessionStorage.removeItem(POST_LOGIN_SELECTOR_KEY);
    return true;
  } catch (_) { return false; }
}
function requestBranchSelectorAfterLogin() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("modo");
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, "", next);
  } catch (_) {}
  window.dispatchEvent(new CustomEvent("militopo:v2:show-branch-selector", { detail: { reason: "interactive-login" } }));
}

const state = {
  services: null,
  mode: "login",
  pendingSignup: null,
  busy: false,
  currentUser: null,
  role: "runner",
  profile: null,
  trustedDeviceAtBoot: false,
  ownOverview: null,
  ownOverviewLoading: false,
  ownOverviewError: ""
};

function boolFromStorage(key, fallback = false) {
  try {
    const value = localStorage.getItem(key);
    if (value === null) return fallback;
    return value === "1";
  } catch (_) { return fallback; }
}
function writeBoolStorage(key, value) {
  try { localStorage.setItem(key, value ? "1" : "0"); } catch (_) {}
}
function trustedDeviceEnabled() { return boolFromStorage(TRUSTED_DEVICE_KEY, false); }
function keepSessionEnabled() { return boolFromStorage(KEEP_SESSION_KEY, true); }

function rememberPersistenceMode(mode) {
  try { sessionStorage.setItem("militopo_v2_auth_persistence_mode", String(mode || "")); } catch (_) {}
}

async function applyCompatiblePersistence(auth, remember) {
  const attempts = remember
    ? [[browserLocalPersistence, "local"], [browserSessionPersistence, "session"], [inMemoryPersistence, "memory"]]
    : [[browserSessionPersistence, "session"], [browserLocalPersistence, "local"], [inMemoryPersistence, "memory"]];
  let lastError = null;
  for (const [persistence, mode] of attempts) {
    try {
      await setPersistence(auth, persistence);
      rememberPersistenceMode(mode);
      return mode;
    } catch (error) {
      lastError = error;
      console.warn(`[MILITOPO V2 Auth] persistence ${mode} no disponible`, error);
    }
  }
  throw lastError || new Error("AUTH_PERSISTENCE_UNAVAILABLE");
}

async function signInCompatible(auth, email, password) {
  try {
    return await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    if (String(error?.code || "") !== "auth/internal-error") throw error;
    console.warn("[MILITOPO V2 Auth] internal-error; probando persistencias alternativas", error);
  }
  const retries = [[browserLocalPersistence, "local"], [browserSessionPersistence, "session"], [inMemoryPersistence, "memory"]];
  let lastError = null;
  for (const [persistence, mode] of retries) {
    try {
      try { await signOut(auth); } catch (_) {}
      await setPersistence(auth, persistence);
      rememberPersistenceMode(mode);
      await new Promise(resolve => setTimeout(resolve, 180));
      return await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      lastError = error;
      console.warn(`[MILITOPO V2 Auth] login fallback ${mode}`, error);
      if (String(error?.code || "") !== "auth/internal-error") throw error;
    }
  }
  throw lastError || new Error("auth/internal-error");
}

function authReturnUrl() {
  try { return new URL("./", window.location.href).href; }
  catch (_) { return window.location.href; }
}

function roleLabel(role) {
  const labels = {
    runner: "CORREDOR",
    organizer: "ORGANIZADOR",
    super_admin: "SÚPER ADMINISTRADOR"
  };
  return labels[normalizeRole(role)] || "CORREDOR";
}

function buildUi() {
  if (document.getElementById("militopoV2AuthOverlay")) return;
  document.body.insertAdjacentHTML("afterbegin", `
    <div id="militopoV2AuthOverlay" hidden aria-live="polite">
      <section class="m2-auth-card" role="dialog" aria-modal="true" aria-labelledby="m2AuthTitle">
        <div class="m2-auth-brand">
          <div class="m2-auth-brand-mark"><img src="${ROOT_ICON_URL}" alt="MILITOPO"><span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="m12 3 4 9-4 9-4-9Z" fill="#dbbd76"/><path d="m12 3 4 9H8Z" fill="#fff1c2"/></svg></span></div>
          <div class="m2-auth-brand-copy"><span class="m2-auth-eyebrow">TU PUNTO DE PARTIDA</span><h2 id="m2AuthTitle">MILITOPO<span aria-hidden="true">.</span></h2><p>Tu cuenta. Todos tus recorridos.</p></div>
          <div class="m2-auth-brand-note"><svg viewBox="0 0 30 30" fill="none" aria-hidden="true"><circle cx="7" cy="6" r="3" stroke="currentColor" stroke-width="1.5"/><circle cx="23" cy="24" r="3" stroke="currentColor" stroke-width="1.5"/><path d="M7 9v7a5 5 0 0 0 5 5h8M13 8h7a4 4 0 0 1 0 8h-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg><span>Una cuenta · Correr y organizar</span></div>
        </div>

        <div id="m2AuthMainView">
          <div class="m2-auth-tabs" role="tablist" aria-label="Acceso">
            <button id="m2AuthLoginTab" class="m2-auth-tab is-active" type="button">INICIAR SESIÓN</button>
            <button id="m2AuthRegisterTab" class="m2-auth-tab" type="button">CREAR CUENTA</button>
          </div>

          <form id="m2AuthForm" class="m2-auth-form" novalidate>
            <div id="m2AuthNameField" class="m2-auth-field" hidden>
              <label for="m2AuthName">Nombre</label>
              <input id="m2AuthName" name="name" autocomplete="name" maxlength="80" placeholder="Nombre y apellidos">
            </div>
            <div id="m2AuthUsernameField" class="m2-auth-field" hidden>
              <label for="m2AuthUsername">Usuario único</label>
              <input id="m2AuthUsername" name="handle" disabled autocomplete="username" maxlength="24" autocapitalize="none" spellcheck="false" placeholder="Ej. @tuusuario">
              <small>3–24 caracteres: letras, números, punto, guion o guion bajo.</small>
            </div>
            <div class="m2-auth-field">
              <label for="m2AuthEmail">Correo electrónico</label>
              <input id="m2AuthEmail" name="username" type="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" required placeholder="tu@correo.com">
            </div>
            <div class="m2-auth-field">
              <label for="m2AuthPassword">Contraseña</label>
              <input id="m2AuthPassword" name="password" type="password" autocomplete="current-password" minlength="8" required placeholder="Mínimo 8 caracteres">
            </div>
            <div id="m2AuthConfirmField" class="m2-auth-field" hidden>
              <label for="m2AuthPasswordConfirm">Repite la contraseña</label>
              <input id="m2AuthPasswordConfirm" name="passwordConfirm" type="password" disabled autocomplete="new-password" minlength="8" placeholder="Repite la contraseña">
            </div>
            ${legalHtml()}
            <label class="m2-auth-check">
              <input id="m2AuthRemember" type="checkbox">
              <span>Mantener la sesión iniciada en este dispositivo</span>
            </label>
            <button id="m2AuthSubmit" class="m2-auth-primary" type="submit">ENTRAR</button>
            <div class="m2-auth-actions-row">
              <button id="m2AuthReset" class="m2-auth-link" type="button">He olvidado la contraseña</button>
            </div>
            <p id="m2AuthMessage" role="status"></p>
          </form>
        </div>

        <div id="m2AuthVerifyView" class="m2-auth-verify" hidden>
          <div style="font-size:2rem">✉️</div>
          <h3 id="m2VerifyHeading">Verifica tu correo</h3>
          <p id="m2VerifySent">Hemos enviado un enlace de verificación a <strong id="m2AuthVerifyEmail"></strong>.</p>
          <p id="m2VerifySteps">Abre el correo, pulsa el enlace y vuelve aquí. <strong>Revisa también SPAM o correo no deseado.</strong></p>
          <div class="m2-auth-verify-actions">
            <label id="m2RetryName" class="m2-auth-field" hidden>Usuario único<input id="m2RetryUsername" maxlength="24" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
            <button type="button" class="m2-auth-primary" id="m2RetrySignup" hidden>REINTENTAR REGISTRO</button>
            <button id="m2AuthVerifiedBtn" class="m2-auth-primary" type="button">YA LO HE VERIFICADO</button>
            <button id="m2AuthResendBtn" class="m2-auth-secondary" type="button">REENVIAR CORREO</button>
            <button id="m2AuthDifferentBtn" class="m2-auth-link" type="button">Usar otra cuenta</button>
          </div>
          <p id="m2AuthVerifyMessage" role="status"></p>
        </div>
      </section>
    </div>

  `);
  if (document.body.dataset.screen === "access") return;
  document.body.insertAdjacentHTML("beforeend", `
    <div id="militopoV2AccountBadge" hidden>
      <button id="m2AuthAccountBtn" class="m2-auth-account-open" type="button" aria-haspopup="dialog" aria-controls="militopoV2AccountPanel">
        <span class="m2-auth-avatar" id="m2AuthAvatar">M</span>
        <span class="m2-auth-badge-copy">
          <strong id="m2AuthBadgeName">Usuario</strong>
          <small id="m2AuthBadgeRole">runner</small>
        </span>
        <span class="m2-auth-account-caret" aria-hidden="true">⌄</span>
      </button>
    </div>

    <div id="militopoV2AccountPanel" class="m2-account-overlay" hidden>
      <section id="m2SelfProfile" class="m2-self-profile" role="dialog" aria-modal="true" aria-labelledby="m2SelfProfileTitle" hidden>
        <header class="m2-self-profile-head">
          <button id="m2SelfProfileClose" class="m2-self-profile-back" type="button" aria-label="Volver">‹ <span>VOLVER</span></button>
          <div class="m2-self-profile-title"><small>PERFIL DE USUARIO</small><strong id="m2SelfProfileTitle">MI PERFIL</strong><span id="m2SelfProfileSubtitle">MILITOPO</span></div>
          <button id="m2SelfProfileSettings" class="m2-self-profile-settings" type="button">AJUSTES</button>
        </header>
        <main id="m2SelfProfileContent" class="m2-self-profile-main"></main>
      </section>

      <section id="m2AccountEditCard" class="m2-account-card" role="dialog" aria-modal="true" aria-labelledby="m2AccountTitle">
        <header class="m2-account-header">
          <div>
            <button id="m2AccountBackProfile" class="m2-account-back-profile" type="button" hidden>← VOLVER AL PERFIL</button>
            <span class="m2-account-kicker">MILITOPO V2</span>
            <h2 id="m2AccountTitle">AJUSTES</h2>
          </div>
          <button id="m2AccountClose" class="m2-account-close" type="button" aria-label="Cerrar">×</button>
        </header>

        <div class="m2-account-identity">
          <div class="m2-account-photo-block">
            <button id="m2AccountPhotoBtn" class="m2-account-photo-trigger" type="button" aria-label="Ver opciones de foto de perfil">
              <span class="m2-account-avatar" id="m2AccountAvatar">M</span>
            </button>
          </div>
          <div>
            <strong id="m2AccountIdentityName">Usuario</strong>
            <span class="m2-account-role-badge" id="m2AccountRoleBadge">CORREDOR</span>
          </div>
        </div>

        <form id="m2AccountForm" class="m2-account-form" novalidate>
          <div class="m2-auth-field m2-account-main-field">
            <label for="m2AccountDisplayName">NOMBRE</label>
            <input id="m2AccountDisplayName" autocomplete="name" maxlength="80" placeholder="Nombre y apellidos">
          </div>

          <div class="m2-auth-field m2-account-main-field">
            <label for="m2AccountUsername">USUARIO</label>
            <input id="m2AccountUsername" autocomplete="username" maxlength="24" autocapitalize="none" spellcheck="false" placeholder="@tuusuario">
            <small id="m2AccountUsernameHelp">@usuario único de MILITOPO. Una vez reservado no se cambia desde la web.</small>
          </div>

          <div class="m2-auth-field m2-account-main-field m2-account-email-field">
            <label>CORREO</label>
            <div class="m2-account-email-value" aria-label="Correo de la cuenta">
              <strong id="m2AccountEmail">—</strong>
              <span id="m2AccountEmailVerifiedTick" class="m2-account-email-tick" title="Estado de verificación" aria-label="Estado de verificación">✓</span>
            </div>
          </div>

          <div class="m2-account-options">
            <label class="m2-account-option">
              <input id="m2AccountKeepSession" type="checkbox">
              <span>
                <strong>MANTENER SESIÓN</strong>
                <small>Conserva el acceso en este dispositivo.</small>
              </span>
            </label>
            <label class="m2-account-option">
              <input id="m2AccountTrustedDevice" type="checkbox">
              <span>
                <strong>DISPOSITIVO DE CONFIANZA</strong>
                <small>Mantiene los datos offline en este dispositivo personal.</small>
              </span>
            </label>
          </div>

          <p id="m2AccountMessage" class="m2-account-message" role="status"></p>
          <div class="m2-account-actions">
            <button id="m2AccountSave" class="m2-auth-primary" type="submit">GUARDAR CAMBIOS</button>
            <button id="m2AccountReload" class="m2-auth-secondary" type="button" hidden>APLICAR Y RECARGAR</button>
            <button id="m2AccountResetPassword" class="m2-auth-secondary" type="button">CAMBIAR CONTRASEÑA</button>
            <button id="m2AccountLogout" class="m2-account-danger" type="button">CERRAR SESIÓN</button>
          </div>
        </form>
      </section>
    </div>
  `);
}

function el(id) { return document.getElementById(id); }
function setMessage(text = "", kind = "") {
  const node = el("m2AuthMessage");
  if (!node) return;
  node.textContent = text;
  node.className = kind ? `is-${kind}` : "";
}
function setVerifyMessage(text = "", kind = "") {
  const node = el("m2AuthVerifyMessage");
  if (!node) return;
  node.textContent = text;
  node.className = kind ? `is-${kind}` : "";
}
function setAccountMessage(text = "", kind = "") {
  const node = el("m2AccountMessage");
  if (!node) return;
  node.textContent = text;
  node.className = `m2-account-message${kind ? ` is-${kind}` : ""}`;
}

function initials(name) {
  const clean = String(name || "M").trim();
  if (!clean) return "M";
  const parts = clean.split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : parts[0].slice(0, 2)).toUpperCase();
}

function paintAvatar(node, name, photoURL = "") {
  if (!node) return;
  const url = String(photoURL || "").trim();
  // Mantener intacta la experiencia de Topografía: estabilizar solo Orientación.
  const stablePhoto = location.pathname.includes("/orientacion/");
  const existing = node.querySelector("img");
  if (stablePhoto && url && existing?.getAttribute("src") === url) return;
  if (stablePhoto && !url && !existing && node.textContent === initials(name)) return;
  node.replaceChildren();
  if (url) {
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => { if (!stablePhoto || img.parentNode === node) node.textContent = initials(name); }, { once: true });
    node.appendChild(img);
  } else node.textContent = initials(name);
}

async function saveAccountPhotoBlob(blob) {
  if (!state.currentUser || state.busy) return;
  if (!blob) return;
  if (navigator.onLine === false) return setAccountMessage("Necesitas conexión para cambiar la foto de perfil.", "error");
  setBusy(true);
  setAccountMessage("Subiendo foto…");
  try {
    const storageSdk = await import("https://www.gstatic.com/firebasejs/12.19.0/firebase-storage.js");
    const storage = storageSdk.getStorage(state.services.app);
    const target = storageSdk.ref(storage, `avatars/${state.currentUser.uid}/profile.jpg`);
    await storageSdk.uploadBytes(target, blob, { contentType: "image/jpeg", cacheControl: "public,max-age=3600" });
    const basePhotoURL = await storageSdk.getDownloadURL(target);
    const photoURL = `${basePhotoURL}${basePhotoURL.includes("?") ? "&" : "?"}v=${Date.now()}`;
    await updateProfile(state.currentUser, { photoURL });
    await setDoc(doc(state.services.firestore, "users", state.currentUser.uid), { photoURL, updatedAt: serverTimestamp() }, { merge: true });
    state.profile = { ...(state.profile || {}), photoURL };
    if (state.ownOverview) {
      state.ownOverview = {
        ...state.ownOverview,
        account: { ...(state.ownOverview.account || {}), photoURL },
        profile: { ...(state.ownOverview.profile || {}), photoURL, updatedAtMs: Date.now() }
      };
    }
    paintAccount(state.currentUser, state.profile?.displayName || state.currentUser.displayName || null);
    publishAuthState(state.currentUser, state.profile?.displayName || state.currentUser.displayName || null);
    renderOwnOverview();
    setAccountMessage("Foto de perfil actualizada.", "ok");
  } catch (error) {
    console.error("[MILITOPO V2 photo]", error);
    const code = String(error?.code || "");
    if (code.includes("storage/unauthorized")) setAccountMessage("Storage todavía no permite subir fotos. Despliega las reglas de Storage de este bloque.", "error");
    else setAccountMessage(String(error?.message || "No se pudo actualizar la foto."), "error");
    throw error;
  } finally {
    setBusy(false);
  }
}

function setBusy(busy) {
  state.busy = Boolean(busy);
  for(const id of ["m2AuthLoginTab","m2AuthRegisterTab",...legalChecks]){
    const node=el(id);
    if(node)node.disabled=state.busy||(legalChecks.includes(id)&&state.mode!=="register");
  }
  for(const id of ["m2AuthName","m2AuthUsername","m2AuthEmail","m2AuthPassword","m2AuthPasswordConfirm","m2RetryUsername"]){
    if(el(id))el(id).readOnly=state.busy;
  }
  ["m2AuthSubmit","m2RetrySignup","m2AuthDifferentBtn", "m2AuthVerifiedBtn", "m2AuthResendBtn", "m2AccountSave", "m2AccountResetPassword", "m2AccountLogout", "m2AccountPhotoBtn"].forEach(id => {
    const node = el(id);
    if (node) node.disabled = state.busy;
  });
}

function setMode(mode) {
  state.mode = mode === "register" ? "register" : "login";
  const register = state.mode === "register";
  if(!register)resetLegal();
  for(const id of legalChecks){
    const box=el(id);
    if(box){box.disabled=!register||state.busy;box.required=register;box.setAttribute("aria-describedby","m2LegalNote m2LegalError")}
  }
  el("m2AuthLoginTab")?.classList.toggle("is-active", !register);
  el("m2AuthRegisterTab")?.classList.toggle("is-active", register);
  if (el("m2AuthNameField")) el("m2AuthNameField").hidden = !register;
  if (el("m2AuthUsernameField")) el("m2AuthUsernameField").hidden = !register;
  if (el("m2AuthConfirmField")) el("m2AuthConfirmField").hidden = !register;
  if (el("m2AuthLegalField")) el("m2AuthLegalField").hidden = !register;
  const email = el("m2AuthEmail");
  email.name = register ? "email" : "username";
  email.autocomplete = register ? "email" : "username";
  el("m2AuthUsername").disabled = !register;
  el("m2AuthPasswordConfirm").disabled = !register;
  const password = el("m2AuthPassword");
  if (password) password.autocomplete = register ? "new-password" : "current-password";
  const submit = el("m2AuthSubmit");
  if (submit) submit.textContent = register ? "CREAR CUENTA" : "ENTRAR";
  const reset = el("m2AuthReset");
  if (reset) reset.hidden = register;
  setMessage("");
}

async function logoutToLogin() {
  if (logoutInFlight) return logoutInFlight;
  if (!state.services?.auth) throw new Error("El acceso todavía está cargando.");
  explicitLogoutInProgress = true;
  logoutInFlight = endSession(() => signOut(state.services.auth)).finally(() => {
    explicitLogoutInProgress = false;
    logoutInFlight = null;
  });
  return logoutInFlight;
}
globalThis.MILITOPO_V2_LOGOUT=logoutToLogin;

function showMainView() {
  if (el("m2AuthMainView")) el("m2AuthMainView").hidden = false;
  if (el("m2AuthVerifyView")) el("m2AuthVerifyView").hidden = true;
  if (el("militopoV2AuthOverlay")) el("militopoV2AuthOverlay").hidden = false;
}

function showVerifyView(user) {
  if(state.pendingSignup?.uid!==user.uid)state.pendingSignup=null;
  const pending=Boolean(state.pendingSignup);
  el("m2VerifyHeading").textContent=pending?"Registro pendiente":"Verifica tu correo";
  el("m2RetrySignup").hidden=!pending;
  el("m2RetryName").hidden=!pending;
  el("m2RetryUsername").value=state.pendingSignup?.username||"";
  for(const id of ["m2VerifySent","m2VerifySteps","m2AuthVerifiedBtn","m2AuthResendBtn"])el(id).hidden=pending;
  state.currentUser = user;
  if (el("m2AuthMainView")) el("m2AuthMainView").hidden = true;
  if (el("m2AuthVerifyView")) el("m2AuthVerifyView").hidden = false;
  if (el("m2AuthVerifyEmail")) el("m2AuthVerifyEmail").textContent = user?.email || "tu correo";
  if (el("militopoV2AuthOverlay")) el("militopoV2AuthOverlay").hidden = false;
  setVerifyMessage(pending?"Falta confirmar el usuario y la aceptación. Comprueba la conexión y pulsa Reintentar registro sin cerrar esta pantalla. Si persiste, escribe a "+LEGAL.contact+".":"",pending?"error":"");
}


function normalizeUsername(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .slice(0, 24);
}
function validUsername(value) {
  return /^[a-z0-9._-]{3,24}$/.test(normalizeUsername(value));
}
function usernameError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
async function usernameAvailable(raw, ownUid = "") {
  const key = normalizeUsername(raw);
  if (!validUsername(key)) return false;
  const ref = doc(state.services.firestore, "usernames", key);
  const snap = await getDoc(ref);
  return !snap.exists() || String(snap.data()?.uid || "") === String(ownUid || "");
}
async function claimUsername(user, raw, displayName, acceptLegal = false) {
  const key = normalizeUsername(raw);
  if (!validUsername(key)) {
    throw usernameError("username/invalid", "El usuario debe tener entre 3 y 24 caracteres y solo puede usar letras, números, punto, guion o guion bajo.");
  }
  const { firestore } = state.services;
  const directoryRef = doc(firestore, "usernames", key);
  const profileRef = doc(firestore, "users", user.uid);

  await runTransaction(firestore, async transaction => {
    const directorySnap = await transaction.get(directoryRef);
    const profileSnap = await transaction.get(profileRef);
    if (directorySnap.exists() && String(directorySnap.data()?.uid || "") !== String(user.uid)) {
      throw usernameError("username/taken", `@${key} ya está utilizado por otra cuenta.`);
    }
    const currentKey = normalizeUsername(profileSnap.exists() ? profileSnap.data()?.usernameKey : "");
    if (currentKey && currentKey !== key) {
      throw usernameError("username/locked", `Tu cuenta ya tiene el usuario @${currentKey}.`);
    }
    const now = serverTimestamp();
    const proof=acceptLegal?doc(firestore,"users",user.uid,"legalAcceptances",LEGAL.version):null;
    if(proof&&state.pendingSignup?.uid===user.uid){
      // Si Firestore confirmó el lote pero se perdió la respuesta, conservar la prueba original.
      const saved=await transaction.get(proof);
      if(saved.exists()){
        const a=saved.data();
        if(a.version!==LEGAL.version||!a.termsAccepted||!a.privacyInformed||!a.adultConfirmed||currentKey!==key||!directorySnap.exists())throw Error("Alta pendiente de revisión.");
        return;
      }
    }
    if(proof) transaction.set(proof, {
      version:LEGAL.version, acceptedAt:now, termsAccepted:true, privacyInformed:true, adultConfirmed:true
    });
    transaction.set(directoryRef, {
      uid: user.uid,
      username: key,
      usernameKey: key,
      displayName: String(displayName || user.displayName || "").trim().slice(0, 80) || null,
      createdAt: directorySnap.exists() ? (directorySnap.data()?.createdAt || now) : now,
      updatedAt: now
    }, { merge: true });
    transaction.set(profileRef, {
      uid: user.uid,
      email: user.email || null,
      emailVerified: Boolean(user.emailVerified),
      displayName: String(displayName || user.displayName || "").trim().slice(0, 80) || null,
      username: key,
      usernameKey: key,
      updatedAt: now,
      ...(profileSnap.exists() ? {} : { createdAt: now })
    }, { merge: true });
  });
  return key;
}
async function updateDirectoryDisplayName(profile, displayName) {
  const key = normalizeUsername(profile?.usernameKey || profile?.username);
  if (!key) return;
  await setDoc(doc(state.services.firestore, "usernames", key), {
    uid: state.currentUser.uid,
    username: key,
    usernameKey: key,
    displayName: String(displayName || "").trim().slice(0, 80) || null,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

async function ensureRunnerProfile(user) {
  const { firestore } = state.services;
  const ref = doc(firestore, "users", user.uid);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    const created = {
      uid: user.uid,
      email: user.email || null,
      emailVerified: Boolean(user.emailVerified),
      displayName: user.displayName || null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    await setDoc(ref, created);
    return { displayName: user.displayName || null, username: null, usernameKey: null };
  }
  const profile = snapshot.data() || {};
  if (user.emailVerified && profile.emailVerified !== true) {
    await setDoc(ref, { emailVerified: true, updatedAt: serverTimestamp() }, { merge: true });
    profile.emailVerified = true;
  }
  return profile;
}

function publishAuthState(user, displayName) {
  const username = normalizeUsername(state.profile?.usernameKey || state.profile?.username);
  globalThis.MILITOPO_V2_AUTH = Object.freeze({
    uid: user.uid,
    email: user.email || null,
    displayName: displayName || null,
    username: username || null,
    role: state.role,
    emailVerified: Boolean(user.emailVerified),
    photoURL: state.profile?.photoURL || user.photoURL || null
  });
  writeAuthSnapshot(globalThis.MILITOPO_V2_AUTH);
  globalThis.dispatchEvent(new CustomEvent("militopo:v2-auth-ready", {
    detail: globalThis.MILITOPO_V2_AUTH
  }));
}

function paintAccount(user, displayName) {
  const finalName = displayName || user.displayName || user.email || "Usuario";
  const badgeName = el("m2AuthBadgeName");
  const badgeRole = el("m2AuthBadgeRole");
  if (badgeName) badgeName.textContent = finalName;
  if (badgeRole) badgeRole.textContent = state.profile?.usernameKey ? `@${normalizeUsername(state.profile.usernameKey)} · ${roleLabel(state.role)}` : roleLabel(state.role);
  const photoURL = state.profile?.photoURL || user.photoURL || "";
  [el("m2AuthAvatar"), el("m2AccountAvatar")].forEach(node => paintAvatar(node, finalName, photoURL));
  if (el("m2AccountIdentityName")) el("m2AccountIdentityName").textContent = finalName;
  if (el("m2AccountIdentityEmail")) el("m2AccountIdentityEmail").textContent = user.email || "";
  if (el("m2AccountDisplayName")) el("m2AccountDisplayName").value = finalName === user.email ? "" : finalName;
  const username = normalizeUsername(state.profile?.usernameKey || state.profile?.username);
  if (el("m2AccountUsername")) {
    el("m2AccountUsername").value = username ? `@${username}` : "";
    el("m2AccountUsername").disabled = Boolean(username);
  }
  if (el("m2AccountUsernameHelp")) {
    el("m2AccountUsernameHelp").textContent = username
      ? `Tu identificador es @${username}.`
      : "Elige un @usuario único para que otros organizadores puedan encontrarte e invitarte.";
  }
  if (el("m2AccountEmail")) el("m2AccountEmail").textContent = user.email || "—";
  if (el("m2AccountVerified")) el("m2AccountVerified").textContent = user.emailVerified ? "Verificado ✓" : "Pendiente";
  const emailTick = el("m2AccountEmailVerifiedTick");
  if (emailTick) {
    emailTick.textContent = user.emailVerified ? "✓" : "!";
    emailTick.classList.toggle("is-verified", Boolean(user.emailVerified));
    emailTick.classList.toggle("is-pending", !user.emailVerified);
    emailTick.title = user.emailVerified ? "Correo verificado" : "Correo pendiente de verificación";
    emailTick.setAttribute("aria-label", emailTick.title);
  }
  if (el("m2AccountRole")) el("m2AccountRole").textContent = roleLabel(state.role);
  const roleBadge = el("m2AccountRoleBadge");
  if (roleBadge) {
    roleBadge.textContent = roleLabel(state.role);
    roleBadge.dataset.role = normalizeRole(state.role);
  }
  if (el("m2AccountKeepSession")) el("m2AccountKeepSession").checked = keepSessionEnabled();
  if (el("m2AccountTrustedDevice")) el("m2AccountTrustedDevice").checked = trustedDeviceEnabled();
}

async function enterAppCore(user) {
  const cached = readAuthSnapshot(user.uid);
  state.currentUser = user;

  // Si ya conocemos que esta cuenta es runner, restauramos inmediatamente una
  // vista de mínimo privilegio. Firestore/Functions siguen aplicando los permisos reales.
  if (!interactiveLoginEmail && cached?.role === "runner" && document.body.dataset.screen !== "access") {
    state.role = "runner";
    state.profile = {
      displayName: cached.displayName || user.displayName || null,
      username: cached.username || null,
      usernameKey: cached.username || null,
      photoURL: cached.photoURL || user.photoURL || null
    };
    const quickName = state.profile.displayName || user.displayName || user.email || null;
    paintAccount(user, quickName);
    if (el("militopoV2AccountBadge")) el("militopoV2AccountBadge").hidden = false;
    if (el("militopoV2AuthOverlay")) el("militopoV2AuthOverlay").hidden = true;
    publishAuthState(user, quickName);
    try { globalThis.dispatchEvent(new CustomEvent("militopo:v2-runner-dashboard", { detail: globalThis.MILITOPO_V2_AUTH })); } catch (_) {}
  }

  const [tokenResult, profileResult] = await Promise.all([
    getTokenResultReliable(user),
    withTimeout(ensureRunnerProfile(user).catch(() => null), 8000, null)
  ]);

  // Si Firebase no ha devuelto todavía el token, NO degradamos una cuenta privilegiada
  // silenciosamente a runner. Solo usamos un snapshot del MISMO uid; si tampoco existe,
  // abortamos esta preparación y dejamos que Auth reintente/recargue de forma segura.
  if (!tokenResult && !cached?.role) {
    throw new Error("ROLE_RESOLUTION_TIMEOUT");
  }
  state.role = tokenResult
    ? normalizeRole(tokenResult?.claims?.role || "runner")
    : normalizeRole(cached.role);
  state.profile = profileResult || state.profile || {
    displayName: cached?.displayName || user.displayName || null,
    username: cached?.username || null,
    usernameKey: cached?.username || null,
    photoURL: cached?.photoURL || user.photoURL || null
  };
  const displayName = state.profile?.displayName || cached?.displayName || user.displayName || null;

  const interactive = Boolean(interactiveLoginEmail && interactiveLoginEmail === user.email?.toLowerCase());
  const welcomeName = interactive ? (displayName || "") : null;
  if (interactive) {
    interactiveLoginEmail = "";
  }
  const transition = globalThis.MILITOPO_TRANSITION;
  const invitation = invitationFragment();
  if (invitation && user.emailVerified && state.services.auth.currentUser?.uid === user.uid) {
    clearPostLoginSelector();
    const target = RUNNER_HOME_URL + invitation;
    if (interactive && transition?.welcomeLogin) await transition.welcomeLogin(welcomeName, target);
    else if (transition) await transition.navigate(target, {replace:true});
    else location.replace(target);
    return;
  }
  if (state.role === "runner") {
    if (await routeRunnerToParticipant(welcomeName)) return;
  } else {
    clearRunnerRestoreHint();
    if (document.body.dataset.screen === "access") {
      const target = location.pathname.endsWith("/participante/acceso.html")
        ? new URL("./ramas.html", location.href) : new URL("../../../", import.meta.url);
      if (interactive) await transition.welcomeLogin(welcomeName, target);
      else await transition.navigate(target, {replace:true});
      return;
    }
  }

  function openAccountView() {
    paintAccount(user, displayName);
    const badge = el("militopoV2AccountBadge");
    if (state.role !== "runner" && badge) badge.hidden = false;
    if (el("militopoV2AuthOverlay")) el("militopoV2AuthOverlay").hidden = true;
    publishAuthState(user, displayName);
    if (state.role === "runner") {
      globalThis.dispatchEvent(new CustomEvent("militopo:v2-runner-dashboard", {detail:globalThis.MILITOPO_V2_AUTH}));
    } else if (consumePostLoginSelector()) {
      queueMicrotask(requestBranchSelectorAfterLogin);
    }
  }

  if (interactive && transition) await transition.welcomeLogin(welcomeName, null, openAccountView);
  else openAccountView();
}

async function enterApp(user) {
  const uid = String(user?.uid || "");
  if (!uid) throw new Error("AUTH_USER_REQUIRED");
  if (enterAppInFlight && enterAppInFlightUid === uid) return enterAppInFlight;
  enterAppInFlightUid = uid;
  enterAppInFlight = enterAppCore(user).finally(() => {
    if (enterAppInFlightUid === uid) {
      enterAppInFlight = null;
      enterAppInFlightUid = "";
    }
  });
  return enterAppInFlight;
}


function profileEsc(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
}
function profileTsMs(value) {
  try {
    if (Number.isFinite(Number(value)) && Number(value) > 0) return Number(value);
    if (typeof value?.toMillis === "function") return value.toMillis();
    if (value?.seconds) return Number(value.seconds) * 1000;
    const parsed = Date.parse(value || "");
    return Number.isFinite(parsed) ? parsed : 0;
  } catch (_) { return 0; }
}
function profileDate(value, withTime = true) {
  const ms = profileTsMs(value);
  if (!ms) return "";
  try {
    return new Intl.DateTimeFormat("es-ES", withTime
      ? { day:"2-digit", month:"2-digit", year:"2-digit", hour:"2-digit", minute:"2-digit" }
      : { day:"2-digit", month:"2-digit", year:"numeric" }).format(ms);
  } catch (_) { return new Date(ms).toLocaleString("es-ES"); }
}
function profileKm(meters) {
  const km = Math.max(0, Number(meters || 0)) / 1000;
  return `${km.toLocaleString("es-ES", { minimumFractionDigits: km >= 100 ? 0 : 1, maximumFractionDigits: 1 })} km`;
}
function profilePenalty(ms) {
  const total = Math.max(0, Math.round(Number(ms || 0) / 60000));
  const h = Math.floor(total / 60), m = total % 60;
  return h ? `+${h} h ${String(m).padStart(2,"0")} min` : `+${m} min`;
}
function profileResultLabel(value) {
  return ({ finished:"FINALIZADA", incomplete:"ABANDONO", not_started:"NO SALIÓ" }[String(value || "not_started").toLowerCase()] || String(value || "—").toUpperCase());
}
function profileIcon(name) {
  const paths = {
    mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
    shield:'<path d="M12 3 4.5 6v5.5c0 4.4 3.1 7.5 7.5 9.5 4.4-2 7.5-5.1 7.5-9.5V6L12 3Z"/>',
    race:'<path d="M4 20V5m0 1h11l-2 3 2 3H4"/><path d="M18 13v7M15 20h6"/>',
    trophy:'<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 21h8M9 17h6"/>',
    route:'<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h3a3 3 0 0 0 3-3v-6a3 3 0 0 1 3-3h-1"/>',
    mountain:'<path d="m3 19 6-10 4 6 2-3 6 7H3Z"/><path d="m8 11 2 2 2-2"/>',
    target:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    discard:'<circle cx="12" cy="12" r="9"/><path d="m8 8 8 8M16 8l-8 8"/>',
    flag:'<path d="M5 21V4m0 1h10l-2 3 2 3H5"/>',
    activity:'<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    alert:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 17h.01"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    penalty:'<path d="M13 2 5 14h6l-1 8 9-13h-6V2Z"/>',
    refresh:'<path d="M20 6v5h-5M4 18v-5h5"/><path d="M18 9a7 7 0 0 0-12-2L4 11M6 15a7 7 0 0 0 12 2l2-4"/>'
  };
  return `<svg class="m2-self-icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.activity}</svg>`;
}
function profileLine(iconName, label, value, sub = "", kind = "") {
  return `<div class="m2-self-line ${profileEsc(kind)}"><span class="m2-self-line-icon">${profileIcon(iconName)}</span><div class="m2-self-line-copy"><small>${profileEsc(label)}</small>${sub ? `<span>${profileEsc(sub)}</span>` : ""}</div><strong>${profileEsc(value)}</strong></div>`;
}
function isFullOwnProfileRole() {
  return ["organizer", "super_admin"].includes(normalizeRole(state.role || "runner"));
}
function renderOwnOverview() {
  const oldPhoto = location.pathname.includes("/orientacion/") ? el("m2SelfAvatar")?.querySelector("img") : null;
  const host = el("m2SelfProfileContent");
  if (!host || !state.currentUser) return;
  const currentName = state.profile?.displayName || state.currentUser.displayName || state.currentUser.email || "Usuario";
  const currentUsername = normalizeUsername(state.profile?.usernameKey || state.profile?.username);
  const currentPhoto = state.profile?.photoURL || state.currentUser.photoURL || "";
  const currentRole = normalizeRole(state.role || "runner");
  if (state.ownOverviewLoading && !state.ownOverview) {
    host.innerHTML = `<div class="m2-self-state">${profileIcon("activity")}<strong>Cargando actividad MILITOPO…</strong></div>`;
    return;
  }
  const d = state.ownOverview || {};
  const account = d.account || {};
  const profile = d.profile || {};
  const runner = d.runner || {};
  const organizer = d.organizer || {};
  const role = normalizeRole(account.role || currentRole);
  const name = profile.displayName || currentName;
  const username = String(profile.username || currentUsername || "").replace(/^@/, "");
  const photoURL = profile.photoURL || account.photoURL || currentPhoto;
  const verified = account.emailVerified ?? Boolean(state.currentUser.emailVerified);
  const active = account.disabled !== true;
  const completion = Number(runner.started || 0) > 0 ? `${Math.round((Number(runner.finished || 0) / Math.max(1, Number(runner.started || 0))) * 100)}%` : "0%";
  const created = profileDate(account.creationTimeMs || profile.createdAtMs, false);
  const lastAccess = profileDate(account.lastSignInTimeMs, true);
  const updated = profileDate(profile.updatedAtMs, true);
  const organizerVisible = ["organizer", "super_admin"].includes(role) || Number(organizer.total || 0) > 0;
  const hasRunner = Number(runner.participations || 0) > 0 || Number(runner.trackDistanceM || 0) > 0;
  const runnerLines = [
    profileLine("race", "PARTICIPACIONES", Number(runner.participations || 0)),
    profileLine("trophy", "FINALIZADAS", Number(runner.finished || 0)),
    profileLine("route", "KM RECORRIDOS", profileKm(runner.trackDistanceM), "Distancia GPS acumulada"),
    profileLine("mountain", "DESNIVEL + ACUMULADO", `${Math.round(Number(runner.positiveM || 0)).toLocaleString("es-ES")} m`, "Suma de ascensos positivos"),
    profileLine("target", "CONTROLES", Number(runner.controlDetectedCount || 0)),
    profileLine("discard", "DESCARTES", Number(runner.discardedControlCount || 0)),
    profileLine("flag", "CARRERAS INICIADAS", Number(runner.started || 0)),
    profileLine("activity", "ABANDONOS", Number(runner.incomplete || 0), "", "is-warn"),
    profileLine("alert", "NO SALIÓ", Number(runner.notStarted || 0), "", "is-muted"),
    profileLine("trophy", "TASA DE FINALIZACIÓN", completion, "", "is-good"),
    profileLine("penalty", "PENALIZACIÓN ACUMULADA", profilePenalty(runner.penaltyMs), "", "is-warn")
  ].join("");
  const organizerLines = organizerVisible ? [
    profileLine("race", "CARRERAS CREADAS", Number(organizer.total || 0)),
    profileLine("activity", "EN DIRECTO", Number(organizer.live || 0)),
    profileLine("flag", "PUBLICADAS", Number(organizer.published || 0)),
    profileLine("target", "PREPARADAS", Number(organizer.prepared || 0)),
    profileLine("refresh", "BORRADORES", Number(organizer.draft || 0)),
    profileLine("check", "CERRADAS", Number(organizer.finished || 0) + Number(organizer.archived || 0))
  ].join("") : "";
  const dateBits = [
    created ? `<div><small>REGISTRO</small><strong>${profileEsc(created)}</strong></div>` : "",
    lastAccess ? `<div><small>ÚLTIMO ACCESO</small><strong>${profileEsc(lastAccess)}</strong></div>` : "",
    updated ? `<div><small>PERFIL ACTUALIZADO</small><strong>${profileEsc(updated)}</strong></div>` : ""
  ].filter(Boolean).join("");
  const lastRaceDate = profileDate(runner.lastRace?.atMs, true);
  host.innerHTML = `
    <section class="m2-self-hero">
      <div class="m2-self-identity">
        <button id="m2SelfProfilePhotoBtn" class="m2-self-photo" type="button" aria-label="Ver o cambiar foto de perfil"><span id="m2SelfAvatar" class="m2-self-avatar"></span></button>
        <div><small>MI PERFIL</small><h3>${profileEsc(name)}</h3><p>${username ? `@${profileEsc(username)}` : "Sin nombre de usuario"}</p></div>
      </div>
      <div class="m2-self-badges"><span class="m2-self-role">${profileIcon("shield")} ${profileEsc(roleLabel(role))}</span><span class="m2-self-status ${active ? "is-active" : "is-disabled"}">${profileIcon(active ? "shield" : "alert")} ${active ? "ACTIVA" : "BLOQUEADA"}</span></div>
    </section>
    <section class="m2-self-detail">
      <div class="m2-self-account"><span class="m2-self-line-icon">${profileIcon("mail")}</span><div><small>CORREO</small><strong>${profileEsc(account.email || state.currentUser.email || "Sin correo")}</strong></div><span class="m2-self-mail ${verified ? "is-ok" : "is-pending"}" title="${verified ? "Correo verificado" : "Correo pendiente"}">${profileIcon(verified ? "check" : "alert")}</span></div>
      ${dateBits ? `<div class="m2-self-dates">${dateBits}</div>` : ""}
      <div class="m2-self-activity ${organizerVisible ? "has-organizer" : ""}">
        <section class="m2-self-section"><div class="m2-self-section-title"><strong>ACTIVIDAD COMO CORREDOR</strong><small>Resumen acumulado en MILITOPO</small></div>${hasRunner ? `<div class="m2-self-lines">${runnerLines}</div>${runner.lastRace?.eventName ? `<div class="m2-self-last"><span class="m2-self-line-icon">${profileIcon("flag")}</span><div><small>ÚLTIMA PARTICIPACIÓN</small><strong>${profileEsc(runner.lastRace.eventName)}</strong><span>${profileEsc(profileResultLabel(runner.lastRace.status))}${lastRaceDate ? ` · ${profileEsc(lastRaceDate)}` : ""}</span></div></div>` : ""}` : `<div class="m2-self-empty">${profileIcon("route")}<div><strong>SIN PARTICIPACIONES</strong><span>Todavía no hay actividad como corredor.</span></div></div>`}</section>
        ${organizerVisible ? `<section class="m2-self-section m2-self-organizer"><div class="m2-self-section-title"><strong>ACTIVIDAD COMO ORGANIZADOR</strong><small>Resumen de carreras creadas</small></div><div class="m2-self-lines">${organizerLines}</div></section>` : ""}
      </div>
      ${state.ownOverviewError ? `<div class="m2-self-inline-error">${profileEsc(state.ownOverviewError)}</div>` : ""}
    </section>`;
  if (oldPhoto && oldPhoto.getAttribute("src") === String(photoURL || "").trim()) el("m2SelfAvatar")?.appendChild(oldPhoto);
  paintAvatar(el("m2SelfAvatar"), name, photoURL);
  if (el("m2SelfProfileTitle")) el("m2SelfProfileTitle").textContent = name;
  if (el("m2SelfProfileSubtitle")) el("m2SelfProfileSubtitle").textContent = `${username ? `@${username} · ` : ""}${roleLabel(role)}`;
}
async function loadOwnOverview(force = false) {
  if (!state.currentUser || !isFullOwnProfileRole()) return;
  if (state.ownOverviewLoading) return;
  if (state.ownOverview && !force) { renderOwnOverview(); return; }
  state.ownOverviewLoading = true;
  state.ownOverviewError = "";
  renderOwnOverview();
  try {
    const result = await state.services.callable("getMyUserOverview", {});
    state.ownOverview = result?.data || null;
    if (!state.ownOverview) throw new Error("La ficha no devolvió datos.");
  } catch (error) {
    console.error("[MILITOPO R9E own profile]", error);
    state.ownOverviewError = navigator.onLine === false
      ? "Sin conexión: se muestran los datos locales disponibles."
      : "No se pudo actualizar la actividad. Comprueba que getMyUserOverview está desplegada.";
  } finally {
    state.ownOverviewLoading = false;
    renderOwnOverview();
  }
}
function showSelfProfileView() {
  const profile = el("m2SelfProfile"), edit = el("m2AccountEditCard");
  if (profile) profile.hidden = false;
  if (edit) edit.hidden = true;
  document.body.classList.remove("m2-account-settings-open");
  document.body.classList.add("m2-self-profile-open");
  renderOwnOverview();
}
function showAccountEditView() {
  const profile = el("m2SelfProfile"), edit = el("m2AccountEditCard");
  if (profile) profile.hidden = true;
  if (edit) edit.hidden = false;
  const fullProfile = isFullOwnProfileRole();
  if (el("m2AccountBackProfile")) el("m2AccountBackProfile").hidden = !fullProfile;
  document.body.classList.remove("m2-self-profile-open");
  document.body.classList.toggle("m2-account-settings-open", fullProfile);
}

function openAccountPanel() {
  if (!state.currentUser) return;
  paintAccount(state.currentUser, state.profile?.displayName || state.currentUser.displayName || null);
  setAccountMessage("");
  if (el("m2AccountReload")) el("m2AccountReload").hidden = true;
  if (el("militopoV2AccountPanel")) el("militopoV2AccountPanel").hidden = false;
  if (isFullOwnProfileRole()) {
    showSelfProfileView();
    loadOwnOverview(false);
  } else {
    showAccountEditView();
  }
}
function closeAccountPanel() {
  if (el("militopoV2AccountPanel")) el("militopoV2AccountPanel").hidden = true;
  document.body.classList.remove("m2-self-profile-open", "m2-account-settings-open");
}

function friendlyError(error) {
  const code = String(error?.code || "");
  const table = {
    "auth/invalid-email": "El correo no es válido.",
    "auth/invalid-credential": "Correo o contraseña incorrectos.",
    "auth/user-disabled": "Esta cuenta está deshabilitada.",
    "auth/email-already-in-use": "Ya existe una cuenta con ese correo.",
    "auth/weak-password": "La contraseña no cumple los requisitos de seguridad.",
    "auth/too-many-requests": "Demasiados intentos. Espera unos minutos y vuelve a probar.",
    "auth/network-request-failed": "No hay conexión con Firebase. Comprueba Internet.",
    "auth/missing-password": "Introduce la contraseña.",
    "auth/requires-recent-login": "Por seguridad, vuelve a iniciar sesión antes de hacer este cambio.",
    "auth/user-not-found": "No existe una cuenta con ese correo. Pulsa CREAR CUENTA si es tu primer acceso.",
    "auth/wrong-password": "Correo o contraseña incorrectos.",
    "auth/operation-not-allowed": "El acceso por correo y contraseña no está disponible ahora.",
    "auth/unsupported-persistence-type": "Este navegador no admite el modo de sesión solicitado. MILITOPO intentará un modo compatible.",
    "auth/web-storage-unsupported": "Este navegador tiene bloqueado el almacenamiento necesario para conservar la sesión.",
    "auth/internal-error": "Firebase ha devuelto un error interno al iniciar sesión incluso en modo de compatibilidad. Cierra esta pestaña, vuelve a abrir MILITOPO e inténtalo una vez más.",
    "ROLE_RESOLUTION_TIMEOUT": "Firebase no ha podido confirmar el rol de esta cuenta todavía. Comprueba la conexión y vuelve a intentarlo; MILITOPO no cambiará la cuenta a runner por defecto.",
    "auth/unauthorized-continue-uri": "Firebase no acepta la dirección de retorno para verificar el correo.",
    "auth/invalid-continue-uri": "La dirección de retorno del correo de verificación no es válida.",
    "auth/user-token-expired": "La sesión ha caducado. Pulsa USAR OTRA CUENTA e inicia sesión de nuevo.",
    "permission-denied": "Tu cuenta está verificada, pero Firebase ha rechazado el acceso al perfil. Vuelve a iniciar sesión.",
    "firestore/permission-denied": "Tu cuenta está verificada, pero Firebase ha rechazado el acceso al perfil. Vuelve a iniciar sesión.",
    "username/invalid": "El usuario debe tener entre 3 y 24 caracteres y solo puede usar letras, números, punto, guion o guion bajo.",
    "username/taken": "Ese @usuario ya está utilizado. Elige otro.",
    "username/locked": "Tu cuenta ya tiene un @usuario asignado."
  };
  if (table[code]) return table[code];
  return code ? `No se ha podido completar la operación (${code}).` : "No se ha podido completar la operación. Vuelve a intentarlo.";
}

async function sendVerification(user) {
  if (!user) throw new Error("No hay una sesión activa para verificar.");
  try {
    await sendEmailVerification(user, {
      url: authReturnUrl(),
      handleCodeInApp: false
    });
  } catch (error) {
    const code = String(error?.code || "");
    if (code === "auth/unauthorized-continue-uri" || code === "auth/invalid-continue-uri") {
      await sendEmailVerification(user);
      return;
    }
    throw error;
  }
}

// Solo memoria. La contraseña nunca forma parte del reintento.
async function completeSignup(user,name,username){
  const current=()=>state.services.auth.currentUser?.uid===user.uid;
  if(!current())return;
  try{
    await claimUsername(user,username,name,true);
  }catch(error){
    if(!current())return;
    clearPostLoginSelector();
    state.pendingSignup={uid:user.uid,username,name};
    showVerifyView(user);
    if(error.code==="username/taken")setVerifyMessage("Ese usuario acaba de ocuparse. Elige otro y vuelve a intentar el registro.","error");
    return;
  }
  if(!current())return;
  state.pendingSignup=null;
  resetLegal();
  try{await updateProfile(user,{displayName:name})}catch{/* El nombre ya se guardó junto al usuario. */}
  if(!current())return;
  showVerifyView(user);
  try{
    await sendVerification(user);
    if(current())setVerifyMessage("Correo de verificación enviado. Revisa también el correo no deseado. Abre el enlace y pulsa Ya lo he verificado.","ok");
  }catch(error){
    if(current()){
      el("m2VerifySent").hidden=true;
      setVerifyMessage(friendlyError(error)+" Pulsa Reenviar correo para volver a intentarlo.","error");
    }
  }
}

async function handleSubmit(event) {
  event.preventDefault();
  if (state.busy) return;
  const email = String(el("m2AuthEmail")?.value || "").trim().toLowerCase();
  const password = String(el("m2AuthPassword")?.value || "");
  const remember = Boolean(el("m2AuthRemember")?.checked);
  if (!email || !password) return setMessage("Introduce correo y contraseña.", "error");

  let signup=null;
  if (state.mode === "register") {
    if (!legalReady()) return setMessage("El registro está pendiente de completar la información legal del responsable.", "error");
    if (!checkLegal()) return;
    const name = String(el("m2AuthName")?.value || "").trim();
    const username = normalizeUsername(el("m2AuthUsername")?.value || "");
    const confirm = String(el("m2AuthPasswordConfirm")?.value || "");
    if (!name) return setMessage("Introduce tu nombre.", "error");
    if (!validUsername(username)) return setMessage("Elige un @usuario de 3–24 caracteres: letras, números, punto, guion o guion bajo.", "error");
    if (password.length < 8) return setMessage("Usa una contraseña de al menos 8 caracteres.", "error");
    if (password !== confirm) return setMessage("Las contraseñas no coinciden.", "error");
    setBusy(true);
    try {
      if (!(await usernameAvailable(username))) return setMessage(`@${username} ya está utilizado. Elige otro.`, "error");
    } catch (error) {
      console.error("[MILITOPO V2 Auth] username availability", error);
      return setMessage("No se pudo comprobar el @usuario. Comprueba Internet y vuelve a intentarlo.", "error");
    } finally {setBusy(false)}
    if(state.mode!=="register"||!checkLegal())return;
    signup={name,username};
  }

  // Login interactivo: no reutilizar el hint/snapshot de una cuenta runner anterior.
  // El rol se resolverá de nuevo desde el token de la cuenta que está entrando.
  clearRunnerRestoreHint({ clearSnapshot: true });
  markPostLoginSelector();
  if (state.mode === "login") {
    globalThis.MILITOPO_TRANSITION?.prepareLogin?.();
    el("m2AuthSubmit").textContent = "INICIANDO SESIÓN…";
    setMessage("");
  } else setMessage("Creando cuenta…");
  setBusy(true);
  try {
    writeBoolStorage(KEEP_SESSION_KEY, remember);
    const persistenceMode = await applyCompatiblePersistence(state.services.auth, remember);
    if (persistenceMode === "memory") {
      writeBoolStorage(KEEP_SESSION_KEY, false);
    }
    if (signup) {
      if(state.mode!=="register"||!checkLegal())return;
      const {name,username}=signup;
      const credential = await createUserWithEmailAndPassword(state.services.auth, email, password);
      await completeSignup(credential.user, name, username);
    } else {
      interactiveLoginEmail = email;
      const credential = await signInCompatible(state.services.auth, email, password);
      if (!credential.user.emailVerified) {
        interactiveLoginEmail = "";
        showVerifyView(credential.user);
        setVerifyMessage("Esta cuenta existe, pero el correo todavía no está verificado. Abre el enlace recibido o pulsa REENVIAR CORREO.", "error");
      } else await enterApp(credential.user);
    }
  } catch (error) {
    interactiveLoginEmail = "";
    clearPostLoginSelector();
    console.error("[MILITOPO V2 Auth]", error);
    setMessage(friendlyError(error), "error");
  } finally {
    if (!signup && !globalThis.__MILITOPO_AUTH_NAVIGATING) globalThis.MILITOPO_TRANSITION?.finishLogin?.();
    setBusy(false);
    if (state.mode === "login") el("m2AuthSubmit").textContent = "ENTRAR";
  }
}

async function saveAccount(event) {
  event.preventDefault();
  if (!state.currentUser || state.busy) return;
  const name = String(el("m2AccountDisplayName")?.value || "").trim();
  const requestedUsername = normalizeUsername(el("m2AccountUsername")?.value || "");
  const keepSession = Boolean(el("m2AccountKeepSession")?.checked);
  const trustedDevice = Boolean(el("m2AccountTrustedDevice")?.checked);
  if (!name) return setAccountMessage("Introduce un nombre para mostrar.", "error");
  if (name.length > 80) return setAccountMessage("El nombre es demasiado largo.", "error");
  if (!normalizeUsername(state.profile?.usernameKey || state.profile?.username) && !validUsername(requestedUsername)) {
    return setAccountMessage("Elige un @usuario de 3–24 caracteres.", "error");
  }

  setBusy(true);
  setAccountMessage("Guardando…");
  try {
    const beforeTrusted = trustedDeviceEnabled();
    await updateProfile(state.currentUser, { displayName: name });
    await setDoc(doc(state.services.firestore, "users", state.currentUser.uid), {
      displayName: name,
      emailVerified: Boolean(state.currentUser.emailVerified),
      updatedAt: serverTimestamp()
    }, { merge: true });

    let username = normalizeUsername(state.profile?.usernameKey || state.profile?.username);
    if (!username) {
      username = await claimUsername(state.currentUser, requestedUsername, name);
    } else {
      await updateDirectoryDisplayName(state.profile, name);
    }

    await setPersistence(state.services.auth, keepSession ? browserLocalPersistence : browserSessionPersistence);
    writeBoolStorage(KEEP_SESSION_KEY, keepSession);
    writeBoolStorage(TRUSTED_DEVICE_KEY, trustedDevice);

    state.profile = { ...(state.profile || {}), displayName: name, username, usernameKey: username };
    if (state.ownOverview) {
      state.ownOverview = { ...state.ownOverview, profile: { ...(state.ownOverview.profile || {}), displayName: name, username, updatedAtMs: Date.now() } };
    }
    paintAccount(state.currentUser, name);
    publishAuthState(state.currentUser, name);
    renderOwnOverview();

    if (beforeTrusted !== trustedDevice || state.trustedDeviceAtBoot !== trustedDevice) {
      setAccountMessage("Cambios guardados. Recarga para aplicar el modo offline de este dispositivo.", "ok");
      if (el("m2AccountReload")) el("m2AccountReload").hidden = false;
    } else {
      setAccountMessage("Cambios guardados.", "ok");
    }
  } catch (error) {
    console.error("[MILITOPO V2 Account]", error);
    setAccountMessage(friendlyError(error), "error");
  } finally {
    setBusy(false);
  }
}

async function init() {
  buildUi();
  el("m2LegalDownload")?.addEventListener("click",downloadLegal);
  for(const id of legalChecks)el(id)?.addEventListener("change",()=>{
    if(el("m2LegalError"))el("m2LegalError").hidden=true;
    for(const key of legalChecks)el(key)?.removeAttribute("aria-invalid");
  });
  for(const id of ["m2AuthEmail","m2AuthUsername"])el(id)?.addEventListener("input",()=>{
    if(state.mode==="register"&&legalChecks.some(key=>el(key)?.checked))resetLegal();
  });
  // I5.4: en iOS standalone el badge fixed puede perderse entre navegaciones aunque
  // la sesión siga guardada. Pintamos de inmediato desde el snapshot local y Firebase
  // lo confirmará/actualizará después.
  restoreAccountBadgeVisual();
  state.trustedDeviceAtBoot = trustedDeviceEnabled();
  if (el("m2AuthRemember")) el("m2AuthRemember").checked = keepSessionEnabled();
  if (invitationFragment()) {
    document.querySelector(".m2-auth-eyebrow").textContent = "INVITACIÓN A UNA CARRERA";
    document.querySelector(".m2-auth-brand-copy p").textContent = "Crea tu cuenta o inicia sesión para ver la invitación.";
    document.querySelector(".m2-auth-brand-note span").textContent = "Si verificas tu correo, vuelve a esta pantalla.";
    setMode(hasCachedAuthSnapshot() ? "login" : "register");
  } else setMode("login");
  try {
    state.services = await globalThis.MILITOPO_V2.firebase();
  } catch (error) {
    console.error("[MILITOPO V2 Auth] Firebase init", error);
    showMainView();
    setMessage("Firebase no está disponible. Revisa la configuración V2.", "error");
    globalThis.MILITOPO_ENTRY_AUTH_READY=true;
    globalThis.dispatchEvent(new Event("militopo:auth-ui-ready"));
    return;
  }

  el("m2AuthLoginTab")?.addEventListener("click", () => setMode("login"));
  el("m2AuthRegisterTab")?.addEventListener("click", () => setMode("register"));
  el("m2AuthForm")?.addEventListener("submit", handleSubmit);

  el("m2AuthReset")?.addEventListener("click", async () => {
    const email = String(el("m2AuthEmail")?.value || "").trim().toLowerCase();
    if (!email) return setMessage("Escribe primero tu correo electrónico.", "error");
    setBusy(true);
    try {
      await sendPasswordResetEmail(state.services.auth, email, { url: authReturnUrl() });
      setMessage("Te hemos enviado un correo para restablecer la contraseña.", "ok");
    } catch (error) {
      setMessage(friendlyError(error), "error");
    } finally { setBusy(false); }
  });

  el("m2RetrySignup")?.addEventListener("click",async()=>{
    const pending=state.pendingSignup,user=state.services.auth.currentUser;
    if(state.busy||!pending||pending.uid!==user?.uid)return;
    const username=normalizeUsername(el("m2RetryUsername").value);
    if(!validUsername(username))return setVerifyMessage("Elige un usuario de 3 a 24 caracteres con letras, números, punto, guion o guion bajo.","error");
    setBusy(true);
    try{await completeSignup(user,pending.name,username)}finally{setBusy(false)}
  });
  async function checkVerification() {
    if(state.pendingSignup)return;
    if (state.busy) return;
    const user = state.services?.auth?.currentUser || state.currentUser;
    if (!user) {
      setVerifyMessage("La sesión de verificación ya no está activa. Pulsa USAR OTRA CUENTA e inicia sesión.", "error");
      return;
    }
    setBusy(true);
    setVerifyMessage("Comprobando la verificación con Firebase…");
    try {
      await reload(user);
      const current = state.services.auth.currentUser;
      if (!current || current.uid !== user.uid) return;
      if (!current.emailVerified) {
        setVerifyMessage("Todavía no consta como verificado. Primero abre el enlace que Firebase ha enviado a tu correo y, después, vuelve aquí y pulsa este botón.", "error");
      } else {
        await current.getIdToken(true);
        interactiveLoginEmail = current.email?.toLowerCase() || "";
        await enterApp(current);
        setVerifyMessage("");
      }
    } catch (error) {
      console.error("[MILITOPO V2 Auth] verify check", error);
      setVerifyMessage(friendlyError(error), "error");
    } finally { setBusy(false); }
  }

  el("m2AuthVerifiedBtn")?.addEventListener("click", checkVerification);
  if (invitationFragment()) {
    // When the user returns from Mail, check once. Keep the manual control
    // for browsers which do not dispatch a visibility change.
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && navigator.onLine && !el("m2AuthVerifyView")?.hidden &&
          state.services.auth.currentUser && invitationFragment()) void checkVerification();
    });
  }

  el("m2AuthResendBtn")?.addEventListener("click", async () => {
    if (state.pendingSignup||!state.currentUser) return;
    setBusy(true);
    try {
      await sendVerification(state.currentUser);
      setVerifyMessage("Correo reenviado. Revisa también spam/no deseado.", "ok");
    } catch (error) {
      setVerifyMessage(friendlyError(error), "error");
    } finally { setBusy(false); }
  });

  el("m2AuthDifferentBtn")?.addEventListener("click", async () => {
    if(state.busy)return;
    state.pendingSignup=null;
    await signOut(state.services.auth);
    state.currentUser = null;
    showMainView();
    setMode("login");
  });

  el("m2AuthAccountBtn")?.addEventListener("click", openAccountPanel);
  el("m2AccountClose")?.addEventListener("click", closeAccountPanel);
  el("m2SelfProfileClose")?.addEventListener("click", closeAccountPanel);
  el("m2SelfProfileSettings")?.addEventListener("click", showAccountEditView);
  el("m2AccountBackProfile")?.addEventListener("click", () => { showSelfProfileView(); loadOwnOverview(false); });
  el("m2SelfProfileContent")?.addEventListener("click", event => {
    if (!event.target.closest("#m2SelfProfilePhotoBtn")) return;
    const name = state.profile?.displayName || state.currentUser?.displayName || state.currentUser?.email || "Usuario";
    const photoURL = state.profile?.photoURL || state.currentUser?.photoURL || "";
    openProfilePhotoMenu({ photoURL, name, canChange: true, onSave: saveAccountPhotoBlob });
  });
  el("m2AccountForm")?.addEventListener("submit", saveAccount);
  el("m2AccountPhotoBtn")?.addEventListener("click", () => {
    const name = state.profile?.displayName || state.currentUser?.displayName || state.currentUser?.email || "Usuario";
    const photoURL = state.profile?.photoURL || state.currentUser?.photoURL || "";
    openProfilePhotoMenu({ photoURL, name, canChange: true, onSave: saveAccountPhotoBlob });
  });
  el("m2AccountReload")?.addEventListener("click", () => window.location.reload());
  el("m2AccountResetPassword")?.addEventListener("click", async () => {
    const email = state.currentUser?.email;
    if (!email || state.busy) return;
    setBusy(true);
    setAccountMessage("Enviando correo…");
    try {
      await sendPasswordResetEmail(state.services.auth, email, { url: authReturnUrl() });
      setAccountMessage("Correo para cambiar la contraseña enviado. Revisa tu bandeja de entrada.", "ok");
    } catch (error) {
      setAccountMessage(friendlyError(error), "error");
    } finally { setBusy(false); }
  });

  el("m2AccountLogout")?.addEventListener("click", async () => {
    if (state.busy) return;
    setBusy(true);
    try {
      await logoutToLogin();
    } finally { setBusy(false); }
  });

  el("militopoV2AccountPanel")?.addEventListener("click", event => {
    if (event.target === el("militopoV2AccountPanel")) closeAccountPanel();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !el("militopoV2AccountPanel")?.hidden) closeAccountPanel();
  });

  // I5.4: WebKit standalone puede perder la capa fixed del badge al volver de otra vista.
  // Repintarlo desde Auth/snapshot no altera permisos; solo restaura la UI de cuenta.
  globalThis.addEventListener("pageshow", () => queueMicrotask(restoreAccountBadgeVisual));
  globalThis.addEventListener("militopo:v2-auth-ready", () => queueMicrotask(restoreAccountBadgeVisual));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) setTimeout(restoreAccountBadgeVisual, 60);
  });

  onAuthStateChanged(state.services.auth, async user => {
    try {
      if (!user) {
        state.pendingSignup=null;
        if (explicitLogoutInProgress) return;
        // I2.1/I5.4: Firebase Auth puede tardar en rehidratarse en iOS standalone.
        // Mantener visualmente el badge/snapshot durante una ventana corta NO concede
        // permisos: organizer-guard/Firestore/Functions siguen dependiendo de Auth real.
        if (document.body.dataset.screen !== "access" && (hasOfflineRunnerSnapshot() || (isStandaloneMode() && hasCachedAuthSnapshot()))) {
          restoreAccountBadgeVisual();
          closeAccountPanel();
          if (el("militopoV2AuthOverlay")) el("militopoV2AuthOverlay").hidden = true;
          if (navigator.onLine && isStandaloneMode()) {
            setTimeout(() => {
              const current = state.services?.auth?.currentUser;
              if (current) {
                enterApp(current).catch(error => console.warn("[MILITOPO V2 Auth] standalone rehydrate", error));
                return;
              }
              // Si tras la gracia sigue sin existir Auth real, volver al flujo normal de login.
              state.currentUser = null;
              state.profile = null;
              closeAccountPanel();
              if (el("militopoV2AccountBadge")) el("militopoV2AccountBadge").hidden = true;
              clearAuthSnapshot();
              try { globalThis.dispatchEvent(new CustomEvent("militopo:v2-auth-signed-out")); } catch (_) {}
              showMainView();
            }, 4500);
          }
          return;
        }
        state.currentUser = null;
        state.profile = null;
        closeAccountPanel();
        if (el("militopoV2AccountBadge")) el("militopoV2AccountBadge").hidden = true;
        clearAuthSnapshot();
        try { globalThis.dispatchEvent(new CustomEvent("militopo:v2-auth-signed-out")); } catch (_) {}
        showMainView();
        return;
      }
      state.currentUser = user;
      if (!user.emailVerified) {
        if(state.mode==="register"&&state.busy)return;
        showVerifyView(user);
        return;
      }
      await enterApp(user);
    } catch (error) {
      console.error("[MILITOPO V2 Auth] state", error);
      showMainView();
      setMessage("No se ha podido preparar tu sesión. Vuelve a iniciar sesión.", "error");
    } finally {
      globalThis.MILITOPO_ENTRY_AUTH_READY=true;
      globalThis.dispatchEvent(new Event("militopo:auth-ui-ready"));
    }
  });

  globalThis.addEventListener("militopo:v2-auth-recovery-failed", () => {
    // Offline no invalida una sesión local runner ya conocida. La revalidación
    // se hará al recuperar conectividad.
    if (hasOfflineRunnerSnapshot()) return;
    clearAuthSnapshot();
    try { localStorage.removeItem("militopo_v2_last_role"); } catch (_) {}
    closeAccountPanel();
    showMainView();
    setMode("login");
    setMessage("Tu sesión anterior no pudo restaurarse. Inicia sesión una vez para guardar la sesión con el modo estable.", "error");
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}

