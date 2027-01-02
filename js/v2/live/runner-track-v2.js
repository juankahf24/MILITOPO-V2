/* MILITOPO V2 · P0.3 · Track GPS duradero con secuencia atómica entre pestañas.
   - IndexedDB es la fuente de verdad de puntos PENDIENTES, sin poda silenciosa.
   - Migra la cola legacy de localStorage de forma reversible: solo elimina el
     original DESPUÉS de confirmar la transacción de IndexedDB.
   - Secuencia persistente y atómica por participación, incluso entre pestañas.
   - El ACK de LIVE conserva una copia local hasta verificar la revisión publicada.
   - No borra carreras antiguas ni cachés. Fallos de almacenamiento son visibles. */
import { ref, update } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";

const VERSION = "v2-f14-history-recovery-20261029";
const DB_NAME = "militopo_v2_runner_tracks";
const DB_VERSION = 1;
const FLUSH_BATCH = 24;
const FLUSH_INTERVAL_MS = 7000;
const ACK_TIMEOUT_MS = 12000;

const state = {
  services: null, context: null, key: "", queue: [], active: false,
  flushPromise: null, drainRequested: false, timer: null, sent: 0, lastError: "", lastSeq: 0,
  storageFailed: false, storageFailures: 0, hasStorageGap: false,
  recordChain: Promise.resolve(), dbPromise: null,
  recovering: false, registeringHistory: false, recoveryTimer: null, recoveryEpoch: 0
};

