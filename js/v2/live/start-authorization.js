globalThis.MilitopoStartClock=(()=>{
  let offset=0,lastSync=0;
  const now=()=>Date.now()+offset;
  async function sync(svc){
    const api=svc?.databaseApi;
    if(!api||Date.now()-lastSync<60000)return;
    lastSync=Date.now();
    try{
      const snap=await api.get(api.ref(".info/serverTimeOffset"));
      if(Number.isFinite(snap.val()))offset=snap.val();
    }catch{lastSync=0}
  }
  const formats=new Map();
  function describe(slot,preview=false){
    if(!slot.at)return "Salida manual · Espera la autorización";
    const zone=slot.zone||"Europe/Madrid";
    if(!formats.has(zone))formats.set(zone,new Intl.DateTimeFormat("es-ES",{timeZone:zone,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}));
    const diff=Math.max(0,Math.ceil((slot.at-now())/1000));
    const time=[Math.floor(diff/3600),Math.floor(diff/60)%60,diff%60].map(n=>String(n).padStart(2,"0")).join(":");
    const notice=preview && diff>0 && diff<=(slot.lead??5)*60 ? "Prepárate · " : "";
    return notice+"Salida "+formats.get(zone).format(slot.at)+(slot.delay?" (+"+slot.delay+" min)":"")+
      (diff?" · Faltan "+time:(preview?" · Hora prevista alcanzada":" · Ya es tu turno"));
  }
  return {now,sync,describe};
})();
/* Shared by both runner race screens. The participant subscription supplies the official decision. */
globalThis.createRunnerStartAuthorization = function ({ el, raceToken, isCurrent, services }) {
  let sending = null;
  let failure = "";
  let latest = null;
  let contextEpoch = null, timer=0, syncAt=0;
  const clock=globalThis.MilitopoStartClock;

  function render(row, gpsReady, runClosed) {
    const token = raceToken();
    if (contextEpoch !== token.epoch) {
      contextEpoch = token.epoch;
      sending = null;
      failure = "";
    }
    clearTimeout(timer);
    latest = {row, gpsReady, runClosed};
    const request = el("m2raceRequestStart");
    const action = el("m2raceStart");
    const note = el("m2raceAuthError");
    const waiting = !!row && !row.startedAt && !row.finishedAt && ["not_started", "ready"].includes(row.status || "ready");
    const approval = row?.startAuthorization?.status;
    const approved = approval === "approved";
    const pending = approval === "pending";
    const assigned = Boolean(row?.routeId && row?.participantId);
    const slot=waiting&&!runClosed?row?.startSlot:null;
    const left=slot?.at?slot.at-clock.now():0;
    const early=left>(slot?.lead??5)*60000;
    let hint=el("m2raceSlotClock");
    if((slot||approved)&&!hint){
      hint=document.createElement("div");hint.id="m2raceSlotClock";
      hint.style.cssText="font:700 14px/1.3 system-ui;text-align:center;color:#ffdb89;grid-column:1/-1;font-variant-numeric:tabular-nums";
      request.before(hint);
    }
    if(hint){
      hint.hidden=!waiting||runClosed||(!slot&&!approved);
      if(slot){
        const lead=slot.lead??5;
        const aviso=early?(lead?" · Solicitud desde "+lead+" min antes":" · Solicitud a tu hora"):
          " · Ya puedes pedir autorización";
        hint.textContent=clock.describe(slot)+(slot.at&&!approved&&!pending&&!sending?aviso:"");
      }
    }
    if(hint&&approved&&waiting)hint.textContent="✓ Salida autorizada"+(left>0?" · "+clock.describe(slot):"");
    if(left>0){
      if(Date.now()>syncAt){syncAt=Date.now()+60000;Promise.resolve(services()).then(clock.sync).catch(()=>{});}
      timer=setTimeout(()=>{if(isCurrent(token)&&request.isConnected&&!request.parentElement.closest("[hidden]"))render(row,gpsReady,runClosed)},Math.min(left,1000));
    }
    request.hidden = !waiting || runClosed || approved;
    note.textContent = waiting && !approved && !pending && !runClosed ? failure : "";
    if (!waiting){request.disabled=true;action.disabled=true;return;}
    request.dataset.approval = approved ? "approved" : pending ? "pending" : "new";
    request.disabled = early || !assigned || approved || pending || Boolean(sending) || runClosed;
    request.textContent = approved ? "✓  Salida autorizada" : pending ? "Solicitud enviada · pendiente"
      : sending ? "Enviando solicitud…" : "Pedir autorización de salida";
    action.disabled = left>0 || runClosed || !approved || !assigned || !gpsReady;
    action.textContent = runClosed ? "SALIDA CERRADA" : left>0 ? "🔒 ESPERA TU TURNO" : !approved ? "🔒 INICIAR RECORRIDO"
      : !assigned ? "RECORRIDO NO DISPONIBLE" : !gpsReady ? "ACTIVA GPS PARA INICIAR" : "INICIAR RECORRIDO";
  }

  async function request() {
    const token = raceToken();
    if (!latest || !isCurrent(token) || el("m2raceRequestStart").disabled) return;
    sending = token;
    failure = "";
    const refresh = () => render(latest.row, latest.gpsReady, latest.runClosed);
    refresh();
    try {
      const svc = await services();
      if (!isCurrent(token)) return;
      const result = await svc.callable("liveStartAuthorization", {
        action:"request", eventId:token.context.eventId, expectedRunId:token.context.runId
      });
      if (!isCurrent(token)) return;
      // Approval can arrive from Live before the request acknowledgement.
      if (latest.row && latest.row.startAuthorization?.status !== "approved") {
        latest.row.startAuthorization = {status:result.data.status};
      }
    } catch (error) {
      if (isCurrent(token)) failure = error.message || "No se pudo enviar. Vuelve a intentarlo.";
    } finally {
      if (sending === token && isCurrent(token)) { sending = null; refresh(); }
    }
  }
  return {render, request};
};
