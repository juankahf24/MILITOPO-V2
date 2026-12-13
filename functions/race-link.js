"use strict";
const {randomBytes} = require("node:crypto");

// Only the organizer can read the reusable secret. No token is stored in
// members, invitations, audit logs, or the event document visible to runners.
function createRaceLink({db, FieldValue, HttpsError, requireVerified, cleanEventId,
  assertManagerForEvent, loadRouteCatalog, assignInvitedRunner, appendInvitationAudit, removePlan}) {
  const invalid = () => new HttpsError("not-found", "El enlace ya no está activo. Pide otro a la organización.");
  return async request => {
    const identity = requireVerified(request);
    const {uid, token} = identity;
    const {action, secret} = request.data || {};
    const eventId = cleanEventId(request.data?.eventId);
    const managing = ["getOrCreate", "disable"].includes(action);
    if (!managing && !["view", "accept"].includes(action)) throw invalid();
    const eventRef = db.collection("events").doc(eventId);
    const linkRef = eventRef.collection("system").doc("raceLink");
    const memberRef = eventRef.collection("members").doc(uid);
    const invitations = db.collection("invitations");
    const result = await db.runTransaction(async tx => {
      const [snap, link] = await Promise.all([tx.get(eventRef), tx.get(linkRef)]);
      if (!snap.exists) throw invalid();
      const header = snap.data();
      const published = header.publishedAt || header.createdAt;
      const publication = published && Number.isFinite(published.seconds)
        ? published.seconds + "." + (published.nanoseconds || 0) : null;
      const current = link.data();
      const active = publication && current?.publication === publication && current.ownerUid === header.ownerUid;
      if (managing) assertManagerForEvent(identity, header);
      if (!managing || action === "disable") {
        if (!active || typeof secret !== "string" || !/^[a-f0-9]{64}$/.test(secret) || current.secret !== secret) throw invalid();
      }
      if (action === "disable") {
        tx.delete(linkRef);
        return {disabled:true,cleanup:current.plan?.key};
      }
      if (!publication || header.status !== "published" || header.registrationClosed === true)
        throw new HttpsError("failed-precondition", "Esta carrera no admite inscripciones en este momento.");
      if (action === "getOrCreate") {
        if (active) return {secret: current.secret};
        const key = randomBytes(32).toString("hex");
        tx.set(linkRef, {secret:key, publication, ownerUid:header.ownerUid, createdBy:uid, createdAt:FieldValue.serverTimestamp()});
        return {secret:key, created:true,cleanup:current?.plan?.key};
      }
      const member = await tx.get(memberRef);
      if (member.exists && (member.data().status || "active") !== "active")
        throw new HttpsError("permission-denied", "La organización debe revisar tu inscripción.");
      const info = {eventId, eventName:String(header.eventName || "Carrera de orientación").slice(0,140),
        courseFormat:header.courseFormat || "linear", punchMethod:header.punchMethod || "mobile"};
      if (member.exists || action === "view") return {...info, joined:member.exists};

      const email = String(token.email || "").trim().toLowerCase();
      const stateRef = eventRef.collection("system").doc("routeAssignments");
      const [profileSnap, state, byUid, byEmail, catalog] = await Promise.all([
        tx.get(db.collection("users").doc(uid)), tx.get(stateRef),
        tx.get(invitations.where("targetUid","==",uid)),
        email ? tx.get(invitations.where("targetEmail","==",email)) : null,
        loadRouteCatalog(eventRef, header, tx)
      ]);
      const profile = profileSnap.data() || {};
      if (!profile.usernameKey && !profile.username)
        throw new HttpsError("failed-precondition", "Completa tu nombre de usuario en MILITOPO antes de inscribirte.");
      const matches = new Map();
      for (const doc of [...byUid.docs, ...(byEmail?.docs || [])]) {
        const row = doc.data();
        if (row.eventId === eventId && (!row.targetUid || row.targetUid === uid)) matches.set(doc.id, doc);
      }
      const history = [...matches.values()];
      const pending = history.filter(d => d.data().status === "pending");
      if (history.some(d => d.data().status === "accepted") ||
          (!pending.length && history.some(d => ["revoked", "removed"].includes(d.data().status))))
        throw new HttpsError("permission-denied", "Pide a la organización que revise tu invitación.");
      // Reuse a direct invitation when present. Commit membership, the slot and
      // the invitation in one transaction, including checks on close/revocation.
      const ref = pending[0]?.ref || invitations.doc();
      const assignment = await assignInvitedRunner({tx, eventRef, memberRef, stateRef,
        assignmentSnap:state, catalog, member:{}, memberSnap:member, uid, profile,
        tokenEmail:email, invite:pending[0]?.data() || {}, invitationId:ref.id});
      const now = FieldValue.serverTimestamp();
      const accepted = {status:"accepted", targetUid:uid, acceptedAt:now, updatedAt:now};
      if (pending.length) {
        tx.update(ref, accepted);
        for (const other of pending.slice(1)) tx.update(other.ref,{status:"revoked", revokedAt:now, updatedAt:now});
      } else {
        tx.create(ref, {...accepted, schemaVersion:3, eventId, eventName:info.eventName, role:"runner",
          createdBy:header.ownerUid, createdAt:now, source:"raceLink",
          targetUsername:profile.username || profile.usernameKey, targetUsernameKey:profile.usernameKey || profile.username,
          targetDisplayName:profile.displayName || null});
      }
      return {...info, joined:true, invitationId:ref.id, routeId:assignment.routeId, participantId:assignment.participantId};
    });
    if(result.cleanup)await removePlan(result.cleanup);
    delete result.cleanup;
    if (result.created || result.disabled || result.invitationId) {
      const audit = result.created ? "RACE_LINK_CREATED" : result.disabled ? "RACE_LINK_DISABLED" : "RACE_LINK_ACCEPTED";
      await appendInvitationAudit(audit, uid, {eventId, invitationId:result.invitationId || null});
    }
    return result;
  };
}
module.exports = {createRaceLink};
