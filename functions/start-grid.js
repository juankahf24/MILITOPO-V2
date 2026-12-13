"use strict";
const {createHash} = require("node:crypto");
const {confirmedClassicMembers} = require("./confirmed-classic");

const {slotFor}=require("./live-slots");
function gridFingerprint(header,roster) {
  const rows=roster.map(r=>[r.uid,r.bib,r.routeId]).sort((a,b)=>a[1].localeCompare(b[1],"es",{numeric:true}));
  return digest([header.publishedAt || header.createdAt,rows]);
}
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function epoch(value) {
  const ms = value?.toMillis?.() ?? (typeof value === "number" ? value : Date.parse(value));
  return Number.isSafeInteger(ms) && ms > 0 ? ms : null;
}

// A plan never writes to the official timing records or the start authorization.
function createStartGrid({db, rtdb, FieldValue, HttpsError, requireVerified, cleanEventId, assertManagerForEvent}) {
  const fail = (message, code="failed-precondition") => { throw new HttpsError(code,message); };
  function validate(plan, roster, start, end) {
    const {mode, interval, lanes, order, alternate, rows, lead=5} = plan || {};
    if (!Number.isInteger(lead) || lead<0 || lead>60 || !["manual","mass","stagger"].includes(mode) || !["bib","random"].includes(order) ||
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
    return {mode, interval, lanes, order, alternate, lead, rows:clean.sort((a,b)=>a.at-b.at)};
  }
  return async request=>{
    const actor=requireVerified(request);
    const data=request.data || {};
    const ref=db.collection("events").doc(cleanEventId(data.eventId));
    if (!["read","save","mine"].includes(data.action)) fail("Operación desconocida.","invalid-argument");
    const result=await db.runTransaction(async tx=>{
      const event=await tx.get(ref);
      if (!event.exists) fail("No se ha encontrado la carrera.");
      const header=event.data();
      if(data.action==="mine"){
        const m=(await tx.get(ref.collection("members").doc(actor.uid))).data();
        if(!m || (m.status||"active")!=="active" || (m.uid && m.uid!==actor.uid))fail("Inscripción no disponible.","permission-denied");
        if(header.status!=="published" || !header.registrationClosed || header.punchMethod==="classic")return {slot:null};
        const plan=(await tx.get(ref.collection("system").doc("startGrid"))).data()?.plan;
        const row=plan?.rows.find(r=>r.uid===actor.uid);
        return {slot:row?slotFor(plan,row,header.timeZone):null};
      }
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
      const fingerprint=gridFingerprint(header,roster);
      const prev=saved.data() || {};
      const version=prev.version || 0;
      const start=epoch(header.scheduledStartAt), end=epoch(header.scheduledEndAt);
      const locked=header.status!=="published" || Boolean(cards?.docs.some(d=>d.data().start!=null));
      if (data.action==="read") return {eventId:ref.id, version, fingerprint, roster, locked, start, end, classic,
        livePath:!classic && header.liveRunId && header.status!=="published" ? "v2/live/"+header.ownerUid+"/"+ref.id+"/runs/"+header.liveRunId+"/participants":null,
        timeZone:header.timeZone || "Europe/Madrid", plan:prev.fingerprint===fingerprint ? prev.plan : null,
        stale:Boolean(version && prev.fingerprint!==fingerprint)};
      if (locked) fail("La carrera ya ha comenzado. La parrilla es de solo lectura.");
      if (data.version!==version || data.fingerprint!==fingerprint)
        fail("Han cambiado los participantes o los turnos. Cierra y vuelve a abrir la parrilla.","aborted");
      const plan=validate(data.plan,roster,start,end);
      const update={version:version+1,updatedBy:actor.uid,updatedAt:FieldValue.serverTimestamp(),fingerprint};
      tx.set(gridRef,{...update,plan});
      tx.update(ref,{startGridVersion:update.version});
      tx.create(ref.collection("audit").doc(),{...update,action:"START_GRID_SAVED",mode:plan.mode,count:roster.length});
      return {eventId:ref.id,version:version+1};
    });
    if(data.action==="read"){
      const {livePath,...grid}=result;
      if(livePath && grid.plan && rtdb){
        const participants=(await rtdb.ref(livePath).get()).val()||{};
        grid.plan.rows=grid.plan.rows.map(row=>{
          const slot=participants[row.uid]?.startSlot;
          return slot ? {...row,at:slot.at??null}:row;
        }).sort((a,b)=>a.at-b.at);
      }
      return grid;
    }
    return result;
  };
}
// Los horarios son informativos. Nunca se copian al registro de tiempos reales.
async function paperGrid(tx,ref,header,confirmed,HttpsError){
  const grid=(await tx.get(ref.collection("system").doc("startGrid"))).data();
  const zone=header.timeZone||"Europe/Madrid";
  if(!grid)return {version:0,zone,byUid:new Map()};
  const roster=confirmed.map(m=>({uid:m.uid,bib:String(m.participantId),routeId:String(m.routeId)}));
  const byUid=new Map(grid.plan.rows.map(r=>[r.uid,{plannedAt:r.at,attendance:r.attendance}]));
  if(grid.fingerprint!==gridFingerprint(header,roster)||byUid.size!==confirmed.length||confirmed.some(m=>!byUid.has(m.uid)))
    throw new HttpsError("failed-precondition","Los turnos han cambiado. Revisa los participantes en 04 Turnos de salida.");
  return {version:grid.version,zone,byUid};
}
module.exports={createStartGrid,gridFingerprint,paperGrid};
