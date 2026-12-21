const root = new URL("../../../", import.meta.url);
const inOrientation = location.pathname.startsWith(new URL("orientacion/", root).pathname);
const access = new URL(inOrientation ? "orientacion/participante/acceso.html" : "acceso.html", root);

export async function endSession(signOutUser) {
  const finish = async () => {
    await signOutUser();
    try {
      localStorage.removeItem("militopo_v2_last_role");
      localStorage.removeItem("militopo_v2_auth_snapshot");
      sessionStorage.removeItem("militopo_v2_post_login_selector");
    } catch (_) {}
    globalThis.MILITOPO_V2_AUTH = null;
  };
  if (globalThis.MILITOPO_TRANSITION) {
    return globalThis.MILITOPO_TRANSITION.navigate(access, {replace:true, beforeLeave:finish, logout:true});
  }
  await finish();
  location.replace(access.href);
  return true;
}
