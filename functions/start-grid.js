"use strict";
const {createHash} = require("node:crypto");
const {confirmedClassicMembers} = require("./confirmed-classic");

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function epoch(value) {
  const ms = value?.toMillis?.() ?? (typeof value === "number" ? value : Date.parse(value));
  return Number.isSafeInteger(ms) && ms > 0 ? ms : null;
}

// A plan never writes to the official timing records or the start authorization.
function createStartGrid({db, FieldValue, HttpsError, requireVerified, cleanEventId, assertManagerForEvent}) {
  const fail = (message, code="failed-precondition") => { throw new HttpsError(code,message); };
  function validate(plan, roster, start, end) {
    const {mode, interval, lanes, order, alternate, rows} = plan || {};
    if (!["manual","mass","stagger"].includes(mode) || !["bib","random"].includes(order) ||
        typeof alternate !== "boolean" || !Number.isInteger(interval) || interval < 1 || interval > 3600 ||
        !Number.isInteger(lanes) || lanes < 1 || lanes > roster.length || !Array.isArray(rows) || rows.length !== roster.length)
      fail("Revisa el tipo de salida, el intervalo y los corredores.", "invalid-argument");
    const remaining = new Map(roster.map(m=>[m.uid,m.routeId]));
    const slots = new Map();
    const clean = rows.map(row=>{
      if (!remaining.has(row?.uid)) fail("Falta un participante o se ha repetido un dorsal.");
      const {uid, at, attendance} = row;
      const route = remaining.get(uid);
      remaining.delete(uid);
      if (!["waiting","present","absent"].includes(attendance)) fail("Estado de asistencia incorrecto.");
      if (mode === "manual") {
        if (at !== null) fail("La salida manual no lleva hora programada.");
      } else {
        if (!Number.isSafeInteger(at) || at % 1000 || at <= 0 || at > 8640000000000000 ||
            (start && at < start) || (end && at >= end)) fail("Hay turnos fuera del horario de carrera.");
        const routes = slots.get(at) || new Set();
        if (mode === "stagger" && (routes.size >= lanes || routes.has(route)))
          fail("El turno está lleno o coinciden dos personas del mismo recorrido.");
        routes.add(route);
        slots.set(at,routes);
      }
      return {uid,at,attendance};
    });
    if (mode === "mass" && slots.size !== 1) fail("Todos deben tener la misma hora de salida.");
    return {mode, interval, lanes, order, alternate, rows:clean};
  }
  return async request=>{
    const actor=requireVerified(request);
    const data=request.data || {};
    const ref=db.collection("events").doc(cleanEventId(data.eventId));
    if (!["read","save"].includes(data.action)) fail("Operación desconocida.","invalid-argument");
    return db.runTransaction(async tx=>{
      const event=await tx.get(ref);
      if (!event.exists) fail("No se ha encontrado la carrera.");
      const header=event.data();
      assertManagerForEvent(actor,header);
      if (header.registrationClosed !== true || !["published","live","finished"].includes(header.status))
        fail("Publica la carrera y cierra las inscripciones antes de organizar las salidas.");
      const classic=header.punchMethod==="classic";
      const gridRef=ref.collection("system").doc("startGrid");
      const [saved, members, cards] = await Promise.all([
        tx.get(gridRef), tx.get(ref.collection("members")), classic ? tx.get(ref.collection("classicCards")) : null
      ]);
      const active=members.docs.filter(d=>(d.data().status || "active")==="active");
      const confirmed=classic ? await confirmedClassicMembers(db,tx,ref) : active.map(d=>({...d.data(),uid:d.id}));
      if (!active.length || confirmed.length!==active.length) fail("Revisa las inscripciones confirmadas antes de preparar los turnos.");
      const roster=confirmed.map(m=>({uid:m.uid, bib:String(m.participantId || m.webParticipantId || ""),
        routeId:String(m.routeId || m.courseId || ""), name:String(m.displayName || m.username || m.participantId).slice(0,120),
        username:String(m.username || "").slice(0,40)}))
        .sort((a,b)=>a.bib.localeCompare(b.bib,"es",{numeric:true}));
      if (roster.some(r=>!r.bib || !r.routeId) || new Set(roster.map(r=>r.bib)).size!==roster.length)
        fail("Hay participantes sin recorrido o con dorsal sin asignar o repetido.");
      const fingerprint=digest([header.publishedAt || header.createdAt,roster.map(r=>[r.uid,r.bib,r.routeId])]);
      const prev=saved.data() || {};
      const version=prev.version || 0;
      const start=epoch(header.scheduledStartAt), end=epoch(header.scheduledEndAt);
      const locked=header.status!=="published" || Boolean(cards?.docs.some(d=>d.data().start!=null));
      if (data.action==="read") return {eventId:ref.id, version, fingerprint, roster, locked, start, end,
        timeZone:header.timeZone || "Europe/Madrid", plan:prev.fingerprint===fingerprint ? prev.plan : null,
        stale:Boolean(version && prev.fingerprint!==fingerprint)};
      if (locked) fail("La carrera ya ha comenzado. La parrilla es de solo lectura.");
      if (data.version!==version || data.fingerprint!==fingerprint)
        fail("Han cambiado los participantes o los turnos. Cierra y vuelve a abrir la parrilla.","aborted");
      const plan=validate(data.plan,roster,start,end);
      const update={version:version+1,updatedBy:actor.uid,updatedAt:FieldValue.serverTimestamp(),fingerprint};
      tx.set(gridRef,{...update,plan});
      tx.create(ref.collection("audit").doc(),{...update,action:"START_GRID_SAVED",mode:plan.mode,count:roster.length});
      return {eventId:ref.id,version:version+1};
    });
  };
}
module.exports={createStartGrid};
