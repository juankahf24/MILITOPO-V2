"use strict";
const Mixed=require("./mixed-course");
const {managerDesign}=require("./private-punches");
function mixedBlocks(event,member){
  if(event?.courseFormat!=="mixed")return null;
  const ids=(member.routePoints||[]).filter(id=>id!=="START"&&id!=="FINISH");
  const blocks=Mixed.blocksFor(event,member.routeId||member.courseId,ids);
  if(!blocks)throw new HttpsError("failed-precondition","Los bloques mixtos no coinciden con el recorrido asignado.");
  return blocks;
}
const {scoreIssue,routeRules,calculateScore}=require("./score");
const {participantOrder,h5ResultStatus,h5Duration,resultReason,classify}=require("./classification-policy");
const {trackEvidence,sampleForMap}=require("./track-evidence");

const { setGlobalOptions } = require("firebase-functions/v2");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { onValueWritten } = require("firebase-functions/v2/database");
const { createReconciler } = require("./p03-track-reconcile");
const { analyzeItinerary } = require("./itinerary-analysis");
const { initializeApp } = require("firebase-admin/app");
const { createAccountManagement } = require("./admin/account-management");
const { getStorage } = require("firebase-admin/storage");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getDatabase } = require("firebase-admin/database");
const { randomUUID, createHash } = require("node:crypto");

initializeApp();
// Control de coste/escala: MILITOPO no necesita decenas de instancias simultáneas.
setGlobalOptions({ region: "europe-west1", maxInstances: 3, timeoutSeconds: 60, memory: "256MiB" });

const db = getFirestore();
const auth = getAuth();
const rtdb = getDatabase();
const gpsReconciler = createReconciler({ db, rtdb, FieldValue });
const VALID_ROLES = new Set(["runner", "organizer", "super_admin"]);
const accounts = createAccountManagement({
  auth, db, bucket: () => getStorage().bucket(), FieldValue, HttpsError, requireSuperAdmin, roles: VALID_ROLES
});
const LIVE_STATES = new Set(["prepared", "published", "live", "finished"]);

function requireAuth(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Debes iniciar sesión.");
  return request.auth;
}

function requireVerified(request) {
  const identity = requireAuth(request);
  if (identity.token.email_verified !== true) {
    throw new HttpsError("failed-precondition", "Debes verificar tu correo electrónico.");
  }
  return identity;
}

function requireSuperAdmin(request) {
  const identity = requireVerified(request);
  if (identity.token.role !== "super_admin") {
    throw new HttpsError("permission-denied", "Permiso de superadministrador requerido.");
  }
  return identity;
}

function cleanEventId(value) {
  const eventId = String(value || "").trim();
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(eventId)) {
    throw new HttpsError("invalid-argument", "Identificador de evento no válido.");
  }
  return eventId;
}

function assertManagerForEvent(identity, eventData) {
  const role = String(identity.token.role || "runner");
  const ownerUid = String(eventData?.ownerUid || "");
  if (role === "super_admin") return;
  if (role === "organizer" && identity.uid === ownerUid) return;
  throw new HttpsError("permission-denied", "No tienes permisos para administrar este evento.");
}

async function appendAudit(action, actorUid, targetUid, extra = {}) {
  await db.collection("systemAudit").add({
    action,
    actorUid,
    targetUid: targetUid || null,
    ...extra,
    createdAt: FieldValue.serverTimestamp()
  });
}

// F2.33: la publicación debe ser validada por el servidor. Las reglas niegan
// el salto prepared -> published directo desde SDK, aunque el usuario sea dueño.
// La transacción lee cabecera, balizas y recorridos antes de publicar; los
// cambios de estructura del sincronizador modifican también la cabecera.
function publicationStructureVersion(value) {
  if (value && Number.isFinite(value.seconds)) return `${value.seconds}:${value.nanoseconds ?? 0}`;
  return "";
}

function validatePublishableDesign(header, checkpointSnaps, courseSnaps) {
  const errors = [];
  if(header?.courseFormat==="mixed"){
    if(!Array.isArray(header.mixedCourses)||header.mixedCourses.length!==courseSnaps.length)
      errors.push("El número de recorridos mixtos no coincide.");
  }
  if(["free","score","mixed"].includes(header?.courseFormat) && !["mobile","classic"].includes(header.punchMethod))errors.push("Elige un método de fichaje válido.");
  const pointCount = Number(header?.checkpointSyncedCount);
  const routeCount = Number(header?.courseSyncedCount);
  const points = new Map();
  const routes = new Set();
  if (!Number.isSafeInteger(pointCount) || pointCount < 3 ||
      !Number.isSafeInteger(routeCount) || routeCount < 1 ||
      checkpointSnaps.length !== pointCount || courseSnaps.length !== routeCount) {
    errors.push("Los recuentos sincronizados no coinciden con los documentos del diseño.");
  }
  for (const snap of checkpointSnaps) {
    const item = snap.data() || {};
    const id = String(snap.id || "").trim();
    if (!id || id !== String(item.checkpointId || "").trim() || points.has(id)) {
      errors.push(`Identificador de baliza incorrecto: ${id || "sin ID"}.`);
      continue;
    }
    points.set(id, item);
    if (typeof item.lat !== "number" || !Number.isFinite(item.lat) || item.lat < -90 || item.lat > 90 ||
        typeof item.lon !== "number" || !Number.isFinite(item.lon) || item.lon < -180 || item.lon > 180) {
      errors.push(`Coordenadas inválidas: ${id}.`);
    }
    if (item.iof?.complete !== true) errors.push(`Descripción IOF pendiente: ${id}.`);
  }
  if (!points.has("START") || !points.has("FINISH") ||
      points.get("START")?.type !== "SALIDA" || points.get("FINISH")?.type !== "LLEGADA") {
    errors.push("Faltan START/FINISH o sus tipos son incorrectos.");
  }
  if(header?.punchMethod==="classic"){
    const assignments=Array.isArray(header.classicPunchAssignments)?header.classicPunchAssignments:[];
    const pending=new Set([...points.keys()].filter(id=>id!=="START"&&id!=="FINISH"));
    const marks=new Set();
    for(const entry of assignments){
      const holes=entry?.pin?.holes;
      if(!pending.delete(entry?.control)||!entry.pin?.id||!Array.isArray(holes)||!holes.length||holes.length>100||
        holes.some(h=>!Number.isFinite(h?.x)||!Number.isFinite(h?.y)||Math.abs(h.x)>12||Math.abs(h.y)>6)){
        errors.push("Revisa las asignaciones de pinzas de la carrera.");break;
      }
      const x=Math.min(...holes.map(h=>h.x)),y=Math.min(...holes.map(h=>h.y));
      const mark=holes.map(h=>[h.x-x,h.y-y].join(",")).sort().join(";");
      if(marks.has(mark)){errors.push("Dos balizas comparten marca de pinza.");break;}
      marks.add(mark);
    }
    if(pending.size)errors.push("Asigna una pinza a cada baliza de la carrera.");
  }
  const configuredControls = Number(header?.controlCount);
  if (Number.isSafeInteger(configuredControls) && configuredControls > 0 && points.size !== configuredControls + 2) {
    errors.push("Cantidad de controles distinta de la configuración.");
  }
  const perRoute = Number(header?.controlsPerRoute);
  for (const snap of courseSnaps) {
    const item = snap.data() || {};
    const id = String(snap.id || "").trim();
    const ids = Array.isArray(item.points) ? item.points.map(x => String(x || "").trim()) : [];
    if (!id || id !== String(item.courseId || item.routeId || "").trim() || routes.has(id)) {
      errors.push(`Identificador de recorrido incorrecto: ${id || "sin ID"}.`);
      continue;
    }
    routes.add(id);
    if(header.courseFormat==="mixed"&&!Mixed.blocksFor({mixedCourses:header.mixedCourses},id,ids.slice(1,-1)))
      errors.push("Revisa los bloques y el orden del recorrido "+id+".");
    if (ids.length < 3 || ids[0] !== "START" || ids[ids.length - 1] !== "FINISH" ||
        new Set(ids).size !== ids.length || ids.some(pointId => !points.has(pointId))) {
      errors.push(`Referencias u orden incorrectos en recorrido ${id}.`);
    }
    if (Number.isSafeInteger(perRoute) && perRoute > 0 && ids.length !== perRoute + 2) {
      errors.push(`Cantidad de controles incorrecta en recorrido ${id}.`);
    }
  }
  if(header?.courseFormat==="score"){
    const problem=scoreIssue(header.scoreRules,[...points.keys()]);
    if(problem)errors.push(problem);
  }
  return errors;
}

exports.publishPreparedEvent = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  const expectedVersion = String(request.data?.expectedStructureVersion || "");
  if (!/^\d{1,15}:\d{1,9}$/.test(expectedVersion)) {
    throw new HttpsError("invalid-argument", "La revisión de estructura no es válida. Actualiza el Preflight.");
  }
  const eventRef = db.collection("events").doc(eventId);
  try {
    return await db.runTransaction(async transaction => {
      const snap = await transaction.get(eventRef);
      if (!snap.exists) throw new HttpsError("not-found", "La carrera no existe.");
      const header = snap.data() || {};
      assertManagerForEvent(identity, header);
      if (header.status === "published") return { ok: true, status: "published", alreadyPublished: true };
      if (header.status !== "prepared") {
        throw new HttpsError("failed-precondition", "La carrera ya no está PREPARADA. Actualiza su estado.");
      }
      if (publicationStructureVersion(header.structureUpdatedAt) !== expectedVersion) {
        throw new HttpsError("aborted", "El diseño ha cambiado durante la revisión. Vuelve al Preflight.");
      }
      // Todas las lecturas preceden a la escritura. El guardado C2 actualiza
      // también la cabecera en el mismo batch que los documentos de diseño.
      const [pointSnap, routeSnap] = await Promise.all([
        transaction.get(eventRef.collection("checkpoints")),
        transaction.get(eventRef.collection("courses"))
      ]);
      const design = await managerDesign(transaction,eventRef,header);
      const errors = validatePublishableDesign(design, pointSnap.docs, routeSnap.docs);
      if (errors.length) {
        throw new HttpsError("failed-precondition", `Diseño inválido: ${errors.slice(0, 3).join(" ")} Revisa pasos 6–9.`);
      }
      transaction.update(eventRef, {
        status: "published", cloudStage: "F2B", lifecycleVersion: 2,
        publishedMixedCourses:header.courseFormat==="mixed"?header.mixedCourses:null,
        publishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
      });
      return { ok: true, status: "published", alreadyPublished: false };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error("[MILITOPO publishPreparedEvent]", { eventId, code: error?.code || null, message: error?.message || String(error) });
    throw new HttpsError("aborted", "No se pudo confirmar la publicación. Actualiza el estado y vuelve a intentar.");
  }
});

exports.ensureUserProfile = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const ref = db.collection("users").doc(identity.uid);
  const marker = db.collection("adminAccountDeletions").doc(identity.uid);
  return db.runTransaction(async tx => {
    const [profile, deletion] = await tx.getAll(ref, marker);
    if (deletion.exists) throw new HttpsError("permission-denied", "Esta cuenta está de baja.");
    // Authentication owns the role. A profile refresh must never overwrite a grant.
    const current = await auth.getUser(identity.uid);
    if (current.disabled) throw new HttpsError("permission-denied", "Esta cuenta está desactivada.");
    const currentRole = VALID_ROLES.has(current.customClaims?.role) ? current.customClaims.role : "runner";
    tx.set(ref, {
      uid: current.uid, email: current.email || null, emailVerified: Boolean(current.emailVerified),
      displayName: current.displayName || profile.data()?.displayName || null,
      photoURL: current.photoURL || profile.data()?.photoURL || null,
      roleMirror: currentRole, accountStatus: "active", updatedAt: FieldValue.serverTimestamp(),
      ...(!profile.exists ? { createdAt: FieldValue.serverTimestamp() } : {})
    }, { merge: true });
    return { uid: current.uid, role: currentRole, emailVerified: Boolean(current.emailVerified) };
  });
});

function timestampMs(value) {
  try {
    if (value && typeof value.toMillis === "function") return value.toMillis();
    if (value instanceof Date) return value.getTime();
    const parsed = Date.parse(value || "");
    return Number.isFinite(parsed) ? parsed : null;
  } catch (_) {
    return null;
  }
}

// R8F/R9E · Ficha profesional de usuario.
// La agregación se centraliza para que SÚPER ADMIN pueda consultar cualquier cuenta
// y cada usuario autenticado pueda consultar exclusivamente su propia ficha completa.
async function buildUserOverview(targetUid) {
  const [authUser, profileSnap, eventsSnap] = await Promise.all([
    auth.getUser(targetUid),
    db.collection("users").doc(targetUid).get(),
    db.collection("events").get()
  ]);

  const profile = profileSnap.exists ? (profileSnap.data() || {}) : {};
  const role = VALID_ROLES.has(String(authUser.customClaims?.role || ""))
    ? String(authUser.customClaims.role)
    : (VALID_ROLES.has(String(profile.roleMirror || "")) ? String(profile.roleMirror) : "runner");

  const eventDocs = [];
  const organizer = { total: 0, draft: 0, prepared: 0, published: 0, live: 0, finished: 0, archived: 0 };
  eventsSnap.forEach(eventSnap => {
    const data = eventSnap.data() || {};
    if (String(data.kind || "orientation") !== "orientation") return;
    eventDocs.push(eventSnap);
    if (String(data.ownerUid || "") === targetUid) {
      organizer.total += 1;
      const status = String(data.status || "draft").toLowerCase();
      if (Object.prototype.hasOwnProperty.call(organizer, status)) organizer[status] += 1;
    }
  });

  const runner = {
    participations: 0,
    started: 0,
    finished: 0,
    incomplete: 0,
    notStarted: 0,
    trackDistanceM: 0,
    positiveM: 0,
    controlDetectedCount: 0,
    discardedControlCount: 0,
    penaltyMs: 0,
    lastRace: null
  };

  const batchSize = 150;
  for (let offset = 0; offset < eventDocs.length; offset += batchSize) {
    const slice = eventDocs.slice(offset, offset + batchSize);
    const refs = slice.map(eventSnap => eventSnap.ref.collection("results").doc(targetUid));
    const resultSnaps = refs.length ? await db.getAll(...refs) : [];
    resultSnaps.forEach((resultSnap, index) => {
      if (!resultSnap.exists) return;
      const row = resultSnap.data() || {};
      if (String(row.runnerUid || targetUid) !== targetUid) return;
      const eventSnap = slice[index];
      const eventData = eventSnap?.data() || {};
      const statusRaw = String(row.status || "not_started").toLowerCase();
      const status = ["finished", "incomplete", "not_started"].includes(statusRaw) ? statusRaw : "not_started";

      runner.participations += 1;
      if (status === "finished") {
        runner.finished += 1;
        runner.started += 1;
      } else if (status === "incomplete") {
        runner.incomplete += 1;
        runner.started += 1;
      } else {
        runner.notStarted += 1;
      }
      runner.trackDistanceM += Math.max(0, Number(row.trackDistanceM || 0));
      runner.positiveM += Math.max(0, Number(row.routePositiveM ?? row.coursePositiveM ?? 0));
      runner.controlDetectedCount += Math.max(0, Number(row.controlDetectedCount ?? row.completedControlCount ?? 0));
      runner.discardedControlCount += Math.max(0, Number(row.discardedControlCount || 0));
      runner.penaltyMs += Math.max(0, Number(row.penaltyMs || 0));

      const atMs = Math.max(
        0,
        Number(row.finishedAtMs || 0),
        Number(row.startedAtMs || 0),
        timestampMs(row.consolidatedAt) || 0,
        timestampMs(row.updatedAt) || 0
      );
      if (!runner.lastRace || atMs > Number(runner.lastRace.atMs || 0)) {
        runner.lastRace = {
          eventId: String(row.eventId || eventSnap?.id || "").slice(0, 120),
          eventName: String(row.eventName || eventData.eventName || eventData.name || "Carrera de orientación").slice(0, 140),
          status,
          atMs: atMs || null
        };
      }
    });
  }

  return {
    ok: true,
    account: {
      uid: authUser.uid,
      email: authUser.email || profile.email || null,
      emailVerified: Boolean(authUser.emailVerified),
      disabled: Boolean(authUser.disabled),
      role,
      photoURL: String(profile.photoURL || authUser.photoURL || "").slice(0, 1800) || null,
      creationTimeMs: timestampMs(authUser.metadata?.creationTime),
      lastSignInTimeMs: timestampMs(authUser.metadata?.lastSignInTime)
    },
    profile: {
      displayName: String(profile.displayName || authUser.displayName || "").slice(0, 120) || null,
      username: String(profile.usernameKey || profile.username || "").replace(/^@/, "").slice(0, 40) || null,
      photoURL: String(profile.photoURL || authUser.photoURL || "").slice(0, 1800) || null,
      accountStatus: String(profile.accountStatus || (authUser.disabled ? "disabled" : "active")).slice(0, 40),
      createdAtMs: timestampMs(profile.createdAt),
      updatedAtMs: timestampMs(profile.updatedAt)
    },
    runner,
    organizer
  };
}

exports.getAdminUserOverview = onCall({ enforceAppCheck: false }, async request => {
  await accounts.currentAdmin(request);
  const targetUid = String(request.data?.uid || "").trim();
  if (!targetUid || targetUid.length > 180) {
    throw new HttpsError("invalid-argument", "UID de usuario no válido.");
  }
  try {
    return await buildUserOverview(targetUid);
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error?.code === "auth/user-not-found") throw new HttpsError("not-found", "El usuario no existe.");
    console.error("[MILITOPO getAdminUserOverview]", { targetUid, code: error?.code || null, message: error?.message || String(error) });
    throw new HttpsError("internal", "No se pudo construir la ficha del usuario.");
  }
});

// R9E · Perfil completo propio para CORREDOR / ORGANIZADOR / SÚPER ADMIN.
// El UID nunca se acepta desde el cliente: se toma del token autenticado para impedir
// consultar la ficha de otra cuenta mediante esta Function.
exports.getMyUserOverview = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  try {
    return await buildUserOverview(identity.uid);
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error?.code === "auth/user-not-found") throw new HttpsError("not-found", "La cuenta ya no existe.");
    console.error("[MILITOPO getMyUserOverview]", { uid: identity.uid, code: error?.code || null, message: error?.message || String(error) });
    throw new HttpsError("internal", "No se pudo construir tu perfil MILITOPO.");
  }
});

exports.listAdminAccounts = onCall({ enforceAppCheck: false }, accounts.list);
exports.setUserRole = onCall({ enforceAppCheck: false }, accounts.setRole);
exports.deleteAdminAccount = onCall({ enforceAppCheck: false }, accounts.remove);

async function syncLiveAccessForEvent(identity, eventId, suppliedEventSnap = null, writeLive = true) {
  const eventRef = db.collection("events").doc(eventId);
  const eventSnap = suppliedEventSnap || await eventRef.get();
  if (!eventSnap.exists) throw new HttpsError("not-found", "El evento no existe.");

  const eventData = eventSnap.data() || {};
  assertManagerForEvent(identity, eventData);
  const ownerUid = String(eventData.ownerUid || "").trim();
  if (!ownerUid) throw new HttpsError("failed-precondition", "El evento no tiene organizador.");

  const status = String(eventData.status || "draft").toLowerCase();
  if (!LIVE_STATES.has(status)) {
    throw new HttpsError("failed-precondition", "Live V2 solo se prepara desde PREPARADO.");
  }

  const membersSnap = await eventRef.collection("members").get();
  const members = [];
  membersSnap.forEach(docSnap => {
    const row = docSnap.data() || {};
    const uid = String(row.uid || docSnap.id || "").trim();
    if (!uid) return;
    members.push({
      uid,
      status: String(row.status || "active").toLowerCase(),
      username: String(row.username || "").slice(0, 40),
      displayName: String(row.displayName || row.name || "").slice(0, 120),
      email: String(row.email || "").slice(0, 180),
      ...memberRouteSummary(row)
    });
  });

  // Completa la identidad desde users/{uid}. Miembros creados en fases
  // anteriores podían tener solo uid/email y el monitor acababa mostrando el UID.
  if (members.length) {
    const refs = members.map(member => db.collection("users").doc(member.uid));
    const profiles = await db.getAll(...refs);
    profiles.forEach((profileSnap, index) => {
      if (!profileSnap?.exists) return;
      const profile = profileSnap.data() || {};
      const member = members[index];
      if (!member.username) {
        member.username = String(profile.usernameKey || profile.username || "").replace(/^@/, "").slice(0, 40);
      }
      if (!member.displayName) {
        member.displayName = String(profile.displayName || "").slice(0, 120);
      }
      if (!member.email) {
        member.email = String(profile.email || "").slice(0, 180);
      }
    });
  }

  // Migración H4.2: si un miembro antiguo llegó a PUBLICADO/LIVE sin routeId,
  // se le asigna ahora una plaza real antes de entrar en Live. Los nuevos miembros
  // ya salen asignados directamente desde acceptInvitationV2.
  if ((status === "published" || status === "live") && members.some(row => row.status === "active" && (!row.participantId || !row.routeId))) {
    for (const member of members) {
      if (member.status !== "active" || (member.participantId && member.routeId)) continue;
      const assignment = await ensureMemberRouteAssignment(eventRef, eventData, member.uid, { allowLive: true });
      Object.assign(member, assignment);
    }
  }

  const baseRef = rtdb.ref(`v2/live/${ownerUid}/${eventId}`);
  const currentMembersSnap = await baseRef.child("members").get();
  const currentMembers = currentMembersSnap.exists() ? (currentMembersSnap.val() || {}) : {};
  const currentActiveRunSnap = await baseRef.child("activeRun").get();
  const currentActiveRun = currentActiveRunSnap.exists() ? (currentActiveRunSnap.val() || {}) : {};
  const currentRunId = String(currentActiveRun.runId || "").trim();
  const currentRunActive = Boolean(currentRunId && String(currentActiveRun.status || "") === "active");
  const updates = {
    "meta/accessReadVersion": `${String(membersSnap.readTime.seconds).padStart(12,"0")}:${String(membersSnap.readTime.nanoseconds).padStart(9,"0")}`,
    "meta/ownerUid": ownerUid,
    "meta/eventId": eventId,
    "meta/eventName": String(eventData.eventName || "").slice(0, 140),
    "meta/status": status,
    "meta/schemaVersion": 2,
    "meta/backend": "cloud-functions-v2",
    "meta/updatedAt": Date.now()
  };

  const seen = new Set();
  for (const member of members) {
    seen.add(member.uid);
    updates[`members/${member.uid}`] = {
      uid: member.uid,
      active: member.status === "active",
      status: member.status,
      username: member.username || null,
      displayName: member.displayName || null,
      email: member.email || null,
      participantId: member.participantId || null,
      routeId: member.routeId || null,
      routeDesignIndex: Number(member.routeDesignIndex || 0),
      routeDistanceKm: eventData.courseFormat==="mixed"?null:member.routeDistanceKm ?? null,
      routePositiveM: eventData.courseFormat==="mixed"?null:member.routePositiveM ?? null,
      routeNegativeM: eventData.courseFormat==="mixed"?null:member.routeNegativeM ?? null,
      routeDifficulty: eventData.courseFormat==="mixed"?null:member.routeDifficulty || null,
      routeControlCount: Number(member.routeControlCount || 0),
      routePoints: Array.isArray(member.routePoints) ? member.routePoints : [],
      updatedAt: Date.now()
    };
    // Si la sesión ya está en directo, refresca solo los datos de identidad.
    // No toca estado, online, salida, llegada ni lastSeen.
    if (currentRunActive && member.status === "active") {
      updates[`runs/${currentRunId}/participants/${member.uid}/username`] = member.username || null;
      updates[`runs/${currentRunId}/participants/${member.uid}/displayName`] = member.displayName || null;
      updates[`runs/${currentRunId}/participants/${member.uid}/email`] = member.email || null;
      updates[`runs/${currentRunId}/participants/${member.uid}/participantId`] = member.participantId || null;
      updates[`runs/${currentRunId}/participants/${member.uid}/routeId`] = member.routeId || null;
      updates[`runs/${currentRunId}/participants/${member.uid}/routeDistanceKm`] = member.routeDistanceKm ?? null;
      updates[`runs/${currentRunId}/participants/${member.uid}/routePositiveM`] = member.routePositiveM ?? null;
      updates[`runs/${currentRunId}/participants/${member.uid}/routeDifficulty`] = member.routeDifficulty || null;
      updates[`runs/${currentRunId}/participants/${member.uid}/routeControlCount`] = Number(member.routeControlCount || 0);
      updates[`runs/${currentRunId}/participants/${member.uid}/routePoints`] = Array.isArray(member.routePoints) ? member.routePoints : [];
    }
  }
  for (const uid of Object.keys(currentMembers)) {
    if (!seen.has(uid)) updates[`members/${uid}`] = null;
  }
  if (writeLive) await baseRef.transaction(current=>{
    if(current?.meta?.accessReadVersion&&current.meta.accessReadVersion>updates["meta/accessReadVersion"])return;
    const next=structuredClone(current||{});
    // Reconcile removals against the transaction snapshot, not an earlier RTDB read.
    for(const uid of Object.keys(next.members||{}))if(!seen.has(uid))delete next.members[uid];
    for(const [path,original] of Object.entries(updates)){
      if(path.startsWith("runs/")&&(!currentRunId||current?.activeRun?.runId!==currentRunId||current.activeRun.status!=="active"||current.runs?.[currentRunId]?.meta?.status!=="active"||!current.runs[currentRunId].participants?.[path.split("/")[3]]))continue;
      let value=original;
      if(path==="meta/status"&&current?.activeRun?.runId){
        if(current.activeRun.status==="active")value="live";
        if(current.activeRun.status==="finished")value="finished";
      }
      const parts=path.split("/");let target=next;
      for(const key of parts.slice(0,-1)){
        if(!Object.hasOwn(target,key)||!target[key]||typeof target[key]!=="object")Object.defineProperty(target,key,{value:{},enumerable:true,writable:true,configurable:true});
        target=target[key];
      }
      if(value===null)delete target[parts.at(-1)];else Object.defineProperty(target,parts.at(-1),{value,writable:true,enumerable:true,configurable:true});
    }
    return next;
  });
  return {
    eventRef, eventSnap, eventData, ownerUid, status, members, baseRef, updates,
    activeMembers: members.filter(row => row.status === "active")
  };
}