async function services() {
  if (!state.services) state.services = await globalThis.MILITOPO_V2.firebase();
  return state.services;
}
function emit(status, detail = {}) {
  globalThis.dispatchEvent(new CustomEvent("militopo:v2-track-status", {
    detail: {
      status, version: VERSION, pending: state.queue.length, sent: state.sent,
      online: navigator.onLine !== false, storageFailed: state.storageFailed,
      storageFailures: state.storageFailures, hasStorageGap: state.hasStorageGap, ...detail
    }
  }));
}
function legacyKey(context = state.context) {
  if (!context?.uid || !context?.eventId || !context?.runId) return "";
  return `militopo_v2_track_${context.uid}_${context.eventId}_${context.runId}`;
}
function storageKey(context = state.context) {
  const oldKey = legacyKey(context);
  return oldKey && context?.ownerUid ? `${oldKey}_${context.ownerUid}` : "";
}
// Identidad explícita: las claves antiguas contienen separadores ambiguos.
// Nunca deducir propietario/evento/participación dividiendo una clave.
function cleanContext(value) {
  const out = {};
  for (const name of ["ownerUid", "eventId", "runId", "uid"]) {
    const v = value?.[name];
    if (typeof v !== "string" || !v || /[.#$\[\]\/\u0000-\u001f\u007f]/.test(v)) return null;
    out[name] = v;
  }
  return out;
}
function sameContext(a, b) {
  return ["ownerUid", "eventId", "runId", "uid"].every(name => a?.[name] === b?.[name]);
}
async function rememberContext(context, patch={}) {
  const clean = cleanContext(context);
  if (!clean) throw new Error("Identidad de carrera no válida; se conserva la cola GPS.");
  const db = await openDb(), runKey = storageKey(clean);
  const tx = db.transaction("sessions", "readwrite"), done = transactionDone(tx);
  try {
    const store = tx.objectStore("sessions"), previous = await requestResult(store.get(runKey));
    if (previous?.context && !sameContext(previous.context, clean)) {
      throw new Error("La identidad guardada no coincide con la participación; se conserva la cola GPS.");
    }
    store.put({ ...previous, runKey, context: clean, ...patch });
    await done;
  } catch (error) {
    try { tx.abort(); } catch (_) {}
    await done.catch(() => {}); throw error;
  }
}
function pointId(point) {
  return `p_${String(point.at)}_${String(point.seq).padStart(5, "0")}`;
}
function trackBasePath(context = state.context) {
  if (!context?.ownerUid || !context?.eventId || !context?.runId || !context?.uid) return "";
  return `v2/live/${context.ownerUid}/${context.eventId}/runs/${context.runId}/tracks/${context.uid}`;
}
function normalizeFix(fix) {
  if (!fix) return null;
  const lat = Number(fix.lat), lng = Number(fix.lng);
  const accuracy = Number(fix.accuracy ?? 0);
  const at = Number(fix.updatedAt ?? Date.now());
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lng) || lng < -180 || lng > 180 ||
      !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 5000 ||
      !Number.isFinite(at) || at <= 0) return null;
  return { lat, lng, accuracy: Math.round(accuracy * 10) / 10, at };
}
function cleanPendingPoint(value) {
  const p = normalizeFix({ ...value, updatedAt: value?.at });
  const seq = Number(value?.seq);
  if (!p || !Number.isSafeInteger(seq) || seq < 1) return null;
  return { ...p, seq };
}
function openDb() {
  if (state.dbPromise) return state.dbPromise;
  state.dbPromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error("IndexedDB no disponible en este navegador.")); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("points")) {
        const store = db.createObjectStore("points", { keyPath: "id" });
        store.createIndex("byRunSeq", ["runKey", "seq"], { unique: false });
      }
      if (!db.objectStoreNames.contains("sessions")) db.createObjectStore("sessions", { keyPath: "runKey" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); state.dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error("No se pudo abrir IndexedDB."));
    req.onblocked = () => reject(new Error("IndexedDB bloqueada por otra pestaña."));
  }).catch(error => { state.dbPromise = null; throw error; });
  return state.dbPromise;
}
function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error("Transacción IndexedDB cancelada."));
    tx.onerror = () => reject(tx.error || new Error("Error de escritura IndexedDB."));
  });
}
function requestResult(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Lectura IndexedDB fallida."));
  });
}
function failStorage(error) {
  state.storageFailed = true;
  state.storageFailures += 1;
  state.hasStorageGap = true;
  state.lastError = String(error?.message || error);
  emit("storage_error", { message: state.lastError });
}
async function listPending(db, runKey) {
  const tx = db.transaction("points", "readonly");
  const index = tx.objectStore("points").index("byRunSeq");
  const range = IDBKeyRange.bound([runKey, 0], [runKey, Number.MAX_SAFE_INTEGER]);
  const rows = await requestResult(index.getAll(range));
  await transactionDone(tx);
  return rows.map(({ id, runKey: ignored, ...p }) => p);
}
async function initRun(context) {
  const db = await openDb();
  const runKey = storageKey(context), oldKey = legacyKey(context);
  if (!runKey) throw new Error("Faltan datos de carrera para proteger el GPS.");
  // Importar sin recortar los 2.200 puntos heredados. Si falla el proceso, NO
  // eliminar el respaldo de localStorage. Las claves repetidas se sobrescriben.
  const raw = localStorage.getItem(oldKey);
  if (raw !== null) {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("La cola GPS antigua no es válida; se conserva sin modificar.");
    const oldPoints = parsed.map(cleanPendingPoint);
    if (oldPoints.some(p => !p)) throw new Error("Hay puntos GPS antiguos ilegibles; se conserva el original.");
    if (oldPoints.length) {
      const tx = db.transaction(["points", "sessions"], "readwrite");
      const points = tx.objectStore("points");
      const session = tx.objectStore("sessions");
      const previous = await requestResult(session.get(runKey));
      const high = Math.max(Number(previous?.lastSeq || 0), ...oldPoints.map(p => p.seq));
      for (const p of oldPoints) points.put({ ...p, runKey, id: `${runKey}|${pointId(p)}` });
      session.put({ ...previous, runKey, lastSeq: high, hasStorageGap: Boolean(previous?.hasStorageGap), storageFailures: Number(previous?.storageFailures || 0) });
      await transactionDone(tx);
    }
    // Si removeItem falla, se reimportará idempotentemente la siguiente vez.
    try { localStorage.removeItem(oldKey); } catch (_) {}
  }
  const tx = db.transaction("sessions", "readonly");
  const session = await requestResult(tx.objectStore("sessions").get(runKey));
  await transactionDone(tx);
  const queue = await listPending(db, runKey);
  return {
    queue, lastSeq: Math.max(Number(session?.lastSeq || 0), Number(queue.at(-1)?.seq || 0), Date.now() - 1),
    hasStorageGap: Boolean(session?.hasStorageGap), storageFailures: Number(session?.storageFailures || 0)
  };
}
const sampleKey=p=>[p.at,p.lat,p.lng,p.accuracy].join("|");
async function storePoint(runKey, fix) {
  const db = await openDb();
  // Una transacción readwrite bloquea el almacén sessions frente a otras pestañas.
  // Leer, reservar secuencia y guardar punto en UNA MISMA transacción evita que
  // Safari y la PWA generen números repetidos para el mismo evento/run/usuario.
  const tx = db.transaction(["points", "sessions"], "readwrite");
  const done = transactionDone(tx);
  const points = tx.objectStore("points");
  const sessions = tx.objectStore("sessions");
  try {
    const previous = await requestResult(sessions.get(runKey));
    const priorSeq = Number(previous?.lastSeq || 0);
    if (!Number.isSafeInteger(priorSeq) || priorSeq < 0) {
      throw new Error("Contador GPS persistente no válido; se conserva la cola existente.");
    }
    if (priorSeq >= Number.MAX_SAFE_INTEGER) {
      throw new Error("El contador GPS alcanzó su límite seguro.");
    }
    const seq = Math.max(priorSeq + 1, Date.now());
    if (!Number.isSafeInteger(seq)) throw new Error("No se pudo reservar una secuencia GPS segura.");
    const point = { ...fix, seq };
    points.put({ ...point, runKey, id: `${runKey}|${pointId(point)}` });
    sessions.put({
      ...previous, runKey, lastSeq: seq, needsCheck:true,
      hasStorageGap: Boolean(previous?.hasStorageGap || state.hasStorageGap),
      storageFailures: Math.max(Number(previous?.storageFailures || 0), state.storageFailures)
    });
    await done;
    return point;
  } catch (error) {
    // Si aún está activa, abortar evita confirmar solo una de las dos escrituras.
    try { tx.abort(); } catch (_) {}
    // Evitar una promesa rechazada sin observador cuando se aborta la transacción.
    await done.catch(() => {});
    throw error;
  }
}
// Un acuse de LIVE no implica que exista el trazado histórico. Conservar
// una copia de transición en la misma transacción de IndexedDB.
const backupKey=key=>"verify94:"+key;
async function markLive(key,batch){
  const db=await openDb(),tx=db.transaction(["points","sessions"],"readwrite"),store=tx.objectStore("points");
  const sessions=tx.objectStore("sessions"),was=sessions.get(key);
  was.onsuccess=()=>{if(was.result)sessions.put({...was.result,needsCheck:true});};
  for(const p of batch){
    const id=pointId(p), runKey=backupKey(key);
    store.put({...p,runKey,id:runKey+"|"+id});
    store.delete(key+"|"+id);
  }
  await transactionDone(tx);
}
const finalized=new Map();
const delays=new Map();
let rotate=0;
async function markFinished(value){
  const ctx=cleanContext(value);
  if(!ctx||globalThis.MILITOPO_V2_AUTH?.uid!==ctx.uid)throw Error("Cuenta distinta");
  await rememberContext(ctx,{finalResult:true,needsCheck:true});
  finalized.set(storageKey(ctx),ctx);
  scheduleRecovery(1200);
}
function retryLater(key){
  const count=Math.min(6,(delays.get(key)?.count||0)+1);
  delays.set(key,{count,until:Date.now()+Math.min(120000,3000*2**count)});
}

