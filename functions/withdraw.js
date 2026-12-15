"use strict";
// El cierre y la aceptación leen los mismos documentos en sus transacciones.
module.exports=function createWithdrawal({db,requireVerified,cleanEventId,HttpsError,FieldValue}){
  return async request=>{
    const {uid}=requireVerified(request),eventId=cleanEventId(request.data?.eventId);
    const invitationId=String(request.data?.invitationId||"");
    const fail=msg=>{throw new HttpsError("failed-precondition",msg)};
    if(!/^[A-Za-z0-9_-]{1,180}$/.test(invitationId))fail("Actualiza tus carreras antes de cancelar.");
    const event=db.collection("events").doc(eventId),member=event.collection("members").doc(uid);
    const invite=db.collection("invitations").doc(invitationId),slots=event.collection("system").doc("routeAssignments");
    return db.runTransaction(async tx=>{
      const [race,m,i,s]=await Promise.all([event,member,invite,slots].map(ref=>tx.get(ref)));
      const header=race.data()||{},runner=m.data()||{},inv=i.data()||{};
      if(!i.exists||inv.targetUid!==uid||inv.eventId!==eventId)
        throw new HttpsError("permission-denied","La invitación no corresponde a tu inscripción.");
      if(inv.status==="withdrawn"&&!m.exists)return {ok:true,eventId,alreadyWithdrawn:true};
      if(header.status!=="published"||header.registrationClosed===true||header.liveRunId)
        fail("La inscripción ya está cerrada o la carrera ha comenzado. Contacta con la organización.");
      if(!m.exists||runner.uid!==uid||runner.role!=="runner"||runner.status!=="active"||
        inv.status!=="accepted"||runner.invitationId!==invitationId||runner.participantId!==request.data?.participantId)
        fail("Tu inscripción ha cambiado. Actualiza la lista de carreras.");
      const assignments={...(s.data()?.assignments||{})};
      const owned=Object.keys(assignments).filter(k=>assignments[k]?.uid===uid);
      if(owned.length!==1||owned[0]!==runner.participantId||assignments[owned[0]].routeId!==runner.routeId)
        fail("La reserva no coincide. Pide a la organización que revise la plaza.");
      delete assignments[owned[0]];
      const now=FieldValue.serverTimestamp();
      // update sustituye el mapa completo. Con merge:true sobreviviría la clave eliminada.
      tx.update(slots,{assignments,updatedAt:now});
      tx.update(invite,{status:"withdrawn",withdrawnAt:now,updatedAt:now});
      tx.delete(member);
      return {ok:true,eventId};
    });
  };
};