function newRunId() {
  return `run_${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}


// H4.2/H4.3 · Asignación persistente corredor → plaza → recorrido.
// El diseño publicado ya contiene recorridos y, cuando existen, participantIds Pxx.
// La asignación se realiza en backend para que dos aceptaciones simultáneas no puedan
// quedarse con la misma plaza. Una plaza permanece reservada aunque el corredor sea
// retirado temporalmente del censo.
function normalizeRouteMetric(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function routeControlCount(points) {
  return (Array.isArray(points) ? points : []).filter(value => {
    const key = String(value || "").trim().toUpperCase();
    return key && !["START", "FINISH", "SALIDA", "LLEGADA"].includes(key);
  }).length;
}

function routeSlotPayload(slot) {
  return {
    participantId: String(slot?.participantId || "").slice(0, 80) || null,
    routeId: String(slot?.routeId || "").slice(0, 80) || null,
    routeDesignIndex: Math.max(0, Number(slot?.routeDesignIndex || 0)),
    routeDistanceKm: normalizeRouteMetric(slot?.metrics?.distanceKm),
    routePositiveM: normalizeRouteMetric(slot?.metrics?.positiveM),
    routeNegativeM: normalizeRouteMetric(slot?.metrics?.negativeM),
    routeDifficulty: String(slot?.metrics?.difficulty || "").slice(0, 40) || null,
    routeControlCount: routeControlCount(slot?.points),
    routePoints: Array.isArray(slot?.points) ? slot.points.map(x => String(x || "").slice(0, 80)).filter(Boolean).slice(0, 120) : []
  };
}

async function loadRouteCatalog(eventRef, eventData = {}, tx = null) {
  const routes = eventRef.collection("courses");
  const coursesSnap = await (tx ? tx.get(routes) : routes.get());
  const courses = [];
  coursesSnap.forEach(docSnap => {
    const row = docSnap.data() || {};
    const routeId = String(row.routeId || row.courseId || docSnap.id || "").trim();
    if (!routeId) return;
    courses.push({
      routeId,
      routeDesignIndex: Math.max(0, Number(row.routeDesignIndex || 0)),
      points: Array.isArray(row.points) ? row.points.map(x => String(x || "").trim()).filter(Boolean).slice(0, 120) : [],
      assignedParticipantIds: Array.isArray(row.assignedParticipantIds)
        ? [...new Set(row.assignedParticipantIds.map(x => String(x || "").trim()).filter(Boolean))].slice(0, 500)
        : [],
      metrics: row.metrics && typeof row.metrics === "object" ? {
        distanceKm: normalizeRouteMetric(row.metrics.distanceKm),
        positiveM: normalizeRouteMetric(row.metrics.positiveM),
        negativeM: normalizeRouteMetric(row.metrics.negativeM),
        difficulty: String(row.metrics.difficulty || "").slice(0, 40),
        routeMode: String(row.metrics.routeMode || "").slice(0, 40)
      } : {}
    });
  });
  courses.sort((a, b) => a.routeDesignIndex - b.routeDesignIndex || a.routeId.localeCompare(b.routeId, "es", { numeric: true }));
  if (!courses.length) throw new HttpsError("failed-precondition", "El evento no tiene recorridos publicados.");

  const slots = [];
  const seen = new Set();
  for (const course of courses) {
    for (const rawParticipantId of course.assignedParticipantIds) {
      const participantId = String(rawParticipantId || "").trim();
      if (!participantId || seen.has(participantId)) continue;
      seen.add(participantId);
      slots.push({ participantId, ...course });
    }
  }

  // Compatibilidad con estructuras antiguas: si Firestore no llevaba todavía
  // assignedParticipantIds completos, reconstruimos P01..PN con el mismo reparto
  // round-robin que ya utiliza la recuperación cloud de Orientación.
  const participantCount = Math.max(1, Math.trunc(Number(eventData.participantCount || slots.length || courses.length || 1)));
  for (let i = 0; i < participantCount; i += 1) {
    const participantId = `P${String(i + 1).padStart(2, "0")}`;
    if (seen.has(participantId)) continue;
    const course = courses[i % courses.length];
    seen.add(participantId);
    slots.push({ participantId, ...course });
  }
  slots.sort((a, b) => participantOrder(a.participantId) - participantOrder(b.participantId) || String(a.participantId).localeCompare(String(b.participantId), "es", { numeric: true }));
  return { courses, slots };
}

function memberRouteSummary(member = {}) {
  return {
    participantId: String(member.participantId || member.webParticipantId || "").slice(0, 80) || null,
    routeId: String(member.routeId || member.courseId || "").slice(0, 80) || null,
    routeDesignIndex: Math.max(0, Number(member.routeDesignIndex || 0)),
    routeDistanceKm: normalizeRouteMetric(member.routeDistanceKm),
    routePositiveM: normalizeRouteMetric(member.routePositiveM),
    routeNegativeM: normalizeRouteMetric(member.routeNegativeM),
    routeDifficulty: String(member.routeDifficulty || "").slice(0, 40) || null,
    routeControlCount: Math.max(0, Number(member.routeControlCount || 0)),
    routePoints: Array.isArray(member.routePoints) ? member.routePoints.map(x => String(x || "").slice(0, 80)).filter(Boolean).slice(0, 120) : []
  };
}

async function existingParticipantReservations(eventRef, excludeUid = "", transaction = null) {
  const query = eventRef.collection("members");
  const snap = transaction ? await transaction.get(query) : await query.get();
  const reserved = new Map();
  snap.forEach(docSnap => {
    const uid = String(docSnap.id || "").trim();
    if (excludeUid && uid === excludeUid) return;
    const row = docSnap.data() || {};
    const participantId = String(row.participantId || row.webParticipantId || "").trim();
    if (participantId) reserved.set(participantId, uid);
  });
  return reserved;
}

// F2.37: conservar la identidad de inscripciones antiguas y no apropiarse de
// reservas ajenas. Los miembros/reservas se leen dentro de la misma transacción.
function resolveMemberRouteAssignment(catalog, member, assignments, reserved, uid) {
  let participantId = String(member.participantId || member.webParticipantId || "").trim();
  let routeId = String(member.routeId || member.courseId || "").trim();
  const owned = Object.entries(assignments).filter(([, row]) => row?.uid === uid);
  if (owned.length > 1) {
    throw new HttpsError("failed-precondition", "Tu inscripción tiene varias plazas reservadas. El organizador debe revisar la asignación.");
  }
  if (owned.length === 1) {
    const [savedParticipantId, saved] = owned[0];
    const savedRouteId = String(saved.routeId || "").trim();
    if ((participantId && participantId !== savedParticipantId) || (routeId && savedRouteId && routeId !== savedRouteId)) {
      throw new HttpsError("failed-precondition", "La inscripción y su reserva no coinciden. El organizador debe revisar la asignación.");
    }
    participantId = participantId || savedParticipantId;
    routeId = routeId || savedRouteId;
  }
  const freeForMember = id => !reserved.has(id) && (!assignments[id]?.uid || assignments[id].uid === uid);
  if (participantId) {
    if (!freeForMember(participantId)) {
      throw new HttpsError("failed-precondition", "La plaza de tu inscripción está reservada a otra persona. El organizador debe revisar la asignación.");
    }
    if (!routeId) routeId = catalog.slots.find(slot => slot.participantId === participantId)?.routeId || "";
    const course = catalog.courses.find(row => row.routeId === routeId);
    if (!course) {
      throw new HttpsError("failed-precondition", "No se puede recuperar el recorrido de tu inscripción. El organizador debe revisar la asignación.");
    }
    // Usar los datos del recorrido sin sustituir Pxx por el de otro slot.
    return routeSlotPayload({ ...course, participantId });
  }
  if (routeId && !catalog.courses.some(row => row.routeId === routeId)) {
    throw new HttpsError("failed-precondition", "El recorrido guardado ya no existe. El organizador debe revisar la asignación.");
  }
  const slot = catalog.slots.find(row => (!routeId || row.routeId === routeId) && freeForMember(row.participantId));
  if (!slot) throw new HttpsError("resource-exhausted", "No quedan plazas disponibles para esta inscripción.");
  return routeSlotPayload(slot);
}

async function ensureMemberRouteAssignment(eventRef, eventData, uid, { allowLive = true } = {}) {
  const catalog = await loadRouteCatalog(eventRef, eventData);
  const memberRef = eventRef.collection("members").doc(uid);
  const stateRef = eventRef.collection("system").doc("routeAssignments");

  const result = await db.runTransaction(async tx => {
    const [freshEventSnap, memberSnap, assignmentSnap] = await Promise.all([
      tx.get(eventRef), tx.get(memberRef), tx.get(stateRef)
    ]);
    if (!freshEventSnap.exists) throw new HttpsError("not-found", "El evento no existe.");
    if (!memberSnap.exists) throw new HttpsError("permission-denied", "No estás inscrito en esta carrera.");
    const freshEvent = freshEventSnap.data() || {};
    const status = String(freshEvent.status || "").toLowerCase();
    if (!(status === "published" || (allowLive && status === "live"))) {
      throw new HttpsError("failed-precondition", "El recorrido se asigna cuando el evento está PUBLICADO.");
    }
    const member = memberSnap.data() || {};
    if (String(member.status || "active").toLowerCase() !== "active") {
      throw new HttpsError("failed-precondition", "Tu inscripción no está activa.");
    }

    const stateData = assignmentSnap.exists ? (assignmentSnap.data() || {}) : {};
    const assignments = stateData.assignments && typeof stateData.assignments === "object" ? { ...stateData.assignments } : {};
    const reserved = await existingParticipantReservations(eventRef, uid, tx);
    const summary = resolveMemberRouteAssignment(catalog, member, assignments, reserved, uid);
    assignments[summary.participantId] = { uid, routeId: summary.routeId };
    tx.set(memberRef, {
      ...summary,
      routeAssignedAt: member.routeAssignedAt || FieldValue.serverTimestamp(),
      routeAssignmentSource: member.routeAssignmentSource || "automatic",
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    tx.set(stateRef, { schemaVersion: 1, assignments, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return summary;
  });
  return result;
}

// F2.36: autorizar también los reintentos antes de revelar datos de la invitación.
// La coincidencia por correo solo es válida si Firebase lo ha verificado.
function assertInvitationRecipient(identity, invite) {
  const uid = String(identity.uid || "").trim();
  const tokenEmail = String(identity.token.email || "").trim().toLowerCase();
  const targetUid = String(invite.targetUid || "").trim();
  const targetEmail = String(invite.targetEmail || "").trim().toLowerCase();
  const uidMatches = Boolean(targetUid && targetUid === uid);
  const emailMatches = Boolean(identity.token.email_verified === true && tokenEmail && targetEmail && tokenEmail === targetEmail);
  if (!uidMatches && !emailMatches) {
    throw new HttpsError("permission-denied", "La invitación no corresponde a esta cuenta.");
  }
  return { uidMatches };
}

async function appendInvitationAudit(action, actorUid, extra) {
  try {
    await appendAudit(action, actorUid, actorUid, extra);
  } catch (error) {
    // La operación principal ya está confirmada: no devolver un falso fallo.
    console.error("[MILITOPO invitation audit]", { action, eventId: extra.eventId, invitationId: extra.invitationId, code: error?.code || null });
  }
}

// Direct invitations and shared links reserve the same slots under the same lock.
async function assignInvitedRunner({tx, eventRef, memberRef, stateRef, assignmentSnap,
  catalog, member, memberSnap, uid, profile, tokenEmail, invite, invitationId}) {
  const stateData = assignmentSnap.exists ? (assignmentSnap.data() || {}) : {};
  const assignments = stateData.assignments && typeof stateData.assignments === "object" ? { ...stateData.assignments } : {};
  const reserved = await existingParticipantReservations(eventRef, uid, tx);
  const summary = resolveMemberRouteAssignment(catalog, member, assignments, reserved, uid);

  assignments[summary.participantId] = { uid, routeId: summary.routeId };
  const memberPayload = {
    uid,
    email: tokenEmail || String(profile.email || "").slice(0, 180) || null,
    username: String(profile.usernameKey || profile.username || invite.targetUsername || "").replace(/^@/, "").slice(0, 40) || null,
    displayName: String(profile.displayName || invite.targetDisplayName || "").slice(0, 120) || null,
    role: "runner",
    status: "active",
    invitationId,
    ...summary,
    routeAssignedAt: member.routeAssignedAt || FieldValue.serverTimestamp(),
    routeAssignmentSource: member.routeAssignmentSource || "automatic",
    updatedAt: FieldValue.serverTimestamp()
  };
  if (!memberSnap.exists) memberPayload.joinedAt = FieldValue.serverTimestamp();
  tx.set(memberRef, memberPayload, { merge: true });
  tx.set(stateRef, { schemaVersion: 1, assignments, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return summary;
}

const racePlans=require("./race-plan").racePlan({
  db,bucket:()=>getStorage().bucket(),requireVerified,cleanEventId,assertManagerForEvent,loadRouteCatalog,HttpsError
});
exports.orientationRacePlan=onCall({enforceAppCheck:false},racePlans.manage);
exports.orientationPublicPlan=onRequest({invoker:"public"},racePlans.download);

const {createRaceLink} = require("./race-link");
exports.orientationRaceLink = onCall({ enforceAppCheck: false }, createRaceLink({
  db, FieldValue, HttpsError, requireVerified, cleanEventId, assertManagerForEvent,
  loadRouteCatalog, assignInvitedRunner, appendInvitationAudit, removePlan:racePlans.remove
}));

exports.withdrawOrientationEntry=onCall({enforceAppCheck:false},
  require("./withdraw")({db,requireVerified,cleanEventId,HttpsError,FieldValue}));

exports.acceptInvitationV2 = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const uid = String(identity.uid || "").trim();
  const invitationId = String(request.data?.invitationId || "").trim();
  if (!/^[A-Za-z0-9_-]{1,180}$/.test(invitationId)) throw new HttpsError("invalid-argument", "Invitación no válida.");

  const inviteRef = db.collection("invitations").doc(invitationId);
  const initialInviteSnap = await inviteRef.get();
  if (!initialInviteSnap.exists) throw new HttpsError("not-found", "La invitación ya no existe.");
  const initialInvite = initialInviteSnap.data() || {};
  assertInvitationRecipient(identity, initialInvite);
  const eventId = cleanEventId(initialInvite.eventId);
  const eventRef = db.collection("events").doc(eventId);
  const [eventSnap, profileSnap] = await Promise.all([eventRef.get(), db.collection("users").doc(uid).get()]);
  if (!eventSnap.exists) throw new HttpsError("not-found", "La carrera ya no existe.");
  const eventData = eventSnap.data() || {};
  const catalog = await loadRouteCatalog(eventRef, eventData);
  const memberRef = eventRef.collection("members").doc(uid);
  const stateRef = eventRef.collection("system").doc("routeAssignments");
  const profile = profileSnap.exists ? (profileSnap.data() || {}) : {};
  const tokenEmail = String(identity.token.email || "").trim().toLowerCase();

  const assignment = await db.runTransaction(async tx => {
    const [freshInviteSnap, freshEventSnap, memberSnap, assignmentSnap] = await Promise.all([
      tx.get(inviteRef), tx.get(eventRef), tx.get(memberRef), tx.get(stateRef)
    ]);
    if (!freshInviteSnap.exists) throw new HttpsError("not-found", "La invitación ya no existe.");
    if (!freshEventSnap.exists) throw new HttpsError("not-found", "La carrera ya no existe.");
    const invite = freshInviteSnap.data() || {};
    const freshEvent = freshEventSnap.data() || {};
    if (String(invite.eventId || "") !== eventId) throw new HttpsError("failed-precondition", "La invitación no corresponde a este evento.");
    if (String(freshEvent.status || "").toLowerCase() !== "published") {
      throw new HttpsError("failed-precondition", "Solo puedes unirte mientras la carrera está PUBLICADA.");
    }
    const { uidMatches } = assertInvitationRecipient(identity, invite);
    if (invite.targetUid && !uidMatches) throw new HttpsError("permission-denied", "La invitación pertenece a otra cuenta.");
    const inviteStatus = String(invite.status || "pending").toLowerCase();
    if (inviteStatus === "revoked") throw new HttpsError("failed-precondition", "La invitación ha sido revocada.");
    if (!new Set(["pending", "accepted"]).has(inviteStatus)) throw new HttpsError("failed-precondition", "La invitación ya no está disponible.");

    const member = memberSnap.exists ? (memberSnap.data() || {}) : {};
    if (memberSnap.exists && String(member.status || "active").toLowerCase() === "removed") {
      throw new HttpsError("failed-precondition", "El organizador ha retirado temporalmente tu inscripción.");
    }
    if (freshEvent.registrationClosed === true) {
      if (!memberSnap.exists || inviteStatus !== "accepted" || !uidMatches ||
          (member.invitationId && member.invitationId !== invitationId)) {
        throw new HttpsError("failed-precondition", "Las inscripciones están cerradas.");
      }
      return memberRouteSummary(member);
    }
    const summary = await assignInvitedRunner({tx, eventRef, memberRef, stateRef, assignmentSnap,
      catalog, member, memberSnap, uid, profile, tokenEmail, invite, invitationId});
    if (inviteStatus === "pending" || !uidMatches) {
      const inviteUpdate = { status: "accepted", targetUid: uid, acceptedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() };
      tx.set(inviteRef, inviteUpdate, { merge: true });
    }
    return summary;
  });

  await appendInvitationAudit("RUNNER_ROUTE_ASSIGNED", uid, { eventId, invitationId, participantId: assignment.participantId, routeId: assignment.routeId });
  return { ok: true, eventId, eventName: String(eventData.eventName || "Carrera de orientación").slice(0, 140), ...assignment };
});


exports.declineInvitationV2 = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireAuth(request);
  const uid = String(identity.uid || "").trim();
  const invitationId = String(request.data?.invitationId || "").trim();
  if (!/^[A-Za-z0-9_-]{1,180}$/.test(invitationId)) {
    throw new HttpsError("invalid-argument", "Invitación no válida.");
  }

  const inviteRef = db.collection("invitations").doc(invitationId);
  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(inviteRef);
    if (!snap.exists) throw new HttpsError("not-found", "La invitación ya no existe.");

    const invite = snap.data() || {};
    assertInvitationRecipient(identity, invite);
    const status = String(invite.status || "pending").toLowerCase();
    if (status === "declined") {
      return {
        eventId: String(invite.eventId || ""),
        eventName: String(invite.eventName || "Carrera de orientación").slice(0, 140),
        alreadyDeclined: true
      };
    }
    if (status !== "pending") {
      throw new HttpsError("failed-precondition", "Esta invitación ya no está pendiente.");
    }

    tx.set(inviteRef, {
      status: "declined",
      declinedAt: FieldValue.serverTimestamp(),
      declinedBy: uid,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    return {
      eventId: String(invite.eventId || ""),
      eventName: String(invite.eventName || "Carrera de orientación").slice(0, 140),
      alreadyDeclined: false
    };
  });

  await appendInvitationAudit("INVITATION_DECLINED_BY_RUNNER", uid, {
    eventId: result.eventId || null,
    invitationId
  });
  return { ok: true, invitationId, ...result };
});

exports.syncLiveAccess = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  const live = await syncLiveAccessForEvent(identity, eventId);
  const removedMembers = live.members.filter(row => row.status === "removed").length;
  return {
    ok: true,
    eventId,
    ownerUid: live.ownerUid,
    status: live.status,
    activeMembers: live.activeMembers.length,
    removedMembers,
    schemaVersion: 2
  };
});

// F2.4: acknowledge the same initialized run; Firestore is the final gate.
// F2.47: a rejected start is fenced in Firestore before its unused RTDB run is archived.
// A concurrent finalizer reads that same fence, so it cannot publish an archived attempt.
async function archiveRejectedLiveStart(ownerUid, eventId, runId) {
  const base=rtdb.ref(`v2/live/${ownerUid}/${eventId}`),now=Date.now();
  const result=await base.transaction(current=>{
    // An uncached SDK transaction can first receive null. Let the server
    // compare it and retry with its current value instead of aborting locally.
    if(current===null)return null;
    if(!current?.activeRun?.runId)return;
    if(current.activeRun.runId!==runId)return;
    const run=current.runs?.[runId];
    if(!run||run.meta?.status!=="active"||run.meta?.runId!==runId||run.meta?.eventId!==eventId||run.meta?.ownerUid!==ownerUid)return;
    if(Object.values(run.participants||{}).some(p=>p.status!=="not_started"||p.startedAt||p.finishedAt)||Object.keys(run).some(k=>!["meta","participants"].includes(k)))return;
    const next=structuredClone(current);
    next.abortedStarts={...(next.abortedStarts||{}),[runId]:{...next.runs[runId],meta:{...run.meta,status:"aborted",abortedAt:now,reason:"START_REVISION_CHANGED"}}};
    delete next.runs[runId];delete next.activeRun;
    if(next.meta?.activeRunId===runId){next.meta.status="published";delete next.meta.activeRunId;next.meta.updatedAt=now;}
    return next;
  });
  if(!result.committed&&result.snapshot.child("activeRun/runId").val()===runId)throw new HttpsError("failed-precondition","El inicio pendiente contiene datos que requieren revisión. Se conservan y la carrera no se pondrá en directo automáticamente.");
}

async function completeLiveStart(identity, eventRef, eventId, ownerUid, active, meta, recovered) {
  const runId = String(active.runId || "");
  if (!runId || active.status !== "active" || meta.status !== "active" ||
      meta.runId !== runId || meta.eventId !== eventId || meta.ownerUid !== ownerUid) {
    throw new HttpsError("failed-precondition", "La sesión existente no está activa o no coincide con la carrera. No se sustituirán sus datos.");
  }
  const changed = await db.runTransaction(async tx => {
    const snap = await tx.get(eventRef);
    if (!snap.exists) throw new HttpsError("not-found", "El evento no existe.");
    const data = snap.data() || {};
    assertManagerForEvent(identity, data);
    if (String(data.ownerUid || "") !== ownerUid) throw new HttpsError("failed-precondition", "El organizador de la carrera ha cambiado.");
    const status = String(data.status || "").toLowerCase();
    if (status === "live" && data.liveRunId === runId) return false;
    if (status !== "published") throw new HttpsError("failed-precondition", "El estado de la carrera ha cambiado. Actualiza antes de continuar.");
    if(data.rejectedLiveStartRuns?.[runId])return "rejected";
    // The source queries and the final status write belong to ONE Firestore transaction.
    const report=await readLiveStartReadiness(identity,eventId,tx);
    if(!report.ok||!meta.startReadinessRevision||meta.startReadinessRevision!==report.revision||Number(meta.participantCount)!==report.participantCount){
      tx.set(eventRef,{rejectedLiveStartRuns:{...(data.rejectedLiveStartRuns||{}),[runId]:{rejectedAt:FieldValue.serverTimestamp(),reason:"START_REVISION_CHANGED"}}},{merge:true});
      return "rejected";
    }

    tx.set(eventRef, {
      status: "live", classificationVersion: 2, liveRunId: runId, liveBackend: "cloud-functions-v2",
      liveAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return true;
  });
  if(changed==="rejected"){
    await archiveRejectedLiveStart(ownerUid,eventId,runId);
    throw new HttpsError("aborted","Los participantes o el diseño cambiaron durante el inicio. La carrera sigue publicada. Comprueba de nuevo y confirma el inicio; el intento anterior se ha conservado sin iniciar corredores.");
  }
  const participantCount = Number(meta.participantCount || 0);
  if (changed) {
    try { await appendAudit("LIVE_RUN_STARTED", identity.uid, null, { eventId, ownerUid, runId, participantCount, recovered }); }
    catch (error) { console.error("[MILITOPO F2.4] Live iniciado; auditoría no registrada", error); }
  }
  return { ok: true, recovered: recovered || !changed, eventId, ownerUid, runId, status: "live", participantCount };
}

// F2.38: revisión de solo lectura, con una instantánea coherente de Firestore.
async function readLiveStartReadiness(identity, eventId, transaction = null) {
  const eventRef = db.collection("events").doc(eventId);
  const read = async tx => {
    const eventSnap = await tx.get(eventRef);
    if (!eventSnap.exists) throw new HttpsError("not-found", "La carrera no existe.");
    const header = eventSnap.data() || {};
    assertManagerForEvent(identity, header);
    const [membersSnap, coursesSnap, pointsSnap, assignmentsSnap, gridSnap] = await Promise.all([
      tx.get(eventRef.collection("members")), tx.get(eventRef.collection("courses")),
      tx.get(eventRef.collection("checkpoints")), tx.get(eventRef.collection("system").doc("routeAssignments")),
      tx.get(eventRef.collection("system").doc("startGrid"))
    ]);
    const issues = [];
    const add = (code, message) => issues.push({ code, message });
    if (header.status !== "published") add("status", "La carrera debe estar PUBLICADA para iniciar.");
    const design = await managerDesign(tx,eventRef,header);
    for (const message of validatePublishableDesign(design, pointsSnap.docs, coursesSnap.docs)) add("design", message);
    const members = membersSnap.docs.map(snap => ({ ...snap.data(), documentUid: snap.id }));
    const active = members.filter(row => String(row.status || "active").toLowerCase() === "active");
    if (!active.length) add("empty", "No hay participantes activos. Revisa las invitaciones antes de iniciar.");
    const routes = new Map(coursesSnap.docs.map(snap => [snap.id, snap.data() || {}]));
    const occupied = new Map();
    for (const member of members) {
      const id = String(member.participantId || member.webParticipantId || "").trim();
      if (id) occupied.set(id, (occupied.get(id) || 0) + 1);
    }
    const assignments = assignmentsSnap.exists ? (assignmentsSnap.data()?.assignments || {}) : {};
    for (const member of active) {
      const uid = member.documentUid;
      const participantId = String(member.participantId || member.webParticipantId || "").trim();
      const routeId = String(member.routeId || member.courseId || "").trim();
      const label = participantId || String(member.displayName || member.username || "Participante sin asignación").slice(0, 80);
      if (member.uid && member.uid !== uid) add("identity", `${label}: la identidad de la inscripción no coincide.`);
      if (!participantId || !routeId) add("assignment", `${label}: falta participante o recorrido asignado.`);
      if (participantId && occupied.get(participantId) > 1) add("duplicate", `${label}: la plaza aparece en varias inscripciones.`);
      const route = routes.get(routeId);
      if (routeId && !route) add("route", `${label}: el recorrido ${routeId} no existe.`);
      if (route) {
        const actual = Array.isArray(member.routePoints) ? member.routePoints : [];
        const expected = Array.isArray(route.points) ? route.points : [];
        if (JSON.stringify(actual) !== JSON.stringify(expected)) add("route_points", `${label}: los controles asignados no coinciden con el recorrido publicado.`);
      }
      const reservation = assignments[participantId];
      if (reservation && (reservation.uid !== uid || reservation.routeId !== routeId)) add("reservation", `${label}: la reserva de la plaza no coincide con su inscripción.`);
      const owned = Object.entries(assignments).filter(([, value]) => value?.uid === uid);
      if (owned.length > 1 || (owned.length === 1 && owned[0][0] !== participantId)) add("reservation", `${label}: hay reservas contradictorias para esta cuenta.`);
    }
    const docs = [eventSnap, ...membersSnap.docs, ...coursesSnap.docs, ...pointsSnap.docs, assignmentsSnap];
    if(gridSnap.exists && header.punchMethod!=="classic"){
      docs.push(gridSnap);
      const roster=active.map(m=>({uid:m.documentUid,bib:String(m.participantId||m.webParticipantId||""),routeId:String(m.routeId||m.courseId||"")}));
      if(!header.registrationClosed || gridSnap.data().fingerprint!==gridFingerprint(header,roster))
        add("grid","Los turnos no corresponden a los inscritos. Regenera la parrilla antes de iniciar.");
    }
    const versions = docs.map(snap => [snap.ref.path, snap.exists ? publicationStructureVersion(snap.updateTime) : "missing"]).sort((a, b) => a[0].localeCompare(b[0]));
    const revision = createHash("sha256").update(JSON.stringify(versions)).digest("hex");
    return { ok: issues.length === 0, eventId, status: header.status, participantCount: active.length,
      excludedCount: members.length - active.length, routeCount: routes.size,
      issueCount: issues.length, issues: issues.slice(0, 20), revision };
  };
  return transaction ? read(transaction) : db.runTransaction(read);
}

function requireLiveStartReady(report, expectedRevision = "") {
  if (!report.ok) throw new HttpsError("failed-precondition", `Inicio bloqueado: ${report.issues.slice(0, 4).map(row => row.message).join(" ")}`);
  if (expectedRevision && expectedRevision !== report.revision) {
    throw new HttpsError("aborted", "Los participantes o el diseño han cambiado desde la comprobación. Revisa el inicio y confirma de nuevo.");
  }
}

exports.getLiveStartReadiness = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  return readLiveStartReadiness(identity, cleanEventId(request.data?.eventId));
});

exports.startLiveRun = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  const eventRef = db.collection("events").doc(eventId);
  const eventSnap = await eventRef.get();
  if (!eventSnap.exists) throw new HttpsError("not-found", "El evento no existe.");
  const eventData = eventSnap.data() || {};
  assertManagerForEvent(identity, eventData);

  if(eventData.punchMethod==="classic")throw new HttpsError("failed-precondition","Esta carrera se ficha con tarjeta. Descarga el material y registra la salida y la llegada en papel.");
  const ownerUid = String(eventData.ownerUid || "").trim();
  if (!ownerUid) throw new HttpsError("failed-precondition", "El evento no tiene organizador.");
  const baseRef = rtdb.ref(`v2/live/${ownerUid}/${eventId}`);
  const activeSnap = await baseRef.child("activeRun").get();
  const existing = activeSnap.exists() ? (activeSnap.val() || {}) : {};

  const status = String(eventData.status || "").toLowerCase();
  if (!["published", "live"].includes(status)) {
    throw new HttpsError("failed-precondition", "Solo se puede iniciar una carrera PUBLICADA.");
  }
  // Recover a previous RTDB commit without recreating a run or participants.
  if (existing.runId) {
    const metaSnap = await baseRef.child(`runs/${existing.runId}/meta`).get();
    return completeLiveStart(identity, eventRef, eventId, ownerUid, existing, metaSnap.val() || {}, true);
  }
  if (status === "live") throw new HttpsError("failed-precondition", "La carrera figura en directo pero falta su sesión. No se creará otra automáticamente.");
  const expectedRevision = String(request.data?.expectedReadinessRevision || "");
  if (expectedRevision && !/^[a-f0-9]{64}$/.test(expectedRevision)) throw new HttpsError("invalid-argument", "La revisión de inicio no es válida.");
  const readiness = await readLiveStartReadiness(identity, eventId);
  requireLiveStartReady(readiness, expectedRevision);
  // Prepare access in memory: a delayed contender must not overwrite RTDB.
  const live = await syncLiveAccessForEvent(identity, eventId, eventSnap, false);
  // Revalidar tras preparar los accesos, antes de crear la sesión.
  // No representa una transacción global entre Firestore y RTDB.
  const savedGrid=(await eventRef.collection("system").doc("startGrid").get()).data();
  const slots=new Map((savedGrid?.plan?.rows||[]).map(row=>[row.uid,slotFor(savedGrid.plan,row,eventData.timeZone)]));
  const freshReadiness = await readLiveStartReadiness(identity, eventId);
  requireLiveStartReady(freshReadiness, readiness.revision);
  const runId = newRunId();
  const now = Date.now();
  const participants = Object.create(null);
  for (const member of live.activeMembers) {
    if (!member.participantId || !member.routeId) {
      throw new HttpsError("failed-precondition", `El corredor ${member.displayName || member.username || member.uid} no tiene recorrido asignado.`);
    }
    if(savedGrid && !slots.has(member.uid))throw new HttpsError("failed-precondition","Falta un turno. Revisa la parrilla.");
    participants[member.uid] = {
      ...(eventData.courseFormat==="mixed"?{courseFormat:"mixed",...Mixed.summary(mixedBlocks(eventData,member),[])}:{}),
      ...(slots.has(member.uid)?{startSlot:slots.get(member.uid)}:{}),
      uid: member.uid,
      username: member.username || null,
      displayName: member.displayName || null,
      email: member.email || null,
      participantId: member.participantId,
      routeId: member.routeId,
      routeDesignIndex: Number(member.routeDesignIndex || 0),
      routeDistanceKm: eventData.courseFormat==="mixed"?null:member.routeDistanceKm ?? null,
      routePositiveM: eventData.courseFormat==="mixed"?null:member.routePositiveM ?? null,
      routeNegativeM: eventData.courseFormat==="mixed"?null:member.routeNegativeM ?? null,
      routeDifficulty: eventData.courseFormat==="mixed"?null:member.routeDifficulty || null,
      routeControlCount: Number(member.routeControlCount || 0),
      routePoints: Array.isArray(member.routePoints) ? member.routePoints : [],
      status: "not_started",
      online: false,
      startedAt: null,
      finishedAt: null,
      lastSeen: null,
      updatedAt: now
    };
  }

  const updates = { ...live.updates };
  updates[`runs/${runId}/meta`] = {
    runId,
    eventId,
    ownerUid,
    eventName: String(eventData.eventName || "").slice(0, 140),
    status: "active",
    participantCount: live.activeMembers.length,
    startReadinessRevision: freshReadiness.revision,
    startedAt: now,
    finishedAt: null,
    schemaVersion: 2,
    backend: "cloud-functions-v2"
  };
  // El SDK RTDB requiere un objeto con prototipo estándar. El spread conserva
  // las claves propias sin asignarlas mediante setters heredados.
  updates[`runs/${runId}/participants`] = { ...participants };
  updates["activeRun"] = {
    runId,
    status: "active",
    startedAt: now,
    participantCount: live.activeMembers.length,
    updatedAt: now
  };
  updates["meta/status"] = "live";
  updates["meta/activeRunId"] = runId;
  updates["meta/updatedAt"] = now;
  // Atomic first creation. Retry callbacks have no external side effects.
  const result = await baseRef.transaction(current => {
    if (current?.activeRun?.runId || Object.keys(current?.runs || {}).length) return;
    const next = structuredClone(current || {});
    for (const [path, value] of Object.entries(updates)) {
      const parts = path.split("/");
      let target = next;
      for (const part of parts.slice(0, -1)) {
        if (!Object.hasOwn(target, part) || !target[part] || typeof target[part] !== "object") {
          Object.defineProperty(target, part, { value: {}, writable: true, enumerable: true, configurable: true });
        }
        target = target[part];
      }
      if (value === null) delete target[parts.at(-1)];
      else Object.defineProperty(target, parts.at(-1), { value, writable: true, enumerable: true, configurable: true });
    }
    return next;
  });
  const active = result.snapshot.child("activeRun").val() || {};
  const meta = active.runId ? result.snapshot.child(`runs/${active.runId}/meta`).val() || {} : {};
  return completeLiveStart(identity, eventRef, eventId, ownerUid, active, meta, !result.committed);
});


const RESULT_SCHEMA_VERSION = 1;
const RESULT_TRACK_CHUNK_SIZE = 250;

function normalizeTrackPoints(raw) {
  const rows = raw && typeof raw === "object" ? Object.values(raw) : [];
  return rows.map(row => {
    if(row?.lat==null||row?.lng==null||row.lat===""||row.lng==="")return null;
    const lat = Number(row?.lat);
    const lng = Number(row?.lng);
    const accuracy = Math.max(0, Number(row?.accuracy || 0));
    const at = Math.max(0, Number(row?.at || 0));
    const seq = Math.max(0, Number(row?.seq || 0));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(at) || !Number.isFinite(seq)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || at <= 0 || seq <= 0) return null;
    return { lat, lng, accuracy: Math.round(accuracy * 10) / 10, at, seq };
  }).filter(Boolean).sort((a, b) => a.seq - b.seq || a.at - b.at);
}

function haversineMeters(a, b) {
  if (!a || !b) return 0;
  const R = 6371000;
  const rad = Math.PI / 180;
  const p1 = a.lat * rad;
  const p2 = b.lat * rad;
  const dp = (b.lat - a.lat) * rad;
  const dl = (b.lng - a.lng) * rad;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

// H6 · Detección histórica de paso por balizas a partir del track GPS.
// Es una evidencia automática, no una descalificación oficial: un fallo GPS no
// cambia por sí solo el estado FINISHED del corredor. La búsqueda respeta el
// orden del recorrido y guarda también la aproximación mínima a cada control.
const CONTROL_ANALYSIS_VERSION = 4;
const CONTROL_BASE_RADIUS_M = 10;
const CONTROL_MAX_RADIUS_M = 10;
const CONTROL_DISCARD_PENALTY_MS = 15 * 60 * 1000;
const CONTROL_MAX_GPS_ACCURACY_M = 10;

function canonicalControlId(value) {
  const raw = String(value || "").trim();
  const upper = raw.toUpperCase();
  if (["START", "SALIDA", "S"].includes(upper)) return "START";
  if (["FINISH", "LLEGADA", "META", "L"].includes(upper)) return "FINISH";
  return upper;
}

function analyzeControlPasses(points, routePoints, checkpoints, startedAtMs = null, finishedAtMs = null) {
  const track = Array.isArray(points) ? points : [];
  const route = (Array.isArray(routePoints) ? routePoints : []).map(canonicalControlId).filter(Boolean);
  const checkpointMap = new Map();
  for (const row of (Array.isArray(checkpoints) ? checkpoints : [])) {
    const id = canonicalControlId(row?.checkpointId || row?.id);
    const lat = Number(row?.lat);
    const lng = Number(row?.lng ?? row?.lon);
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    checkpointMap.set(id, { checkpointId: id, lat, lng });
  }
  const expectedIds = route.filter(id => !["START", "FINISH"].includes(id));
  if (!expectedIds.length) {
    return {
      version: CONTROL_ANALYSIS_VERSION, method: "gps_sequential_strict_10m_v2",
      expectedCount: 0, detectedCount: 0, missingCount: 0, completionPct: null,
      validation: "unavailable", passes: []
    };
  }

  const startMs = Math.max(0, Number(startedAtMs || 0)) || (track[0]?.at || null);
  const endMs = Math.max(0, Number(finishedAtMs || 0)) || (track[track.length - 1]?.at || null);
  let cursor = 0;
  let previousPassAt = startMs;
  const passes = [];

  for (let order = 0; order < expectedIds.length; order += 1) {
    const checkpointId = expectedIds[order];
    const cp = checkpointMap.get(checkpointId);
    let bestDistanceM = Infinity;
    let bestAccuracyM = null;
    let bestAtMs = null;
    let detected = null;
    let detectedIndex = -1;

    if (cp) {
      for (let i = cursor; i < track.length; i += 1) {
        const point = track[i];
        const d = haversineMeters({ lat: point.lat, lng: point.lng }, cp);
        if (!Number.isFinite(d)) continue;
        const accuracy = Math.max(0, Number(point.accuracy || 0));
        if (d < bestDistanceM) {
          bestDistanceM = d;
          bestAccuracyM = accuracy > 0 ? accuracy : null;
          bestAtMs = Math.max(0, Number(point.at || 0)) || null;
        }
        const allowedRadius = CONTROL_MAX_RADIUS_M;
        const accuracyOk = accuracy > 0 && accuracy <= CONTROL_MAX_GPS_ACCURACY_M;
        if (accuracyOk && d <= allowedRadius) {
          detected = { point, distanceM: d, allowedRadiusM: allowedRadius, accuracyM: accuracy };
          detectedIndex = i;
          break;
        }
      }
    }

    const passedAtMs = detected ? (Math.max(0, Number(detected.point.at || 0)) || null) : null;
    const elapsedMs = passedAtMs && startMs ? Math.max(0, passedAtMs - startMs) : null;
    const splitMs = passedAtMs && previousPassAt ? Math.max(0, passedAtMs - previousPassAt) : null;
    if (detectedIndex >= 0) {
      cursor = detectedIndex + 1;
      previousPassAt = passedAtMs || previousPassAt;
    }
    passes.push({
      order: order + 1, checkpointId, detected: Boolean(detected),
      discarded: false, pending: !detected, state: detected ? "validated" : "pending", penaltyMs: 0,
      passedAtMs, elapsedMs, splitMs,
      distanceM: detected ? Math.round(detected.distanceM * 10) / 10 : null,
      allowedRadiusM: detected ? Math.round(detected.allowedRadiusM * 10) / 10 : null,
      gpsAccuracyM: detected?.accuracyM == null ? null : Math.round(detected.accuracyM * 10) / 10,
      closestDistanceM: Number.isFinite(bestDistanceM) ? Math.round(bestDistanceM * 10) / 10 : null,
      closestAccuracyM: bestAccuracyM == null ? null : Math.round(bestAccuracyM * 10) / 10,
      closestAtMs: bestAtMs,
      checkpointAvailable: Boolean(cp)
    });
  }

  const detectedCount = passes.filter(row => row.detected).length;
  const expectedCount = passes.length;
  const missingCount = expectedCount - detectedCount;
  const completionPct = expectedCount ? Math.round((detectedCount / expectedCount) * 1000) / 10 : null;
  const validation = !track.length ? "unavailable" : missingCount === 0 ? "complete" : detectedCount ? "partial" : "none_detected";
  return {
    version: CONTROL_ANALYSIS_VERSION, method: "gps_sequential_strict_10m_v2",
    baseRadiusM: CONTROL_BASE_RADIUS_M, maxRadiusM: CONTROL_MAX_RADIUS_M, maxGpsAccuracyM: CONTROL_MAX_GPS_ACCURACY_M,
    expectedCount, detectedCount, missingCount, completionPct, validation,
    startedAtMs: startMs, finishedAtMs: endMs, passes
  };
}


function normalizeLiveControlPasses(raw) {
  const rows = raw && typeof raw === "object" ? Object.values(raw) : [];
  return rows.map(row => {
    const order = Math.max(0, Number(row?.order || 0));
    const checkpointId = canonicalControlId(row?.checkpointId);
    const passedAtMs = Math.max(0, Number(row?.passedAtMs || row?.at || 0)) || null;
    if (!order || !checkpointId || !passedAtMs) return null;
    const sourceRaw = String(row?.source || "").toLowerCase();
    const source = ["gps", "qr", "discard"].includes(sourceRaw) ? sourceRaw : "gps";
    return {
      order,
      checkpointId,
      source,
      passedAtMs,
      elapsedMs: row?.elapsedMs == null ? null : Math.max(0, Number(row.elapsedMs || 0)),
      splitMs: row?.splitMs == null ? null : Math.max(0, Number(row.splitMs || 0)),
      distanceM: row?.distanceM == null ? null : Math.max(0, Number(row.distanceM || 0)),
      allowedRadiusM: row?.allowedRadiusM == null ? null : Math.max(0, Number(row.allowedRadiusM || 0)),
      gpsAccuracyM: row?.gpsAccuracyM == null ? null : Math.max(0, Number(row.gpsAccuracyM || 0)),
      receivedAtMs: row?.receivedAtMs == null ? null : Math.max(0, Number(row.receivedAtMs || 0)),
      queuedOffline: Boolean(row?.queuedOffline),
      discarded: source === "discard" || row?.discarded === true,
      penaltyMs: source === "discard" ? CONTROL_DISCARD_PENALTY_MS : 0
    };
  }).filter(Boolean).sort((a, b) => a.order - b.order || a.passedAtMs - b.passedAtMs);
}

function mergeLiveAndTrackControlAnalysis(trackAnalysis, liveProgress) {
  const base = trackAnalysis && typeof trackAnalysis === "object" ? trackAnalysis : {
    version: CONTROL_ANALYSIS_VERSION, method: "gps_sequential_strict_10m_v2",
    expectedCount: 0, detectedCount: 0, missingCount: 0, completionPct: null,
    validation: "unavailable", passes: []
  };
  const livePasses = normalizeLiveControlPasses(liveProgress?.passes);
  if (!livePasses.length) {
    const passes = (Array.isArray(base.passes) ? base.passes : []).map(row => row.detected
      ? { ...row, source: "gps_track_recovery", discarded: false, pending: false, state: "validated", penaltyMs: 0 }
      : { ...row, source: "pending", discarded: false, pending: true, state: "pending", penaltyMs: 0 });
    const trackRecovered = passes.filter(row => row.detected).length;
    return { ...base, passes, sourceCounts: trackRecovered ? { gps_track_recovery: trackRecovered } : {} };
  }

  const byOrder = new Map(livePasses.map(row => [row.order, row]));
  const mergedPasses = (Array.isArray(base.passes) ? base.passes : []).map(row => {
    const live = byOrder.get(Number(row.order || 0));
    if (!live || canonicalControlId(live.checkpointId) !== canonicalControlId(row.checkpointId)) {
      return row.detected
        ? { ...row, source: "gps_track_recovery", discarded: false, pending: false, state: "validated", penaltyMs: 0 }
        : { ...row, source: "pending", discarded: false, pending: true, state: "pending", penaltyMs: 0 };
    }
    return {
      ...row,
      detected: live.source !== "discard",
      discarded: live.source === "discard",
      pending: false,
      state: live.source === "discard" ? "discarded" : "validated",
      penaltyMs: live.source === "discard" ? CONTROL_DISCARD_PENALTY_MS : 0,
      passedAtMs: live.passedAtMs,
      elapsedMs: live.elapsedMs,
      splitMs: live.splitMs,
      distanceM: live.distanceM,
      allowedRadiusM: live.allowedRadiusM,
      gpsAccuracyM: live.gpsAccuracyM,
      source: live.source,
      receivedAtMs: live.receivedAtMs,
      queuedOffline: live.queuedOffline
    };
  });
  const detectedCount = mergedPasses.filter(row => row.detected).length;
  const discardedCount = mergedPasses.filter(row => row.discarded === true || String(row.source || "").toLowerCase() === "discard").length;
  const expectedCount = mergedPasses.length;
  // "Pendiente" significa que el control no fue validado ni descartado.
  // Un descarte ya tiene su propia penalización de +15 min y no puede volver
  // a contarse como pendiente, o se penalizaría dos veces.
  const missingCount = Math.max(0, expectedCount - detectedCount - discardedCount);
  const completionPct = expectedCount ? Math.round((detectedCount / expectedCount) * 1000) / 10 : null;
  const sourceCounts = mergedPasses.reduce((acc, row) => {
    const key = String(row.source || (row.detected ? "gps_track_recovery" : "missing"));
    acc[key] = (acc[key] || 0) + (row.detected ? 1 : 0);
    return acc;
  }, {});
  return {
    ...base,
    method: "live_gps_qr_strict_10m_with_track_recovery_v4",
    expectedCount,
    detectedCount,
    discardedCount,
    missingCount,
    completionPct,
    validation: expectedCount === 0 ? "unavailable" : (missingCount === 0 && discardedCount === 0) ? "complete" : (detectedCount || discardedCount) ? "partial" : "none_detected",
    passes: mergedPasses,
    sourceCounts
  };
}

async function buildRunnerControlPlan(eventRef, member, eventId, eventData = null) {
  const route = (Array.isArray(member?.routePoints) ? member.routePoints : []).map(canonicalControlId).filter(Boolean);
  const expectedIds = route.filter(id => !["START", "FINISH"].includes(id));
  const checkpointsSnap = await eventRef.collection("checkpoints").get();
  const checkpointMap = new Map();
  checkpointsSnap.forEach(docSnap => {
    const row = docSnap.data() || {};
    let checkpointId = canonicalControlId(row.checkpointId || docSnap.id);
    const type = String(row.type || "").toUpperCase();
    if (type === "SALIDA" || type === "START") checkpointId = "START";
    if (type === "LLEGADA" || type === "FINISH" || type === "META") checkpointId = "FINISH";
    const lat = Number(row.lat);
    const lng = Number(row.lng ?? row.lon);
    if (!checkpointId) return;
    checkpointMap.set(checkpointId, {
      checkpointId,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      description: String(row.description || row.desc || "").slice(0, 180) || null
    });
  });
  const finishCp = checkpointMap.get("FINISH") || {};
  const courseFormat=["free","score","mixed"].includes(eventData?.courseFormat)?eventData.courseFormat:"linear";
  if(courseFormat!=="linear" && (!expectedIds.length || new Set(expectedIds).size!==expectedIds.length ||
    !checkpointMap.has("FINISH") || expectedIds.some(id=>!checkpointMap.has(id)))){
    throw new HttpsError("failed-precondition","Revisa las balizas asignadas antes de iniciar.");
  }
  return {
    eventId,
    routeId: String(member?.routeId || member?.courseId || "").slice(0, 80) || null,
    participantId: String(member?.participantId || member?.webParticipantId || "").slice(0, 80) || null,
    mixedBlocks:mixedBlocks(eventData,member), courseFormat, scoreRules:courseFormat==="score"?routeRules(eventData.scoreRules,expectedIds):null, expectedCount: expectedIds.length,
    ...(eventData?.planMask ? {
      planMask: eventData.planMask,
      mapLayer: eventData.mapSelection?.layer || "mapant",
      customMapId: String(eventData.mapSelection?.customMap?.id || ""),
      start: checkpointMap.get("START") || null
    } : {}),
    baseRadiusM: CONTROL_BASE_RADIUS_M,
    maxRadiusM: CONTROL_MAX_RADIUS_M,
    maxGpsAccuracyM: CONTROL_MAX_GPS_ACCURACY_M,
    controls: expectedIds.map((checkpointId, index) => {
      const cp = checkpointMap.get(checkpointId) || {};
      return {
        order: index + 1,
        kind: "control",
        checkpointId,
        lat: cp.lat ?? null,
        lng: cp.lng ?? null,
        description: cp.description || null,
        qrFormat: `ORI|CONTROL|${eventId}|${checkpointId}`
      };
    }),
    finish: {
      order: expectedIds.length + 1,
      kind: "finish",
      checkpointId: "FINISH",
      lat: finishCp.lat ?? null,
      lng: finishCp.lng ?? null,
      description: finishCp.description || "LLEGADA",
      qrFormat: `ORI|CONTROL|${eventId}|FINISH`
    }
  };
}

function resultStatus(participantStatus) {
  const value = String(participantStatus || "not_started").toLowerCase();
  if (value === "finished") return "finished";
  if (value === "racing" || value === "started") return "incomplete";
  return "not_started";
}

// F2.7: stage an immutable track; readers keep the previous revision until commit.
async function stageResultTrackChunks(resultRef, points) {
  const revision = `result_${randomUUID().replace(/-/g, "")}`;
  const chunksRef = resultRef.collection("trackRevisions").doc(revision).collection("chunks");
  for (let offset = 0; offset < points.length; offset += RESULT_TRACK_CHUNK_SIZE * 150) {
    const batch = db.batch();
    const end = Math.min(points.length, offset + RESULT_TRACK_CHUNK_SIZE * 150);
    for (let i = offset; i < end; i += RESULT_TRACK_CHUNK_SIZE) {
      const chunk = points.slice(i, i + RESULT_TRACK_CHUNK_SIZE);
      const index = Math.floor(i / RESULT_TRACK_CHUNK_SIZE);
      batch.set(chunksRef.doc(`chunk_${String(index).padStart(6, "0")}`), {
        index, pointCount: chunk.length,
        firstSeq: chunk[0]?.seq || null, lastSeq: chunk[chunk.length - 1]?.seq || null,
        firstAtMs: chunk[0]?.at || null, lastAtMs: chunk[chunk.length - 1]?.at || null,
        points: chunk, schemaVersion: RESULT_SCHEMA_VERSION,
        updatedAt: FieldValue.serverTimestamp()
      });
    }
    await batch.commit();
  }
  return revision;
}


// F2.16: la verificación F2.12 comparaba estado/salida/llegada, pero no
// los controles. Una baliza o descarte confirmado mientras se calcula el
// resultado cambia penalizaciones sin cambiar esos tres campos. La huella
// representa todo el nodo de progreso (también ausencia vs. existencia),
// con orden estable de claves para no confundir relecturas equivalentes.
function stableControlSnapshot(value) {
  if (Array.isArray(value)) return value.map(stableControlSnapshot);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableControlSnapshot(value[key])]));
  }
  return value;
}
function controlProgressFingerprint(value) {
  return createHash("sha256").update(JSON.stringify(stableControlSnapshot(value))).digest("hex");
}

async function persistRunnerResult({ eventRef, eventData, ownerUid, eventId, baseRef, runId, uid, participant = null, cutoffAt = null, source = "runner_finish" }) {
  const resultRef = eventRef.collection("results").doc(uid);
  const existing = await resultRef.get();
  const previous = existing.exists ? (existing.data() || {}) : {};
  if(previous.resultRevision>0)throw new HttpsError("failed-precondition","Este resultado ya tiene una rectificación oficial. Consulta el histórico.");
  if ((previous.runId && previous.runId !== runId) ||
      Number(previous.trackReconcileLease?.until || 0) > Date.now()) {
    throw new HttpsError("aborted", "El resultado está cambiando. Reintenta cuando termine la sincronización; se conserva el resultado publicado.");
  }
  const participantRef = baseRef.child(`runs/${runId}/participants/${uid}`);
  // F2.8: callers may hold an old participant snapshot; always reread after
  // the result version used by F2.7, and never fall back on missing live data.
  const participantSnap = await participantRef.get();
  if (!participantSnap.exists()) {
    throw new HttpsError("failed-precondition", "No se encuentra la participación actual. Se conserva el resultado publicado.");
  }
  const row = participantSnap.val() || {};
  const currentParticipantState = String(row.status || "not_started").toLowerCase();
  const currentResultState = row.manualFinishIncomplete ? "incomplete" : resultStatus(currentParticipantState);
  if ((previous.status === "finished" && currentResultState !== "finished") ||
      (previous.liveParticipantStatus === "finished" && currentParticipantState !== "finished")) {
    throw new HttpsError("aborted", "La participación no coincide con la llegada ya guardada. Se conserva el resultado publicado; revisa el estado antes de reintentar.");
  }

  const [trackSnap, memberSnap, profileSnap, checkpointsSnap, controlProgressSnap] = await Promise.all([
    baseRef.child(`runs/${runId}/tracks/${uid}`).get(),
    eventRef.collection("members").doc(uid).get(),
    db.collection("users").doc(uid).get(),
    eventRef.collection("checkpoints").get(),
    baseRef.child(`runs/${runId}/controlProgress/${uid}`).get()
  ]);
  const points = normalizeTrackPoints(trackSnap.exists() ? trackSnap.val() : null);
  const member = memberSnap.exists ? (memberSnap.data() || {}) : {};
  const profile = profileSnap.exists ? (profileSnap.data() || {}) : {};
  const checkpoints = [];
  checkpointsSnap.forEach(docSnap => {
    const data = docSnap.data() || {};
    checkpoints.push({
      checkpointId: String(data.checkpointId || docSnap.id || ""),
      lat: Number(data.lat),
      lng: Number(data.lng ?? data.lon)
    });
  });

  const participantState = String(row.status || "not_started").toLowerCase();
  const finalStatus = row.manualFinishIncomplete ? "incomplete" : resultStatus(participantState);
  const startedAtMs = Math.max(0, Number(row.startedAt || 0)) || null;
  let finishedAtMs = Math.max(0, Number(row.finishedAt || 0)) || null;
  if (!finishedAtMs && finalStatus === "incomplete" && cutoffAt) finishedAtMs = Math.max(0, Number(cutoffAt || 0)) || null;
  const durationMs = startedAtMs && finishedAtMs ? Math.max(0, finishedAtMs - startedAtMs) : null;
  const routePoints = Array.isArray(member.routePoints) ? member.routePoints.map(x => String(x || "").slice(0, 80)).filter(Boolean).slice(0, 120) : [];
  const free=["free","score","mixed"].includes(eventData.courseFormat);
  // En orden libre el diario confirmado determina los parciales. Un track cercano
  // a una baliza pendiente no equivale a un fichaje.
  const visited=free?normalizeLiveControlPasses(controlProgressSnap.val()?.passes).map(p=>p.checkpointId):[];
  const seen=new Set(["START","FINISH",...visited]);
  const actualRoute=free?["START",...visited,...routePoints.filter(id=>!seen.has(id)),"FINISH"]:routePoints;
  const trackControlAnalysis = analyzeControlPasses(free?[]:points, actualRoute, checkpoints, startedAtMs, finishedAtMs);
  const controlProgressRaw = controlProgressSnap.exists() ? controlProgressSnap.val() : null;
  const controlProgressHash = controlProgressFingerprint(controlProgressRaw);
  const controlProgress = controlProgressRaw && typeof controlProgressRaw === "object" ? controlProgressRaw : {};
  const controlAnalysis = mergeLiveAndTrackControlAnalysis(trackControlAnalysis, controlProgress);
  const liveControlRows = controlProgress?.passes && typeof controlProgress.passes === "object" ? Object.values(controlProgress.passes) : [];
  const discardedControls = liveControlRows.filter(row => String(row?.source || "").toLowerCase() === "discard" || row?.discarded === true).map(row => ({ checkpointId: canonicalControlId(row?.checkpointId), discardedAtMs: Math.max(0, Number(row?.passedAtMs || 0)) || null, order: Math.max(0, Number(row?.order || 0)), penaltyMs: CONTROL_DISCARD_PENALTY_MS })).filter(row => row.checkpointId);
  const discardedControlCount = discardedControls.length;
  // Penalización oficial: +15 min por control descartado y, al finalizar,
  // +15 min por cada control que haya quedado pendiente. Los descartados
  // no se cuentan de nuevo como pendientes.
  const liveCompletedForPenalty = Math.min(Math.max(0, Number(controlAnalysis.expectedCount || 0)), Math.max(0, Number(controlProgress.completedCount || 0)));
  const pendingControlCount = eventData.courseFormat==="score" || finalStatus === "not_started" ? 0 : (controlProgressSnap.exists() && controlProgress.finalizationCreatedFromMissing !== true
    ? Math.max(0, Math.max(0, Number(controlAnalysis.expectedCount || 0)) - liveCompletedForPenalty)
    : Math.max(0, Number(controlAnalysis.missingCount || 0)));
  const penalizedControlCount = discardedControlCount + pendingControlCount;
  const penaltyMs = penalizedControlCount * CONTROL_DISCARD_PENALTY_MS;
  const officialDurationMs = durationMs == null || ((eventData.classificationVersion===2 || eventData.courseFormat==="score")&&finalStatus!=="finished") ? null : durationMs + penaltyMs;
  const gpsEvidence=trackEvidence(points,startedAtMs,finishedAtMs);
  const first = points[0] || null;
  const last = points[points.length - 1] || null;

  const result = {
    schemaVersion: RESULT_SCHEMA_VERSION,
    eventId,
    eventName: String(eventData.eventName || "Carrera de orientación").slice(0, 140),
    ownerUid,
    runId,
    runnerUid: uid,
    username: String(profile.usernameKey || profile.username || row.username || "").replace(/^@/, "").slice(0, 40) || null,
    displayName: String(profile.displayName || row.displayName || "").slice(0, 120) || null,
    email: String(profile.email || row.email || "").slice(0, 180) || null,
    membershipStatus: String(member.status || "active").toLowerCase(),
    invitationId: String(member.invitationId || "").slice(0, 160) || null,
    participantId: String(member.participantId || member.webParticipantId || row.participantId || "").slice(0, 80) || null,
    routeId: String(member.routeId || member.courseId || row.routeId || row.courseId || "").slice(0, 80) || null,
    routeDistanceKm: normalizeRouteMetric(member.routeDistanceKm ?? row.routeDistanceKm),
    routePositiveM: normalizeRouteMetric(member.routePositiveM ?? row.routePositiveM),
    routeNegativeM: normalizeRouteMetric(member.routeNegativeM ?? row.routeNegativeM),
    routeDifficulty: String(member.routeDifficulty || row.routeDifficulty || "").slice(0, 40) || null,
    routeControlCount: Math.max(0, Number(member.routeControlCount ?? row.routeControlCount ?? 0)),
    courseFormat:eventData.courseFormat||"linear",routePoints:actualRoute,...(eventData.courseFormat==="mixed"?{mixedBlocks:Mixed.resultBlocks(eventData,member,routePoints.filter(id=>!["START","FINISH"].includes(id)))}:{}),score:eventData.courseFormat==="score"?calculateScore(eventData.scoreRules,routePoints,visited,durationMs):null,
    controlAnalysisVersion: controlAnalysis.version,
    controlDetectionMethod: controlAnalysis.method,
    controlExpectedCount: controlAnalysis.expectedCount,
    controlDetectedCount: controlAnalysis.detectedCount,
    controlMissingCount: controlAnalysis.missingCount,
    controlCompletionPct: controlAnalysis.completionPct,
    controlValidation: eventData.courseFormat==="score"&&finalStatus==="finished"?"complete":controlAnalysis.validation,
    controlPasses: controlAnalysis.passes,
    controlGpsLiveCount: Math.max(0, Number(controlAnalysis.sourceCounts?.gps || 0)),
    controlQrCount: Math.max(0, Number(controlAnalysis.sourceCounts?.qr || 0)),
    controlTrackRecoveryCount: Math.max(0, Number(controlAnalysis.sourceCounts?.gps_track_recovery || 0)),
    discardedControlCount,
    discardedControls,
    pendingControlCount,
    penalizedControlCount,
    penaltyPerControlMs: CONTROL_DISCARD_PENALTY_MS,
    penaltyPerDiscardMs: CONTROL_DISCARD_PENALTY_MS,
    penaltyMs,
    officialDurationMs,
    controlAnalyzedAt: FieldValue.serverTimestamp(),
    arrivalValidated: Boolean(controlProgress.finishValidated),
    arrivalValidatedAtMs: Math.max(0, Number(controlProgress.arrivalAt || controlProgress.finishPass?.passedAtMs || 0)) || null,
    arrivalValidationMethod: String(controlProgress.finishPass?.source || row.arrivalSource || "").slice(0, 20) || null,
    arrivalGpsAccuracyM: controlProgress.finishPass?.gpsAccuracyM == null ? null : Number(controlProgress.finishPass.gpsAccuracyM),
    arrivalDistanceM: controlProgress.finishPass?.distanceM == null ? null : Number(controlProgress.finishPass.distanceM),
    status: finalStatus,
    liveParticipantStatus: participantState,
    startedAtMs,
    finishedAtMs,
    durationMs,
    startedAt: startedAtMs ? new Date(startedAtMs) : null,
    finishedAt: finishedAtMs ? new Date(finishedAtMs) : null,
    // Published together with the result only after all chunks are staged.
    activeTrackRevision: null,
    trackFingerprintSha256: null,
    trackReconciledAt: null,
    trackReconcileLease: null,
    trackPointCount: points.length,
    trackChunkCount: Math.ceil(points.length / RESULT_TRACK_CHUNK_SIZE),
    gpsEvidence, trackDistanceM: gpsEvidence.distanceM ?? 0,
    classificationVersion: eventData.classificationVersion===2?2:1,
    finishReason: row.manualFinishIncomplete?"runner_manual_incomplete":controlProgress.finishValidated?"arrival_validated":null,
    syncWarning: Boolean(row.pendingSyncWarning),
    trackStart: first ? { lat: first.lat, lng: first.lng, at: first.at, seq: first.seq } : null,
    trackEnd: last ? { lat: last.lat, lng: last.lng, at: last.at, seq: last.seq } : null,
    source,
    livePath: `v2/live/${ownerUid}/${eventId}/runs/${runId}`,
    consolidatedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  };
  if (!existing.exists) result.createdAt = FieldValue.serverTimestamp();

  result.activeTrackRevision = await stageResultTrackChunks(resultRef, points);
  await db.runTransaction(async tx => {
    const latest = await tx.get(resultRef);
    if (latest.exists !== existing.exists ||
        (existing.exists && !latest.updateTime.isEqual(existing.updateTime))) {
      throw new HttpsError("aborted", "El resultado cambió durante el guardado. Reintenta; se conserva la versión publicada.");
    }
    tx.set(resultRef, result, { merge: true });
  });
  return {
    uid, runId, runnerUid: uid, status: finalStatus, liveParticipantStatus: participantState,
    startedAtMs, finishedAtMs, controlProgressHash,
    trackPointCount: points.length, durationMs,
    penaltyMs, officialDurationMs, pendingControlCount, discardedControlCount, penalizedControlCount
  };
}

async function consolidateRunResults({ eventRef, eventData, ownerUid, eventId, baseRef, runId, cutoffAt, source }) {
  const participantsSnap = await baseRef.child(`runs/${runId}/participants`).get();
  const participants = participantsSnap.exists() ? (participantsSnap.val() || {}) : {};
  const entries = Object.entries(participants);
  const rows = [];
  const concurrency = 6;
  for (let offset = 0; offset < entries.length; offset += concurrency) {
    const group = entries.slice(offset, offset + concurrency);
    const saved = await Promise.all(group.map(([uid, participant]) => persistRunnerResult({
      eventRef, eventData, ownerUid, eventId, baseRef, runId, uid,
      participant: participant || {}, cutoffAt, source
    })));
    rows.push(...saved);
  }
  const summary = { total: rows.length, finished: 0, incomplete: 0, notStarted: 0 };
  for (const row of rows) {
    if (row.status === "finished") summary.finished += 1;
    else if (row.status === "incomplete") summary.incomplete += 1;
    else summary.notStarted += 1;
  }
  return { rows, summary };
}


// F2.12: the participant snapshot from the start of consolidation may already
// have changed by the time the last result is written. Re-check the complete
// roster and outcome-driving participant fields BEFORE closing the run. This
// catches arrivals/starts that raced consolidation; it is not a cross-DB lock.
async function verifyConsolidatedParticipantStates(baseRef, runId, rows) {
  const [snap, controlsSnap] = await Promise.all([
    baseRef.child(`runs/${runId}/participants`).get(),
    baseRef.child(`runs/${runId}/controlProgress`).get()
  ]);
  assertConsolidatedParticipantStates(
    snap.val() || {}, controlsSnap.val() || {}, runId, rows
  );
}

// F2.48: also used inside the RTDB closing transaction, with its current snapshot.
function assertConsolidatedParticipantStates(current, currentControls, runId, rows) {
  const published = new Map(rows.map(row => [String(row.runnerUid || ""), row]));
  const uids = Object.keys(current);
  if (uids.length !== rows.length || published.size !== rows.length) {
    throw new HttpsError("aborted", "El censo de participantes cambió durante la consolidación. Se conservan los resultados; vuelve a intentar el cierre.");
  }
  for (const uid of uids) {
    const row = current[uid] || {};
    const saved = published.get(uid);
    const liveState = String(row.status || "not_started").toLowerCase();
    const expectedResultState = row.manualFinishIncomplete ? "incomplete" : resultStatus(liveState);
    const startMs = Math.max(0, Number(row.startedAt || 0)) || null;
    const finishMs = Math.max(0, Number(row.finishedAt || 0)) || null;
    // For incomplete racers persistRunnerResult uses the fixed closing cutoff
    // as an artificial finish. Compare the REAL live finish only for finishers.
    if (!saved || saved.runId !== runId || saved.liveParticipantStatus !== liveState ||
        saved.status !== expectedResultState ||
        (Math.max(0, Number(saved.startedAtMs || 0)) || null) !== startMs ||
        (liveState === "finished" &&
          (Math.max(0, Number(saved.finishedAtMs || 0)) || null) !== finishMs)) {
      throw new HttpsError("aborted", "Una salida o llegada cambió mientras se consolidaban los resultados. No se ha confirmado el cierre; reintenta para recalcularla.");
    }
    // F2.16: comprobar también el nodo que aporta QR/GPS, descartes y
    // penalizaciones al resultado. No publicar resultados con controles
    // diferentes a los utilizados al consolidar.
    const liveControls = Object.prototype.hasOwnProperty.call(currentControls, uid) ? currentControls[uid] : null;
    if (!saved.controlProgressHash || saved.controlProgressHash !== controlProgressFingerprint(liveControls)) {
      throw new HttpsError("aborted", "Los controles del corredor cambiaron mientras se consolidaban los resultados. No se ha cerrado la carrera; sincroniza y vuelve a intentarlo.");
    }
  }
}

exports.finishLiveRun = onCall({ enforceAppCheck: false, timeoutSeconds: 300 }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  const eventRef = db.collection("events").doc(eventId);
  const eventSnap = await eventRef.get();
  if (!eventSnap.exists) throw new HttpsError("not-found", "El evento no existe.");
  const eventData = eventSnap.data() || {};
  assertManagerForEvent(identity, eventData);

  const ownerUid = String(eventData.ownerUid || "").trim();
  if (!ownerUid) throw new HttpsError("failed-precondition", "El evento no tiene organizador.");
  const status = String(eventData.status || "draft").toLowerCase();
  if (status === "finished") {
    return { ok: true, recovered: true, eventId, ownerUid, runId: String(eventData.liveRunId || ""), status: "finished" };
  }
  if (status !== "live") throw new HttpsError("failed-precondition", "Solo se puede finalizar un evento EN DIRECTO.");

  const baseRef = rtdb.ref(`v2/live/${ownerUid}/${eventId}`);
  const activeSnap = await baseRef.child("activeRun").get();
  const active = activeSnap.exists() ? (activeSnap.val() || {}) : {};
  const runId = String(eventData.liveRunId || active.runId || "").trim();
  if (!runId) throw new HttpsError("failed-precondition", "No existe una sesión Live V2 activa para este evento.");
  // F2.5: never consolidate one run while closing a different active session.
  if (String(active.runId || "").trim() !== runId) {
    throw new HttpsError("failed-precondition", "La sesión Live no coincide con la carrera. No se han cerrado ni sustituido sus datos.");
  }
  const runMetaSnap = await baseRef.child(`runs/${runId}/meta`).get();
  const runMeta = runMetaSnap.val() || {};
  // Allow the existing retry after RTDB closed but Firestore failed.
  if (runMeta.runId !== runId || runMeta.eventId !== eventId || runMeta.ownerUid !== ownerUid ||
      !["active", "finished"].includes(active.status) ||
      // F2.11: si el proceso cayó tras la transacción de activeRun,
      // permitir recuperar activeRun=finished con runMeta=active del MISMO run.
      !(runMeta.status === active.status || (active.status === "finished" && runMeta.status === "active"))) {
    throw new HttpsError("failed-precondition", "Los datos de la sesión Live no son coherentes. Revisa el estado antes de finalizar; no se han modificado los resultados.");
  }
  const now = Date.now();
  // F2.6: retries share one persisted cutoff, including partial legacy closes.
  const validCutoff = value => Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000;
  const initialCutoff = runMeta.status === "finished" && validCutoff(runMeta.finishedAt) ? runMeta.finishedAt : now;
  const cutoffResult = await baseRef.child(`runs/${runId}/meta/closeCutoffAt`).transaction(current => {
    if (current === null) return initialCutoff;
    if (validCutoff(current)) return current;
    return; // Preserve malformed data for inspection; do not silently replace it.
  });
  const cutoffAt = cutoffResult.snapshot.val();
  if (!cutoffResult.committed || !validCutoff(cutoffAt)) {
    throw new HttpsError("failed-precondition", "No se ha podido confirmar la hora de cierre. No se han consolidado los resultados; revisa el estado antes de reintentar.");
  }

  // H1: antes de cerrar Live, consolida todos los participantes en Firestore.
  // Los que terminaron quedan FINISHED; quien seguía corriendo queda INCOMPLETE;
  // quien no salió queda NOT_STARTED. Así el histórico no depende de RTDB.
  const consolidation = await consolidateRunResults({
    eventRef, eventData, ownerUid, eventId, baseRef, runId,
    cutoffAt,
    source: "event_finish"
  });

  // F2.10: el estado inicial puede quedar obsoleto mientras se consolidan los tracks.
  // Revalidación antes del cierre RTDB (reduce la ventana, sin fingir atomicidad entre BD).
  const [freshEventSnap, freshActiveSnap, freshMetaSnap] = await Promise.all([
    eventRef.get(), baseRef.child("activeRun").get(), baseRef.child(`runs/${runId}/meta`).get()
  ]);
  const freshEvent = freshEventSnap.exists ? (freshEventSnap.data() || {}) : {};
  const freshActive = freshActiveSnap.exists() ? (freshActiveSnap.val() || {}) : {};
  const freshMeta = freshMetaSnap.exists() ? (freshMetaSnap.val() || {}) : {};
  if (!freshEventSnap.exists || String(freshEvent.ownerUid || "") !== ownerUid ||
      String(freshEvent.status || "").toLowerCase() !== "live" ||
      (freshEvent.liveRunId && freshEvent.liveRunId !== runId) ||
      String(freshActive.runId || "") !== runId ||
      !["active", "finished"].includes(String(freshActive.status || "")) ||
      String(freshMeta.runId || "") !== runId ||
      String(freshMeta.eventId || "") !== eventId ||
      String(freshMeta.ownerUid || "") !== ownerUid ||
      !(String(freshMeta.status || "") === String(freshActive.status || "") ||
        (String(freshActive.status || "") === "finished" && String(freshMeta.status || "") === "active"))) {
    throw new HttpsError("aborted", "La carrera o sesión cambió durante la consolidación. No se ha confirmado el cierre; revisa el estado antes de reintentar.");
  }

  // F2.12: detect new/removed participants and late starts/finishes that
  // occurred after an individual result was persisted but before closure.
  await verifyConsolidatedParticipantStates(baseRef, runId, consolidation.rows);

  // F2.48: close activeRun, run metadata and the event summary atomically.
  // The SDK may first call the callback with null when its cache is cold.
  // Returning null lets the server compare/retry; returning undefined would
  // abort locally and incorrectly report that the session changed.
  let closeFailure = "La sesión activa cambió durante el cierre. No se modificó otra sesión; revisa el estado antes de reintentar.";
  const closed = await baseRef.transaction(current => {
    if (current === null) return null;
    const currentActive = current.activeRun || {};
    const currentMeta = current.runs?.[runId]?.meta || {};
    const currentSummary = current.meta || {};
    closeFailure = "La sesión o su hora de cierre cambió. Se conserva lo ya consolidado; revisa el estado antes de reintentar.";
    if (currentActive.runId !== runId ||
        !["active", "finished"].includes(currentActive.status) ||
        currentMeta.runId !== runId || currentMeta.eventId !== eventId ||
        currentMeta.ownerUid !== ownerUid ||
        !(currentMeta.status === currentActive.status ||
          (currentActive.status === "finished" && currentMeta.status === "active")) ||
        Number(currentMeta.closeCutoffAt) !== cutoffAt ||
        (currentActive.status === "finished" && Number(currentActive.finishedAt || 0) > 0 &&
          Number(currentActive.finishedAt) !== cutoffAt) ||
        (currentMeta.status === "finished" && Number(currentMeta.finishedAt || 0) > 0 &&
          Number(currentMeta.finishedAt) !== cutoffAt) ||
        currentSummary.activeRunId !== runId ||
        !["live", "finished"].includes(currentSummary.status)) return;

    // A start, arrival, added participant or control may race the previous
    // verification. Validate the exact snapshot that will be closed.
    try {
      assertConsolidatedParticipantStates(
        current.runs[runId].participants || {},
        current.runs[runId].controlProgress || {}, runId, consolidation.rows
      );
    } catch (error) {
      if (!(error instanceof HttpsError)) throw error;
      closeFailure = error.message;
      return;
    }
    const next = structuredClone(current);
    next.activeRun = { ...currentActive, status: "finished", finishedAt: cutoffAt, updatedAt: now };
    next.runs[runId].meta = {
      ...currentMeta, status: "finished", finishedAt: cutoffAt, updatedAt: now,
      resultsConsolidatedAt: now, resultCount: consolidation.summary.total
    };
    next.meta = { ...currentSummary, status: "finished", updatedAt: now };
    return next;
  }, undefined, false);
  // A truly missing node may commit null. It must never count as a closed run.
  if (!closed.committed || closed.snapshot.child("activeRun/runId").val() !== runId ||
      closed.snapshot.child("activeRun/status").val() !== "finished") {
    throw new HttpsError("aborted", closeFailure);
  }
  // F2.10: nunca devolver un evento archivado, sustituido o cerrado por otro
  // escritor al estado FINISHED usando la copia tomada antes de consolidar.
  const publication = await db.runTransaction(async tx => {
    const latestSnap = await tx.get(eventRef);
    if (!latestSnap.exists) throw new HttpsError("aborted", "El evento desapareció durante el cierre.");
    const latest = latestSnap.data() || {};
    const latestStatus = String(latest.status || "").toLowerCase();
    if (String(latest.ownerUid || "") !== ownerUid ||
        (latest.liveRunId && latest.liveRunId !== runId) ||
        !["live", "finished"].includes(latestStatus)) {
      throw new HttpsError("aborted", "El evento cambió durante el cierre. No se sobrescribe su estado; revisa los datos antes de reintentar.");
    }
    if (latestStatus === "finished") return { alreadyPublished: true };
    tx.set(eventRef, {
      status: "finished",
      finishedAt: new Date(cutoffAt),
      liveRunId: runId,
      resultsConsolidatedAt: FieldValue.serverTimestamp(),
      resultCount: consolidation.summary.total,
      resultFinishedCount: consolidation.summary.finished,
      resultIncompleteCount: consolidation.summary.incomplete,
      resultNotStartedCount: consolidation.summary.notStarted,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return { alreadyPublished: false };
  });
  // F2.17: la carrera y los resultados YA están confirmados. Si falla el log
  // de auditoría, no devolver un error que haga creer al organizador que
  // el cierre falló y le invite a repetir una operación ya completada.
  // Registrar el fallo para diagnóstico; no inventar una auditoría persistida.
  if (!publication.alreadyPublished) {
    try {
      await appendAudit("LIVE_RUN_FINISHED", identity.uid, null, {
        eventId, ownerUid, runId,
        resultCount: consolidation.summary.total,
        finished: consolidation.summary.finished,
        incomplete: consolidation.summary.incomplete,
        notStarted: consolidation.summary.notStarted
      });
    } catch (error) {
      console.error("[MILITOPO F2.17] Carrera finalizada; auditoría no registrada", error);
    }
  }
  return { ok: true, recovered: publication.alreadyPublished, eventId, ownerUid, runId, status: "finished", results: consolidation.summary };
});


// F3B · Transiciones de carrera del corredor desde backend.
async function resolveRunnerLiveContext(identity, eventId, expectedRunId = undefined, managedUid = null) {
  const uid = managedUid ?? String(identity.uid || "").trim();
  const eventRef = db.collection("events").doc(eventId);
  const eventSnap = await eventRef.get();
  if (!eventSnap.exists) throw new HttpsError("not-found", "La carrera no existe.");
  const eventData = eventSnap.data() || {};
  const ownerUid = String(eventData.ownerUid || "").trim();
  if (!ownerUid) throw new HttpsError("failed-precondition", "La carrera no tiene organizador.");

  if (managedUid !== null) assertManagerForEvent(identity, eventData);
  const memberSnap = await eventRef.collection("members").doc(uid).get();
  if (!memberSnap.exists || String(memberSnap.data()?.status || "active").toLowerCase() !== "active") {
    throw new HttpsError("permission-denied", "Tu cuenta no está activa en esta carrera.");
  }
  const member = memberSnap.data() || {};
  if (!member.participantId || !member.routeId) {
    throw new HttpsError("failed-precondition", "Tu inscripción todavía no tiene un recorrido asignado.");
  }
  if (String(eventData.status || "").toLowerCase() !== "live") {
    throw new HttpsError("failed-precondition", "La carrera no está EN DIRECTO.");
  }

  const baseRef = rtdb.ref(`v2/live/${ownerUid}/${eventId}`);
  const activeSnap = await baseRef.child("activeRun").get();
  const active = activeSnap.exists() ? (activeSnap.val() || {}) : {};
  const runId = String(active.runId || eventData.liveRunId || "").trim();
  if (!runId || String(active.status || "") !== "active") {
    throw new HttpsError("failed-precondition", "No existe una sesión Live V2 activa.");
  }
  // Compatible con clientes anteriores; los nuevos fijan la participación esperada.
  if (expectedRunId !== undefined) {
    if (typeof expectedRunId !== "string" || !expectedRunId.trim() || expectedRunId.length > 180) {
      throw new HttpsError("invalid-argument", "Identificador de participación no válido.");
    }
    if (expectedRunId !== runId) {
      throw new HttpsError("failed-precondition", "La sesión activa ha cambiado. Los datos locales siguen asociados a tu participación original.", { reason: "RUN_CHANGED" });
    }
  }
  const participantRef = baseRef.child(`runs/${runId}/participants/${uid}`);
  const participantSnap = await participantRef.get();
  if (!participantSnap.exists()) throw new HttpsError("permission-denied", "No estás incluido en esta sesión Live V2.");
  return { uid, eventId, eventRef, eventData, ownerUid, baseRef, runId, participantRef, participant: participantSnap.val() || {}, member };
}

// Keep the participant subscribed until the transaction has completed.
// A one-shot get() does not retain the RTDB transaction cache.
async function transactExistingParticipant(ref, update) {
  let listener;
  try {
    await new Promise((resolve, reject) => {
      listener = snapshot => {
        if (!snapshot.exists()) {
          reject(new HttpsError("failed-precondition", "La participación ya no está disponible en esta sesión."));
          return;
        }
        resolve();
      };
      ref.on("value", listener, reject);
    });
    return await ref.transaction(current => {
      // Deletion or revocation during the request must never recreate a runner.
      if (current === null || typeof current !== "object") return;
      return update(current);
    }, undefined, false);
  } finally {
    if (listener) ref.off("value", listener);
  }
}

exports.runnerJoinLive = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  const ctx = await resolveRunnerLiveContext(identity, eventId, request.data?.expectedRunId);
  if(ctx.eventData.courseFormat==="mixed"&&request.data?.mixedVersion!==1)
    throw new HttpsError("failed-precondition","Actualiza MILITOPO antes de entrar en una carrera mixta.");
  const profileSnap = await db.collection("users").doc(ctx.uid).get();
  const profile = profileSnap.exists ? (profileSnap.data() || {}) : {};
  const now = Date.now();
  const route = memberRouteSummary(ctx.member);
  if(ctx.eventData.courseFormat==="mixed")Object.assign(route,{routeDistanceKm:null,routePositiveM:null,routeNegativeM:null,routeDifficulty:null});
  const [controlPlan, controlProgressSnap] = await Promise.all([
    buildRunnerControlPlan(ctx.eventRef, ctx.member, eventId, ctx.eventData),
    ctx.baseRef.child(`runs/${ctx.runId}/controlProgress/${ctx.uid}`).get()
  ]);
  const controlProgress = controlProgressSnap.exists() ? (controlProgressSnap.val() || {}) : null;
  // F2.13: a delayed JOIN must not restore a stale RACING status or bring a
  // finished participant back online. Read/decide/write the status atomically.
  const joined = await transactExistingParticipant(ctx.participantRef, current => {
    if (typeof current !== "object") return;
    const state = String(current.status || "not_started").toLowerCase();
    if (state === "finished" || !["not_started", "ready", "racing", "started"].includes(state)) return;
    return {
      ...current,
      uid: ctx.uid,
      displayName: String(profile.displayName || current.displayName || "").slice(0, 120) || null,
      username: String(profile.usernameKey || profile.username || current.username || "").replace(/^@/, "").slice(0, 40) || null,
      email: String(profile.email || current.email || identity.token.email || "").slice(0, 180) || null,
      ...route,
      status: ["racing", "started"].includes(state) ? "racing" : "ready",
      online: true,
      lastSeen: now,
      updatedAt: now
    };
  });
  // FINISHED is returned for the UI, without modifying its presence or times.
  const latest = joined.snapshot.val() || {};
  const status = String(latest.status || "not_started").toLowerCase();
  if ((!joined.committed || !joined.snapshot.exists()) && status !== "finished") {
    throw new HttpsError("aborted", "La participación cambió al conectarte. Se conservan sus datos; vuelve a intentarlo.");
  }
  return { ok: true, eventId, ownerUid: ctx.ownerUid, runId: ctx.runId,
    status: status === "started" ? "racing" : status, ...route, controlPlan, controlProgress };
});

// F2.13: once the organizer has fixed the closing cutoff, new starts and
// arrivals cannot change the official roster. A previously FINISHED runner may
// still recover an already-published result through runnerFinishRace.
async function assertRunAcceptsNewTransitions(ctx) {
  const cutoffSnap = await ctx.baseRef.child(`runs/${ctx.runId}/meta/closeCutoffAt`).get();
  if (cutoffSnap.exists() && cutoffSnap.val() !== null) {
    throw new HttpsError("failed-precondition", "El cierre de esta carrera ya ha comenzado. No se puede iniciar ni registrar una nueva llegada.");
  }
}

const {slotFor,beforeWindow,updateGroup}=require("./live-slots");
exports.liveStartAuthorization = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const { action, expectedRunId, participantUid } = request.data || {};
  const eventId = cleanEventId(request.data?.eventId);
  if(["group","delay"].includes(action)){
    if(typeof expectedRunId!=="string"||!expectedRunId)throw new HttpsError("invalid-argument","Sesión necesaria.");
    const eventRef=db.collection("events").doc(eventId);
    const header=(await eventRef.get()).data()||{};
    assertManagerForEvent(identity,header);
    if(header.status!=="live" || header.liveRunId!==expectedRunId || !header.ownerUid)
      throw new HttpsError("failed-precondition","La sesión ya no está activa.");
    const baseRef=rtdb.ref("v2/live/"+header.ownerUid+"/"+eventId);
    const active=(await baseRef.child("activeRun").get()).val();
    if(active?.runId!==expectedRunId||active.status!=="active")throw new HttpsError("failed-precondition","La salida está cerrada.");
    return updateGroup({eventId,eventData:header,runId:expectedRunId,baseRef},request.data,identity,
      {HttpsError,transactExistingParticipant,assertRunAcceptsNewTransitions});
  }
  if (!["request", "approve"].includes(action) || typeof expectedRunId !== "string" || !expectedRunId.trim()) {
    throw new HttpsError("invalid-argument", "Indica la acción y la sesión en directo.");
  }
  if (action === "approve" && (typeof participantUid !== "string" || !participantUid ||
      participantUid.length > 128 || /[.#$\[\]\/\x00-\x1f\x7f]/.test(participantUid))) {
    throw new HttpsError("invalid-argument", "Corredor no válido.");
  }
  const ctx = await resolveRunnerLiveContext(identity, eventId, expectedRunId, action === "approve" ? participantUid : null);
  await assertRunAcceptsNewTransitions(ctx);
  const now = Date.now();
  let early=false;
  const tx = await transactExistingParticipant(ctx.participantRef, current => {
    early=false;
    if (current.active === false || !["not_started", "ready"].includes(current.status || "not_started")) return;
    if(action==="request" && beforeWindow(current,Date.now(),true)){early=true;return;}
    const existing = current.startAuthorization || {};
    if (existing.status === "approved" || (action === "request" && existing.status === "pending")) return current;
    const authorization = action === "request"
      ? { status: "pending", requestedAt: now }
      : { ...existing, status: "approved", approvedAt: now, approvedBy: identity.uid };
    return { ...current, startAuthorization: authorization };
  });
  if(early)throw new HttpsError("failed-precondition","Todavía no se ha abierto el plazo para pedir la salida.");
  if (!tx.committed) throw new HttpsError("failed-precondition", "La participación ya no está pendiente de salida.");
  return { eventId, runId: ctx.runId, status: tx.snapshot.val().startAuthorization.status };
});

exports.runnerStartRace = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  const ctx = await resolveRunnerLiveContext(identity, eventId, request.data?.expectedRunId);
  if(ctx.eventData.courseFormat==="mixed"&&request.data?.mixedVersion!==1)
    throw new HttpsError("failed-precondition","Actualiza MILITOPO antes de entrar en una carrera mixta.");
  if (!ctx.member?.participantId || !ctx.member?.routeId) throw new HttpsError("failed-precondition", "No puedes iniciar sin un recorrido asignado.");
  // Even an apparently active participation must be re-read transactionally:
  // it might have finished between the context lookup and this request.
  await assertRunAcceptsNewTransitions(ctx);
  const now = Date.now();
  let refused = "";
  let recovered = false;
  const started = await transactExistingParticipant(ctx.participantRef, current => {
    refused = "";
    recovered = false;
    if (typeof current !== "object") { refused = "Participación no encontrada."; return; }
    const state = String(current.status || "not_started").toLowerCase();
    if (state === "finished") { refused = "Este recorrido ya está finalizado."; return; }
    if (["racing", "started"].includes(state)) { recovered = true; return current; }
    if (!["not_started", "ready"].includes(state)) { refused = "Estado de salida no válido."; return; }
    if (beforeWindow(current,now)) { refused="Aún no es tu hora de salida. Comprueba el turno actualizado.";return; }
    if (current.active === false || current.startAuthorization?.status !== "approved") {
      refused = "El organizador todavía no ha autorizado tu salida.";
      return;
    }
    return { ...current, courseFormat:ctx.eventData.courseFormat||"linear", status: "racing", online: true, startedAt: now, lastSeen: now, updatedAt: now };
  });
  if (!started.committed || !started.snapshot.exists()) throw new HttpsError("failed-precondition", refused || "La salida cambió durante el inicio. Vuelve a intentarlo.");
  const startedAt = started.snapshot.val()?.startedAt || null;
  const controlPlan = await buildRunnerControlPlan(ctx.eventRef, ctx.member, eventId, ctx.eventData);
  const controlProgressRef = ctx.baseRef.child(`runs/${ctx.runId}/controlProgress/${ctx.uid}`);
  // Never reset existing QR/GPS progress if a parallel start already created it.
  await controlProgressRef.transaction(current => {
    if (current !== null) return;
    return {
      schemaVersion: 2,
      eventId, runId: ctx.runId, uid: ctx.uid,
      routeId: controlPlan.routeId, participantId: controlPlan.participantId,
      expectedCount: controlPlan.expectedCount, completedCount: 0,
      nextControlId: controlPlan.mixedBlocks?Mixed.summary(controlPlan.mixedBlocks,[]).nextControlId:["free","score"].includes(controlPlan.courseFormat)?null:controlPlan.controls[0]?.checkpointId || "FINISH",
      lastControlId: null, lastControlAt: null,
      finishValidated: false, finishPass: null, arrivalAt: null,
      passes: {}, createdAt: now, updatedAt: now
    };
  }, undefined, false);
  if (recovered) return { ok: true, recovered: true, eventId, runId: ctx.runId, status: "racing", startedAt };
  await appendAudit("RUNNER_STARTED", identity.uid, identity.uid, { eventId, ownerUid: ctx.ownerUid, runId: ctx.runId });
  return { ok: true, eventId, runId: ctx.runId, status: "racing", startedAt };
});




// F2.14: seal the *same* RTDB node used by QR/GPS/discard transactions.
// A pass transaction that committed before this seal is included in the final
// snapshot; one attempted afterwards cannot change the official progress.
async function sealRunnerControlProgress(ctx, controlPlan) {
  const progressRef = ctx.baseRef.child(`runs/${ctx.runId}/controlProgress/${ctx.uid}`);
  const now = Date.now();
  const tx = await progressRef.transaction(current => {
    const progress = current && typeof current === "object" ? current : {};
    if (Number(progress.finalizationSealedAt || 0) > 0) return progress;
    return {
      ...progress,
      schemaVersion: 2,
      eventId: ctx.eventId, runId: ctx.runId, uid: ctx.uid,
      expectedCount: progress.expectedCount ?? controlPlan?.expectedCount ?? 0,
      completedCount: progress.completedCount ?? 0,
      passes: progress.passes || {},
      // A legacy manual finish may have no progress node; keep the original
      // fallback calculation rather than inventing newly missing controls.
      finalizationCreatedFromMissing: progress.finalizationCreatedFromMissing === true || !current,
      finalizationSealedAt: now,
      updatedAt: now
    };
  }, undefined, false);
  if (!tx.committed) {
    throw new HttpsError("aborted", "Los controles están cambiando durante la llegada. Se conservan; vuelve a intentarlo.");
  }
  return tx.snapshot.val() || {};
}

// Do not let a delayed control request change a FINISHED participant's visible
// counters, arrival flag or timestamps. A concurrent finish reads the sealed
// control-progress node instead of relying on this denormalized summary.
async function updateRunningParticipantControlSummary(ctx, fields) {
  const tx = await transactExistingParticipant(ctx.participantRef, current => {
    if (typeof current !== "object" ||
        !["racing", "started"].includes(String(current.status || "").toLowerCase())) return;
    if(fields.courseFormat==="mixed"&&(Number(current.controlCompletedCount||0)>fields.controlCompletedCount||
        (current.arrivalValidated&&!fields.arrivalValidated)))return current;
    return { ...current, ...fields };
  });
  if ((!tx.committed || !tx.snapshot.exists()) && String(tx.snapshot.val()?.status || "").toLowerCase() !== "finished") {
    throw new HttpsError("aborted", "El estado del corredor cambió durante la validación. Se conservan los controles ya recibidos.");
  }
}

async function syncRunnerControlPassBatchInternal(identity, eventId, rawPasses, existingCtx = null, expectedRunId = undefined, loadedPlan = null) {
  const ctx = existingCtx || await resolveRunnerLiveContext(identity, eventId, expectedRunId);
  const current = String(ctx.participant.status || "").toLowerCase();
  if (!["racing", "started"].includes(current)) throw new HttpsError("failed-precondition", "Debes estar EN CARRERA para validar balizas.");

  const plan = loadedPlan || await buildRunnerControlPlan(ctx.eventRef, ctx.member, eventId, ctx.eventData);
  const free = ["free","score","mixed"].includes(plan.courseFormat);
  const mixed=plan.courseFormat==="mixed";
  const batch = Array.isArray(rawPasses) ? rawPasses.slice(0, 200).map(row => ({ ...(row || {}) })).sort((a,b) => Number(a?.order || 9999) - Number(b?.order || 9999)) : [];
  const now = Date.now();
  const startedAt = Math.max(0, Number(ctx.participant.startedAt || 0));
  const progressRef = ctx.baseRef.child(`runs/${ctx.runId}/controlProgress/${ctx.uid}`);
  let transactionError = "";
  const acceptedAttemptIds = [];

  const txResult = await progressRef.transaction(currentValue => {
    transactionError = "";
    acceptedAttemptIds.length = 0; // F2.50: discard speculative callback attempts.
    const progress = currentValue && typeof currentValue === "object" ? { ...currentValue } : {};
    // F2.14: after the finishing transaction sealed progress, only an exact
    // retry of attempts already saved can succeed; no late QR/GPS/discard.
    if (Number(progress.finalizationSealedAt || 0) > 0) {
      const existing = [...Object.values(progress.passes || {}), progress.finishPass].filter(Boolean);
      if (batch.every(row => {
        const id = String(row?.attemptId || "");
        return Boolean(id) && existing.some(saved =>
          String(saved.attemptId || "") === id &&
          canonicalControlId(saved.checkpointId) === canonicalControlId(row.checkpointId) &&
          String(saved.source || "gps").toLowerCase() === String(row.source || "gps").toLowerCase());
      })) return progress;
      transactionError = "La llegada ya está cerrada. No se han borrado los controles pendientes.";
      return;
    }
    const passes = progress.passes && typeof progress.passes === "object" ? { ...progress.passes } : {};
    let completedCount = Math.max(0, Number(progress.completedCount || 0));
    let finishValidated = Boolean(progress.finishValidated);
    let finishPass = progress.finishPass && typeof progress.finishPass === "object" ? { ...progress.finishPass } : null;
    let arrivalAt = Math.max(0, Number(progress.arrivalAt || 0)) || null;
    let lastControlId = progress.lastControlId || null;
    let lastControlAt = Math.max(0, Number(progress.lastControlAt || 0)) || null;
    const seenAttempts = new Set(Object.values(passes).map(row => String(row?.attemptId || "")).filter(Boolean));
    if (finishPass?.attemptId) seenAttempts.add(String(finishPass.attemptId));

    for (const raw of batch) {
      const source = String(raw?.source || "gps").toLowerCase();
      if (!["gps", "qr", "discard"].includes(source)) { transactionError = "Método de validación no válido."; return; }
      const checkpointId = canonicalControlId(raw?.checkpointId);
      if (!checkpointId || checkpointId === "START") { transactionError = "Control no válido."; return; }
      const attemptId = String(raw?.attemptId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 100) || randomUUID().replace(/-/g, "");
      if (mixed && source==="discard"){transactionError="En Mixta no hay descartes.";return;}
      if (free && source==="discard") {transactionError=plan.courseFormat==="score"?"En Score puedes omitir balizas sin descartarlas.":"Todas las balizas son obligatorias en orden libre.";return;}
      if (seenAttempts.has(attemptId)) {
        const saved = [...Object.values(passes), finishPass].filter(Boolean)
          .find(row => String(row.attemptId || "") === attemptId);
        if (!saved || canonicalControlId(saved.checkpointId) !== checkpointId ||
            String(saved.source || "gps").toLowerCase() !== source) {
          transactionError = "El identificador del intento ya pertenece a otra baliza o método. Se conserva el progreso guardado.";
          return;
        }
        continue;
      }

      const isFinish = checkpointId === "FINISH";
      let stage;
      if(mixed){
        stage=Mixed.stage(plan.mixedBlocks,Object.values(passes).map(p=>p.checkpointId));
        if(finishValidated||!stage||!stage.available.includes(checkpointId)){
          transactionError=finishValidated?"La llegada ya está registrada.":isFinish?"Completa todos los bloques antes de la meta.":
            "Baliza repetida o fuera del bloque activo. Pendientes: "+(stage?.available||[]).join(", ");
          return;
        }
      }
      let expected = null;
      if (isFinish) {
        if (finishValidated) { seenAttempts.add(attemptId); continue; }
        if (plan.courseFormat!=="score" && completedCount < plan.expectedCount) {
          transactionError = free?"Faltan balizas obligatorias antes de la llegada.": `La siguiente validación es ${plan.controls[completedCount]?.checkpointId || "LLEGADA"}.`;
          return;
        }
        expected = plan.finish;
      } else {
        const routeIndex = plan.controls.findIndex(row => canonicalControlId(row?.checkpointId) === checkpointId);
        if (routeIndex < 0) { transactionError = "Esta baliza no pertenece a tu recorrido asignado."; return; }

        // H6.6: un diario completo puede reenviar B1 aunque el servidor ya la tenga.
        // Si esa posición ya está consolidada con la misma baliza, la tratamos como
        // idempotente aunque el attemptId local sea distinto y seguimos con B2/B3.
        if(free && Object.values(passes).some(pass=>canonicalControlId(pass.checkpointId)===checkpointId)){
          seenAttempts.add(attemptId);
          continue;
        }
        if(plan.courseFormat==="score"&&finishValidated){transactionError="La llegada ya está registrada.";return;}
        if (!free && routeIndex < completedCount) {
          const stored = passes[`c${String(routeIndex + 1).padStart(3, "0")}`];
          if (canonicalControlId(stored?.checkpointId) === checkpointId) { seenAttempts.add(attemptId); continue; }
          transactionError = `El progreso guardado no coincide con ${checkpointId}.`;
          return;
        }
        if (!free && routeIndex > completedCount) {
          transactionError = `La siguiente validación es ${plan.controls[completedCount]?.checkpointId || "LLEGADA"}.`;
          return;
        }
        expected = plan.controls[routeIndex];
      }

      let passedAtMs = Math.max(0, Number(raw?.passedAtMs || now));
      if (!passedAtMs || passedAtMs > now + 60000 || (startedAt && passedAtMs < startedAt - 60000)) passedAtMs = now;
      if(mixed&&(!Number.isFinite(passedAtMs)||passedAtMs<Math.max(startedAt,lastControlAt||0))){
        transactionError="La hora del fichaje es anterior a la salida o a la última baliza.";return;
      }
      if(plan.courseFormat==="score" && (passedAtMs<startedAt || (isFinish&&Object.values(passes).some(p=>p.passedAtMs>passedAtMs)))){
        transactionError="Hora de fichaje incompatible con la salida o la llegada.";return;
      }
      let distanceM = null;
      let allowedRadiusM = null;
      let gpsAccuracyM = null;
      if (source === "discard") {
        if (isFinish) { transactionError = "La LLEGADA no se puede descartar."; return; }
      } else if (source === "gps") {
        const lat = Number(raw?.lat), lng = Number(raw?.lng), accuracy = Math.max(0, Number(raw?.accuracy || 0));
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(expected?.lat) || !Number.isFinite(expected?.lng)) {
          transactionError = `No hay coordenadas GPS válidas para comprobar ${isFinish ? "la llegada" : "esta baliza"}.`;
          return;
        }
        distanceM = haversineMeters({ lat, lng }, { lat: expected.lat, lng: expected.lng });
        allowedRadiusM = CONTROL_MAX_RADIUS_M;
        gpsAccuracyM = accuracy > 0 ? Math.round(accuracy * 10) / 10 : null;
        if (!(accuracy > 0 && accuracy <= CONTROL_MAX_GPS_ACCURACY_M)) {
          transactionError = `Precisión GPS insuficiente (±${Math.round(accuracy || 0)} m). Para validar por GPS se exige ±10 m o mejor.`;
          return;
        }
        if (!Number.isFinite(distanceM) || distanceM > CONTROL_MAX_RADIUS_M) {
          transactionError = `Debes estar físicamente a 10 metros o menos de ${isFinish ? "la llegada" : "la siguiente baliza"} para validarla por GPS.`;
          return;
        }
      } else {
        const rawQr = String(raw?.qrRaw || "").trim().toUpperCase();
        const expectedQr = `ORI|CONTROL|${eventId}|${checkpointId}`.toUpperCase();
        if (!rawQr || rawQr !== expectedQr) {
          transactionError = `El QR no corresponde a esta carrera y a ${isFinish ? "la llegada" : "esta baliza"}.`;
          return;
        }
      }

      const previous = completedCount > 0 ? passes[`c${String(completedCount).padStart(3, "0")}`] : null;
      const previousAt = Math.max(0, Number(previous?.passedAtMs || startedAt || passedAtMs));
      const commonPass = {
        ...(stage?{block:stage.index,blockType:stage.type}:{}),
        order: isFinish ? plan.expectedCount + 1 : completedCount + 1,
        checkpointId,
        source,
        passedAtMs,
        elapsedMs: startedAt ? Math.max(0, passedAtMs - startedAt) : null,
        splitMs: previousAt ? Math.max(0, passedAtMs - previousAt) : null,
        distanceM: distanceM == null ? null : Math.round(distanceM * 10) / 10,
        allowedRadiusM: allowedRadiusM == null ? null : Math.round(allowedRadiusM * 10) / 10,
        gpsAccuracyM,
        receivedAtMs: now,
        queuedOffline: now - passedAtMs > 15000,
        discarded: source === "discard",
        penaltyMs: source === "discard" ? CONTROL_DISCARD_PENALTY_MS : 0,
        attemptId
      };

      if (isFinish) {
        finishValidated = true;
        finishPass = commonPass;
        arrivalAt = passedAtMs;
        lastControlId = "FINISH";
        lastControlAt = passedAtMs;
      } else {
        const key = `c${String(completedCount + 1).padStart(3, "0")}`;
        passes[key] = commonPass;
        completedCount += 1;
        lastControlId = checkpointId;
        lastControlAt = passedAtMs;
      }
      seenAttempts.add(attemptId);
      acceptedAttemptIds.push(attemptId);
    }

    return {
      ...progress,
      schemaVersion: 2,
      eventId, runId: ctx.runId, uid: ctx.uid,
      routeId: plan.routeId, participantId: plan.participantId,
      expectedCount: plan.expectedCount,
      completedCount,
      nextControlId: mixed?Mixed.summary(plan.mixedBlocks,Object.values(passes).map(p=>p.checkpointId),finishValidated).nextControlId:finishValidated ? null : (completedCount < plan.expectedCount ? (["free","score","mixed"].includes(plan.courseFormat)?null:plan.controls[completedCount]?.checkpointId) : "FINISH"),
      lastControlId,
      lastControlAt,
      finishValidated,
      finishPass,
      arrivalAt,
      passes,
      createdAt: progress.createdAt || now,
      updatedAt: now
    };
  });

  if (!txResult.committed) throw new HttpsError("failed-precondition", transactionError || "No se ha confirmado la sincronización. Conserva los controles pendientes y vuelve a intentarlo.");

  const progressSnap = txResult.snapshot; // Only acknowledge this committed transaction.
  const progress = progressSnap.exists() ? (progressSnap.val() || {}) : {};
  const completedCount = Math.max(0, Number(progress.completedCount || 0));
  const progressPasses = progress.passes && typeof progress.passes === "object" ? Object.values(progress.passes) : [];
  const discardedPasses = progressPasses.filter(row => String(row?.source || "").toLowerCase() === "discard" || row?.discarded === true);
  const discardedControlIds = discardedPasses.map(row => canonicalControlId(row?.checkpointId)).filter(Boolean);
  const discardedControlCount = discardedControlIds.length;
  const controlPenaltyMs = discardedControlCount * CONTROL_DISCARD_PENALTY_MS;
  const commonUpdate = {
    courseFormat:plan.courseFormat,controlExpectedCount: plan.expectedCount,
    ...(plan.courseFormat==="score"?{score:calculateScore(plan.scoreRules,plan.controls.map(c=>c.checkpointId),progressPasses.map(p=>p.checkpointId),progress.arrivalAt?progress.arrivalAt-startedAt:null)}:{}),
    controlCompletedCount: completedCount,
    discardedControlCount,
    discardedControls: discardedControlIds,
    controlPenaltyMs,
    nextControlId: progress.nextControlId ?? (completedCount < plan.expectedCount ? (["free","score","mixed"].includes(plan.courseFormat)?null:plan.controls[completedCount]?.checkpointId) : "FINISH"),
    lastControlId: progress.lastControlId || null,
    lastControlAt: progress.lastControlAt || null,
    updatedAt: now,
    lastSeen: now
  };
  if(mixed)Object.assign(commonUpdate,Mixed.summary(plan.mixedBlocks,progressPasses.map(p=>p.checkpointId),progress.finishValidated));
  if (progress.finishValidated) {
    commonUpdate.arrivalValidated = true;
    commonUpdate.arrivalValidatedAt = Math.max(0, Number(progress.arrivalAt || progress.finishPass?.passedAtMs || now));
    commonUpdate.arrivalSource = String(progress.finishPass?.source || "");
    commonUpdate.nextControlId = null;
  }
  await updateRunningParticipantControlSummary(ctx, commonUpdate);

  if (acceptedAttemptIds.length) {
    await appendAudit("RUNNER_CONTROLS_BATCH_SYNCED", identity.uid, identity.uid, {
      eventId, ownerUid: ctx.ownerUid, runId: ctx.runId,
      acceptedCount: acceptedAttemptIds.length,
      completedCount,
      finishValidated: Boolean(progress.finishValidated)
    });
  }

  // F2.15: confirmar también los reenvíos idempotentes de la cola offline.
  // Nunca confirmar un attemptId solo por coincidir su texto si pertenece
  // a otra baliza o fuente. Derivar del snapshot COMMIT, no del callback de
  // transaction que Firebase puede ejecutar más de una vez.
  const persistedPasses = [...Object.values(progress.passes || {}), progress.finishPass].filter(Boolean);
  const acknowledgedAttemptIds = [...new Set(batch.filter(raw => {
    const attemptId = String(raw?.attemptId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 100);
    return Boolean(attemptId) && persistedPasses.some(saved =>
      String(saved.attemptId || "") === attemptId &&
      canonicalControlId(saved.checkpointId) === canonicalControlId(raw.checkpointId) &&
      String(saved.source || "gps").toLowerCase() === String(raw.source || "gps").toLowerCase());
  }).map(raw => String(raw.attemptId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 100)))];

  return {
    ok: true,
    eventId,
    runId: ctx.runId,
    completedCount,
    expectedCount: plan.expectedCount,
    finishValidated: Boolean(progress.finishValidated),
    arrivalAt: progress.arrivalAt || null,
    nextControlId: progress.nextControlId || null,
    acceptedAttemptIds: acknowledgedAttemptIds,
    progress
  };
}

exports.runnerSyncControlPasses = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  const passes = Array.isArray(request.data?.passes) ? request.data.passes : [];
  return syncRunnerControlPassBatchInternal(identity, eventId, passes, null, request.data?.expectedRunId);
});

exports.runnerRegisterControlPass = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  const ctx = await resolveRunnerLiveContext(identity, eventId, request.data?.expectedRunId);
  const current = String(ctx.participant.status || "").toLowerCase();
  if (!["racing", "started"].includes(current)) throw new HttpsError("failed-precondition", "Debes estar EN CARRERA para validar balizas.");

  const source = String(request.data?.source || "gps").toLowerCase();
  if (!["gps", "qr"].includes(source)) throw new HttpsError("invalid-argument", "Método de validación no válido.");
  const checkpointId = canonicalControlId(request.data?.checkpointId);
  if (!checkpointId || checkpointId === "START") throw new HttpsError("invalid-argument", "Control no válido.");

  const plan = await buildRunnerControlPlan(ctx.eventRef, ctx.member, eventId, ctx.eventData);
  if(["free","score","mixed"].includes(plan.courseFormat)){
    const response=await syncRunnerControlPassBatchInternal(identity,eventId,[request.data],ctx,undefined,plan);
    const saved=checkpointId==="FINISH"?response.progress.finishPass:Object.values(response.progress.passes||{}).find(p=>p.checkpointId===checkpointId);
    return {...response,checkpointId,order:saved.order,pass:saved};
  }
  const isFinish = checkpointId === "FINISH";
  const controlIndex = isFinish ? -1 : plan.controls.findIndex(row => row.checkpointId === checkpointId);
  if (!isFinish && controlIndex < 0) throw new HttpsError("failed-precondition", "Esta baliza no pertenece a tu recorrido asignado.");
  const expectedOrder = isFinish ? plan.expectedCount + 1 : controlIndex + 1;
  const expected = isFinish ? plan.finish : plan.controls[controlIndex];

  const now = Date.now();
  const startedAt = Math.max(0, Number(ctx.participant.startedAt || 0));
  let passedAtMs = Math.max(0, Number(request.data?.passedAtMs || now));
  if (!passedAtMs || passedAtMs > now + 60000 || (startedAt && passedAtMs < startedAt - 60000)) passedAtMs = now;
  const attemptId = String(request.data?.attemptId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 100) || randomUUID().replace(/-/g, "");

  let distanceM = null;
  let allowedRadiusM = null;
  let gpsAccuracyM = null;
  if (source === "gps") {
    const lat = Number(request.data?.lat), lng = Number(request.data?.lng), accuracy = Math.max(0, Number(request.data?.accuracy || 0));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(expected?.lat) || !Number.isFinite(expected?.lng)) {
      throw new HttpsError("failed-precondition", `No hay coordenadas GPS válidas para comprobar ${isFinish ? "la llegada" : "esta baliza"}.`);
    }
    distanceM = haversineMeters({ lat, lng }, { lat: expected.lat, lng: expected.lng });
    allowedRadiusM = CONTROL_MAX_RADIUS_M;
    gpsAccuracyM = accuracy > 0 ? Math.round(accuracy * 10) / 10 : null;
    if (!(accuracy > 0 && accuracy <= CONTROL_MAX_GPS_ACCURACY_M)) {
      throw new HttpsError("failed-precondition", `Precisión GPS insuficiente (±${Math.round(accuracy || 0)} m). Para validar por GPS se exige ±10 m o mejor.`);
    }
    if (!Number.isFinite(distanceM) || distanceM > CONTROL_MAX_RADIUS_M) {
      throw new HttpsError("failed-precondition", `Debes estar físicamente a 10 metros o menos de ${isFinish ? "la llegada" : "la siguiente baliza"} para validarla por GPS.`);
    }
  } else {
    const rawQr = String(request.data?.qrRaw || "").trim().toUpperCase();
    const expectedQr = `ORI|CONTROL|${eventId}|${checkpointId}`.toUpperCase();
    if (!rawQr || rawQr !== expectedQr) throw new HttpsError("invalid-argument", `El QR no corresponde a esta carrera y a ${isFinish ? "la llegada" : "esta baliza"}.`);
  }

  const progressRef = ctx.baseRef.child(`runs/${ctx.runId}/controlProgress/${ctx.uid}`);
  let transactionReason = "";
  const txResult = await progressRef.transaction(currentValue => {
    transactionReason = "";
    const progress = currentValue && typeof currentValue === "object" ? currentValue : {};
    if (Number(progress.finalizationSealedAt || 0) > 0) {
      const existing = [...Object.values(progress.passes || {}), progress.finishPass].filter(Boolean).some(row =>
        String(row.attemptId || "") === attemptId &&
        canonicalControlId(row.checkpointId) === checkpointId &&
        String(row.source || "gps").toLowerCase() === source);
      if (existing) return progress; // exact idempotent retry, without writing.
      transactionReason = "sealed";
      return;
    }
    const passes = progress.passes && typeof progress.passes === "object" ? { ...progress.passes } : {};
    const alreadyNormal = Object.values(passes).find(row => String(row?.attemptId || "") === attemptId);
    const alreadyFinish = String(progress.finishPass?.attemptId || "") === attemptId;
    if (alreadyNormal || alreadyFinish) {
      const saved = alreadyNormal || progress.finishPass;
      if (canonicalControlId(saved.checkpointId) !== checkpointId ||
          String(saved.source || "gps").toLowerCase() !== source) {
        transactionReason = "attempt_conflict";
        return;
      }
      return progress;
    }

    const completedCount = Math.max(0, Number(progress.completedCount || 0));
    if (isFinish) {
      if (completedCount < plan.expectedCount) {
        transactionReason = "out_of_order";
        return;
      }
      if (progress.finishValidated) return progress;
      const previous = completedCount > 0 ? passes[`c${String(completedCount).padStart(3, "0")}`] : null;
      const previousAt = Math.max(0, Number(previous?.passedAtMs || startedAt || passedAtMs));
      const finishPass = {
        order: plan.expectedCount + 1,
        checkpointId: "FINISH",
        source,
        passedAtMs,
        elapsedMs: startedAt ? Math.max(0, passedAtMs - startedAt) : null,
        splitMs: previousAt ? Math.max(0, passedAtMs - previousAt) : null,
        distanceM: distanceM == null ? null : Math.round(distanceM * 10) / 10,
        allowedRadiusM: allowedRadiusM == null ? null : Math.round(allowedRadiusM * 10) / 10,
        gpsAccuracyM,
        receivedAtMs: now,
        queuedOffline: now - passedAtMs > 15000,
        attemptId
      };
      return {
        ...progress,
        schemaVersion: 2,
        eventId, runId: ctx.runId, uid: ctx.uid,
        routeId: plan.routeId, participantId: plan.participantId,
        expectedCount: plan.expectedCount,
        completedCount,
        nextControlId: null,
        lastControlId: "FINISH",
        lastControlAt: passedAtMs,
        finishValidated: true,
        finishPass,
        arrivalAt: passedAtMs,
        createdAt: progress.createdAt || now,
        updatedAt: now
      };
    }

    if (completedCount >= plan.expectedCount) {
      transactionReason = "controls_complete";
      return;
    }
    const next = plan.controls[completedCount];
    if (!next || next.checkpointId !== checkpointId || expectedOrder !== completedCount + 1) {
      transactionReason = "out_of_order";
      return;
    }
    const previous = completedCount > 0 ? passes[`c${String(completedCount).padStart(3, "0")}`] : null;
    const previousAt = Math.max(0, Number(previous?.passedAtMs || startedAt || passedAtMs));
    const pass = {
      order: completedCount + 1,
      checkpointId,
      source,
      passedAtMs,
      elapsedMs: startedAt ? Math.max(0, passedAtMs - startedAt) : null,
      splitMs: previousAt ? Math.max(0, passedAtMs - previousAt) : null,
      distanceM: distanceM == null ? null : Math.round(distanceM * 10) / 10,
      allowedRadiusM: allowedRadiusM == null ? null : Math.round(allowedRadiusM * 10) / 10,
      gpsAccuracyM,
      receivedAtMs: now,
      queuedOffline: now - passedAtMs > 15000,
      attemptId
    };
    const key = `c${String(completedCount + 1).padStart(3, "0")}`;
    passes[key] = pass;
    const newCompleted = completedCount + 1;
    return {
      ...progress,
      schemaVersion: 2,
      eventId, runId: ctx.runId, uid: ctx.uid,
      routeId: plan.routeId, participantId: plan.participantId,
      expectedCount: plan.expectedCount,
      completedCount: newCompleted,
      nextControlId: plan.controls[newCompleted]?.checkpointId || "FINISH",
      lastControlId: checkpointId,
      lastControlAt: passedAtMs,
      finishValidated: Boolean(progress.finishValidated),
      finishPass: progress.finishPass || null,
      passes,
      createdAt: progress.createdAt || now,
      updatedAt: now
    };
  });

  if (!txResult.committed && transactionReason === "attempt_conflict") {
    throw new HttpsError("failed-precondition", "El identificador del intento ya pertenece a otra baliza o método. Se conserva el progreso guardado.");
  }
  if (!txResult.committed && transactionReason === "sealed") {
    throw new HttpsError("failed-precondition", "La llegada ya está cerrada. El nuevo control no se ha registrado.");
  }
  const progressSnap = txResult.committed ? txResult.snapshot : await progressRef.get();
  const progress = progressSnap.exists() ? (progressSnap.val() || {}) : {};
  const passes = normalizeLiveControlPasses(progress.passes);
  const accepted = isFinish
    ? (progress.finishValidated && canonicalControlId(progress.finishPass?.checkpointId) === "FINISH" ? progress.finishPass : null)
    : passes.find(row => row.order === expectedOrder && row.checkpointId === checkpointId);

  if (!accepted) {
    if (transactionReason === "controls_complete" && !isFinish) {
      throw new HttpsError("failed-precondition", "Todas las balizas están validadas. La siguiente validación es LLEGADA.");
    }
    const completed = Math.max(0, Number(progress.completedCount || 0));
    const nextId = completed < plan.expectedCount ? plan.controls[completed]?.checkpointId : "FINISH";
    throw new HttpsError("failed-precondition", `La siguiente validación es ${nextId || "LLEGADA"}.`);
  }

  const completedCount = Math.max(0, Number(progress.completedCount || 0));
  const commonUpdate = {
    courseFormat:plan.courseFormat,controlExpectedCount: plan.expectedCount,
    controlCompletedCount: completedCount,
    nextControlId: progress.nextControlId ?? (completedCount < plan.expectedCount ? (["free","score","mixed"].includes(plan.courseFormat)?null:plan.controls[completedCount]?.checkpointId) : "FINISH"),
    lastControlId: progress.lastControlId || checkpointId,
    lastControlAt: progress.lastControlAt || passedAtMs,
    lastControlSource: accepted?.source || source,
    updatedAt: now,
    lastSeen: now
  };
  if (isFinish) {
    commonUpdate.arrivalValidated = true;
    commonUpdate.arrivalValidatedAt = Math.max(0, Number(progress.arrivalAt || accepted?.passedAtMs || passedAtMs));
    commonUpdate.arrivalSource = String(accepted?.source || source);
    commonUpdate.nextControlId = null;
  }
  await updateRunningParticipantControlSummary(ctx, commonUpdate);

  await appendAudit(isFinish ? "RUNNER_ARRIVAL_VALIDATED" : "RUNNER_CONTROL_PASSED", identity.uid, identity.uid, {
    eventId, ownerUid: ctx.ownerUid, runId: ctx.runId, checkpointId, order: expectedOrder, source: accepted?.source || source
  });

  return {
    ok: true,
    eventId,
    runId: ctx.runId,
    checkpointId,
    order: expectedOrder,
    source: accepted?.source || source,
    completedCount,
    expectedCount: plan.expectedCount,
    nextControlId: progress.nextControlId || null,
    arrivalValidated: Boolean(progress.finishValidated),
    arrivalAt: progress.arrivalAt || null,
    progress
  };
});

exports.runnerFinishRace = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  const ctx = await resolveRunnerLiveContext(identity, eventId, request.data?.expectedRunId);
  const recoverFinished = async () => {
    // F2.13: another FINISH may have committed after our first read. Recovery
    // must use the current participant, never replace the first arrival time.
    const currentSnap = await ctx.participantRef.get();
    const actual = currentSnap.val() || {};
    if (String(actual.status || "").toLowerCase() !== "finished") {
      throw new HttpsError("aborted", "La llegada cambió durante la operación. Se conservan los datos; vuelve a intentarlo.");
    }
    // Also seal legacy completed participants during recovery. This preserves
    // their existing control progress while blocking stale in-flight requests.
    await sealRunnerControlProgress(ctx, null);
    const saved = await persistRunnerResult({
      eventRef: ctx.eventRef,
      eventData: ctx.eventData,
      ownerUid: ctx.ownerUid,
      eventId,
      baseRef: ctx.baseRef,
      runId: ctx.runId,
      uid: ctx.uid,
      participant: actual,
      cutoffAt: actual.finishedAt || Date.now(),
      source: "runner_finish_recovery"
    });
    await ctx.participantRef.update({ online: false });
    return {
      ok: true, recovered: true, eventId, runId: ctx.runId, status: "finished",
      finishedAt: actual.finishedAt || null,
      resultPersisted: true,
      trackPointCount: saved.trackPointCount,
      durationMs: saved.durationMs,
      penaltyMs: saved.penaltyMs,
      officialDurationMs: saved.officialDurationMs,
      pendingControlCount: saved.pendingControlCount,
      discardedControlCount: saved.discardedControlCount
    };
  };
  const ensureFinishOpen = async () => {
    try { await assertRunAcceptsNewTransitions(ctx); }
    catch (error) {
      // Cutoff blocks a NEW finish, not recovery of an existing finish.
      if (error.code !== "failed-precondition") throw error;
      const liveSnap = await ctx.participantRef.get();
      if (String(liveSnap.val()?.status || "").toLowerCase() === "finished") return recoverFinished();
      throw error;
    }
    return null;
  };
  const current = String(ctx.participant.status || "").toLowerCase();
  if (current === "finished") return recoverFinished();
  if (!["racing", "started"].includes(current)) throw new HttpsError("failed-precondition", "Debes iniciar el recorrido antes de finalizarlo.");
  const earlyRecovery = await ensureFinishOpen();
  if (earlyRecovery) return earlyRecovery;

  const plan = await buildRunnerControlPlan(ctx.eventRef, ctx.member, eventId, ctx.eventData);
  const manualFinish = request.data?.manualFinish === true;
  const pendingPasses = Array.isArray(request.data?.pendingPasses) ? request.data.pendingPasses.slice(0, 200) : [];
  let pendingSyncWarning = null;
  if (pendingPasses.length) {
    try { await syncRunnerControlPassBatchInternal(identity, eventId, pendingPasses, ctx); }
    catch (error) {
      pendingSyncWarning = String(error?.message || error || "No se pudieron consolidar algunas balizas pendientes.");
      // F2.15: nunca sellar los controles ni publicar una llegada automática
      // si el servidor no pudo sincronizar el diario offline adjunto.
      // La llegada manual explícita conserva su semántica INCOMPLETE y aviso.
      if (!request.data?.manualFinish) {
        throw new HttpsError("failed-precondition", "No se ha finalizado: quedan controles pendientes sin confirmar. Conecta, sincroniza y vuelve a intentarlo. " + pendingSyncWarning);
      }
    }
  }
  const progressSnap = await ctx.baseRef.child(`runs/${ctx.runId}/controlProgress/${ctx.uid}`).get();
  const preliminaryProgress = progressSnap.exists() ? (progressSnap.val() || {}) : {};
  if (plan?.finish && !preliminaryProgress.finishValidated && !manualFinish) {
    throw new HttpsError("failed-precondition", "Debes validar la LLEGADA por GPS o QR. La carrera se cerrará automáticamente después.");
  }

  // F2.14: the same progress node is now frozen before the participant is
  // marked FINISHED. Read all finish decisions from the sealed snapshot.
  const preSealRecovery = await ensureFinishOpen();
  if (preSealRecovery) return preSealRecovery;
  const progress = await sealRunnerControlProgress(ctx, plan);
  if (plan?.finish && !progress.finishValidated && !manualFinish) {
    throw new HttpsError("aborted", "La validación de llegada cambió al cerrarse. Los controles se conservan; vuelve a intentarlo.");
  }
  const manualFinishIncomplete = manualFinish && !progress.finishValidated;
  const now = Date.now();
  const arrivalAt = Math.max(0, Number(progress.arrivalAt || progress.finishPass?.passedAtMs || 0));
  const startedAt = Math.max(0, Number(ctx.participant.startedAt || 0));
  const finishedAt = arrivalAt && (!startedAt || arrivalAt >= startedAt) && arrivalAt <= now + 60000 ? arrivalAt : now;
  // F2.13: recheck the closing cutoff after validation/sync, then use a
  // participant transaction. Two concurrent finishes must not rewrite the
  // first FINISHED status, arrival time or manual-incomplete decision.
  const lateRecovery = await ensureFinishOpen();
  if (lateRecovery) return lateRecovery;
  let transitionError = "";
  const finishTx = await ctx.participantRef.transaction(latest => {
    transitionError = "";
    if (latest === null) return null;
    if (typeof latest !== "object") { transitionError = "Participación no encontrada."; return; }
    const state = String(latest.status || "").toLowerCase();
    if (state === "finished") return;
    if (!["racing", "started"].includes(state)) { transitionError = "La participación ya no está EN CARRERA."; return; }
    return {
      ...latest,
      status: "finished",
      online: false,
      finishedAt,
      arrivalValidated: Boolean(progress.finishValidated),
      arrivalValidatedAt: arrivalAt || finishedAt,
      arrivalSource: String(progress.finishPass?.source || latest.arrivalSource || ""),
      manualFinish,
      manualFinishIncomplete,
      finishReason: manualFinishIncomplete ? "runner_manual_incomplete" : (manualFinish ? "runner_manual" : "arrival_validated"),
      pendingSyncWarning,
      lastSeen: now,
      updatedAt: now
    };
  }, undefined, false);
  if (!finishTx.committed || !finishTx.snapshot.exists()) {
    if (String(finishTx.snapshot.val()?.status || "").toLowerCase() === "finished") return recoverFinished();
    throw new HttpsError("failed-precondition", transitionError || "El estado del corredor cambió. Se conserva la participación; vuelve a intentarlo.");
  }
  const finishedParticipant = finishTx.snapshot.val() || {};

  const saved = await persistRunnerResult({
    eventRef: ctx.eventRef,
    eventData: ctx.eventData,
    ownerUid: ctx.ownerUid,
    eventId,
    baseRef: ctx.baseRef,
    runId: ctx.runId,
    uid: ctx.uid,
    participant: finishedParticipant,
    cutoffAt: finishedAt,
    source: manualFinish ? "runner_manual_finish" : "runner_finish_after_arrival"
  });

  // Publica también el resumen oficial en RTDB para que Live V2 muestre exactamente
  // los mismos números que Firestore/clasificación, sin recalcular el resultado final.
  await ctx.participantRef.update({
    durationMs: saved.durationMs,
    penaltyMs: saved.penaltyMs,
    officialDurationMs: saved.officialDurationMs,
    pendingControlCount: saved.pendingControlCount,
    discardedControlCount: saved.discardedControlCount,
    penalizedControlCount: saved.penalizedControlCount,
    online: false,
    updatedAt: Date.now()
  });

  await appendAudit("RUNNER_FINISHED", identity.uid, identity.uid, {
    eventId, ownerUid: ctx.ownerUid, runId: ctx.runId,
    trackPointCount: saved.trackPointCount,
    durationMs: saved.durationMs
  });
  return {
    ok: true, eventId, runId: ctx.runId, status: "finished", finishedAt,
    resultPersisted: true,
    resultStatus: saved.status,
    manualFinish,
    manualFinishIncomplete,
    pendingSyncWarning,
    trackPointCount: saved.trackPointCount,
    durationMs: saved.durationMs,
    penaltyMs: saved.penaltyMs,
    officialDurationMs: saved.officialDurationMs,
    pendingControlCount: saved.pendingControlCount,
    discardedControlCount: saved.discardedControlCount
  };
});

// F3A · Contexto Live del corredor autenticado.
// Evita collectionGroup("members"): esa consulta puede necesitar un índice de
// grupo de colecciones y, si falta, Cloud Functions termina devolviendo 500.
// Primero buscamos únicamente eventos activos y después comprobamos el
// documento members/{uid} de cada candidato. Las carreras FINALIZADAS no se
// muestran en "Mis carreras"; quedarán para la futura vista de historial.
function raceDesignCounts(event) {
  return {
    participantCount: event.participantCount ?? null,
    controlCount: event.controlCount ?? null,
    courseSyncedCount: event.courseSyncedCount ?? null,
    controlsPerRoute: event.controlsPerRoute ?? null
  };
}

exports.getRunnerLiveEvents = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const uid = String(identity.uid || "").trim();

  try {
    const wantedStatuses = ["prepared", "published", "live"];
    const snapshots = await Promise.all(
      wantedStatuses.map(status => db.collection("events").where("status", "==", status).limit(200).get())
    );

    const candidates = new Map();
    for (const querySnap of snapshots) {
      querySnap.forEach(eventSnap => candidates.set(eventSnap.id, eventSnap));
    }

    const rows = await Promise.all(Array.from(candidates.values()).map(async eventSnap => {
      const eventId = eventSnap.id;
      const data = eventSnap.data() || {};
      const memberSnap = await eventSnap.ref.collection("members").doc(uid).get();
      if (!memberSnap.exists) return null;

      let memberData = memberSnap.data() || {};
      if (String(memberData.status || "active").toLowerCase() !== "active") return null;

      const status = String(data.status || "draft").toLowerCase();
      const ownerUid = String(data.ownerUid || "").trim();
      if (!ownerUid || !wantedStatuses.includes(status)) return null;

      // H4.2: miembros aceptados antes de esta fase reciben su recorrido al
      // consultar una carrera ya PUBLICADA/EN DIRECTO. Los nuevos se asignan al aceptar.
      if ((status === "published" || status === "live") && (!memberData.participantId || !memberData.routeId)) {
        try {
          const assignment = await ensureMemberRouteAssignment(eventSnap.ref, data, uid, { allowLive: true });
          memberData = { ...memberData, ...assignment };
        } catch (assignmentError) {
          console.error("[MILITOPO getRunnerLiveEvents assignment]", { eventId, uid, message: assignmentError?.message || String(assignmentError) });
          if (assignmentError instanceof HttpsError) throw assignmentError;
          throw new HttpsError("internal", "No se pudo asignar tu recorrido.");
        }
      }

      let activeRun = {};
      // Solo consultamos RTDB si la carrera está realmente EN DIRECTO.
      if (status === "live") {
        const activeSnap = await rtdb.ref(`v2/live/${ownerUid}/${eventId}/activeRun`).get();
        activeRun = activeSnap.exists() ? (activeSnap.val() || {}) : {};
      }

      return {
        eventId,
        eventName: String(data.eventName || "Carrera de orientación").slice(0, 140),
        description: String((data.description) || "").trim().slice(0, 500),
        raceDesign: raceDesignCounts(data),
        punchMethod: data.punchMethod || "mobile",
        registrationClosed:data.registrationClosed===true,
        invitationId:memberData.invitationId||null,
        mixedBlocks:mixedBlocks(data,memberData),
        courseFormat:data.courseFormat||"linear",scoreRules:data.courseFormat==="score"&&memberData.routePoints?.length?routeRules(data.scoreRules,memberData.routePoints):null,
        ownerUid,
        status,
        liveRunId: String(activeRun.runId || data.liveRunId || ""),
        liveStatus: String(activeRun.status || ""),
        participantCount: Math.max(0, Number(activeRun.participantCount || 0)),
        ...memberRouteSummary(memberData),
        ...(data.courseFormat==="mixed"?{routeDistanceKm:null,routePositiveM:null,routeNegativeM:null,routeDifficulty:null}:{})
      };
    }));

    const events = rows.filter(Boolean);
    events.sort((a, b) => {
      const rank = { live: 0, published: 1, prepared: 2 };
      return (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || a.eventName.localeCompare(b.eventName, "es");
    });

    return { ok: true, uid, events };
  } catch (error) {
    console.error("[MILITOPO getRunnerLiveEvents]", {
      uid,
      code: error?.code || null,
      message: error?.message || String(error)
    });
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "No se pudieron consultar tus carreras activas.");
  }
});


// H3 · Histórico permanente del corredor autenticado.
// Consulta Firestore desde backend y devuelve únicamente documentos cuyo runnerUid
// coincide con la cuenta autenticada. RTDB no interviene en esta vista.
exports.getRunnerHistory = onCall({ enforceAppCheck: false }, async request => {
  const identity = requireVerified(request);
  const uid = String(identity.uid || "").trim();
  const requestedLimit = Math.max(1, Math.min(200, Number(request.data?.limit || 100)));

  try {
    // Igual que getRunnerLiveEvents, evitamos depender de índices collectionGroup.
    // Recorremos únicamente estados capaces de contener un resultado H1 y leemos
    // exactamente results/{uid}; así nunca se consultan resultados de otros runners.
    const statuses = ["live", "finished", "archived"];
    const eventSnaps = await Promise.all(
      statuses.map(status => db.collection("events").where("status", "==", status).limit(250).get())
    );
    const events = new Map();
    for (const querySnap of eventSnaps) {
      querySnap.forEach(eventSnap => events.set(eventSnap.id, eventSnap));
    }

    const eventRows = Array.from(events.values());
    const results = [];
    const batchSize = 150;
    for (let offset = 0; offset < eventRows.length; offset += batchSize) {
      const slice = eventRows.slice(offset, offset + batchSize);
      const refs = slice.map(eventSnap => eventSnap.ref.collection("results").doc(uid));
      const resultSnaps = refs.length ? await db.getAll(...refs) : [];
      resultSnaps.forEach((docSnap, index) => {
        if (!docSnap.exists) return;
        const row = docSnap.data() || {};
        if (String(row.runnerUid || uid) !== uid) return;
        const eventSnap = slice[index];
        const eventData = eventSnap?.data() || {};
        const status = String(row.status || "not_started").toLowerCase();
        results.push({
          eventId: String(row.eventId || eventSnap?.id || "").slice(0, 120),
          eventName: String(row.eventName || eventData.eventName || "Carrera de orientación").slice(0, 140),
          description: String((eventData.description ?? row.description) || "").trim().slice(0, 500),
          raceDesign: raceDesignCounts(eventData),
          courseFormat:row.courseFormat||"linear",score:row.score||null,
          classicOutcome:row.classicOutcome||null,routeId:row.routeId||null,resultRevision:row.resultRevision||0,resultsRevision:eventData.resultsRevision||0,
          controlExpectedCount:row.controlExpectedCount??null,controlDetectedCount:row.controlDetectedCount??null,
          eventStatus: String(eventData.status || "").toLowerCase(),
          ownerUid: String(row.ownerUid || eventData.ownerUid || "").slice(0, 160),
          runId: String(row.runId || "").slice(0, 180),
          status: ["finished", "incomplete", "not_started"].includes(status) ? status : "not_started",
          startedAtMs: Math.max(0, Number(row.startedAtMs || 0)) || null,
          finishedAtMs: Math.max(0, Number(row.finishedAtMs || 0)) || null,
          durationMs: row.durationMs == null ? null : Math.max(0, Number(row.durationMs || 0)),
          penaltyMs: Math.max(0, Number(row.penaltyMs || 0)),
          officialDurationMs: h5Duration(row), resultReason:resultReason(row), syncWarning:row.syncWarning===true,
          pendingControlCount: Math.max(0, Number(row.pendingControlCount ?? row.controlMissingCount ?? 0)),
          discardedControlCount: Math.max(0, Number(row.discardedControlCount || 0)),
          trackDistanceM: Math.max(0, Number(row.trackDistanceM || 0)),
          trackPointCount: Math.max(0, Number(row.trackPointCount || 0)),
          trackChunkCount: Math.max(0, Number(row.trackChunkCount || 0)),
          consolidatedAtMs: typeof row.consolidatedAt?.toMillis === "function" ? row.consolidatedAt.toMillis() : null
        });
      });
    }

    results.sort((a, b) => {
      const at = Number(a.finishedAtMs || a.startedAtMs || a.consolidatedAtMs || 0);
      const bt = Number(b.finishedAtMs || b.startedAtMs || b.consolidatedAtMs || 0);
      if (at !== bt) return bt - at;
      return String(a.eventName || "").localeCompare(String(b.eventName || ""), "es");
    });
    if (results.length > requestedLimit) results.length = requestedLimit;

    const summary = results.reduce((acc, row) => {
      acc.total += 1;
      if (row.status === "finished") acc.finished += 1;
      else if (row.status === "incomplete") acc.incomplete += 1;
      else acc.notStarted += 1;
      return acc;
    }, { total: 0, finished: 0, incomplete: 0, notStarted: 0 });

    return { ok: true, uid, results, summary };
  } catch (error) {
    console.error("[MILITOPO getRunnerHistory]", {
      uid,
      code: error?.code || null,
      message: error?.message || String(error)
    });
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "No se pudo consultar tu histórico de carreras.");
  }
});


// H4 · Detalle histórico completo de una participación del corredor autenticado.
// Devuelve solo SU resultado, el track persistente y la cartografía lógica del evento
// necesaria para reconstruir el mapa histórico. RTDB no interviene.
exports.getRunnerResultDetail = onCall({ enforceAppCheck: false, timeoutSeconds: 120, memory: "512MiB" }, async request => {
  const identity = requireVerified(request);
  const uid = String(identity.uid || "").trim();
  const eventId = cleanEventId(request.data?.eventId);

  function timestampMs(value) {
    if (!value) return null;
    if (typeof value.toMillis === "function") return value.toMillis();
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function safeTrackPoint(row) {
    if(row?.lat==null||row?.lng==null||row.lat===""||row.lng==="")return null;
    const lat = Number(row?.lat), lng = Number(row?.lng), at = Number(row?.at), seq = Number(row?.seq);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(at) || !Number.isFinite(seq)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || at <= 0 || seq <= 0) return null;
    const accuracy = Math.max(0, Number(row?.accuracy || 0));
    return { lat, lng, at, seq, accuracy: Math.round(accuracy * 10) / 10 };
  }
  try {
    const eventRef = db.collection("events").doc(eventId);
    const [eventSnap, resultSnap, memberSnap] = await Promise.all([
      eventRef.get(),
      eventRef.collection("results").doc(uid).get(),
      eventRef.collection("members").doc(uid).get()
    ]);
    if (!eventSnap.exists) throw new HttpsError("not-found", "La carrera ya no existe.");
    if (!resultSnap.exists) throw new HttpsError("not-found", "No existe un resultado histórico tuyo para esta carrera.");

    const eventData = eventSnap.data() || {};
    const result = resultSnap.data() || {};
    const member = memberSnap.exists ? (memberSnap.data() || {}) : {};
    if (String(result.runnerUid || uid) !== uid) {
      throw new HttpsError("permission-denied", "Este resultado no pertenece a tu cuenta.");
    }

    const blocks=result.courseFormat==="mixed"?Mixed.resultBlocks(eventData,result,
      (result.routePoints||[]).filter(id=>!["START","FINISH"].includes(id))):null;
    if(result.punchMethod==="classic"){
      const points=Array.isArray(result.routePoints)?result.routePoints:[];
      return {ok:true,event:{eventId,eventName:result.eventName,description:eventData.description||"",status:eventData.status},
        result:{mixedBlocks:blocks,resultRevision:result.resultRevision||0,courseFormat:result.courseFormat||"linear",score:result.score||null,classicOutcome:result.classicOutcome,status:result.status,courseId:result.routeId,participantId:result.participantId,
          durationMs:result.durationMs,officialDurationMs:result.officialDurationMs,startedAtMs:result.startedAtMs,finishedAtMs:result.finishedAtMs,
          controlExpectedCount:points.length,controlDetectedCount:result.controlDetectedCount},
        controlPasses:points.map((checkpointId,i)=>({checkpointId,order:i+1,mark:result.classicMarks?.[i]||"pending"})),track:[]};
    }
    const activeRevision = String(result.activeTrackRevision || "");
    const trackCollection = activeRevision
      ? resultSnap.ref.collection("trackRevisions").doc(activeRevision).collection("chunks")
      : resultSnap.ref.collection("trackChunks");
    const [chunksSnap, checkpointsSnap, coursesSnap] = await Promise.all([
      trackCollection.get(),
      eventRef.collection("checkpoints").get(),
      eventRef.collection("courses").get()
    ]);

    const chunks = [];
    chunksSnap.forEach(docSnap => {
      const data = docSnap.data() || {};
      chunks.push({ index: Math.max(0, Number(data.index || 0)), points: Array.isArray(data.points) ? data.points : [] });
    });
    chunks.sort((a, b) => a.index - b.index);
    const track = [];
    let previousChunk=-1,cut=false;
    for (const chunk of chunks) {
      if(chunk.index!==previousChunk+1||!chunk.points.length)cut=true;
      previousChunk=chunk.index;
      for (const raw of chunk.points) {
        const point = safeTrackPoint(raw);
        if (!point) {cut=true;continue;}
        if(cut||raw.breakBefore)point.breakBefore=true;
        track.push(point);
        cut=false;
      }
    }
    track.sort((a, b) => a.seq - b.seq || a.at - b.at);

    const mapTrack = sampleForMap(track, 6000);
    let accuracyCount = 0, accuracySum = 0, accuracyBest = Infinity, accuracyWorst = 0;
    for (const point of track) {
      const value = Number(point.accuracy || 0);
      if (!Number.isFinite(value) || value <= 0) continue;
      accuracyCount += 1; accuracySum += value;
      if (value < accuracyBest) accuracyBest = value;
      if (value > accuracyWorst) accuracyWorst = value;
    }
    const accuracy = accuracyCount ? {
      averageM: Math.round((accuracySum / accuracyCount) * 10) / 10,
      bestM: Math.round(accuracyBest * 10) / 10,
      worstM: Math.round(accuracyWorst * 10) / 10,
      sampleCount: accuracyCount
    } : { averageM: null, bestM: null, worstM: null, sampleCount: 0 };

    const checkpoints = [];
    checkpointsSnap.forEach(docSnap => {
      const row = docSnap.data() || {};
      const lat = Number(row.lat), lon = Number(row.lon ?? row.lng);
      checkpoints.push({
        checkpointId: String(row.checkpointId || docSnap.id || "").slice(0, 80),
        type: ["SALIDA", "LLEGADA", "BALIZA"].includes(String(row.type || "").toUpperCase()) ? String(row.type).toUpperCase() : "BALIZA",
        description: String(row.description || "").slice(0, 240),
        lat: Number.isFinite(lat) ? lat : null,
        lon: Number.isFinite(lon) ? lon : null,
        elevationM: Number.isFinite(Number(row.elevationM)) ? Number(row.elevationM) : null
      });
    });

    const courses = [];
    coursesSnap.forEach(docSnap => {
      const row = docSnap.data() || {};
      courses.push({
        courseId: String(row.courseId || row.routeId || docSnap.id || "").slice(0, 80),
        points: Array.isArray(row.points) ? row.points.map(x => String(x).slice(0, 80)).slice(0, 120) : [],
        assignedParticipantIds: Array.isArray(row.assignedParticipantIds)
          ? [...new Set(row.assignedParticipantIds.map(x => String(x || "").trim()).filter(Boolean))].slice(0, 300)
          : [],
        metrics: row.metrics && typeof row.metrics === "object" ? {
          distanceKm: Number.isFinite(Number(row.metrics.distanceKm)) ? Number(row.metrics.distanceKm) : null,
          positiveM: Number.isFinite(Number(row.metrics.positiveM)) ? Number(row.metrics.positiveM) : null,
          negativeM: Number.isFinite(Number(row.metrics.negativeM)) ? Number(row.metrics.negativeM) : null,
          difficulty: String(row.metrics.difficulty || "").slice(0, 40),
          routeMode: String(row.metrics.routeMode || "").slice(0, 40)
        } : null
      });
    });

    // H4.1 · Resolver el recorrido del corredor sin adivinar.
    // Preferimos una asignación explícita; después una coincidencia con
    // assignedParticipantIds; solo usamos el único recorrido del evento cuando
    // no existe ninguna ambigüedad.
    const cleanKey = value => String(value || "").trim().toLowerCase();
    const explicitCourseId = String(
      result.routeId || result.courseId || member.routeId || member.courseId || ""
    ).trim();
    let selectedCourse = explicitCourseId
      ? courses.find(course => String(course.courseId || "") === explicitCourseId) || null
      : null;
    let courseMatch = selectedCourse ? "explicit" : "";

    if (!selectedCourse) {
      const username = String(result.username || "").replace(/^@/, "").trim();
      const candidates = new Set([
        result.participantId,
        member.participantId,
        member.webParticipantId,
        uid,
        username,
        username ? `@${username}` : "",
        result.email,
        result.displayName
      ].map(cleanKey).filter(Boolean));
      const matched = courses.filter(course =>
        (course.assignedParticipantIds || []).some(value => candidates.has(cleanKey(value)))
      );
      if (matched.length === 1) {
        selectedCourse = matched[0];
        courseMatch = "assigned";
      }
    }
    if (!selectedCourse && courses.length === 1) {
      selectedCourse = courses[0];
      courseMatch = "single_course";
    }

    const reducedDistanceKm = Number.isFinite(Number(selectedCourse?.metrics?.distanceKm))
      ? Number(selectedCourse.metrics.distanceKm)
      : null;

    const startedAtMs = Math.max(0, Number(result.startedAtMs || 0)) || timestampMs(result.startedAt);
    const finishedAtMs = Math.max(0, Number(result.finishedAtMs || 0)) || timestampMs(result.finishedAt);
    const durationMs = result.durationMs == null ? (startedAtMs && finishedAtMs ? Math.max(0, finishedAtMs - startedAtMs) : null) : Math.max(0, Number(result.durationMs || 0));
    const distanceM = Math.max(0, Number(result.trackDistanceM || 0));
    const effectiveRoutePoints = (Array.isArray(result.routePoints) && result.routePoints.length)
      ? result.routePoints
      : (Array.isArray(member.routePoints) && member.routePoints.length)
        ? member.routePoints
        : (Array.isArray(selectedCourse?.points) ? selectedCourse.points : []);
    // Si hay fichajes originales, la lectura del histórico no los reconstruye desde el GPS.
    const hasStoredLiveValidation = Array.isArray(result.controlPasses) &&
      (result.controlPasses.length>0 || ["free","score","mixed"].includes(result.courseFormat) || String(result.controlDetectionMethod || "").includes("live_gps_qr"));
    const controlAnalysis = hasStoredLiveValidation
      ? {
          method: String(result.controlDetectionMethod || "live_gps_qr_with_track_recovery_v1"),
          expectedCount: Math.max(0, Number(result.controlExpectedCount || result.controlPasses.length || 0)),
          detectedCount: Math.max(0, Number(result.controlDetectedCount || 0)),
          missingCount: Math.max(0, Number(result.controlMissingCount || 0)),
          completionPct: result.controlCompletionPct == null ? null : Number(result.controlCompletionPct),
          validation: String(result.controlValidation || "unavailable"),
          passes: result.controlPasses
        }
      : analyzeControlPasses(["free","score","mixed"].includes(result.courseFormat)?[]:track, effectiveRoutePoints, checkpoints, startedAtMs, finishedAtMs);
    // Consultar el histórico no modifica el documento de resultados.
    const gpsEvidence=trackEvidence(track,startedAtMs,finishedAtMs);
    const hours = durationMs && durationMs > 0 ? durationMs / 3600000 : 0;
    const avgSpeedKmh = hours > 0 && gpsEvidence.segments && !gpsEvidence.missingMs ? Math.round(((distanceM / 1000) / hours) * 100) / 100 : null;
    const paceMinKm = durationMs && distanceM > 0 && gpsEvidence.segments && !gpsEvidence.missingMs ? Math.round(((durationMs / 60000) / (distanceM / 1000)) * 100) / 100 : null;

    const itineraryAnalysis = ["free","score","mixed"].includes(result.courseFormat)?{version:1,available:false,reason:result.courseFormat==="mixed"?"Mixta · sin itinerario único de referencia.":"Orden libre · no hay un itinerario de referencia."}:["finished", "archived"].includes(String(eventData.status || "").toLowerCase())
      ? (selectedCourse && (!explicitCourseId || explicitCourseId === selectedCourse.courseId)
        ? analyzeItinerary({
            itinerary: eventData.premiumItineraries?.[selectedCourse.courseId],
            track, routePointIds: effectiveRoutePoints, startedAtMs, finishedAtMs,
            resultStatus: result.status,
            controlExpectedCount: controlAnalysis.expectedCount, controlDetectedCount: controlAnalysis.detectedCount
          })
        : {version:1,available:false,reason:"No se pudo identificar de forma inequívoca tu recorrido."})
      : {version:1,available:false,reason:"El análisis del itinerario estará disponible cuando finalice la carrera."};

    return {
      ok: true,
      event: {
        eventId,
        eventName: String(result.eventName || eventData.eventName || "Carrera de orientación").slice(0, 140),
        description: String((eventData.description ?? result.description) || "").trim().slice(0, 500),
        status: String(eventData.status || "").toLowerCase(),
        ...(eventData.planMask ? {planMask:eventData.planMask,customMapId:String(eventData.mapSelection?.customMap?.id || "")} : {}),
        planScale: Number(eventData.planScale) || null,
        planEquidistanceM: Number(eventData.planEquidistanceM) || null,
        checkpointCount: checkpoints.length,
        courseCount: courses.length,
        participantCount: Math.max(0, Number(eventData.participantCount || 0))
      },
      result: {
        mixedBlocks:blocks,resultRevision:result.resultRevision||0,courseFormat:result.courseFormat||"linear",score:result.score||null, runnerUid: uid,
        runId: String(result.runId || "").slice(0, 180),
        status: ["finished", "incomplete", "not_started"].includes(String(result.status || "")) ? String(result.status) : "not_started",
        startedAtMs: startedAtMs || null,
        finishedAtMs: finishedAtMs || null,
        durationMs: durationMs == null ? null : durationMs,
        penaltyMs: Math.max(0, Number(result.penaltyMs || 0)),
        officialDurationMs:h5Duration({...result,durationMs}), resultReason:resultReason(result),
        syncWarning:result.syncWarning===true, gpsEvidence,
        pendingControlCount: Math.max(0, Number(result.pendingControlCount ?? result.controlMissingCount ?? controlAnalysis.missingCount ?? 0)),
        discardedControlCount: Math.max(0, Number(result.discardedControlCount || 0)),
        penalizedControlCount: Math.max(0, Number(result.penalizedControlCount ?? ((Number(result.pendingControlCount ?? result.controlMissingCount ?? controlAnalysis.missingCount)||0)+(Number(result.discardedControlCount)||0)))),
        discardedControls: Array.isArray(result.discardedControls) ? result.discardedControls.slice(0,120) : [],
        trackDistanceM: distanceM,
        reducedDistanceKm:["free","score","mixed"].includes(result.courseFormat)?null:reducedDistanceKm,
        courseId: selectedCourse?.courseId || explicitCourseId || null,
        courseDifficulty: ["free","score","mixed"].includes(result.courseFormat)?null:String(selectedCourse?.metrics?.difficulty || "").slice(0, 40) || null,
        coursePositiveM: ["free","score","mixed"].includes(result.courseFormat)?null:Number.isFinite(Number(selectedCourse?.metrics?.positiveM)) ? Number(selectedCourse.metrics.positiveM) : null,
        courseMatch: courseMatch || null,
        trackPointCount: Math.max(0, Number(result.trackPointCount || track.length)),
        trackChunkCount: Math.max(0, Number(result.trackChunkCount || chunks.length)),
        avgSpeedKmh,
        paceMinKm,
        gpsAccuracy: accuracy,
        controlExpectedCount: controlAnalysis.expectedCount,
        controlDetectedCount: controlAnalysis.detectedCount,
        controlMissingCount: controlAnalysis.missingCount,
        controlCompletionPct: controlAnalysis.completionPct,
        controlValidation: controlAnalysis.validation,
        controlDetectionMethod: controlAnalysis.method,
        controlGpsLiveCount: Math.max(0, Number(result.controlGpsLiveCount || 0)),
        controlQrCount: Math.max(0, Number(result.controlQrCount || 0)),
        controlTrackRecoveryCount: Math.max(0, Number(result.controlTrackRecoveryCount || 0)),
        source: String(result.source || "").slice(0, 80)
      },
      itineraryAnalysis,
      controlPasses: controlAnalysis.passes,
      checkpoints,
      courses,
      track: mapTrack,
      trackMeta: {
        storedPointCount: track.length,
        returnedPointCount: mapTrack.length,
        downsampled: mapTrack.length < track.length
      }
    };
  } catch (error) {
    console.error("[MILITOPO getRunnerResultDetail]", { uid, eventId, code: error?.code || null, message: error?.message || String(error) });
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "No se pudo cargar el detalle histórico de esta carrera.");
  }
});


function h5PublicRow(row = {}) {
  return {resultRevision:row.resultRevision||0,score:row.score||null, resultReason:row.resultReason, syncWarning:row.syncWarning===true,
    runnerUid: String(row.runnerUid || row.uid || "").slice(0, 180),
    participantId: String(row.participantId || "").slice(0, 80) || null,
    routeId: String(row.routeId || "").slice(0, 80) || null,
    displayName: String(row.displayName || "").slice(0, 120) || null,
    username: String(row.username || "").replace(/^@/, "").slice(0, 40) || null,
    photoURL: String(row.photoURL || "").slice(0, 1800) || null,
    classicOutcome: row.classicOutcome || null,
    status: h5ResultStatus(row.status),
    rank: row.rank == null ? null : (Number.isFinite(Number(row.rank)) ? Number(row.rank) : null),
    durationMs: row.durationMs == null ? null : Math.max(0, Number(row.durationMs || 0)),
    officialDurationMs: h5Duration(row),
    penaltyMs: Math.max(0, Number(row.penaltyMs || 0)),
    discardedControlCount: Math.max(0, Number(row.discardedControlCount || 0)),
    discardedControls: Array.isArray(row.discardedControls) ? row.discardedControls.slice(0,120) : [],
    pendingControlCount: Math.max(0, Number(row.pendingControlCount ?? row.controlMissingCount ?? 0)),
    penalizedControlCount: Math.max(0, Number(row.penalizedControlCount ?? ((Number(row.discardedControlCount)||0)+(Number(row.pendingControlCount ?? row.controlMissingCount)||0)))),
    gapToLeaderMs: row.gapToLeaderMs == null ? null : (Number.isFinite(Number(row.gapToLeaderMs)) ? Number(row.gapToLeaderMs) : null),
    startedAtMs: Math.max(0, Number(row.startedAtMs || 0)) || null,
    finishedAtMs: Math.max(0, Number(row.finishedAtMs || 0)) || null,
    trackDistanceM: Math.max(0, Number(row.trackDistanceM || 0)),
    routeDistanceKm: normalizeRouteMetric(row.routeDistanceKm),
    routePositiveM: normalizeRouteMetric(row.routePositiveM),
    routeDifficulty: String(row.routeDifficulty || "").slice(0, 40) || null,
    routeControlCount: Math.max(0, Number(row.routeControlCount || 0)),
    controlExpectedCount: Math.max(0, Number(row.controlExpectedCount || 0)),
    controlDetectedCount: Math.max(0, Number(row.controlDetectedCount || 0)),
    controlValidation: String(row.controlValidation || "").slice(0, 40) || null
  };
}

async function buildEventClassification(eventRef, eventData) {
  const [resultsSnap, membersSnap, coursesSnap] = await Promise.all([
    eventRef.collection("results").get(),
    eventRef.collection("members").get(),
    eventRef.collection("courses").get()
  ]);
  const courseById = new Map();
  coursesSnap.forEach(docSnap => {
    const row = docSnap.data() || {};
    const routeId = String(row.routeId || row.courseId || docSnap.id || "").trim();
    if (!routeId) return;
    const metrics = row.metrics && typeof row.metrics === "object" ? row.metrics : {};
    courseById.set(routeId, {
      routeId,
      routeDistanceKm: ["free","score","mixed"].includes(eventData.courseFormat)?null:normalizeRouteMetric(metrics.distanceKm),
      routePositiveM: ["free","score","mixed"].includes(eventData.courseFormat)?null:normalizeRouteMetric(metrics.positiveM),
      routeNegativeM: ["free","score","mixed"].includes(eventData.courseFormat)?null:normalizeRouteMetric(metrics.negativeM),
      routeDifficulty: ["free","score","mixed"].includes(eventData.courseFormat)?null:String(metrics.difficulty || "").slice(0, 40) || null,
      routeControlCount: routeControlCount(row.points)
    });
  });

  const resultByUid = new Map();
  resultsSnap.forEach(docSnap => resultByUid.set(docSnap.id, { runnerUid: docSnap.id, ...(docSnap.data() || {}) }));
  const members = new Map();
  membersSnap.forEach(docSnap => members.set(docSnap.id, { uid: docSnap.id, ...(docSnap.data() || {}) }));
  const uids = new Set([...members.keys(), ...resultByUid.keys()]);
  const profileRefs = [...uids].map(uid => db.collection("users").doc(uid));
  const profileSnaps = profileRefs.length ? await db.getAll(...profileRefs) : [];
  const profiles = new Map();
  profileSnaps.forEach(docSnap => { if (docSnap.exists) profiles.set(docSnap.id, docSnap.data() || {}); });

  const rows = [];
  for (const uid of uids) {
    const member = members.get(uid) || {};
    const result = resultByUid.get(uid) || {};
    // Un miembro retirado que nunca participó no entra en la clasificación.
    const memberStatus = String(member.status || "active").toLowerCase();
    if (!resultByUid.has(uid) && memberStatus !== "active") continue;
    const profile = profiles.get(uid) || {};
    const routeId = String(result.routeId || member.routeId || member.courseId || "").trim();
    const course = courseById.get(routeId) || {};
    const hasResult = resultByUid.has(uid);
    if(eventData.classicResultsVersion===1 && !hasResult)continue;
    rows.push({
      runnerUid: uid,
      participantId: String(result.participantId || member.participantId || member.webParticipantId || "").slice(0, 80) || null,
      routeId: routeId || null,
      displayName: String(result.displayName || member.displayName || profile.displayName || "").slice(0, 120) || null,
      username: String(result.username || member.username || profile.usernameKey || profile.username || "").replace(/^@/, "").slice(0, 40) || null,
      photoURL: String(profile.photoURL || result.photoURL || member.photoURL || "").slice(0, 1800) || null,
      resultRevision:result.resultRevision||0,courseFormat:eventData.courseFormat||"linear",score:result.score||null,classicOutcome: result.classicOutcome || null,
      status: hasResult ? h5ResultStatus(result.status) : "not_started",
      durationMs: hasResult && result.durationMs!=null && String(result.durationMs).trim()!=="" &&
        Number.isFinite(Number(result.durationMs)) && Number(result.durationMs)>=0 ? Number(result.durationMs) : null,
      classificationVersion:eventData.classificationVersion===2?2:1,
      resultReason:hasResult?resultReason(result):"absent", syncWarning:result.syncWarning===true,
      officialDurationMs: hasResult ? h5Duration(result) : null,
      penaltyMs: hasResult ? Math.max(0, Number(result.penaltyMs || 0)) : 0,
      discardedControlCount: hasResult ? Math.max(0, Number(result.discardedControlCount || 0)) : 0,
      discardedControls: hasResult && Array.isArray(result.discardedControls) ? result.discardedControls : [],
      pendingControlCount: hasResult ? Math.max(0, Number(result.pendingControlCount ?? result.controlMissingCount ?? 0)) : 0,
      penalizedControlCount: hasResult ? Math.max(0, Number(result.penalizedControlCount ?? ((Number(result.discardedControlCount)||0)+(Number(result.pendingControlCount ?? result.controlMissingCount)||0)))) : 0,
      startedAtMs: hasResult ? (Math.max(0, Number(result.startedAtMs || 0)) || null) : null,
      finishedAtMs: hasResult ? (Math.max(0, Number(result.finishedAtMs || 0)) || null) : null,
      trackDistanceM: hasResult ? Math.max(0, Number(result.trackDistanceM || 0)) : 0,
      routeDistanceKm: ["free","score","mixed"].includes(eventData.courseFormat)?null:normalizeRouteMetric(result.routeDistanceKm ?? member.routeDistanceKm ?? course.routeDistanceKm),
      routePositiveM: ["free","score","mixed"].includes(eventData.courseFormat)?null:normalizeRouteMetric(result.routePositiveM ?? member.routePositiveM ?? course.routePositiveM),
      routeNegativeM: ["free","score","mixed"].includes(eventData.courseFormat)?null:normalizeRouteMetric(result.routeNegativeM ?? member.routeNegativeM ?? course.routeNegativeM),
      routeDifficulty: ["free","score","mixed"].includes(eventData.courseFormat)?null:String(result.routeDifficulty || member.routeDifficulty || course.routeDifficulty || "").slice(0, 40) || null,
      routeControlCount: Math.max(0, Number(result.routeControlCount ?? member.routeControlCount ?? course.routeControlCount ?? 0)),
      controlExpectedCount: Math.max(0, Number(result.controlExpectedCount || 0)),
      controlDetectedCount: Math.max(0, Number(result.controlDetectedCount || 0)),
      controlValidation: String(result.controlValidation || "").slice(0, 40) || null
    });
  }

  const {general,byRoute,routeIds,legacy,byRouteOnly}=classify(rows,eventData);
  const routeSummary = [];
  for (const routeId of routeIds) {
    const ranked=byRoute[routeId];
    const course = courseById.get(routeId) || {};
    routeSummary.push({
      routeId,
      participantCount: ranked.length,
      finishedCount: ranked.filter(row => row.status === "finished").length,
      routeDistanceKm: ["free","score","mixed"].includes(eventData.courseFormat)?null:normalizeRouteMetric(course.routeDistanceKm ?? ranked[0]?.routeDistanceKm),
      routePositiveM: ["free","score","mixed"].includes(eventData.courseFormat)?null:normalizeRouteMetric(course.routePositiveM ?? ranked[0]?.routePositiveM),
      routeDifficulty: ["free","score","mixed"].includes(eventData.courseFormat)?null:String(course.routeDifficulty || ranked[0]?.routeDifficulty || "").slice(0, 40) || null,
      routeControlCount: Math.max(0, Number(course.routeControlCount ?? ranked[0]?.routeControlCount ?? 0))
    });
  }
  return {general,byRoute,routes:routeSummary,legacy,byRouteOnly};
}

exports.getEventClassification = onCall({ enforceAppCheck: false, timeoutSeconds: 120, memory: "512MiB" }, async request => {
  const identity = requireVerified(request);
  const eventId = cleanEventId(request.data?.eventId);
  try {
    const eventRef = db.collection("events").doc(eventId);
    const [eventSnap, memberSnap, ownResultSnap] = await Promise.all([
      eventRef.get(),
      eventRef.collection("members").doc(identity.uid).get(),
      eventRef.collection("results").doc(identity.uid).get()
    ]);
    if (!eventSnap.exists) throw new HttpsError("not-found", "La carrera ya no existe.");
    const eventData = eventSnap.data() || {};
    const role = String(identity.token.role || "runner");
    const manager = role === "super_admin" || (role === "organizer" && String(eventData.ownerUid || "") === identity.uid);
    if (!manager && !memberSnap.exists && !ownResultSnap.exists) {
      throw new HttpsError("permission-denied", "No perteneces a esta carrera.");
    }

    const built = await buildEventClassification(eventRef, eventData);
    const publicGeneral = built.general.map(h5PublicRow);
    const publicByRoute = {};
    for (const [routeId, rows] of Object.entries(built.byRoute)) publicByRoute[routeId] = rows.map(h5PublicRow);
    const myGeneral = built.general.find(row => row.runnerUid === identity.uid) || null;
    const myRouteRows = myGeneral?.routeId ? (built.byRoute[myGeneral.routeId] || []) : [];
    const myRoute = myRouteRows.find(row => row.runnerUid === identity.uid) || null;

    const counts = publicGeneral.reduce((acc, row) => {
      acc.total += 1;
      if (row.status === "finished") acc.finished += 1;
      else if (row.status === "incomplete") acc.incomplete += 1;
      else acc.notStarted += 1;
      return acc;
    }, { total: 0, finished: 0, incomplete: 0, notStarted: 0 });

    return {
      ok: true,
      event: {
        eventId,
        eventName: String(eventData.eventName || "Carrera de orientación").slice(0, 140),
        status: String(eventData.status || "").toLowerCase(),
        punchMethod:eventData.punchMethod||"mobile",courseFormat:eventData.courseFormat||"linear",provisional: !["finished","archived"].includes(eventData.status),
        resultsRevision:eventData.resultsRevision||0,legacyRanking:built.legacy,byRouteOnly:built.byRouteOnly
      },
      summary: counts,
      routes: built.routes,
      general: publicGeneral,
      byRoute: publicByRoute,
      my: myGeneral ? {
        byRouteOnly:built.byRouteOnly,legacyRanking:built.legacy,
        generalRank: myGeneral.rank == null ? null : (Number.isFinite(Number(myGeneral.rank)) ? Number(myGeneral.rank) : null),
        generalCount: built.general.length,
        generalFinishedCount: built.general.filter(row => row.status === "finished").length,
        generalRankedCount: built.general.filter(row=>row.rank!=null).length,
        generalGapMs: myGeneral.gapToLeaderMs == null ? null : (Number.isFinite(Number(myGeneral.gapToLeaderMs)) ? Number(myGeneral.gapToLeaderMs) : null),
        routeId: myGeneral.routeId || null,
        routeRank: myRoute?.rank == null ? null : (Number.isFinite(Number(myRoute.rank)) ? Number(myRoute.rank) : null),
        routeCount: myRouteRows.length,
        routeFinishedCount: myRouteRows.filter(row => row.status === "finished").length,
        routeRankedCount: myRouteRows.filter(row=>row.rank!=null).length,
        routeGapMs: myRoute?.gapToLeaderMs == null ? null : (Number.isFinite(Number(myRoute.gapToLeaderMs)) ? Number(myRoute.gapToLeaderMs) : null)
      } : null
    };
  } catch (error) {
    console.error("[MILITOPO H5 getEventClassification]", { uid: identity.uid, eventId, code: error?.code || null, message: error?.message || String(error) });
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "No se pudo construir la clasificación de esta carrera.");
  }
});

// F3B hardening · sincronización servidor-servidor de membresías e invitaciones.
// Evita depender de eventos CustomEvent entre dispositivos y mantiene RTDB al día
// aunque ningún organizador tenga la página abierta.
exports.syncLiveMembershipOnWrite = onDocumentWritten("events/{eventId}/members/{uid}", async event => {
  const eventId = cleanEventId(event.params.eventId);
  try {
    await syncLiveAccessForEvent({ uid: "system", token: { role: "super_admin" } }, eventId);
  } catch (error) {
    const code = String(error?.code || "");
    if (code === "failed-precondition" || code === "not-found") {
      console.log("[MILITOPO syncLiveMembershipOnWrite] omitido", { eventId, code });
      return;
    }
    console.error("[MILITOPO syncLiveMembershipOnWrite]", { eventId, code, message: error?.message || String(error) });
    throw error;
  }
});

async function resolveInvitationSignalUid(data) {
  if (!data) return "";
  const direct = String(data.targetUid || "").trim();
  if (direct) return direct;
  const email = String(data.targetEmail || "").trim().toLowerCase();
  if (!email) return "";
  const snap = await db.collection("users").where("email", "==", email).limit(1).get();
  if (snap.empty) return "";
  return String(snap.docs[0].id || snap.docs[0].data()?.uid || "").trim();
}

exports.mirrorInvitationSignal = onDocumentWritten("invitations/{invitationId}", async event => {
  const invitationId = String(event.params.invitationId || "").trim();
  const before = event.data?.before?.exists ? (event.data.before.data() || {}) : null;
  const after = event.data?.after?.exists ? (event.data.after.data() || {}) : null;
  const [beforeUid, afterUid] = await Promise.all([
    resolveInvitationSignalUid(before),
    resolveInvitationSignalUid(after)
  ]);
  const touched = new Set([beforeUid, afterUid].filter(Boolean));
  const updates = {};
  for (const uid of touched) {
    const path = `v2/userSignals/${uid}/invitations/${invitationId}`;
    const isCurrentTarget = uid === afterUid;
    const status = String(after?.status || "").toLowerCase();
    if (isCurrentTarget && after && status === "pending") {
      updates[path] = {
        invitationId,
        eventId: String(after.eventId || ""),
        eventName: String(after.eventName || "Carrera").slice(0, 140),
        status: "pending",
        updatedAt: Date.now()
      };
    } else {
      updates[path] = null;
    }
  }
  if (Object.keys(updates).length) await rtdb.ref().update(updates);
});



// P0.3 — Envío GPS tardío: un aviso RTDB pequeño se escribe en la MISMA
// operación confirmada que el último lote de puntos. El trigger no recibe
// un track entero en su payload, solo el aviso. No recalcula tiempos oficiales.
exports.reconcileLateGpsOnSyncV2 = onValueWritten({
  ref: "/v2/live/{ownerUid}/{eventId}/runs/{runId}/trackSync/{uid}",
  region: "europe-west1", retry: true, timeoutSeconds: 300,
  memory: "512MiB", maxInstances: 3
}, async event => {
  if (!event.data?.after?.exists()) return;
  const { ownerUid, eventId, runId, uid } = event.params;
  const result = await gpsReconciler.reconcile({ ownerUid, eventId, runId, uid });
  console.log("[MILITOPO P0.3] sync", { eventId, uid, state: result.state });
});

// Red de seguridad ante un aviso recibido DURANTE la consolidación. Al
// terminar el evento, repasar resultados ya guardados y tracks disponibles.
exports.reconcileGpsOnEventFinishedV2 = onDocumentWritten({
  document: "events/{eventId}", retry: true, timeoutSeconds: 540,
  memory: "512MiB", maxInstances: 3
}, async event => {
  const before = event.data?.before?.exists ? (event.data.before.data() || {}) : {};
  const after = event.data?.after?.exists ? (event.data.after.data() || {}) : null;
  if (!after || String(before.status || "").toLowerCase() === "finished" ||
      String(after.status || "").toLowerCase() !== "finished") return;
  const eventId = event.params.eventId;
  const ownerUid = String(after.ownerUid || "");
  const runId = String(after.liveRunId || "");
  if (!ownerUid || !runId) return;
  const eventRef = db.collection("events").doc(eventId);
  const snaps = await eventRef.collection("results").get();
  // Secuencial y reintentable, sin lanzar un pico de operaciones a Firebase.
  for (const result of snaps.docs) {
    if (String(result.data()?.runId || "") !== runId) continue;
    await gpsReconciler.reconcile({ ownerUid, eventId, runId, uid: result.id });
  }
});

const {confirmedClassicMembers} = require("./confirmed-classic");
function requireClassicIdentities(rows, report) {
  if (rows.length !== report.participantCount) throw new HttpsError("failed-precondition","Hay inscripciones activas sin invitación aceptada por su cuenta. Revisa los participantes antes de continuar.");
  if (rows.some(m => !m.username)) throw new HttpsError("failed-precondition","Falta el nombre de usuario de una cuenta confirmada. Revisa su perfil antes de preparar el material.");
}

// Cierre atómico: la aceptación concurrente también lee el documento del evento.
exports.closeOrientationRegistration = onCall({ enforceAppCheck: false }, async request => {
  const identity=requireVerified(request),eventId=cleanEventId(request.data?.eventId),ref=db.collection("events").doc(eventId);
  return db.runTransaction(async tx=>{
    const snap=await tx.get(ref),header=snap.data()||{};assertManagerForEvent(identity,header);
    if(header.registrationClosed===true)return {ok:true,eventId};
    const report=await readLiveStartReadiness(identity,eventId,tx);requireLiveStartReady(report);
    const invites=await tx.get(db.collection("invitations").where("eventId","==",eventId));
    if (header.punchMethod === "classic") requireClassicIdentities(await confirmedClassicMembers(db,tx,ref,invites),report);
    const pendingIds=invites.docs.filter(d=>String(d.data().status||"pending")==="pending").map(d=>d.id).sort();
    const confirmationToken=createHash("sha256").update(JSON.stringify([report.revision,pendingIds])).digest("hex");
    if(request.data?.preview===true)return {ok:true,eventId,pendingCount:pendingIds.length,participantCount:report.participantCount,confirmationToken};
    if(request.data?.confirmationToken!==confirmationToken)throw new HttpsError("failed-precondition","Las invitaciones o los participantes han cambiado. Revisa y confirma de nuevo el cierre.");
    tx.update(ref,{registrationClosed:true,registrationClosedAt:FieldValue.serverTimestamp(),registrationClosedBy:identity.uid,updatedAt:FieldValue.serverTimestamp()});
    return {ok:true,eventId,participantCount:report.participantCount};
  });
});
exports.getOrientationPackageRoster = onCall({ enforceAppCheck: false }, async request => {
  const identity=requireVerified(request),eventId=cleanEventId(request.data?.eventId),ref=db.collection("events").doc(eventId);
  return db.runTransaction(async tx=>{
    const snap=await tx.get(ref),header=snap.data()||{};assertManagerForEvent(identity,header);
    if(header.registrationClosed!==true)throw new HttpsError("failed-precondition","Publica la carrera y cierra participantes antes de descargar el ZIP.");
    if(header.status!=="published")throw new HttpsError("failed-precondition","Descarga el material antes de iniciar la carrera.");
    const report=await readLiveStartReadiness(identity,eventId,tx);requireLiveStartReady(report);
    if (header.punchMethod === "classic") {
      const confirmed = await confirmedClassicMembers(db,tx,ref);
      requireClassicIdentities(confirmed,report);
      const courseFormat=header.courseFormat||"linear";
      const grid=await paperGrid(tx,ref,header,confirmed,HttpsError);
      const participants = confirmed.map(({uid,...material}) => ({...material,courseFormat,...grid.byUid.get(uid),
        ...(courseFormat==="mixed"?{mixedBlocks:mixedBlocks(header,{routeId:material.routeId,routePoints:material.points})}:{}),
        scheduleZone:grid.zone,scheduleVersion:grid.version}));
      return {ok:true,eventId,scheduleVersion:grid.version,punchMethod:"classic",courseFormat,scoreRules:header.scoreRules||null,rosterVersion:courseFormat==="mixed"?5:courseFormat==="score"?4:courseFormat==="free"?3:2,classicPunchAssignments:(await managerDesign(tx,ref,header)).classicPunchAssignments,participants};
    }
    const members=await tx.get(ref.collection("members"));
    return {ok:true,eventId,scoreRules:header.scoreRules||null,courseFormat:header.courseFormat||"linear",punchMethod:header.punchMethod||"mobile",participants:members.docs.filter(d=>String(d.data().status||"active")==="active").map(d=>{const m=d.data();return {participantId:String(m.participantId||m.webParticipantId||""),routeId:String(m.routeId||m.courseId||""),points:m.routePoints,mixedBlocks:mixedBlocks(header,m),displayName:String(m.displayName||m.username||"")}})};
  });
});

const { createPrivateSupport } = require("./private-support");
exports.privateSupport = onCall({ enforceAppCheck: false },
  createPrivateSupport({auth, db, FieldValue, HttpsError, requireVerified}));

const { createRaceChat } = require("./race-chat");
exports.raceChat = onCall({ enforceAppCheck: false },
  createRaceChat({db, auth, requireVerified, cleanEventId, HttpsError, FieldValue}));

const {createClassicFinish}=require("./classic-finish");
exports.orientationClassicFinish=onCall({enforceAppCheck:false},
  createClassicFinish({db,FieldValue,HttpsError,requireVerified,cleanEventId,assertManagerForEvent}));

const {createFieldOperations}=require("./field-operations");
exports.orientationFieldOperations=onCall({enforceAppCheck:false},
  createFieldOperations({db,HttpsError,requireVerified,cleanEventId,assertManagerForEvent}));

const {createStartGrid,gridFingerprint,paperGrid} = require("./start-grid");
exports.orientationStartGrid = onCall({enforceAppCheck:false}, createStartGrid({
  db, rtdb, FieldValue, HttpsError, requireVerified, cleanEventId, assertManagerForEvent
}));

exports.orientationPunchReviews = onCall({ enforceAppCheck: false },
  require("./punch-reviews").createPunchReviews({
    db, HttpsError, requireVerified, cleanEventId, assertManagerForEvent,
    canonicalControlId, publicationStructureVersion
  }));
