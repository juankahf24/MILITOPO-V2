"use strict";
const {createHash}=require("node:crypto");

function reviewClassic(rows,fail){
  if(!rows.length)fail("failed-precondition","No hay participantes confirmados.");
  const counts={valid:0,invalid:0,withdrawn:0,absent:0},exceptions=[];
  for(const row of rows){
    if(!row.slot||!row.route||!row.points.length)fail("failed-precondition","Revisa la asignación de "+row.displayName+".");
    if(row.finish!=null && (row.start==null || row.finish<row.start || row.marks.length!==row.points.length ||
        row.marks.some(mark=>!["ok","wrong","missing"].includes(mark)))){
      fail("failed-precondition","Completa la revisión de la tarjeta de "+row.displayName+" ("+row.slot+").");
    }
    const outcome=classicOutcome(row);
    counts[outcome]++;
    if(outcome==="withdrawn"||outcome==="absent")exceptions.push({name:row.displayName,slot:row.slot,outcome});
  }
  const token=createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  return {counts,exceptions,token};
}
function classicOutcome(row){
  if(row.start==null)return "absent";
  if(row.finish==null)return "withdrawn";
  if(row.courseFormat==="score")return "valid";
  return row.marks.every(mark=>mark==="ok")?"valid":"invalid";
}
function officialResult(eventId,header,row,at){
  const outcome=classicOutcome(row),status=outcome==="valid"?"finished":outcome==="absent"?"not_started":"incomplete";
  const detected=row.marks.filter(m=>m==="ok").length;
  const duration=row.finish==null?null:(row.finish-row.start)*1000;
  return {eventId,eventName:header.eventName||eventId,ownerUid:header.ownerUid,runnerUid:row.uid,
    displayName:row.displayName,username:row.username,participantId:row.slot,routeId:row.route,
    courseFormat:row.courseFormat||"linear",score:row.courseFormat==="score"?require("./score").calculateScore(header.scoreRules,row.points,row.points.filter((_,i)=>row.marks[i]==="ok"),duration):null,
    routePoints:row.points,routeControlCount:row.points.length,punchMethod:"classic",classicOutcome:outcome,
    ...(row.courseFormat==="mixed"?{mixedBlocks:row.mixedBlocks,orderVerified:false}:{}),
    classicMarks:row.marks,classicCardVersion:row.version,status,
    startedAtMs:row.start==null?null:row.start*1000,finishedAtMs:row.finish==null?null:row.finish*1000,
    durationMs:duration,officialDurationMs:outcome==="valid"?duration:null,penaltyMs:0,penalizedControlCount:0,
    controlExpectedCount:row.points.length,controlDetectedCount:detected,controlMissingCount:row.points.length-detected,...(row.courseFormat==="score"?{pendingControlCount:0}:{}),
    controlValidation:outcome==="valid"?"complete":"incomplete",controlDetectionMethod:"classic_card",
    source:"classic_card",consolidatedAt:at,createdAt:at,updatedAt:at};
}
module.exports={reviewClassic,officialResult};
