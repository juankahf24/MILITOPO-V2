"use strict";
const {confirmedClassicMembers, confirmedClassicMember} = require("./confirmed-classic");

const {reviewClassic,officialResult}=require("./classic-results");

function createClassicFinish({db, FieldValue, HttpsError, requireVerified, cleanEventId, assertManagerForEvent}) {
  const fail=(code,message)=>{throw new HttpsError(code,message);};
  function context(snapshot,actor) {
    if(!snapshot.exists)fail("not-found","Carrera desconocida.");
    const header=snapshot.data();
    assertManagerForEvent(actor,header);
    if(header.punchMethod!=="classic"||header.registrationClosed!==true||!(header.status==="published" || (header.status==="finished" && header.classicResultsVersion===1))){
      fail("failed-precondition","Abre una carrera clásica publicada y cierra sus inscripciones.");
    }
    return header;
  }
  function participant(member,header) {
    const courseFormat=header.courseFormat||"linear";
    const points=member.points.filter(id=>!["START","FINISH"].includes(id));
    const mixedBlocks=courseFormat==="mixed"?require("./mixed-course").blocksFor(header,member.routeId,points):null;
    if(courseFormat==="mixed"&&!mixedBlocks)fail("failed-precondition","Los bloques no coinciden con la tarjeta de "+member.routeId+".");
    if(["score","free","mixed"].includes(courseFormat)){
      const assigned=new Set((header.classicPunchAssignments||[]).map(item=>item.control));
      if(!points.length||points.length!==new Set(points).size||points.some(id=>!assigned.has(id))){
        fail("failed-precondition","Revisa las balizas y pinzas de "+member.routeId+".");
      }
      if(!mixedBlocks)points.sort();
    }
    return {uid:member.uid, username:member.username, displayName:member.displayName, slot:member.participantId,
      route:member.routeId, courseFormat,points,...(mixedBlocks?{mixedBlocks}:{}),scoreRules:courseFormat==="score"?require("./score").routeRules(header.scoreRules,points):null};
  }
  function provisional(runner,record){
    if(runner.courseFormat!=="score"||record.start==null||record.finish==null||
       record.marks.length!==runner.points.length||record.marks.includes("pending"))return null;
    return require("./score").calculateScore(runner.scoreRules,runner.points,
      runner.points.filter((_,i)=>record.marks[i]==="ok"),(record.finish-record.start)*1000);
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
      const authorized=context(await tx.get(ref),actor);
      const header=await require("./private-punches").managerDesign(tx,ref,authorized),members=ref.collection("members"),cards=ref.collection("classicCards");
      if(header.status==="finished"){
        if(data.action==="finalize")return {official:true};
        fail("failed-precondition","La carrera ya tiene resultados oficiales. Consúltalos en Resultados.");
      }
      if(["list","previewFinal","finalize"].includes(data.action)){
        const [registered,results]=await Promise.all([confirmedClassicMembers(db,tx,ref),tx.get(cards)]);
        const byMember=new Map(results.docs.map(d=>[d.id,d.data()]));
        const rows=registered.map(d=>{
          const stored=byMember.get(d.uid)||empty();
          const runner=participant(d,header);
          if(stored.version && (stored.route!==runner.route || JSON.stringify(stored.points)!==JSON.stringify(runner.points))){
            fail("failed-precondition","La tarjeta guardada no coincide con el recorrido de "+runner.slot+".");
          }
          return {...runner,start:stored.start,finish:stored.finish,marks:stored.marks,version:stored.version};
        });
        if(data.action!=="list"){
          const review=reviewClassic(rows,fail);
          if(data.action==="previewFinal")return review;
          if(data.token!==review.token)fail("aborted","Las tarjetas han cambiado. Revisa el resumen de nuevo.");
          if(review.counts.withdrawn && data.confirmWithdrawals!==true)fail("failed-precondition","Confirma los abandonos sin llegada.");
          const at=FieldValue.serverTimestamp();
          for(const row of rows)tx.create(ref.collection("results").doc(row.uid),officialResult(ref.id,header,row,at));
          tx.update(ref,{status:"finished",finishedAt:at,updatedAt:at,resultsConsolidatedAt:at,
            classicResultsVersion:1,classicClosedBy:actor.uid,resultCount:rows.length,resultFinishedCount:review.counts.valid,
            resultIncompleteCount:review.counts.invalid+review.counts.withdrawn,resultNotStartedCount:review.counts.absent});
          return {official:true};
        }
        const grid=await require("./start-grid").paperGrid(tx,ref,header,registered,HttpsError);
        for(const row of rows)Object.assign(row,grid.byUid.get(row.uid),{score:provisional(row,row)});
        return {name:header.eventName||ref.id,scheduleVersion:grid.version,timeZone:grid.zone,rows,pins:header.classicPunchAssignments||[]};
      }
      if(data.action!=="save"||typeof data.uid!=="string"||!data.uid||data.uid.length>128||data.uid.includes("/")||['.','..'].includes(data.uid))fail("invalid-argument","Tarjeta desconocida.");
      if(data.scheduleVersion!=null && data.scheduleVersion!==(header.startGridVersion||0))
        fail("aborted","Han cambiado los turnos. Actualiza la lista antes de guardar.");
      const card=cards.doc(data.uid);
      const [m,stored]=await Promise.all([tx.get(members.doc(data.uid)),tx.get(card)]);
      const confirmed=await confirmedClassicMember(db,tx,ref,m);
      if(!confirmed)fail("failed-precondition","El corredor no figura entre los confirmados.");
      const runner=participant(confirmed,header),previous=stored.exists?stored.data():empty();
      const start=time(data.start),finish=time(data.finish);
      if(finish!==null&&(start===null||finish<start))fail("invalid-argument","La llegada requiere una salida anterior o igual.");
      if(!runner.slot||!runner.route||!runner.points.length||!Array.isArray(data.marks)||data.marks.length!==runner.points.length||
        data.marks.some(v=>!["pending","ok","missing","wrong"].includes(v)))fail("invalid-argument","Revisa las casillas del recorrido asignado.");
      if(finish===null&&data.marks.some(v=>v!=="pending"))fail("invalid-argument","Registra la llegada antes de corregir las casillas.");
      if(previous.start!==null&&start===null||previous.finish!==null&&finish===null)fail("invalid-argument","Puedes corregir la hora registrada, pero no dejarla vacía.");
      const unchanged=start===previous.start&&finish===previous.finish&&data.marks.every((v,i)=>v===(previous.marks[i]||"pending"));
      if(unchanged)return {version:previous.version,score:provisional(runner,previous)};
      if(data.version!==previous.version)fail("aborted","Otra persona ha actualizado esta tarjeta. Vuelve a abrirla para revisar sus cambios.");
      const version=previous.version+1,record={start,finish,marks:data.marks,route:runner.route,points:runner.points,version,updatedBy:actor.uid,updatedAt:FieldValue.serverTimestamp()};
      tx.set(card,record);
      tx.create(card.collection("revisions").doc(String(version)),record);
      return {version,score:provisional(runner,record)};
    });
  };
}
module.exports={createClassicFinish};
