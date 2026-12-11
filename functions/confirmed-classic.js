"use strict";

// Older registrations can lack invitationId. Only match those by the same
// authenticated recipient and event, never by display name or email.
function isAccepted(invite, eventId, uid) {
  return invite?.status === "accepted" && invite.eventId === eventId && invite.targetUid === uid;
}

async function materialMember(db, tx, memberDoc, invite) {
  const m = memberDoc.data();
  if ((m.status || "active") !== "active" || (m.uid && m.uid !== memberDoc.id)) return null;
  let username = m.username || invite.targetUsername;
  let displayName = m.displayName || invite.targetDisplayName;
  if (!username || !displayName) {
    const profile = (await tx.get(db.collection("users").doc(memberDoc.id))).data() || {};
    username ||= profile.usernameKey || profile.username;
    displayName ||= profile.displayName;
  }
  username = String(username || "").trim().replace(/^@+/, "");
  return {uid: memberDoc.id, username, displayName: String(displayName || username),
    participantId: m.participantId || m.webParticipantId || "", routeId: m.routeId || m.courseId || "",
    points: Array.isArray(m.routePoints) ? m.routePoints : []};
}

async function confirmedClassicMembers(db, tx, eventRef, invitesSnapshot) {
  const [members, invites] = await Promise.all([tx.get(eventRef.collection("members")),
    invitesSnapshot || tx.get(db.collection("invitations").where("eventId", "==", eventRef.id))]);
  const byId = new Map(), byUid = new Map();
  for (const doc of invites.docs) {
    const invite = doc.data();
    if (!invite.targetUid || !isAccepted(invite, eventRef.id, invite.targetUid)) continue;
    byId.set(doc.id, invite);
    byUid.set(invite.targetUid, invite);
  }
  const rows = await Promise.all(members.docs.map(member => {
    const id = member.data().invitationId;
    const invite = id ? byId.get(id) : byUid.get(member.id);
    return isAccepted(invite, eventRef.id, member.id) ? materialMember(db, tx, member, invite) : null;
  }));
  return rows.filter(Boolean).sort((a,b) => a.participantId.localeCompare(b.participantId, "es", {numeric:true}));
}

async function confirmedClassicMember(db, tx, eventRef, member) {
  if (!member.exists) return null;
  const id = member.data().invitationId;
  if (!id) {
    const invites = await tx.get(db.collection("invitations").where("targetUid", "==", member.id));
    const accepted = invites.docs.map(d => d.data()).find(i => isAccepted(i,eventRef.id,member.id));
    return accepted ? materialMember(db,tx,member,accepted) : null;
  }
  if (typeof id !== "string" || id.includes("/")) return null;
  const invite = (await tx.get(db.collection("invitations").doc(id))).data();
  return isAccepted(invite,eventRef.id,member.id) ? materialMember(db,tx,member,invite) : null;
}

module.exports = {confirmedClassicMembers, confirmedClassicMember};