let verifying=null;
async function recoverResult(value){
  const ctx=cleanContext(value);
  if(!ctx)throw Error("Falta identificar la carrera.");
  const key=storageKey(ctx);
  if(verifying){
    if(sameContext(verifying.ctx,ctx))return verifying.task;
    throw Error("Hay otra recuperación en curso. Espera un momento.");
  }
  const task=verifyHistory(ctx,key);
  verifying={ctx,task};
  try{
    const receipt=await task;
    delays.delete(key);
    globalThis.dispatchEvent(new CustomEvent("militopo:track-published",{detail:{...ctx,...receipt}}));
    return receipt;
  }catch(e){retryLater(key);throw e;}finally{verifying=null;}
}
async function verifyHistory(ctx,key){
  const epoch=state.recoveryEpoch,{auth,callable}=await services();
  function check(){
    const user=globalThis.MILITOPO_V2_AUTH;
    if(epoch!==state.recoveryEpoch||state.active||user?.role!=="runner"||user.uid!==ctx.uid||
       auth?.currentUser?.uid!==ctx.uid||navigator.onLine===false)
      throw Error("Recuperación aplazada. Comprueba la conexión y la cuenta del corredor.");
  }
  check();
  await state.recordChain; await state.flushPromise; check();
  await rememberContext(ctx);
  const db=await openDb();
  let verified=0,excluded=0;
  async function send(batch){
    check();
    const response=await withTimeout(callable("recoverRunnerTrackV94",{...ctx,points:batch}),55000);
    check();
    const ack=response?.data;
    if(!sameContext(ctx,ack)||!Number.isSafeInteger(ack.verified)||ack.verified<0||
       !Array.isArray(ack.accepted)||ack.accepted.length!==batch.length||
       ack.accepted.some(x=>typeof x!=="boolean")||new Set(batch.filter((p,j)=>ack.accepted[j]).map(p=>[p.at,p.lat,p.lng,p.accuracy].join("|"))).size>ack.verified||
       ack.accepted.filter(x=>!x).length!==ack.excluded)
      throw Error("No se pudo verificar el trazado guardado.");
    verified=ack.verified;
    excluded+=ack.excluded;
    return ack.accepted;
  }
  // Importar archivos antiguos solo con la identidad verificada.
  const {queue}=await initRun(ctx);
  const shadow=await listPending(db,backupKey(key));
  const pending=[...new Map([...shadow,...queue].map(p=>[pointId(p),p])).values()];
  if(pending.some(p=>!cleanPendingPoint(p)||!Number.isSafeInteger(p.at)))throw Error("Se conserva la cola GPS para revisión.");
  for(let i=0;i<pending.length||i===0;i+=1000){
    const batch=pending.slice(i,i+1000);
    const ack=await send(batch);
    const tx=db.transaction("points","readwrite"),store=tx.objectStore("points");
    const processed=new Set();
    batch.forEach((p,j)=>{
      const id=pointId(p);
      if(!ack[j]){
        // No mezclar lecturas de preparación o posteriores a la llegada.
        const runKey="outside94:"+key;
        store.put({...p,runKey,id:runKey+"|"+id});
      }
      store.delete(key+"|"+id);store.delete(backupKey(key)+"|"+id);
      processed.add(id);
    });
    await transactionDone(tx);
    if(state.key===key&&sameContext(state.context,ctx)&&!state.active){
      state.queue=state.queue.filter(p=>!processed.has(pointId(p)));
      state.lastError="";
    }
    check();
  }
  const native=globalThis.MT10;
  if(native?.scope&&native?.call){
    const scope=await native.scope(ctx);
    check();const status=await native.call("status",scope);check();
    if(status.active||status.pending)throw Error("Hay una grabación en curso.");
    // La participación ya es definitiva. No volver a emitir fichajes.
    let left=Number(status.queued)||0;
    while(left>0){
      const packet=await native.call("read",scope);check();
      if(!packet?.length)throw Error("Vuelve a consultar la cola de Android.");
      const part=packet.map(f=>({...normalizeFix(f),seq:f.updatedAt}));
      if(part.some(p=>!cleanPendingPoint(p)))throw Error("Android conserva lecturas que requieren revisión.");
      const ack=await send(part);
      if(ack.includes(false)){
        const tx=db.transaction("points","readwrite"),runKey="outside94:"+key;
        part.forEach((p,j)=>{if(!ack[j])tx.objectStore("points").put({...p,runKey,id:runKey+"|"+pointId(p)});});
        await transactionDone(tx);
      }
      check();
      if(!await native.call("ack",scope,packet.at(-1).id))throw Error("Falta confirmar la lectura en Android.");
      left-=packet.length;
    }
    check();
    if((await native.call("status",scope)).queued)throw Error("Android conserva lecturas pendientes.");
    check();if(await native.call("confirmArrival",scope)!==true)throw Error("Falta la confirmación de Android.");
  }
  check();
  if((await listPending(db,key)).length||(await listPending(db,backupKey(key))).length)
    throw Error("Hay nuevas posiciones pendientes de envío.");
  check();
  // Cierre de la cola y comprobación final en una única transacción.
  const finalTx=db.transaction(["points","sessions"],"readwrite"),done=transactionDone(finalTx);
  const index=finalTx.objectStore("points").index("byRunSeq"),sessions=finalTx.objectStore("sessions");
  const range=k=>IDBKeyRange.bound([k,0],[k,Number.MAX_SAFE_INTEGER]);
  const [present,live,meta]=await Promise.all([requestResult(index.count(range(key))),
    requestResult(index.count(range(backupKey(key)))),requestResult(sessions.get(key))]);
  if(present||live||!sameContext(meta?.context,ctx)){await done;throw Error("Hay nuevas muestras.");}
  sessions.put({...meta,needsCheck:false,finalResult:true,verified,checkedAt:Date.now()});
  await done;
  if(state.key===key)emit("synced");
  return {verified,excluded};
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Firebase no ha confirmado el envío a tiempo; los puntos continúan pendientes.")), ms); })
  ]).finally(() => clearTimeout(timer));
}
// Único transporte para la carrera actual y las colas anteriores.
async function sendBatch(context, batch, finalBatch, warning, allowed = () => true) {
  const { database } = await services(), base = trackBasePath(context), payload = {};
  for (const p of batch) payload[`${base}/${pointId(p)}`] = p;
  const marker = `v2/live/${context.ownerUid}/${context.eventId}/runs/${context.runId}/trackSync/${context.uid}`;
  if (finalBatch) payload[marker] = { lastSeq: batch[batch.length - 1].seq, updatedAt: Date.now() };
  if (!allowed()) throw new Error("Recuperación GPS aplazada: cambió la sesión o hay una carrera activa.");
  try {
    await withTimeout(update(ref(database), payload), ACK_TIMEOUT_MS);
  } catch (error) {
    const message = String(error?.code || "") + " " + String(error?.message || "");
    if (!finalBatch || !/permission[-_ ]denied/i.test(message)) throw error;
    delete payload[marker];
    if (!allowed()) throw error;
    await withTimeout(update(ref(database), payload), ACK_TIMEOUT_MS);
    warning?.("GPS enviado, pero el aviso de reconciliación no está autorizado en Firebase.");
  }
}
function recoveryStatus(status, detail = {}) {
  globalThis.dispatchEvent(new CustomEvent("militopo:v2-track-recovery", { detail: { status, ...detail } }));
}
// No inicia el GPS ni cambia la participación visible. Solo recupera colas con
// identidad conocida y sesión Firebase coincidente. Prioridad a la carrera actual.
async function recoverPending() {
  const user = globalThis.MILITOPO_V2_AUTH;
  if (verifying || state.recovering || state.registeringHistory || state.active || state.flushPromise || navigator.onLine === false ||
      user?.role !== "runner" || !user.uid) return false;
  const epoch = state.recoveryEpoch;
  state.recovering = true;
  let complete = true;
  try {
    const { auth } = await services();
    const allowed = () => epoch === state.recoveryEpoch && !state.active && !state.flushPromise &&
      navigator.onLine !== false && auth?.currentUser?.uid === user.uid &&
      globalThis.MILITOPO_V2_AUTH?.uid === user.uid && globalThis.MILITOPO_V2_AUTH?.role === "runner";
    if (!allowed()) return false;
    // Un respaldo antiguo aporta identidad exacta, aunque haya caducado la
    // reapertura automática. No migra ni elimina localStorage durante este barrido.
    let saved;
    try { saved = JSON.parse(localStorage.getItem("militopo_v2_active_race_v3") || "null"); } catch (_) {}
    const known = cleanContext({ ownerUid: saved?.event?.ownerUid, eventId: saved?.event?.eventId,
      runId: saved?.runId, uid: saved?.auth?.uid });
    if (known?.uid === user.uid && allowed()) await rememberContext(known);
    // Las sesiones con resultado confirmado se verifican aunque el corredor
    // no abra el histórico o el proceso anterior haya muerto sin red.
    const db = await openDb(), tx = db.transaction("sessions", "readonly");
    const sessions = await requestResult(tx.objectStore("sessions").getAll());
    await transactionDone(tx);
    // Máximo 20 lotes por pasada: evitar monopolizar red/CPU con un historial largo.
    let budget = 20;
    const n=sessions.length;
    for(let i=0;i<n;i++){
      const session=sessions[(rotate+i)%n];
      const context=cleanContext(session.context),key=session.runKey;
      if(!context||context.uid!==user.uid||storageKey(context)!==key)continue;
      if(verifying||!allowed())return false;
      if(session.finalResult||sameContext(finalized.get(key),context)){
        if(delays.get(key)?.until>Date.now()){complete=false;continue;}
        if(!session.needsCheck&&session.checkedAt)continue;
        if(budget<=0){rotate=(rotate+i)%n;return false;}
        if(session.needsCheck||(await listPending(db,key)).length||(await listPending(db,backupKey(key))).length){
          budget-=5;
          try{await recoverResult(context);}catch(_){complete=false;}
        }
        continue;
      }
      if(session.runKey===state.key)continue;
      if (!allowed()) return false;
      let queue = await listPending(db, session.runKey);
      try {
        while (queue.length && budget > 0) {
          if (!allowed() || session.runKey === state.key) return false;
          const batch = queue.slice(0, FLUSH_BATCH);
          if (batch.some(p => !cleanPendingPoint(p))) throw new Error("Cola GPS ilegible; se conserva sin modificar.");
          budget -= 1;
          recoveryStatus("syncing", { runId: context.runId, pending: queue.length });
          await sendBatch(context, batch, queue.length === batch.length,
            message => recoveryStatus("reconcile_warning", { message }), allowed);
          // ACK antes del borrado, incluso si cambió la cuenta mientras se enviaba.
          await markLive(session.runKey, batch);
          queue = queue.slice(batch.length);
        }
        if (queue.length) complete = false;
        recoveryStatus(queue.length ? "pending" : "synced", { runId: context.runId, pending: queue.length });
      } catch (error) {
        complete = false;
        recoveryStatus("error", { runId: context.runId, pending: queue.length, message: String(error?.message || error) });
      }
    }
    return complete;
  } catch (error) {
    recoveryStatus("error", { message: String(error?.message || error) });
    return false;
  } finally { state.recovering = false; }
}
// El historial ya descargado contiene propietario, evento y run exactos.
// Solo enlazar claves locales idénticas; no dividir claves ni inferir run/owner.
async function registerHistory(rows, uid) {
  if(!Array.isArray(rows)||!uid||globalThis.MILITOPO_V2_AUTH?.uid!==uid)return false;
  for(const row of rows){
    const c=cleanContext({...row,uid});
    if(c&&(!row.runnerUid||row.runnerUid===uid)&&["finished","incomplete"].includes(row.status)&&row.finishedAtMs&&!row.classicOutcome)finalized.set(storageKey(c),c);
  }
  if(state.registeringHistory||state.active){scheduleRecovery(1500);return false;}
  const epoch = state.recoveryEpoch;
  const allowed = () => epoch === state.recoveryEpoch && !state.active && !state.flushPromise &&
    globalThis.MILITOPO_V2_AUTH?.uid === uid && globalThis.MILITOPO_V2_AUTH?.role === "runner" &&
    state.services?.auth?.currentUser?.uid === uid;
  state.registeringHistory = true;
  try {
    await services();
    if (!allowed()) return false;
    const contexts = new Map(), ambiguous = new Set(), legacyContexts = new Map(), legacyAmbiguous = new Set();
    for (const row of rows) {
      const context = cleanContext({ uid, ownerUid: row?.ownerUid, eventId: row?.eventId, runId: row?.runId });
      if (!context || (row?.runnerUid && row.runnerUid !== uid)) continue;
      const key = storageKey(context), oldKey = legacyKey(context);
      if(["finished","incomplete"].includes(row.status)&&row.finishedAtMs&&!row.classicOutcome)finalized.set(key,context);
      if (contexts.has(key) && !sameContext(contexts.get(key), context)) ambiguous.add(key);
      else contexts.set(key, context);
      if (legacyContexts.has(oldKey) && !sameContext(legacyContexts.get(oldKey), context)) legacyAmbiguous.add(oldKey);
      else legacyContexts.set(oldKey, context);
    }
    const db = await openDb(), tx = db.transaction("sessions", "readonly");
    const sessions = await requestResult(tx.objectStore("sessions").getAll());
    await transactionDone(tx);
    const existing = new Map(sessions.map(row => [row.runKey, row]));
    let registered = 0;
    let nativePending=false;
    const native=globalThis.MT10;
    if(native?.scope&&native?.call){
      try{nativePending=!!(await native.call("updateStatus"))?.pending;}catch(_){}
    }
    for (const [key, context] of contexts) {
      if (!allowed()) return false;
      if (ambiguous.has(key)) continue;
      const session = existing.get(key);
      // Una identidad existente nunca se reasigna a partir del historial.
      if (session?.context && !sameContext(session.context, context)) continue;
      const oldKey = legacyKey(context);
      const hasLegacy = !legacyAmbiguous.has(oldKey) && localStorage.getItem(oldKey) !== null;
      if(nativePending&&sameContext(finalized.get(key),context)){
        try {
          const info=await native.call("status",await native.scope(context));
          if(!allowed())return false;
          if(!info.active&&!info.pending&&info.queued>0)await markFinished(context);
        }catch(_){}
      }
      if (!session && !hasLegacy) continue;
      try {
        // Reutilizar la migración ya probada: original intacto si hay error o aborto.
        if (hasLegacy) await initRun(context);
        if (!allowed()) return false;
        if (!session?.context || hasLegacy) { await rememberContext(context); registered += 1; }
      } catch (error) {
        recoveryStatus("error", { runId: context.runId, message: String(error?.message || error) });
      }
    }
    return registered;
  } catch (error) {
    recoveryStatus("error", { message: String(error?.message || error) });
    return false;
  } finally { state.registeringHistory = false; scheduleRecovery(250); }
}
function scheduleRecovery(after=600){
  if(typeof after!=="number")after=350;
  if(globalThis.MILITOPO_V2_AUTH?.role!=="runner"||navigator.onLine===false)return;
  if(state.recoveryTimer&&state.nextRecovery<=Date.now()+after)return;
  clearTimeout(state.recoveryTimer);
  state.nextRecovery=Date.now()+after;
  state.recoveryTimer=setTimeout(async()=>{
    state.recoveryTimer=null;
    const ok=await recoverPending().catch(()=>false);
    scheduleRecovery(ok?60000:10000);
  },after);
}
async function flush({ force = false } = {}) {
  if(verifying&&!state.active)return false;
  // Si hay un punto guardándose, no enviar antes de confirmar su durabilidad.
  await state.recordChain;
  if (state.flushPromise) {
    if (force) state.drainRequested = true;
    return state.flushPromise;
  }
  if (!state.queue.length) { if (!state.storageFailed) emit("synced"); return !state.storageFailed; }
  const context = state.context ? { ...state.context } : null;
  const base = trackBasePath(context), runKey = storageKey(context);
  if (!base || !runKey) return false;
  if (navigator.onLine === false) {
    emit("offline", { message: "Sin conexión. El track está en el dispositivo." });
    return false;
  }
  state.drainRequested = force;
  state.flushPromise = Promise.resolve().then(() => sendQueued(context, runKey));
  return state.flushPromise;
}
async function sendQueued(context, runKey) {
  emit("syncing");
  try {
    do {
      if (navigator.onLine === false || state.key !== runKey) break;
      const batch = state.queue.slice(0, FLUSH_BATCH);
      if (!batch.length) break;
      await sendBatch(context, batch, state.queue.length === batch.length,
        message => emit("reconcile_warning", { message }));
      // P0: si se cierra la app tras el ACK pero antes del borrado, se reenvían
      // los mismos IDs, nunca se crean puntos duplicados.
      await markLive(runKey, batch);
      if (state.key !== runKey) break;
      state.queue.splice(0, batch.length);
      state.retryAfter=0;state.sent += batch.length;
      state.lastError = "";
      state.storageFailed = false;
      emit(state.queue.length ? "syncing" : "synced");
    } while (state.drainRequested && state.queue.length);
    return state.queue.length === 0 && !state.storageFailed;
  } catch (error) {
    state.retryAfter=Date.now()+7000;
    state.lastError = String(error?.message || error);
    emit(navigator.onLine === false ? "offline" : "error", { message: state.lastError });
    return false;
  } finally { state.flushPromise = null; state.drainRequested = false; }
}
async function start(context) {
  if (state.active && state.key === storageKey(context)) return true;
  if (state.flushPromise && state.key === storageKey(context)) await state.flushPromise;
  if (state.flushPromise) { failStorage(new Error("Hay una sincronización GPS anterior en curso.")); return false; }
  await state.recordChain;
  state.active = false;
  try {
    if (!cleanContext(context)) throw new Error("Identidad de carrera no válida.");
    const initial = await initRun(context);
    await rememberContext(context);
    state.context = { ...context };
    state.key = storageKey(context);
    state.queue = initial.queue;
    state.lastSeq = initial.lastSeq;
    state.storageFailures = initial.storageFailures;
    state.hasStorageGap = initial.hasStorageGap;
    state.sent = 0;
    state.storageFailed = false;
    state.lastError = "";
    state.active = true;
    if (state.timer) clearInterval(state.timer);
    state.timer = setInterval(() => flush().catch(() => {}), FLUSH_INTERVAL_MS);
    emit(state.queue.length ? "queued" : "ready", { recovered: state.queue.length });
    if (navigator.onLine !== false && state.queue.length) flush().catch(() => {});
    return true;
  } catch (error) { failStorage(error); return false; }
}
function record(fix, {deferFlush=false}={}) {
  if (!state.active || !state.key) return Promise.resolve(false);
  const p = normalizeFix(fix), runKey = state.key;
  if (!p) { failStorage(new Error("Posición GPS inválida; no se ha guardado.")); return Promise.resolve(false); }
  const work = async () => {
    if (runKey !== state.key) return false;
    const point = await storePoint(runKey, p);
    // Nunca considerar guardado un punto hasta que IndexedDB confirme la transacción.
    state.lastSeq = point.seq;
    state.queue.push(point);
    state.storageFailed = false;
    state.lastError = "";
    emit(navigator.onLine === false ? "offline" : "queued", { point: { ...point } });
    if (!deferFlush && navigator.onLine !== false && state.queue.length >= 6 && Date.now()>=(state.retryAfter||0)) flush().catch(() => {});
    return true;
  };
  const result = state.recordChain.then(work).catch(error => { failStorage(error); return false; });
  state.recordChain = result.then(() => {});
  return result;
}
async function stop({ flushPending = true } = {}) {
  state.active = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
  await state.recordChain;
  const ok = flushPending ? await flush({ force: true }) : state.queue.length === 0;
  emit(state.queue.length ? "queued" : "stopped");
  return ok;
}
function snapshot() {
  return {
    active: state.active, pending: state.queue.length, sent: state.sent,
    lastError: state.lastError, online: navigator.onLine !== false,
    storageFailed: state.storageFailed, storageFailures: state.storageFailures,
    hasStorageGap: state.hasStorageGap
  };
}
function reconnect(){
  delays.clear();
  if(state.active)void flush({force:true}).catch(()=>{});
  scheduleRecovery(200);
}
window.addEventListener("online",()=>{emit("online");reconnect();});
window.addEventListener("pageshow",()=>scheduleRecovery(300));
window.addEventListener("offline", () => emit("offline", { message: "Sin conexión. Guardando el track en el dispositivo." }));
document.addEventListener("visibilitychange", () => {
  if(document.visibilityState==="visible")reconnect();
});
window.addEventListener("militopo:v2-auth-ready", scheduleRecovery);
window.addEventListener("militopo:v2-auth-signed-out", () => {
  finalized.clear();delays.clear();state.recoveryEpoch += 1;
  clearTimeout(state.recoveryTimer); state.recoveryTimer = null;
});
scheduleRecovery();
// IndexedDB confirma las escrituras DURANTE la carrera. No borrar al salir.
window.MILITOPO_RUNNER_TRACK_V2 = Object.freeze({ markFinished, recoverResult, start, record, flush, stop, snapshot, recoverPending, registerHistory });
