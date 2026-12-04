"use strict";

const { randomUUID } = require("node:crypto");

function createAccountManagement({ auth, db, bucket, FieldValue, HttpsError, requireSuperAdmin, roles }) {
  const roleOf = user => roles.has(user.customClaims?.role) ? user.customClaims.role : "runner";
  const deletions = db.collection("adminAccountDeletions");
  const profiles = db.collection("users");
  const audit = db.collection("systemAudit");
  const now = () => FieldValue.serverTimestamp();

  async function currentAdmin(request) {
    const identity = requireSuperAdmin(request);
    const actor = await auth.getUser(identity.uid);
    if (actor.disabled || !actor.emailVerified || roleOf(actor) !== "super_admin" ||
        (await deletions.doc(actor.uid).get()).exists) {
      throw new HttpsError("permission-denied", "Se necesita una cuenta de súper administrador activa.");
    }
    return actor;
  }

  async function list(request) {
    await currentAdmin(request);
    const token = request.data?.pageToken;
    if (token != null && (typeof token !== "string" || !token || token.length > 4096)) {
      throw new HttpsError("invalid-argument", "Página de usuarios no válida.");
    }
    const page = await auth.listUsers(100, token ?? undefined);
    const snapshots = page.users.length ? await db.getAll(...page.users.map(user => profiles.doc(user.uid))) : [];
    const users = page.users.map((user, i) => {
      const profile = snapshots[i].data() || {};
      return {
        uid: user.uid, email: user.email || "", emailVerified: user.emailVerified, disabled: user.disabled,
        role: roleOf(user), displayName: profile.displayName || user.displayName || "",
        username: profile.username || "", usernameKey: profile.usernameKey || "",
        photoURL: profile.photoURL || user.photoURL || ""
      };
    });
    return { users, nextPageToken: page.pageToken || null };
  }

  async function mutate(request, operation) {
    const identity = requireSuperAdmin(request);
    const uid = request.data?.uid;
    if (typeof uid !== "string" || !uid || uid.length > 128 || uid.includes("/") || uid === "." || uid === "..") {
      throw new HttpsError("invalid-argument", "Cuenta no válida.");
    }
    if (uid === identity.uid) throw new HttpsError("failed-precondition", "Tu propia cuenta está protegida.");
    // Serialize administrative changes. A different, currently active administrator
    // must still hold the role while changing or removing the target account.
    await currentAdmin(request);
    const lock = db.collection("adminAccountLocks").doc("mutation");
    const owner = randomUUID();
    await db.runTransaction(async tx => {
      const previous = await tx.get(lock);
      if (previous.data()?.expiresAt > Date.now()) {
        throw new HttpsError("aborted", "Hay otro cambio en curso. Vuelve a intentarlo en unos instantes.");
      }
      tx.set(lock, { owner, expiresAt: Date.now() + 120000 });
    });
    try {
      await currentAdmin(request);
      return await operation(uid, identity.uid);
    } finally {
      await db.runTransaction(async tx => {
        if ((await tx.get(lock)).data()?.owner === owner) tx.delete(lock);
      });
    }
  }

  function setRole(request) {
    return mutate(request, async (uid, actorUid) => {
      const role = request.data.role;
      if (!roles.has(role)) throw new HttpsError("invalid-argument", "Rol no válido.");
      const target = await auth.getUser(uid);
      if ((await deletions.doc(uid).get()).exists) throw new HttpsError("failed-precondition", "La baja de esta cuenta ya ha comenzado.");
      if (role !== "runner" && (target.disabled || !target.emailVerified)) {
        throw new HttpsError("failed-precondition", "La cuenta debe estar activa y tener el correo verificado.");
      }
      const previous = roleOf(target);
      if (request.data.expectedRole && previous !== request.data.expectedRole && previous !== role) {
        throw new HttpsError("failed-precondition", "El rol ha cambiado. Actualiza la lista.");
      }
      if (previous !== role) await auth.setCustomUserClaims(uid, { ...target.customClaims, role });
      const batch = db.batch();
      batch.set(profiles.doc(uid), { uid, roleMirror: role, updatedAt: now() }, { merge: true });
      batch.set(audit.doc(), { action: "USER_ROLE_CHANGED", actorUid, targetUid: uid, role, createdAt: now() });
      await batch.commit();
      return { ok: true, uid, role };
    });
  }

  function remove(request) {
    return mutate(request, async (uid, actorUid) => {
      if (request.data.confirmUid !== uid) throw new HttpsError("failed-precondition", "Confirma la cuenta que deseas eliminar.");
      const marker = deletions.doc(uid);
      const previous = await marker.get();
      if (previous.data()?.status === "complete") return { ok: true, uid };
      let target;
      try { target = await auth.getUser(uid); }
      catch (error) {
        if (error.code !== "auth/user-not-found") throw error;
        if (!previous.exists) throw new HttpsError("not-found", "Esta cuenta ya no existe.");
      }
      if (!previous.exists) {
        if (request.data.expectedRole !== roleOf(target)) throw new HttpsError("failed-precondition", "El rol ha cambiado. Actualiza la lista.");
        await marker.create({ status: "pending", actorUid, createdAt: now() });
      }
      if (target) {
        if (!target.disabled) await auth.updateUser(uid, { disabled: true });
        await auth.revokeRefreshTokens(uid);
      }
      // Remove account-owned private data while preserving race records.
      await db.recursiveDelete(profiles.doc(uid));
      await db.recursiveDelete(db.collection("privateSupport").doc(uid));
      const aliases = await db.collection("usernames").where("uid", "==", uid).get();
      for (const alias of aliases.docs) {
        await db.runTransaction(async tx => {
          if ((await tx.get(alias.ref)).data()?.uid === uid) tx.delete(alias.ref);
        });
      }
      await bucket().file(`avatars/${uid}/profile.jpg`).delete({ ignoreNotFound: true });
      const batch = db.batch();
      batch.set(marker, { status: "complete", completedAt: now() }, { merge: true });
      batch.set(audit.doc(), { action: "USER_ACCOUNT_DELETED", actorUid, targetUid: uid, createdAt: now() });
      if (target) await auth.deleteUser(uid);
      await batch.commit();
      return { ok: true, uid };
    });
  }

  return { currentAdmin, list, setRole, remove };
}

module.exports = { createAccountManagement };
