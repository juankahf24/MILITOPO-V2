/* MILITOPO V2 · Fase C2 · balizas y recorridos en Firestore.
   Mantiene localStorage/IndexedDB como red de seguridad. Solo escribe diferencias
   reales para no consumir cuota con el autoguardado periódico del organizador. */
import "../bootstrap.js";
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  serverTimestamp,
  runTransaction
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const MANAGER_ROLES = new Set(["organizer", "super_admin"]);
const state = {
  auth: globalThis.MILITOPO_V2_AUTH || null,
  services: null,
  latest: null,
  saveQueue: [],
  timer: null,
  busy: false,
  rerun: false,
  remoteByEvent: new Map(),
  remoteRecheck: new Set(),
  cloudConflicts: new Set(),
  strictConflicts: new Set(),
  revisions: new Map(),
  identity: authKey(globalThis.MILITOPO_V2_AUTH),
  activeUid: String(globalThis.MILITOPO_V2_AUTH?.uid || ""),
  parentWaits: 0,
  epoch: 0,
  confirmedPacket: ""
};

function cleanRole(role) {
  return ["runner", "organizer", "super_admin"].includes(String(role || "")) ? String(role) : "runner";
}
function canManage(auth = state.auth) {
  return Boolean(auth?.uid && auth?.emailVerified && MANAGER_ROLES.has(cleanRole(auth.role)));
}
function finiteOrNull(value) {
  if (value === null || value === "" || typeof value === "undefined") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function cleanString(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}
function stableObject(value) {
  if (Array.isArray(value)) return value.map(stableObject);
  if (!value || typeof value !== "object") return value;
  return Object.keys(value).sort().reduce((out, key) => {
    const v = value[key];
    if (typeof v !== "undefined") out[key] = stableObject(v);
    return out;
  }, {});
}
function stableJson(value) {
  return JSON.stringify(stableObject(value));
}
function hashPayload(value) {
  const text = stableJson(value);
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
function normalizeIof(raw = {}) {
  const out = {};
  ["c", "d", "e", "f", "g", "h", "combo", "text"].forEach(key => {
    const value = cleanString(raw?.[key], key === "text" ? 240 : 80);
    if (value) out[key] = value;
  });
  out.complete = raw?.complete === true;
  return out;
}
function normalizeCheckpoint(raw = {}) {
  return {
    checkpointId: cleanString(raw.checkpointId || raw.id, 80),
    type: ["SALIDA", "LLEGADA", "BALIZA"].includes(String(raw.type || "")) ? String(raw.type) : "BALIZA",
    description: cleanString(raw.description ?? raw.desc, 240),
    utm: cleanString(raw.utm, 120),
    lat: finiteOrNull(raw.lat),
    lon: finiteOrNull(raw.lon),
    elevationM: finiteOrNull(raw.elevationM ?? raw.elevation),
    iof: normalizeIof(raw.iof || {})
  };
}
function normalizeMetrics(raw = {}) {
  return {
    distanceKm: finiteOrNull(raw.distanceKm),
    longestKm: finiteOrNull(raw.longestKm),
    positiveM: finiteOrNull(raw.positiveM),
    negativeM: finiteOrNull(raw.negativeM),
    difficulty: cleanString(raw.difficulty, 40),
    quality: cleanString(raw.quality, 160),
    qualityCode: cleanString(raw.qualityCode, 40),
    routeMode: cleanString(raw.routeMode, 40)
  };
}
function normalizeCourse(raw = {}) {
  const routeId = cleanString(raw.routeId || raw.courseId, 80);
  return {
    courseId: routeId,
    routeId,
    routeDesignIndex: Math.max(0, Math.trunc(Number(raw.routeDesignIndex) || 0)),
    points: Array.isArray(raw.points) ? raw.points.map(x => cleanString(x, 80)).filter(Boolean).slice(0, 120) : [],
    assignedParticipantIds: Array.isArray(raw.assignedParticipantIds)
      ? [...new Set(raw.assignedParticipantIds.map(x => cleanString(x, 80)).filter(Boolean))].slice(0, 200)
      : [],
    metrics: normalizeMetrics(raw.metrics || {})
  };
}
function normalizePacket(detail = {}) {
  const eventId = cleanString(detail.eventId, 120);
  const checkpoints = Array.isArray(detail.checkpoints)
    ? detail.checkpoints.map(normalizeCheckpoint).filter(x => x.checkpointId)
    : [];
  const courses = Array.isArray(detail.courses)
    ? detail.courses.map(normalizeCourse).filter(x => x.courseId)
    : [];
  return {
    eventId,
    armed: Boolean(detail.armed),
    reason: cleanString(detail.reason, 80),
    requestId: cleanString(detail.requestId, 120),
    checkpoints,
    courses
  };
}

function ensureStatusNodes() {
  const nodes = [];
  ["step2", "step3"].forEach((stepId, index) => {
    const step = document.getElementById(stepId);
    if (!step) return;
    const id = `m2CloudStructureStatus${index + 2}`;
    let node = document.getElementById(id);
    if (!node) {
      node = document.createElement("div");
      node.id = id;
      node.className = "status warn";
      node.style.margin = "12px 0";
      node.textContent = "☁️ Estructura: esperando datos del evento.";
      const nav = step.querySelector(".nav-row");
      if (nav) nav.insertAdjacentElement("beforebegin", node);
      else step.appendChild(node);
    }
    nodes.push(node);
  });
  return nodes;
}
function paintStatus(text, kind = "warn") {
  ensureStatusNodes().forEach(node => {
    node.className = `status ${kind}`;
    node.textContent = text;
  });
}
async function services() {
  if (state.services) return state.services;
  state.services = await globalThis.MILITOPO_V2.firebase();
  return state.services;
}
function confirmStructureSave(packet, ok, error="") {
  if (!packet?.requestId) return;
  const index=state.saveQueue.indexOf(packet);
  if(index<0)return;
  state.saveQueue.splice(index,1);
  try {
    globalThis.dispatchEvent(new CustomEvent("militopo:v2-orientation-structure-save-result", {
      detail: { requestId: packet.requestId, eventId: packet.eventId, ok: ok === true, error: String(error || "") }
    }));
  } catch (_) {}
}
function scheduleSync(delay = 900) {
  clearTimeout(state.timer);
  state.timer = setTimeout(() => syncLatest().catch(error => {
    console.error("[MILITOPO C2] sync", error);
    paintStatus("⚠️ Nube: no se pudieron sincronizar balizas/recorridos. La copia local sigue intacta.", "warn");
  }), delay);
}
// F2.29: recuerda únicamente una huella de la última estructura CONFIRMADA,
// separada por cuenta y carrera. No almacena puntos nuevos ni modifica la cola.
function baselineKey(eventId) {
  return `militopo_c2_confirmed_${encodeURIComponent(String(state.auth?.uid || ""))}_${encodeURIComponent(eventId)}`;
}
function remoteFingerprint(remote) {
  return hashPayload({
    checkpoints: [...remote.checkpoints].sort((a,b)=>a[0].localeCompare(b[0])),
    courses: [...remote.courses].sort((a,b)=>a[0].localeCompare(b[0]))
  });
}
function remoteDocumentHash(data) {
  const hash=cleanString(data?.contentHash,32);
  if (hash) return hash;
  // Documentos anteriores al campo contentHash: detectar igualmente cambios
  // de contenido, ignorando los metadatos temporales del propio guardado.
  const content={...data};
  ["contentHash","createdAt","updatedAt","schemaVersion"].forEach(k=>delete content[k]);
  return `legacy:${hashPayload(content)}`;
}
// Marca opaca de la última ficha verificada. No persistir aquí datos ni pinzas.
function rememberRevision(id,revision){
  state.revisions.set(id,revision||"");
  try{localStorage.setItem(baselineKey(id)+"_meta",revision||"")}catch{}
}
function knownRevision(id){
  if(state.revisions.has(id))return state.revisions.get(id);
  try{return localStorage.getItem(baselineKey(id)+"_meta")}catch{return null}
}
function changedFields(header,fields){
  return Object.keys(fields).filter(key=>!["classicPunchAssignments","updatedAt","updatedAtLocal"].includes(key)&&
    stableJson(fields[key])!==stableJson(header[key]));
}
function savedFingerprint(eventId) {
  try { return localStorage.getItem(baselineKey(eventId)) || ""; } catch (_) { return ""; }
}
function rememberConfirmedRemote(eventId, remote) {
  state.remoteByEvent.set(eventId, remote);
  state.remoteRecheck.delete(eventId);
  try { localStorage.setItem(baselineKey(eventId), remoteFingerprint(remote)); } catch (_) {}
}
// Una respuesta perdida puede dejar una marca de conflicto incluso tras un commit correcto.
// Comparar todos los campos del diseño normalizado, incluidos los valores IOF vacíos.
function sameDesign(remote, packet) {
  return [["checkpoints",packet.checkpoints,"checkpointId",normalizeCheckpoint],
          ["courses",packet.courses,"courseId",normalizeCourse]].every(([group,items,key,normalize])=>{
    if(new Set(items.map(item=>item[key])).size!==items.length||remote[group].size!==items.length)return false;
    return items.every(item=>{
      const raw=remote.documents.get(group+"/"+item[key]);
      return raw!==undefined&&stableJson(normalize(JSON.parse(raw)))===stableJson(item);
    });
  });
}
// Una transacción puede terminar cuando la PWA ya se ha suspendido.
// Guardar solo la huella del envío, separada por cuenta y carrera. Una fecha
// coincidente por sí sola nunca autoriza reanudar la edición.
async function draftReceipt90(header,keys,points,routes,pins){
  const indexed=(items,key)=>Object.fromEntries(items.map(item=>[item[key],item]));
  const payload=stableJson({
    fields:Object.fromEntries(keys.map(k=>[k,header[k]])),
    points:indexed(points,"checkpointId"),routes:indexed(routes,"courseId"),pins
  });
  const result=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(result),v=>v.toString(16).padStart(2,"0")).join("");
}
async function sentDraft90(write,packet){
  if(!write)return null;
  try{
    const keys=Object.keys(write.fields).filter(k=>k!=="classicPunchAssignments"&&k!=="updatedAt");
    const hash=await draftReceipt90(write.fields,keys,packet.checkpoints,packet.courses,write.assignments);
    return JSON.stringify({keys,hash,revision:write.fields.updatedAtLocal,classic:!!write.assignments});
  }catch{return null}
}
async function matchesSent90(eventId,header,remote,pins,write){
  if(!write)return false;
  try{
    const receipt=JSON.parse(localStorage.getItem(baselineKey(eventId)+"_sent90"));
    if(!receipt?.revision||receipt.revision!==header.updatedAtLocal||receipt.classic!==!!write.assignments)return false;
    const items=(group,normalize,key)=>Array.from(remote[group].keys(),id=>{
      const item=normalize(JSON.parse(remote.documents.get(group+"/"+id)));
      if(item[key]!==id)throw Error("Identificador modificado");
      return item;
    });
    return receipt.hash===await draftReceipt90(header,receipt.keys,
      items("checkpoints",normalizeCheckpoint,"checkpointId"),items("courses",normalizeCourse,"courseId"),
      receipt.classic?pins?.assignments:null);
  }catch{return false}
}
async function loadRemoteIndex(firestore, eventId, validateContext = () => {}, packet=null, verifySent=null) {
  validateContext();
  const known = state.remoteByEvent.get(eventId);
  paintStatus("☁️ Comprobando cambios de balizas y recorridos en Firestore…", "warn");
  const [checkpointSnap, courseSnap] = await Promise.all([
    getDocsFromServer(collection(firestore, "events", eventId, "checkpoints")),
    getDocsFromServer(collection(firestore, "events", eventId, "courses"))
  ]);
  validateContext();
  const remote = { checkpoints: new Map(), courses: new Map(), documents: new Map() };
  checkpointSnap.forEach(snap => { remote.checkpoints.set(snap.id, remoteDocumentHash(snap.data() || {})); remote.documents.set(`checkpoints/${snap.id}`, stableJson(snap.data() || {})); });
  courseSnap.forEach(snap => { remote.courses.set(snap.id, remoteDocumentHash(snap.data() || {})); remote.documents.set(`courses/${snap.id}`, stableJson(snap.data() || {})); });
  if(verifySent && await verifySent(remote)){
    validateContext();
    return remote;
  }
  validateContext();
  const expected = known ? remoteFingerprint(known) : savedFingerprint(eventId);
  // Una edición local nueva puede diferir del servidor aunque la base siga
  // intacta. Solo retirar la marca al confirmar la transacción completa.
  const changed=expected && (expected!==remoteFingerprint(remote)||!consistentHashes(remote));
  if (changed || (state.cloudConflicts.has(eventId) && !(packet?.requestId && expected))) {
    // Solo una solicitud expresa con contenido idéntico puede superar el bloqueo.
    // La transacción aún debe comprobar la versión. No aceptar una base nueva aquí.
    if(packet?.requestId && sameDesign(remote,packet))return remote;
    markConflict(eventId);
    throw new Error("Conflicto: las balizas o recorridos cambiaron en la nube. No se ha sobrescrito la versión remota. Conserva tu borrador local y revisa la carrera antes de volver a guardar.");
  }
  state.remoteByEvent.set(eventId, remote);
  state.remoteRecheck.delete(eventId);
  return remote;
}
function packetSignature(packet) {
  return stableJson({ eventId: packet.eventId, armed: packet.armed, checkpoints: packet.checkpoints, courses: packet.courses });
}
function desiredMap(items, keyName) {
  const map = new Map();
  items.forEach(item => {
    const id = cleanString(item?.[keyName], 120);
    if (!id) return;
    const payload = stableObject(item);
    map.set(id, { payload, hash: hashPayload(payload) });
  });
  return map;
}
async function syncLatest(review = null) {
  // Solicitudes expresas de GUARDAR Y SALIR no se pierden por un
  // evento de autosave posterior que sustituya state.latest.
  const packet = state.saveQueue[0] || state.latest;
  const exitWrite=review?.exitWrite || exitWrites.get(packet);
  const uid = String(state.auth?.uid || ""), epoch = state.epoch;
  const current = () => state.epoch === epoch && String(state.auth?.uid || "") === uid &&
    state.latest?.eventId === packet?.eventId && canManage();
  const background=!review&&!packet?.requestId;
  const assertCurrent = () => {
    if(background&&(pendingHere(packet.eventId)||state.latest!==packet))throw Error("Hay una edición más reciente.");
    if(exitWrite&&!exitWrite.current())throw Error("El borrador ha cambiado"); if (review) assertReviewCurrent(review); if (!current()) throw new Error("La carrera o la cuenta han cambiado. No se confirma este guardado."); };
  if(!review && !state.saveQueue.length && packet && (exitWrite||pendingHere(packet.eventId)))return false;
  if (!packet?.armed || !packet.eventId) {
    confirmStructureSave(packet,false,"No hay una carrera activa para sincronizar");
    paintStatus("☁️ Estructura: confirma primero el PASO 1.", "warn");
    return false;
  }
  if (!review && ((explicitReviewRequired(packet.eventId)&&!exitWrite)||(state.cloudConflicts.has(packet.eventId)&&!packet.requestId))) {
    confirmStructureSave(packet,false,"Conflicto de edición con Firestore");
    paintStatus("⚠️ La carrera cambió en la nube. No se sobrescribirán balizas ni recorridos. Tu borrador sigue conservado en este dispositivo.", "err");
    return false;
  }
  if (!canManage()) {
    confirmStructureSave(packet,false,"Sesión o permisos no disponibles");
    paintStatus("🔒 Estructura: requiere rol organizer o super_admin con correo verificado.", "warn");
    return false;
  }
  const editLock = globalThis.MILITOPO_V2_EVENT_EDIT_LOCK;
  if (editLock?.locked && (!editLock.eventId || String(editLock.eventId) === packet.eventId)) {
    confirmStructureSave(packet,false,"La carrera no está editable");
    paintStatus(`🔒 Estructura bloqueada en ${String(editLock.label || editLock.status || "PUBLICADO")}. Firestore conserva la versión publicada.`, "warn");
    return false;
  }
  if (!navigator.onLine) {
    confirmStructureSave(packet,false,"Sin conexión");
    paintStatus("📴 Sin conexión: balizas y recorridos siguen protegidos localmente.", "warn");
    return false;
  }
  if (state.busy) {
    state.rerun = true;
    return false;
  }

  state.busy = true;
  try {
    const { firestore } = await services();
    assertCurrent();
    const eventRef = doc(firestore, "events", packet.eventId);
    const eventSnap = await getDocFromServer(eventRef);
    assertCurrent();
    if (!eventSnap.exists()) {
      state.parentWaits += 1;
      // El guardado explícito no se declara correcto si aún falta la cabecera.
      confirmStructureSave(packet,false,"Falta confirmar la carrera en Firestore");
      paintStatus("☁️ Estructura: esperando a que C1 cree la cabecera del evento…", "warn");
      if (state.parentWaits <= 5) scheduleSync(1400);
      return false;
    }
    state.parentWaits = 0;
    const eventData = review ? review.header : (eventSnap.data() || {});
    if (review) assertReviewCurrent(review);
    if (String(eventData.ownerUid || "") !== String(state.auth.uid || "")) {
      confirmStructureSave(packet,false,"El propietario de la carrera no coincide");
      paintStatus("🔒 Estructura: este evento pertenece a otra cuenta. No se ha sobrescrito nada.", "err");
      return false;
    }

    // Nunca usar el índice cacheado tras reconectar o confirmar GUARDAR Y SALIR.
    // Cualquier edición externa reconocible detiene la escritura antes del batch.
    const status=String(eventData.status || "draft").toLowerCase();
    if (!["draft","prepared"].includes(status)) {
      confirmStructureSave(packet,false,"Carrera no editable en la nube");
      paintStatus("🔒 La carrera ya no está en BORRADOR/PREPARADO en Firebase.", "err");
      return false;
    }
    // Nunca preparar escrituras usando un índice de otra sesión o anterior.
    const pinRef=exitWrite?.assignments?doc(firestore,"events",packet.eventId,"private","classicPunches"):null;
    const pins=pinRef?(review?review.pins:(await getDocFromServer(pinRef)).data()??null):null;
    assertCurrent();
    let acknowledged=false;
    const remote = review ? review.remote : await loadRemoteIndex(firestore, packet.eventId, assertCurrent,packet,async index=>{
      acknowledged=await matchesSent90(packet.eventId,eventData,index,pins,exitWrite);
      return acknowledged;
    });
    assertCurrent();
    const wantedCheckpoints = desiredMap(packet.checkpoints, "checkpointId");
    const wantedCourses = desiredMap(packet.courses, "courseId");
    const operations = [];
    const batch = {
      set: (ref, data, options) => operations.push({ kind: "set", ref, data, options }),
      delete: ref => operations.push({ kind: "delete", ref })
    };
    const checkedPaths = new Set([
      ...remote.documents.keys(),
      ...[...wantedCheckpoints.keys()].map(id => `checkpoints/${id}`),
      ...[...wantedCourses.keys()].map(id => `courses/${id}`)
    ]);
    const conflict = () => { throw Object.assign(new Error("La estructura cambió durante el guardado. Se conserva la copia local y no se sobrescribe la nube."), { structureConflict: true }); };
    const paths=[...checkedPaths];
    const refs=paths.map(path=>doc(firestore,"events",packet.eventId,...path.split("/")));
    const revision=knownRevision(packet.eventId);
    if(exitWrite&&!review&&!acknowledged){
      const different=changedFields(eventData,exitWrite.fields).length>0;
      if(revision!==null&&revision!==(eventData.updatedAtLocal||"")&&different)conflict();
      // Una marca antigua solo se levanta automáticamente si coinciden ambas copias.
      if(explicitReviewRequired(packet.eventId)&&(different||!sameDesign(remote,packet)||
        (pinRef&&stableJson(pins?.assignments)!==stableJson(exitWrite.assignments))))conflict();
    }

    const commitChecked = async () => {
      const receipt=await sentDraft90(exitWrite,packet);
      assertCurrent();
      const receiptKey=baselineKey(packet.eventId)+"_sent90";
      await runTransaction(firestore, async tx => {
      assertCurrent();
      const headerSnap = await tx.get(eventRef);
      if (!headerSnap.exists()) conflict();
      const header = headerSnap.data() || {};
      if (header.ownerUid !== uid || !["draft", "prepared"].includes(String(header.status || "draft"))) conflict();
      if (stableJson(header.structureUpdatedAt || null) !== stableJson(eventData.structureUpdatedAt || null)) conflict();
      // Leer todos los documentos conocidos, incluidos los que no iban a cambiar.
      // Así un reintento no acepta silenciosamente una edición concurrente.
      if(exitWrite&&changedFields(header,exitWrite.fields).some(k=>stableJson(header[k])!==stableJson(eventData[k])))conflict();
      if(pinRef&&stableJson((await tx.get(pinRef)).data()??null)!==stableJson(pins))conflict();
      const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
      snapshots.forEach((snap, index) => {
        const expected = remote.documents.get(paths[index]);
        if (snap.exists() ? stableJson(snap.data() || {}) !== expected : expected !== undefined) conflict();
      });
      assertCurrent();
      if(exitWrite){
        if(receipt)try{localStorage.setItem(receiptKey,receipt)}catch{}
        const {fields,assignments}=exitWrite;
        const parent=operations.find(op=>op.ref===eventRef);
        if(parent)parent.data={...fields,...parent.data};
        else tx.set(eventRef,fields,{merge:true});
        if(assignments)tx.set(pinRef,{version:1,assignments});
      }
      for (const op of operations) {
        if (op.kind === "delete") tx.delete(op.ref);
        else tx.set(op.ref, op.data, op.options);
      }
      });
      // La escritura ya fue confirmada. Una edición llegada durante el commit
      // invalida el aviso de éxito, pero la base de la siguiente edición es esta.
      if(current()){
        if(exitWrite)rememberRevision(packet.eventId,exitWrite.fields.updatedAtLocal);
        remote.checkpoints = new Map([...wantedCheckpoints].map(([id,item])=>[id,item.hash]));
        remote.courses = new Map([...wantedCourses].map(([id,item])=>[id,item.hash]));
        rememberConfirmedRemote(packet.eventId,remote);
        if(receipt)try{if(localStorage.getItem(receiptKey)===receipt)localStorage.removeItem(receiptKey)}catch{}
      }
    };
    let mutations = 0;

    for (const [id, item] of wantedCheckpoints) {
      if (remote.checkpoints.get(id) === item.hash && ((!review&&!packet.requestId) || stableJson(normalizeCheckpoint(JSON.parse(remote.documents.get(`checkpoints/${id}`)))) === stableJson(item.payload))) continue;
      const ref = doc(firestore, "events", packet.eventId, "checkpoints", id);
      const isNew = !remote.checkpoints.has(id);
      batch.set(ref, {
        ...item.payload,
        contentHash: item.hash,
        schemaVersion: 1,
        ...(isNew ? { createdAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp()
      }, { mergeFields: [...Object.keys(item.payload),"contentHash","schemaVersion","updatedAt",...(isNew?["createdAt"]:[])] });
      mutations += 1;
    }
    for (const id of remote.checkpoints.keys()) {
      if (wantedCheckpoints.has(id)) continue;
      batch.delete(doc(firestore, "events", packet.eventId, "checkpoints", id));
      mutations += 1;
    }

    for (const [id, item] of wantedCourses) {
      if (remote.courses.get(id) === item.hash && (!review || stableJson(normalizeCourse(JSON.parse(remote.documents.get(`courses/${id}`)))) === stableJson(item.payload))) continue;
      const ref = doc(firestore, "events", packet.eventId, "courses", id);
      const isNew = !remote.courses.has(id);
      batch.set(ref, {
        ...item.payload,
        contentHash: item.hash,
        schemaVersion: 1,
        ...(isNew ? { createdAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp()
      }, { merge: true });
      mutations += 1;
    }
    for (const id of remote.courses.keys()) {
      if (wantedCourses.has(id)) continue;
      batch.delete(doc(firestore, "events", packet.eventId, "courses", id));
      mutations += 1;
    }

    const locatedCount = packet.checkpoints.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon)).length;
    const parentNeedsUpdate = String(eventData.cloudStage || "") !== "C2"
      || Number(eventData.checkpointSyncedCount ?? -1) !== packet.checkpoints.length
      || Number(eventData.locatedCheckpointCount ?? -1) !== locatedCount
      || Number(eventData.courseSyncedCount ?? -1) !== packet.courses.length;

    if (mutations || parentNeedsUpdate) {
      batch.set(eventRef, {
        cloudStage: "C2",
        checkpointSyncedCount: packet.checkpoints.length,
        locatedCheckpointCount: locatedCount,
        courseSyncedCount: packet.courses.length,
        structureUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });
      mutations += 1;
      paintStatus("☁️ Guardando balizas y recorridos en Firestore…", "warn");
      if (operations.length > 450) throw new Error("Demasiados cambios para un único guardado seguro. Conservamos el borrador local; revisa el tamaño de la carrera.");
      await commitChecked();
      assertCurrent();

      if (review || packet.requestId) clearConflict(packet.eventId);
      state.confirmedPacket = packetSignature(packet);
      paintStatus(`✅ Estructura sincronizada · ${packet.checkpoints.length} puntos · ${packet.courses.length} recorridos`, "ok");
      try { globalThis.dispatchEvent(new CustomEvent("militopo:v2-orientation-structure-synced", { detail: { eventId: packet.eventId, checkpointCount: packet.checkpoints.length, courseCount: packet.courses.length, changed: true, reason: packet.reason } })); } catch (_) {}
      confirmStructureSave(packet, true);
      return true;
    }

    await commitChecked();
    assertCurrent();
    if (review || packet.requestId) clearConflict(packet.eventId);
    state.confirmedPacket = packetSignature(packet);
    paintStatus(`☁️ Estructura al día · ${packet.checkpoints.length} puntos · ${packet.courses.length} recorridos`, "ok");
    try { globalThis.dispatchEvent(new CustomEvent("militopo:v2-orientation-structure-synced", { detail: { eventId: packet.eventId, checkpointCount: packet.checkpoints.length, courseCount: packet.courses.length, changed: false, reason: packet.reason } })); } catch (_) {}
    confirmStructureSave(packet, true);
    return true;
  } catch (error) {
    if (!current()) { confirmStructureSave(packet, false, "La carrera o la cuenta han cambiado"); return false; }
    state.remoteRecheck.add(packet.eventId);
    if (error?.structureConflict) markConflict(packet.eventId,true);
    confirmStructureSave(packet, false, state.cloudConflicts.has(packet.eventId)?"Conflicto de edición con Firestore":error?.code||error?.message||"Error de Firestore");
    if (state.cloudConflicts.has(packet.eventId)) {
      paintStatus("⚠️ Conflicto con otra edición en la nube. No se ha sobrescrito la carrera. Tu borrador sigue conservado en este dispositivo.", "err");
      return false;
    }
    throw error;
  } finally {
    state.busy = false;
    if (state.rerun || state.saveQueue.length) {
      state.rerun = false;
      scheduleSync(state.saveQueue.length ? 0 : 300);
    }
  }
}
// Vincular los ajustes del asistente solo a su solicitud expresa. No se
// serializan ni se difunden las asignaciones privadas en eventos del DOM.
const exitWrites = new WeakMap();
let issuing = null;
globalThis.MILITOPO_REQUEST_DRAFT_SYNC = (requestId,eventId,write)=>{
  if(issuing||!write||!write.current())return false;
  issuing={requestId,eventId,write};
  try{return globalThis.MILITOPO_ORIENTATION_REQUEST_STRUCTURE_SYNC?.(requestId,eventId)===true}
  finally{issuing=null}
};
// Al abrir una carrera desde Mis carreras, la referencia se actualiza solo
// después de que el motor confirme haber aplicado la lectura verificada.
function acceptLoadedDesign(event){
  const {uid,eventId,documents}=event.detail||{};
  if(!eventId||!canManage()||uid!==state.activeUid||state.latest?.eventId!==eventId||
     pendingHere(eventId)||state.busy||state.saveQueue.length||!(documents instanceof Map))return;
  const remote={checkpoints:new Map(),courses:new Map(),documents:new Map(documents)};
  for(const [path,raw] of documents){
    const [group,id]=path.split("/");
    if(!id||!["checkpoints","courses"].includes(group))return;
    remote[group].set(id,remoteDocumentHash(JSON.parse(raw)));
  }
  rememberConfirmedRemote(eventId,remote);
  if(typeof event.detail.revision==="string")rememberRevision(eventId,event.detail.revision);
  clearConflict(eventId);
}
function consistentHashes(remote){
  for(const [path,raw] of remote.documents){
    const data=JSON.parse(raw);
    if(data.contentHash&&data.contentHash!==hashPayload(path.startsWith("checkpoints/")?normalizeCheckpoint(data):normalizeCourse(data)))return false;
  }
  return true;
}

function acceptPacket(detail) {
  const next = normalizePacket(detail);
  if(issuing && issuing.eventId===next.eventId && issuing.requestId===next.requestId)exitWrites.set(next,issuing.write);
  if (state.latest && state.latest.eventId !== next.eventId) {
    state.epoch += 1;
    state.confirmedPacket = "";
    for (const pending of [...state.saveQueue]) confirmStructureSave(pending, false, "La carrera seleccionada ha cambiado");
  }
  state.latest = next;
  try { if (localStorage.getItem(conflictKey(next.eventId))) state.cloudConflicts.add(next.eventId); } catch (_) {}
  if(!next.requestId && pendingHere(next.eventId))return;
  if (!state.busy && !state.saveQueue.length && !next.requestId && next.armed && !state.remoteRecheck.has(next.eventId) &&
      !state.cloudConflicts.has(next.eventId) && packetSignature(next) === state.confirmedPacket) return;
  if (state.latest.requestId) state.saveQueue.push(state.latest);
  if (!state.latest.armed) {
    confirmStructureSave(state.latest,false,"La estructura todavía no está habilitada");
    paintStatus("☁️ Estructura: confirma primero el PASO 1.", "warn");
    return;
  }
  const fastReasons = new Set(["step1-confirmed", "r2-config-live", "step2-confirmed", "routes-generated", "route-regenerated", "r2-manual-route", "premium-save-exit"]);
  scheduleSync(fastReasons.has(state.latest.reason) ? 60 : 1100);
}
function authKey(a){return JSON.stringify([a?.uid||"",a?.role||"",!!a?.emailVerified])}
function onAuthReady(event) {
  state.auth = event?.detail || globalThis.MILITOPO_V2_AUTH || null;
  const uid=String(state.auth?.uid || "");
  if (authKey(state.auth) !== state.identity) {
    state.identity=authKey(state.auth);
    state.revisions.clear();
    state.epoch += 1;
    state.confirmedPacket = "";
    clearTimeout(state.timer);
    for (const pending of [...state.saveQueue]) confirmStructureSave(pending, false, "La cuenta ha cambiado");
    state.latest = null;
    state.remoteByEvent.clear();
    state.remoteRecheck.clear();
    state.cloudConflicts.clear();
    state.strictConflicts.clear();
    state.activeUid=uid;
  }
  if (state.latest?.armed) {
    state.remoteRecheck.add(state.latest.eventId);
    scheduleSync(180);
  }
}
// F2.42: revisión explícita, copia de ambas estructuras y resolución condicionada.
function conflictKey(eventId) { return `${baselineKey(eventId)}_conflict`; }
function explicitReviewRequired(eventId){
  if(state.strictConflicts.has(eventId))return true;
  try{return localStorage.getItem(conflictKey(eventId))==="verified"}catch{return false}
}
function markConflict(eventId,verified=false) {
  if(verified)state.strictConflicts.add(eventId);
  state.cloudConflicts.add(eventId);
  try { localStorage.setItem(conflictKey(eventId), explicitReviewRequired(eventId)?"verified":"1"); } catch (_) {}
}
function clearConflict(eventId) {
  // Si no puede persistirse el desbloqueo, la siguiente apertura seguirá bloqueada.
  try { localStorage.removeItem(conflictKey(eventId)); } catch (_) {}
  state.strictConflicts.delete(eventId);
  state.cloudConflicts.delete(eventId);
}
function assertReviewCurrent(review) {
  if (!navigator.onLine || !canManage() || state.epoch !== review.epoch ||
      state.auth.uid !== review.uid || !state.latest?.armed ||
      state.latest.eventId !== review.eventId || packetSignature(state.latest) !== review.signature) {
    throw new Error("La cuenta, conexión o borrador han cambiado. Cierra y vuelve a revisar las versiones.");
  }
}
async function prepareConflictReview(write) {
  if (state.busy || state.saveQueue.length) throw new Error("Espera a que termine el guardado antes de revisar.");
  const local = normalizePacket(state.latest || {});
  const review = { uid: state.auth?.uid, epoch: state.epoch, eventId: local.eventId,
    signature: packetSignature(local), local, savedAt: new Date().toISOString() };
  assertReviewCurrent(review);
  if (!state.cloudConflicts.has(local.eventId)) throw new Error("No hay un conflicto pendiente en esta carrera.");
  const { firestore } = await services();
  assertReviewCurrent(review);
  const ref = doc(firestore, "events", local.eventId);
  const first = await getDocFromServer(ref);
  const [points, courses] = await Promise.all([
    getDocsFromServer(collection(firestore, "events", local.eventId, "checkpoints")),
    getDocsFromServer(collection(firestore, "events", local.eventId, "courses"))
  ]);
  const pins=write?.assignments?(await getDocFromServer(doc(firestore,"events",local.eventId,"private","classicPunches"))).data()??null:null;
  const last = await getDocFromServer(ref);
  assertReviewCurrent(review);
  if (!first.exists() || !last.exists()) throw new Error("La carrera ya no existe.");
  const header = last.data();
  if (header.ownerUid !== review.uid || !["draft", "prepared"].includes(header.status)) throw new Error("La carrera ya no es editable por esta cuenta.");
  if (stableJson(first.data().structureUpdatedAt || null) !== stableJson(header.structureUpdatedAt || null)) throw new Error("La nube cambió mientras se leía. Vuelve a revisar.");
  const remote = {checkpoints: new Map(), courses: new Map(), documents: new Map()};
  points.forEach(snap => {remote.checkpoints.set(snap.id, remoteDocumentHash(snap.data()));remote.documents.set(`checkpoints/${snap.id}`, stableJson(snap.data()));});
  courses.forEach(snap => {remote.courses.set(snap.id, remoteDocumentHash(snap.data()));remote.documents.set(`courses/${snap.id}`, stableJson(snap.data()));});
  return {...review, header, remote, pins};
}
function reviewDifferences(review) {
  const rows = [];
  for (const [group, items, key, normalize] of [["checkpoints", review.local.checkpoints, "checkpointId", normalizeCheckpoint], ["courses", review.local.courses, "courseId", normalizeCourse]]) {
    const local = new Map(items.map(item => [item[key], item]));
    for (const id of new Set([...local.keys(), ...review.remote[group].keys()])) {
      const raw = review.remote.documents.get(`${group}/${id}`);
      const cloud = raw === undefined ? null : normalize({...JSON.parse(raw), [key]: id});
      const mine = local.get(id) || null;
      if (stableJson(mine) !== stableJson(cloud)) rows.push({group, id, local: mine, cloud});
    }
  }
  return rows;
}
function readableVersion(value) {
  if (!value) return "No existe";
  const names = {checkpointId:"Identificador",type:"Tipo",description:"Descripción",utm:"UTM",lat:"Latitud",lon:"Longitud",elevationM:"Altitud (m)",iof:"Descripción IOF",courseId:"Recorrido",routeId:"Recorrido",routeDesignIndex:"Índice de diseño",points:"Orden de puntos",assignedParticipantIds:"Plazas asignadas",metrics:"Métricas",distanceKm:"Distancia (km)",longestKm:"Tramo mayor (km)",positiveM:"Ascenso (m)",negativeM:"Descenso (m)",difficulty:"Dificultad",quality:"Calidad",qualityCode:"Código de calidad",routeMode:"Modo",complete:"Completo",text:"Texto"};
  const show = (object, indent="") => Object.entries(object).filter(([key])=>key!=="routeId").map(([key,v])=>`${indent}${names[key] || key}: ${v === null ? "Sin dato" : Array.isArray(v) ? (v.join(" → ") || "Ninguno") : typeof v === "object" ? "\n"+show(v,indent+"  ") : typeof v === "boolean" ? (v?"Sí":"No") : String(v)}`).join("\n");
  return show(value);
}
function reviewArchiveText(review) {
  assertReviewCurrent(review);
  const data = {format: "MILITOPO-structure-conflict-v1", savedAt: review.savedAt,
    eventId: review.eventId, ownerUid: review.uid,
    scope: "Configuración, balizas y recorridos. Sin imágenes de planos ni resultados.", cloudPins:review.pins,
    localHeader:review.exitWrite?.fields,localPins:review.exitWrite?.assignments,
    local: review.local, cloudHeader: review.header, cloudDocuments: Object.fromEntries([...review.remote.documents].map(([key, value]) => [key, JSON.parse(value)]))};
  return JSON.stringify(data, null, 2);
}
function archiveReview(review) {
  const text = reviewArchiveText(review);
  const key = `${baselineKey(review.eventId)}_review_${review.savedAt}_${globalThis.crypto.randomUUID()}`;
  try {
    localStorage.setItem(key, text);
    if (localStorage.getItem(key) !== text) throw new Error("Copia no verificable");
  } catch (_) { throw new Error("No se pudo conservar la copia local: comprueba el espacio y los permisos de almacenamiento. No se sustituirá la nube."); }
  return text;
}
async function resolveReviewedLocal(review) {
  assertReviewCurrent(review);
  if (state.busy || state.saveQueue.length) throw new Error("Hay otro guardado en curso. Espera y revisa de nuevo.");
  if (!state.cloudConflicts.has(review.eventId)) throw new Error("Este conflicto ya no está pendiente.");
  archiveReview(review); // Obligatoria antes de cualquier escritura remota.
  const ok = await syncLatest(review);
  if (!ok) throw new Error("No se ha confirmado la sustitución. La nube puede haber cambiado: cierra y vuelve a comparar.");
  return true;
}
function pendingHere(id){
  try{return !!localStorage.getItem("mt54:pending:"+encodeURIComponent(state.activeUid)+":"+encodeURIComponent(id))}
  catch{return false}
}
// La vista solo expone una comparación de la carrera actual. La sustitución exige
// confirmación expresa, respaldo verificable y una transacción sobre esa revisión.
globalThis.MILITOPO_COMPARE_STRUCTURE=async function(eventId,write){
  if(state.latest?.eventId!==eventId)throw Error("La carrera seleccionada ha cambiado.");
  const review=await prepareConflictReview(write);
  const differences=reviewDifferences(review);
  const rows=differences.map(r=>({id:r.id,local:!!r.local,cloud:!!r.cloud,text:"Dispositivo"+String.fromCharCode(10)+readableVersion(r.local)+String.fromCharCode(10,10)+"Firebase"+String.fromCharCode(10)+readableVersion(r.cloud)}));
  if(write){
    const changes=changedFields(review.header,write.fields);
    if(changes.length){
      const names={eventName:"Nombre",participantCount:"Plazas",description:"Descripción",scheduledStartAt:"Inicio",scheduledEndAt:"Final",meetingPoint:"Punto de encuentro",mapSelection:"Plano",premiumControlCount:"Balizas",controlCount:"N.º de controles",premiumRouteCount:"Recorridos",controlsPerRoute:"Balizas por recorrido",courseFormat:"Modalidad",punchMethod:"Fichaje"};
      const summary=src=>changes.map(k=>(names[k]||k)+" · "+(typeof src[k]==="object"?JSON.stringify(src[k]??"—",null,2):src[k]??"—")).join("\n");
      rows.unshift({id:"Configuración",local:true,cloud:true,text:"Dispositivo\n"+summary(write.fields)+"\n\nNube\n"+summary(review.header)});
    }
    if(write.assignments&&stableJson(write.assignments)!==stableJson(review.pins?.assignments||[]))
      rows.push({id:"Pinzas",local:true,cloud:true,text:"Las plantillas privadas son diferentes. Se usará la guardada en este dispositivo."});
  }
  return {differences:rows,apply:approved=>{
    if(write&&approved!==write)throw Error("Vuelve a comparar el borrador.");
    return resolveReviewedLocal({...review,exitWrite:approved});
  }};
};
function init() {
  ensureStatusNodes();
  globalThis.addEventListener("militopo:draft-meta-saved",({detail:d})=>{
    if(d?.eventId&&d.uid===state.activeUid&&canManage())rememberRevision(d.eventId,d.revision);
  });
  globalThis.addEventListener("militopo:verified-design-applied",acceptLoadedDesign);
  globalThis.addEventListener("militopo:v2-auth-ready", onAuthReady);
  globalThis.addEventListener("militopo:v2-auth-signed-out", () => onAuthReady({ detail: { uid: "" } }));
  globalThis.addEventListener("militopo:v2-orientation-structure", event => acceptPacket(event.detail));
  globalThis.addEventListener("online", () => {
    if (state.latest?.armed) {
      state.remoteRecheck.add(state.latest.eventId);
      scheduleSync(180);
    }
  });
  globalThis.addEventListener("offline", () => {
    if (state.latest?.eventId) state.remoteRecheck.add(state.latest.eventId);
    paintStatus("📴 Sin conexión: balizas y recorridos siguen protegidos localmente.", "warn");
  });
  if (globalThis.MILITOPO_V2_AUTH) onAuthReady({ detail: globalThis.MILITOPO_V2_AUTH });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
else init();
