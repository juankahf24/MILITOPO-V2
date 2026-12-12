"use strict";

const isControl=id=>id!=="START"&&id!=="FINISH";
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;

function scoreIssue(rules,ids){
  if(!rules||!integer(rules.minutes,1,1440)||!integer(rules.penalty,0,9999)||
     !["time","controls"].includes(rules.tie))return "Revisa tiempo, penalización y desempate de Score.";
  if(!rules.points||typeof rules.points!=="object"||Array.isArray(rules.points))return "Faltan los valores de las balizas.";
  const controls=ids.filter(isControl);
  if(!controls.length||new Set(controls).size!==controls.length)return "Revisa las balizas del recorrido Score.";
  const bad=controls.find(id=>!Object.hasOwn(rules.points,id)||!integer(rules.points[id],1,9999));
  return bad!==undefined?"Puntuación inválida en "+bad+".":"";
}
function routeRules(rules,ids){
  const issue=scoreIssue(rules,ids);
  if(issue)throw new Error(issue);
  const points=Object.fromEntries(ids.filter(isControl).map(id=>[id,rules.points[id]]));
  return {minutes:rules.minutes,penalty:rules.penalty,tie:rules.tie,points,maximum:Object.values(points).reduce((a,b)=>a+b,0)};
}
// El servidor usa únicamente los códigos asignados y los fichajes confirmados.
function calculateScore(rules,ids,visited,elapsed){
  const config=routeRules(rules,ids);
  const hits=[...new Set(visited)].filter(id=>Object.hasOwn(config.points,id));
  const gross=hits.reduce((total,id)=>total+config.points[id],0);
  const late=elapsed==null?0:Math.ceil(Math.max(0,elapsed-config.minutes*60000)/60000);
  const deduction=late*config.penalty;
  return {gross,late,deduction,net:Math.max(0,gross-deduction),hits:hits.length,maximum:config.maximum,
    tie:config.tie,minutes:config.minutes,penalty:config.penalty};
}

function rankScore(rows){
  const eligible=r=>r.status==="finished"&&r.score&&Number.isFinite(r.durationMs);
  function compare(a,b){
    if(!eligible(a)||!eligible(b))return Number(!!eligible(b))-Number(!!eligible(a));
    return b.score.net-a.score.net||(a.score.tie==="controls"?b.score.hits-a.score.hits:0)||a.durationMs-b.durationMs;
  }
  const sorted=[...rows].sort((a,b)=>compare(a,b)||String(a.participantId).localeCompare(String(b.participantId),"es",{numeric:true}));
  let rank=null;
  return sorted.map((row,i)=>{
    if(!eligible(row))rank=null;
    else if(!i||compare(sorted[i-1],row)!==0)rank=i+1;
    return {...row,rank,gapToLeaderMs:null};
  });
}
module.exports={scoreIssue,routeRules,calculateScore,rankScore};
