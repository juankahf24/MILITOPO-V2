"use strict";
const {rankScore}=require("./score");
function participantOrder(value) {
  const text = String(value || "").trim();
  const number = Number((text.match(/\d+/) || [])[0] || 0);
  return Number.isFinite(number) && number > 0 ? number : Number.MAX_SAFE_INTEGER;
}

function h5ResultStatus(value) {
  const status = String(value || "not_started").toLowerCase();
  return ["finished", "incomplete", "not_started"].includes(status) ? status : "not_started";
}
function h5RunnerLabel(row = {}) {
  const displayName = String(row.displayName || "").trim();
  const username = String(row.username || "").replace(/^@/, "").trim();
  if (displayName && username) return `${displayName} (@${username})`;
  if (displayName) return displayName;
  if (username) return `@${username}`;
  return String(row.participantId || "Corredor");
}
function h5Duration(row = {}) {
  if(row.status==="not_started" || (row.status==="incomplete" &&
    (row.classificationVersion===2 || row.courseFormat==="free" || row.score)))return null;
  if(row.classicOutcome && row.classicOutcome!=="valid")return null;
  // F2.22: un resultado sin cronometraje no equivale a 00:00:00.
  if (row.officialDurationMs != null && String(row.officialDurationMs).trim() !== "") {
    const official = Number(row.officialDurationMs);
    return Number.isFinite(official) && official >= 0 ? official : null;
  }
  if (row.durationMs == null || String(row.durationMs).trim() === "") return null;
  const real = Number(row.durationMs);
  const penalty = row.penaltyMs == null ? 0 : Number(row.penaltyMs);
  return Number.isFinite(real) && real >= 0 && Number.isFinite(penalty) && penalty >= 0 ? real + penalty : null;
}
function h5RankRows(rows, legacy=false) {
  if(rows.some(r=>r.courseFormat==="score"))return rankScore(rows);
  const statusOrder = { finished: 0, incomplete: 1, not_started: 2 };
  const sorted = [...rows].sort((a, b) => {
    const sa = statusOrder[h5ResultStatus(a.status)] ?? 9;
    const sb = statusOrder[h5ResultStatus(b.status)] ?? 9;
    if (sa !== sb) return sa - sb;
    if (sa <= 1) {
      const da = h5Duration(a), dbb = h5Duration(b);
      if (da !== dbb) return (da ?? Number.MAX_SAFE_INTEGER) - (dbb ?? Number.MAX_SAFE_INTEGER);
    }
    const pa = participantOrder(a.participantId), pb = participantOrder(b.participantId);
    if (pa !== pb) return pa - pb;
    return h5RunnerLabel(a).localeCompare(h5RunnerLabel(b), "es", { numeric: true });
  });

  const leaderDuration = h5Duration(sorted.find(row => h5ResultStatus(row.status) === "finished" && h5Duration(row) != null));
  let previousDuration = null;
  let previousStatus = null;
  let previousRank = 0;
  let rankedOrdinal = 0;
  return sorted.map(row => {
    const status = h5ResultStatus(row.status);
    const duration = h5Duration(row);
    let rank = null;
    // Sin tiempo oficial verificable no se asigna puesto ficticio.
    if ((status==="finished" || (legacy && status==="incomplete")) && duration !== null) {
      rankedOrdinal += 1;
      if (duration != null && previousDuration !== null && duration === previousDuration && status === previousStatus) rank = previousRank;
      else rank = rankedOrdinal;
      previousDuration = duration;
      previousStatus = status;
      previousRank = rank;
    }
    return {
      ...row,
      status,
      rank,
      gapToLeaderMs: status === "finished" && rank != null && leaderDuration != null && duration != null ? Math.max(0, duration - leaderDuration) : null
    };
  });
}

function resultReason(row){
  if(row.classicOutcome)return row.classicOutcome;
  if(row.status==="not_started")return "absent";
  if(row.status==="finished")return row.penaltyMs>0?"penalized":"finished";
  if(row.finishReason==="runner_manual_incomplete"||row.manualFinishIncomplete===true)return "withdrawn";
  if(row.syncWarning===true)return "sync";
  return "incomplete";
}

// La regla queda fijada al iniciar LIVE. No reclasificar pruebas antiguas.
function legacyRanking(event){
  return event.classificationVersion!==2 && ["live","finished","archived"].includes(event.status)
    && event.punchMethod!=="classic" && (event.courseFormat||"linear")==="linear";
}
function classify(rows,event){
  const legacy=legacyRanking(event);
  const routes=new Map(),unassigned=[];
  for(const row of rows){
    if(!row.routeId){unassigned.push(row);continue;}
    if(!routes.has(row.routeId))routes.set(row.routeId,[]);
    routes.get(row.routeId).push(row);
  }
  const routeIds=[...routes.keys()].sort((a,b)=>a.localeCompare(b,"es",{numeric:true}));
  const byRoute=Object.fromEntries(routeIds.map(id=>[id,h5RankRows(routes.get(id),legacy)]));
  const byRouteOnly=!legacy && (routeIds.length>1 || unassigned.length>0);
  const general=byRouteOnly?[...routeIds.flatMap(id=>byRoute[id]),...unassigned]
    .map(row=>({...row,rank:null,gapToLeaderMs:null})):h5RankRows(rows,legacy);
  return {general,routeIds,byRoute,legacy,byRouteOnly};
}
module.exports={participantOrder,h5ResultStatus,h5Duration,resultReason,classify};
