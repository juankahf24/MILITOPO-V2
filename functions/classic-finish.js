"use strict";
const {confirmedClassicMembers, confirmedClassicMember} = require("./confirmed-classic");

function createClassicFinish({db, FieldValue, HttpsError, requireVerified, cleanEventId, assertManagerForEvent}) {
  const fail=(code,message)=>{throw new HttpsError(code,message);};
  function context(snapshot,actor) {
    if(!snapshot.exists)fail("not-found","Carrera desconocida.");
    const header=snapshot.data();
    assertManagerForEvent(actor,header);
    if(header.punchMethod!=="classic"||header.registrationClosed!==true||header.status!=="published"){
      fail("failed-precondition","Abre una carrera clásica publicada y cierra sus inscripciones.");
    }
    return header;
  }
  function participant(member) {
    return {uid:member.uid, username:member.username, displayName:member.displayName, slot:member.participantId,
      route:member.routeId, points:member.points.filter(id=>!["START","FINISH"].includes(id))};
  }
  function empty() {return {version:0,start:null,finish:null,marks:[]};}
  function time(value) {
    if(value===null)return null;
    if(!Number.isSafeInteger(value)||value<1||value>Math.floor(Date.now()/1000)+60)fail("invalid-argument","Comprueba la fecha y la hora del dispositivo.");
    return value;
  }
  return async request=>{
    const actor=requireVerified(request),data=request.data||{},ref=db.collection("events").doc(cleanEventId(data.eventId));
    return db.runTransaction(async tx=>{
      const header=context(await tx.get(ref),actor),members=ref.collection("members"),cards=ref.collection("classicCards");
      if(data.action==="list"){
        const [registered,results]=await Promise.all([confirmedClassicMembers(db,tx,ref),tx.get(cards)]);
        const byMember=new Map(results.docs.map(d=>[d.id,d.data()]));
        const rows=registered.map(d=>{
          const stored=byMember.get(d.uid)||empty();
          return {...participant(d),start:stored.start,finish:stored.finish,marks:stored.marks,version:stored.version};
        });
        return {name:header.eventName||ref.id,rows,pins:header.classicPunchAssignments||[]};
      }
      if(data.action!=="save"||typeof data.uid!=="string"||!data.uid||data.uid.length>128||data.uid.includes("/")||['.','..'].includes(data.uid))fail("invalid-argument","Tarjeta desconocida.");
      const card=cards.doc(data.uid);
      const [m,stored]=await Promise.all([tx.get(members.doc(data.uid)),tx.get(card)]);
      const confirmed=await confirmedClassicMember(db,tx,ref,m);
      if(!confirmed)fail("failed-precondition","El corredor no figura entre los confirmados.");
      const runner=participant(confirmed),previous=stored.exists?stored.data():empty();
      const start=time(data.start),finish=time(data.finish);
      if(finish!==null&&(start===null||finish<start))fail("invalid-argument","La llegada requiere una salida anterior o igual.");
      if(!runner.slot||!runner.route||!runner.points.length||!Array.isArray(data.marks)||data.marks.length!==runner.points.length||
        data.marks.some(v=>!["pending","ok","missing","wrong"].includes(v)))fail("invalid-argument","Revisa las casillas del recorrido asignado.");
      if(finish===null&&data.marks.some(v=>v!=="pending"))fail("invalid-argument","Registra la llegada antes de corregir las casillas.");
      if(previous.start!==null&&start===null||previous.finish!==null&&finish===null)fail("invalid-argument","Puedes corregir la hora registrada, pero no dejarla vacía.");
      const unchanged=start===previous.start&&finish===previous.finish&&data.marks.every((v,i)=>v===(previous.marks[i]||"pending"));
      if(unchanged)return {version:previous.version};
      if(data.version!==previous.version)fail("aborted","Otra persona ha actualizado esta tarjeta. Vuelve a abrirla para revisar sus cambios.");
      const version=previous.version+1,record={start,finish,marks:data.marks,route:runner.route,points:runner.points,version,updatedBy:actor.uid,updatedAt:FieldValue.serverTimestamp()};
      tx.set(card,record);
      tx.create(card.collection("revisions").doc(String(version)),record);
      return {version};
    });
  };
}
module.exports={createClassicFinish};
