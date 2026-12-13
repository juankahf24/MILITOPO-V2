"use strict";

const waiting = row => row && row.active !== false && !row.startedAt &&
  ["ready","not_started"].includes(row.status || "not_started");
function slotFor(plan, row, zone) {
  return {at:row.at || null, mode:plan.mode, lead:plan.lead ?? 5, attendance:row.attendance,
    zone:zone || "Europe/Madrid", delay:0};
}

function beforeWindow(row, now, request=false) {
  const slot=row.startSlot;
  return !!slot?.at && now < slot.at - (request ? (slot.lead ?? 5)*60000 : 0);
}

// A single transaction on the roster serializes group changes against each individual start.
async function updateGroup(ctx, data, actor, {HttpsError, transactExistingParticipant, assertRunAcceptsNewTransitions}) {
  await assertRunAcceptsNewTransitions(ctx);
  const {action, at, minutes, expected}=data, delay=action==="delay";
  if(!Array.isArray(expected)||!expected.length||expected.some(x=>typeof x!=="string")||
     (delay ? (!Number.isInteger(minutes)||minutes<1||minutes>1440) : !Number.isSafeInteger(at))) {
    throw new HttpsError("invalid-argument","Comprueba el turno o el retraso.");
  }
  const end=ctx.eventData.scheduledEndAt;
  const limit=end?.toMillis?.() ?? (typeof end==="number"?end:Date.parse(end));
  let count, reason;
  const result=await transactExistingParticipant(ctx.baseRef.child("runs/"+ctx.runId+"/participants"), rows=>{
    count=0;
    reason="La lista o el horario han cambiado. Revisa las salidas y vuelve a confirmar.";
    const targets=Object.values(rows).filter(r=>waiting(r) && r.startSlot?.at &&
      (delay || (r.startSlot.at===at && r.startSlot.attendance!=="absent" && r.startAuthorization?.status!=="approved")));
    const keys=targets.map(r=>JSON.stringify([r.uid,r.startSlot.at])).sort();
    if(!keys.length || JSON.stringify(keys)!==JSON.stringify([...expected].sort()))return;
    const now=Date.now();
    for(const row of targets) {
      const slot=row.startSlot;
      if(delay){
        const next=slot.at+minutes*60000;
        if(limit && next>=limit){reason="El último turno quedaría fuera del horario de carrera.";return}
        row.startSlot={...slot,at:next,delay:(slot.delay||0)+minutes,changedBy:actor.uid,changedAt:now};
      }else{
        row.startAuthorization={...row.startAuthorization,status:"approved",approvedAt:now,approvedBy:actor.uid,group:true};
      }
      count++;
    }
    return rows;
  });
  if(!result.committed)throw new HttpsError("aborted",reason);
  return {eventId:ctx.eventId,runId:ctx.runId,count};
}
module.exports={slotFor,beforeWindow,updateGroup};
