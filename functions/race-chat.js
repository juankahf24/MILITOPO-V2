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
    if(!["messages","send","unread","read"].includes(data.action)) reject("invalid-argument","Acción desconocida.");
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
        if(sequence && sequence>((await tx.get(receipt)).get("through") || 0))tx.set(receipt,{through:sequence});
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
      let query=messages.orderBy("at","desc");
      if(data.before){
        const cursor=await tx.get(messages.doc(data.before));
        if(!cursor.exists) reject("failed-precondition","Vuelve a abrir la conversación.");
        query=query.startAfter(cursor);
      }else if(data.revision){
        const newest=await tx.get(query.limit(1));
        if((newest.docs[0]?.id || "empty")===data.revision)return {unchanged:true};
      }
      const page=await tx.get(query.limit(31));
      const rows=page.docs.slice(0,30).map(s=>{
        const m=s.data();
        return {id:s.id,text:m.text,name:m.name,photo:m.photo,organizer:m.organizer,mine:m.sender===uid,at:m.at.toMillis()};
      });
      return {rows,revision:rows[0]?.id || "empty",next:page.size>30?rows[29].id:null};
    });
  };
}
module.exports={createRaceChat};
