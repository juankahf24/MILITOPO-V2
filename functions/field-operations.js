"use strict";

// Un documento privado por carrera. Cada punto lleva su propia revisión.
const phases = new Set(["published","live","finished","archived"]);
const validId = id => typeof id==="string" && /^(START|FINISH|B[0-9]{1,3})$/.test(id);
function design(header,points,courses){
  const pins=new Map((header.classicPunchAssignments||[]).map(row=>[row.control,row.pin]));
  const routes=courses.docs.map(d=>({id:d.id,points:d.data().points||[]}));
  return {
    layer:header.mapSelection?.layer||"ign",
    customId:header.mapSelection?.customMap?.id||"",
    points:points.docs.map(d=>{
      const p=d.data();
      return {id:d.id,lat:p.lat,lon:p.lon,iof:p.iof||{},desc:p.description||"",
        routes:routes.filter(r=>r.points.includes(d.id)).map(r=>r.id).sort(),
        pin:header.punchMethod==="classic"?pins.get(d.id)||null:null,
        score:header.courseFormat==="score"?header.scoreRules?.points?.[d.id]??null:null};
    })
  };
}

function createFieldOperations({db,HttpsError,requireVerified,cleanEventId,assertManagerForEvent}){
  const fail=(code,message)=>{throw new HttpsError(code,message);};
  return async request=>{
    const actor=requireVerified(request), data=request.data||{};
    const ref=db.collection("events").doc(cleanEventId(data.eventId));
    const record=ref.collection("system").doc("fieldOperations");
    return db.runTransaction(async tx=>{
      const race=await tx.get(ref);
      if(!race.exists)fail("not-found","Carrera no disponible.");
      const header=race.data();
      assertManagerForEvent(actor,header);
      if(!phases.has(header.status))fail("failed-precondition","Solo se puede registrar material de una carrera publicada.");
      const phase=header.status==="archived"?"finished":header.status;
      const publication=header.publishedAt||header.createdAt;
      const generation=ref.id+"@"+(publication?.seconds??"legacy")+"."+(publication?.nanoseconds??0);
      const old=(await tx.get(record)).data();
      const state=old?.generation===generation?old:{generation,points:{},clearance:null};
      const response={phase,state};
      if(data.action==="read"){
        if(data.generation!==generation){
          const [points,courses]=await Promise.all([tx.get(ref.collection("checkpoints")),tx.get(ref.collection("courses"))]);
          response.design=design(await require("./private-punches").managerDesign(tx,ref,header),points,courses);
        }
        return response;
      }
      if(data.generation!==generation)fail("failed-precondition","Ha cambiado la publicación. Recarga la carrera.");
      const stamp={uid:actor.uid,by:String(actor.token.name||"").slice(0,90),at:Date.now()};
      if(data.action==="clear"){
        if(phase!=="finished"||data.confirm!==true)fail("failed-precondition","Finaliza la carrera y confirma que nadie sigue en el terreno.");
        if(!state.clearance){state.clearance=stamp;tx.set(record,state);}
        return response;
      }
      const {id,op,version,stage,issue}=data;
      if(data.action!=="save"||!validId(id)||typeof op!=="string"||!/^[a-z0-9-]{12,80}$/i.test(op)||
         !Number.isSafeInteger(version)||version<0||!["pending","placed","collected"].includes(stage)||
         typeof issue!=="string"||issue.length>280)fail("invalid-argument","Revisa el punto y la incidencia.");
      const previous=state.points[id]||{version:0,stage:"pending",issue:""};
      if(previous.op===op)return response;
      if(previous.version!==version)return {...response,conflict:true};
      if(!previous.version && !(await tx.get(ref.collection("checkpoints").doc(id))).exists)
        fail("not-found","El punto no pertenece a la carrera.");
      if(stage!==previous.stage){
        if(phase==="live")fail("failed-precondition","Durante la carrera solo se pueden cambiar incidencias.");
        if(phase==="published"&&stage==="collected")fail("failed-precondition","La carrera no ha finalizado.");
        if(phase==="finished"&&(!state.clearance || (stage!=="collected" && previous.stage!=="collected")))
          fail("failed-precondition","Solo puedes registrar o deshacer una recogida confirmada.");
        if(previous.stage==="collected" && stage!==previous.beforePickup)
          fail("failed-precondition","Restaura el estado anterior del punto.");
      }
      const row={...previous,...stamp,version:version+1,op,stage,issue:issue.trim()};
      if(stage!==previous.stage){
        if(stage==="collected")row.beforePickup=previous.stage;
        row.movement=stamp;
      }
      state.points[id]=row;
      tx.set(record,state);
      return response;
    });
  };
}
module.exports={createFieldOperations};
