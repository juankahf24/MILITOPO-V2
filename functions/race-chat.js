"use strict";

function createRaceChat({db, auth, requireVerified, cleanEventId, HttpsError, FieldValue}) {
  const reject = (code,message) => { throw new HttpsError(code,message); };
  return async request => {
    const {uid}=requireVerified(request);
    const actor=await auth.getUser(uid);
    if(actor.disabled || !actor.emailVerified) reject("permission-denied","La cuenta debe estar activa y verificada.");
    const data=request.data || {};
    const event=db.collection("events").doc(cleanEventId(data.eventId));
    const messages=event.collection("raceChat");
    const sending=data.action==="send";
    if(!["messages","send","unread","read","pin","unpin","archive","inbox"].includes(data.action)) reject("invalid-argument","Acción desconocida.");
    const body=typeof data.text==="string"?data.text.trim():"";
    const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
    if(sending && (!body || body.length>2000 || typeof data.id!=="string" || !uuid.test(data.id))) reject("invalid-argument","Escribe un mensaje de hasta 2000 caracteres.");
    if(data.action==="read" && (typeof data.latest!=="string" || !uuid.test(data.latest))) reject("invalid-argument","Mensaje no válido.");
    if(data.before && (typeof data.before!=="string" || !uuid.test(data.before))) reject("invalid-argument","Página no válida.");
    return db.runTransaction(async tx=>{
      const race=await tx.get(event);
      if(!race.exists) reject("not-found","Esta carrera ya no está disponible.");
      const owner=race.get("ownerUid")===uid;
      if(!owner){
        const member=await tx.get(event.collection("members").doc(uid));
        if(!member.exists || (member.get("status") || "active")!=="active") reject("permission-denied","Necesitas una plaza confirmada en esta carrera.");
      }
      const summary=event.collection("system").doc("chatActivity");
      const receipt=event.collection("chatReceipts").doc(uid);
      if(data.action==="archive" || data.action==="inbox"){
        const page=await tx.get(messages.orderBy("at","desc").limit(1));
        const latest=page.docs[0];
        if(data.action==="archive"){
          if(!latest || latest.id!==data.latest)reject("failed-precondition","Hay un mensaje nuevo. Revisa la conversación.");
          tx.set(receipt,{through:latest.get("sequence")||0,hiddenAt:latest.get("at")},{merge:true});
          return {ok:true};
        }
        const cutoff=(await tx.get(receipt)).get("hiddenAt");
        const visible=latest && (!cutoff || latest.get("at").valueOf()>cutoff.valueOf());
        return {rows:visible?[{id:event.id,latest:latest.id,preview:latest.get("text"),author:latest.get("name"),at:latest.get("at").toMillis()}]:[],next:null};
      }
      if(data.action==="unread"){
        const activity=await tx.get(summary);
        if(!activity.exists)return {unread:false};
        // A sender may have posted several times after an unread incoming message.
        const incoming=activity.get("sender")===uid?activity.get("previousOther"):activity.get("sequence");
        if(!incoming)return {unread:false};
        return {unread:incoming>((await tx.get(receipt)).get("through") || 0)};
      }
      if(data.action==="read"){
        const message=await tx.get(messages.doc(data.latest));
        const sequence=message.get("sequence");
        if(sequence && sequence>((await tx.get(receipt)).get("through") || 0))tx.set(receipt,{through:sequence},{merge:true});
        return {ok:true};
      }
      if(sending){
        const ref=messages.doc(data.id), existing=await tx.get(ref);
        if(existing.exists){
          if(existing.get("sender")!==uid || existing.get("text")!==body) reject("already-exists","Vuelve a enviar el mensaje.");
        }else{
          const profile=await tx.get(db.collection("users").doc(uid));
          const activity=await tx.get(summary);
          const previous=activity.get("sequence") || 0, sequence=previous+1;
          const previousOther=activity.get("sender")===uid?(activity.get("previousOther")||0):previous;
          tx.set(summary,{sequence,sender:uid,previousOther});
          tx.set(ref,{sequence,sender:uid,name:profile.get("displayName") || actor.displayName || (owner?"Organizador":"Participante"),photo:profile.get("photoURL") || actor.photoURL || "",organizer:owner,text:body,at:FieldValue.serverTimestamp()});
        }
        return {ok:true};
      }
      const pinRef=event.collection("system").doc("chatPin");
      const pin=(await tx.get(pinRef)).data() || null;
      if(data.action==="pin" || data.action==="unpin"){
        if(!owner) reject("permission-denied","Solo el organizador de la carrera puede fijar avisos.");
        if(data.expectedPin!==(pin?.id || null)) reject("failed-precondition","El aviso ha cambiado. Revisa el aviso actual.");
        if(data.action==="unpin"){
          if(pin) tx.delete(pinRef);
          return {pin:null};
        }
        if(typeof data.id!=="string" || !uuid.test(data.id)) reject("invalid-argument","Mensaje no válido.");
        const message=await tx.get(messages.doc(data.id));
        if(!message.exists) reject("not-found","El mensaje ya no está disponible.");
        const notice={id:message.id,name:message.get("name"),text:message.get("text")};
        tx.set(pinRef,notice);
        return {pin:notice};
      }
      let query=messages.orderBy("at","desc");
      const hiddenAt=(await tx.get(receipt)).get("hiddenAt");
      if(hiddenAt)query=query.where("at",">",hiddenAt);
      if(data.before){
        const cursor=await tx.get(messages.doc(data.before));
        if(!cursor.exists) reject("failed-precondition","Vuelve a abrir la conversación.");
        query=query.startAfter(cursor);
      }else if(data.revision){
        const newest=await tx.get(query.limit(1));
        if((newest.docs[0]?.id || "empty")===data.revision)return {unchanged:true,pin,canPin:owner};
      }
      const page=await tx.get(query.limit(31));
      const rows=page.docs.slice(0,30).map(s=>{
        const m=s.data();
        return {id:s.id,text:m.text,name:m.name,photo:m.photo,organizer:m.organizer,mine:m.sender===uid,at:m.at.toMillis()};
      });
      return {rows,pin,canPin:owner,revision:rows[0]?.id || "empty",next:page.size>30?rows[29].id:null};
    });
  };
}
module.exports={createRaceChat};
