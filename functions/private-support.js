"use strict";

function createPrivateSupport({auth, db, FieldValue, HttpsError, requireVerified}) {
  const threads = db.collection("privateSupport");
  const contacts = db.collection("system").doc("supportContacts");
  const fail = (code, message) => { throw new HttpsError(code, message); };
  const validId = id => typeof id === "string" && id.length > 0 && id.length <= 128 && !id.includes("/") && id !== "." && id !== "..";
  const safeContacts = data => ({email:data?.email || "", phone:data?.phone || ""});

  return async request => {
    const identity = requireVerified(request);
    const actor = await auth.getUser(identity.uid);
    const marker = uid => db.collection("adminAccountDeletions").doc(uid);
    if (actor.disabled || !actor.emailVerified || (await marker(actor.uid).get()).exists) fail("permission-denied", "La cuenta debe estar activa y verificada.");
    const admin = actor.customClaims?.role === "super_admin" && identity.token.role === "super_admin";
    const data = request.data || {};
    const uid = data.uid ?? actor.uid;
    if (!validId(uid)) fail("invalid-argument", "Cuenta no válida.");
    if (uid !== actor.uid && !admin) fail("permission-denied", "Solo puedes abrir tu conversación.");
    if(data.action==="identities"){
      if(!admin || !Array.isArray(data.ids) || data.ids.length>30 || !data.ids.every(validId)) fail("permission-denied","No puedes consultar estas identidades.");
      const ids=[...new Set(data.ids)];
      if(!ids.length)return {people:[]};
      const [profiles,records]=await Promise.all([
        db.getAll(...ids.map(id=>db.collection("users").doc(id))),
        auth.getUsers(ids.map(uid=>({uid})))
      ]);
      const accounts=new Map(records.users.map(u=>[u.uid,u]));
      return {people:profiles.map(p=>({uid:p.id,name:p.get("displayName") || accounts.get(p.id)?.displayName || "",photo:p.get("photoURL") || accounts.get(p.id)?.photoURL || ""}))};
    }
    if(data.action==="peer"){
      const room=await threads.doc(actor.uid).get();
      const last=room.get("supportMessage");
      const reply=last && await room.ref.collection("messages").doc(last).get();
      let agent=reply && reply.get("sender");
      if(!agent)agent=(await contacts.get()).get("contactUid");
      if(!agent){
        const candidates=await db.collection("users").where("roleMirror","==","super_admin").limit(1).get();
        agent=candidates.docs[0]?.id;
      }
      if(agent){
        let account;
        try{account=await auth.getUser(agent);}catch(e){if(e.code!=="auth/user-not-found")throw e;}
        if(account?.customClaims?.role==="super_admin" && !account.disabled){
          const profile=await db.collection("users").doc(agent).get();
          return {name:profile.get("displayName") || account.displayName || "Administración",photo:profile.get("photoURL") || account.photoURL || ""};
        }
      }
      return {name:"Administración MILITOPO",photo:""};
    }
    if (data.action === "contacts") return {...safeContacts((await contacts.get()).data()), admin};
    if (data.action === "configure") {
      if (!admin) fail("permission-denied", "Se necesita un súper administrador.");
      const email = String(data.email || "").trim();
      const phone = String(data.phone || "").trim().replace(/[ ()-]/g,"");
      if ((phone && !/^\+[1-9]\d{6,14}$/.test(phone)) || (email && (email.length > 254 || !/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(email)))) fail("invalid-argument", "Revisa el correo y el teléfono con prefijo internacional.");
      await contacts.set({email, phone,contactUid:actor.uid});
      return {email, phone};
    }
    const thread = threads.doc(uid);
    const incoming = admin && actor.uid !== uid ? "userMessage" : "supportMessage";
    if (data.action === "unread") {
      const own = (await threads.doc(actor.uid).get()).data();
      if (own?.supportMessage && own.supportMessage !== own.ownerRead) return {unread:true};
      if (!admin) return {unread:false};
      // Each administrator has a separate receipt. Skip previously cleared history.
      const receipt = threads.doc(actor.uid).collection("settings").doc("inbox");
      const cutoff = (await receipt.get()).get("through");
      let query = threads.orderBy("lastUserAt","desc");
      if (cutoff) query = query.where("lastUserAt",">=",cutoff);
      let cursor, newest;
      for (;;) {
        const batch = await (cursor ? query.startAfter(cursor) : query).limit(40).get();
        newest ??= batch.docs[0]?.get("lastUserAt");
        if (batch.docs.some(d => !d.get("seenBy")?.includes(actor.uid))) return {unread:true};
        if (batch.size < 40) break;
        cursor = batch.docs[batch.size-1];
      }
      if (newest && (!cutoff || !newest.isEqual(cutoff))) await receipt.set({through:newest});
      return {unread:false};
    }
    if (data.action === "read") {
      if (!validId(data.latest)) fail("invalid-argument","Mensaje no válido.");
      await db.runTransaction(async tx => {
        const snapshot = await tx.get(thread);
        const row = snapshot.data();
        if (!row || row.latest !== data.latest || !row[incoming]) return;
        if (incoming === "userMessage") {
          if (!row.seenBy?.includes(actor.uid)) tx.set(thread,{seenBy:FieldValue.arrayUnion(actor.uid)},{merge:true});
        } else if (row.ownerRead !== row.supportMessage) tx.set(thread,{ownerRead:row.supportMessage},{merge:true});
      });
      return {ok:true};
    }
    if (data.action === "send") {
      const body = typeof data.text === "string" ? data.text.trim() : "";
      if (!body || body.length > 2000 || typeof data.id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(data.id)) fail("invalid-argument", "Escribe un mensaje de hasta 2000 caracteres.");
      const recipient = uid === actor.uid ? actor : await auth.getUser(uid);
      if (recipient.disabled) fail("failed-precondition", "La cuenta está desactivada.");
      const ref = thread.collection("messages").doc(data.id);
      await db.runTransaction(async tx => {
        const [existing, removed, actorRemoved] = await Promise.all([tx.get(ref),tx.get(marker(uid)),tx.get(marker(actor.uid))]);
        if (removed.exists || actorRemoved.exists) fail("failed-precondition", "La cuenta está de baja.");
        if (existing.exists) {
          if (existing.get("sender") !== actor.uid || existing.get("text") !== body) fail("already-exists","Vuelve a enviar el mensaje.");
          return;
        }
        const at = FieldValue.serverTimestamp();
        tx.set(ref,{sender:actor.uid, support:admin, text:body, at});
        const delivery = admin ? {supportMessage:data.id} : {userMessage:data.id,lastUserAt:at,seenBy:[]};
        tx.set(thread,{name:recipient.displayName || recipient.email || uid, preview:body.slice(0,100),
          role:recipient.customClaims?.role || "runner", sender:actor.uid, author:actor.displayName || (admin?"Administración":recipient.email||uid),
          latest:data.id, at, ...delivery, ...(actor.uid===uid && admin?{ownerRead:data.id}:{})},{merge:true});
      });
      return {ok:true};
    }
    const inbox = data.action === "inbox";
    if (!inbox && data.action !== "messages") fail("invalid-argument","Acción desconocida.");
    if (inbox && !admin) fail("permission-denied","Se necesita un súper administrador.");
    const collection = inbox ? threads : thread.collection("messages");
    let query = collection.orderBy("at","desc");
    if (data.before) {
      if (!validId(data.before)) fail("invalid-argument","Página no válida.");
      const cursor = await collection.doc(data.before).get();
      if (!cursor.exists) fail("failed-precondition","Actualiza la conversación.");
      query = query.startAfter(cursor);
    }
    // A visible conversation polls only the newest record until its contents change.
    const revision = snap => {
      if (!snap) return "empty";
      const at = snap.get("at");
      return JSON.stringify([snap.id, at.seconds, at.nanoseconds]);
    };
    if (!inbox && !data.before && typeof data.revision === "string") {
      const latest = await query.limit(1).get();
      if (revision(latest.docs[0]) === data.revision) return {unchanged:true};
    }
    const page = await query.limit(31).get();
    const rows = page.docs.slice(0,30).map(snap => {
      const row = snap.data();
      return inbox ? {id:snap.id,name:row.name,preview:row.preview,at:row.at.toMillis(),
        role:row.role || "",author:row.sender===actor.uid?"Tú":row.author || "",
        unread:snap.id===actor.uid ? Boolean(row.supportMessage && row.ownerRead!==row.supportMessage) :
          Boolean(row.userMessage && !row.seenBy?.includes(actor.uid))} :
        {id:snap.id,text:row.text,mine:row.sender===actor.uid,support:row.support,at:row.at.toMillis()};
    });
    return {rows, revision:revision(page.docs[0]), next:page.size>30 ? rows[29].id : null};
  };
}

module.exports={createPrivateSupport};
