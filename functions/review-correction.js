"use strict";
const {classify,h5Duration,resultReason}=require("./classification-policy");
const {calculateScore}=require("./score");
const known=t=>Number.isSafeInteger(t)&&t>0;
const canonical=id=>String(id||"").trim().toUpperCase();
const count=(a,fn)=>a.filter(fn).length;
function proposal(h,r,ctx,control,input,check){
  const reason=typeof input.reason==="string"?input.reason.trim():"";
  check(reason.length>0&&reason.length<=500,"Explica la decisión en un máximo de 500 caracteres.","invalid-argument");
  const mode=input.mode;
  const decision={mode,reason,at:null};
  if(mode==="reject")return {decision,patch:null};
  const ids=ctx.controls,i=ids.indexOf(control),format=h.courseFormat||"linear",score=format==="score";
  check(i>=0&&["linear","score","free","mixed"].includes(format)&&format===(r.courseFormat||"linear"),"Comprueba la modalidad y el recorrido.");
  check(known(r.startedAtMs)&&known(r.finishedAtMs)&&r.finishedAtMs>r.startedAtMs&&
    r.durationMs===r.finishedAtMs-r.startedAtMs,"Falta un intervalo de tiempo verificable. Deja la solicitud abierta.");
  check(!r.trackReconcileLease?.until||r.trackReconcileLease.until<=Date.now(),"Hay una sincronización en curso. Reintenta más tarde.");
  const patch={resultRevision:(r.resultRevision||0)+1};
  if(format==="mixed"){
    patch.mixedBlocks=require("./mixed-course").resultBlocks(h,{...r,punchMethod:ctx.paper?"classic":"mobile"},ids);
    check(patch.mixedBlocks,"Los bloques publicados no coinciden con el resultado. Revisa la asignación.");
    if(ctx.paper)patch.orderVerified=false;
  }
  let hits;
  if(ctx.paper){
    check(["ok","missing","wrong"].includes(mode),"Selecciona la marca observada en la tarjeta.","invalid-argument");
    check(["invalid","valid"].includes(r.classicOutcome)&&r.classicMarks?.length===ids.length&&
      r.classicMarks.every(m=>["ok","missing","wrong"].includes(m)),"Faltan marcas o la tarjeta corresponde a un abandono.");
    check(r.classicMarks[i]!==mode,"La marca ya consta así. No hay una rectificación que aplicar.");
    patch.classicMarks=r.classicMarks.map((m,j)=>j===i?mode:m);
    hits=ids.filter((id,j)=>patch.classicMarks[j]==="ok");
    const valid=score||hits.length===ids.length;
    Object.assign(patch,{classicOutcome:valid?"valid":"invalid",status:valid?"finished":"incomplete",
      officialDurationMs:valid?r.durationMs:null,controlMissingCount:ids.length-hits.length,
      controlValidation:valid?"complete":"incomplete"});
  }else{
    check(["validate","time","missing"].includes(mode),"Elige una corrección de fichaje.","invalid-argument");
    const raw=r.controlPasses||[],map=new Map(raw.map(p=>[canonical(p.checkpointId),p]));
    check(raw.length===ids.length&&ids.every(id=>map.has(id)),"Falta el registro individual de alguna baliza.");
    const passes=ids.map(checkpointId=>({...map.get(checkpointId),checkpointId}));
    const prev=passes[i],hit=prev.detected===true,discard=prev.discarded||prev.source==="discard";
    check(mode==="validate"?!hit:hit,"El fichaje ha cambiado o ya figura así. Abre de nuevo la solicitud.");
    check(!hit||!discard,"Hay datos contradictorios en el control.");
    const at=input.at??null;
    check(at===null||known(at),"La hora no es válida.","invalid-argument");
    check(mode!=="time"||at&&at!==prev.passedAtMs,"Indica una hora corregida distinta de la anterior.");
    check(mode!=="missing"||at===null,"Una baliza sin fichaje no puede tener hora.");
    if(format==="mixed"&&mode!=="missing"){
      check(known(at),"En Mixta indica una hora verificable para comprobar el orden de paso.");
      const index=new Map();
      patch.mixedBlocks.forEach((b,k)=>b.controls.forEach((id,j)=>index.set(id,{k,n:b.type==="linear"?j:0})));
      const here=index.get(control);
      for(const p of passes){
        if(p.checkpointId===control||!p.detected)continue;
        const other=index.get(p.checkpointId);
        const delta=other.k-here.k||other.n-here.n;
        if(delta)check(known(p.passedAtMs)&&(delta<0?p.passedAtMs<at:p.passedAtMs>at),
          "La hora no respeta el orden de los bloques o el tramo lineal. Comprueba "+p.checkpointId+".");
      }
    }
    if(at!==null){
      check(at>=r.startedAtMs&&at<=r.finishedAtMs,"La hora queda fuera de la carrera.");
      if(format==="linear")check(passes.every((p,j)=>j===i||!known(p.passedAtMs)||
        (j<i?p.passedAtMs<at:p.passedAtMs>at)),"Comprueba la hora de los controles anteriores y posteriores.");
    }
    decision.at=at;
    const validated=mode!=="missing";
    const discards=r.discardedControls||[];
    check(discards.length===(r.discardedControlCount||0)&&
      passes.every(p=>Boolean(p.discarded||p.source==="discard")===discards.some(d=>canonical(d.checkpointId)===p.checkpointId)),
      "Los descartes no coinciden con el registro. Deja la solicitud abierta.");
    const pending=Number(r.pendingControlCount),unit=r.penaltyPerControlMs??r.penaltyPerDiscardMs;
    check(Number.isSafeInteger(pending)&&pending>=0&&Number.isSafeInteger(r.penaltyMs)&&
      (score?r.penaltyMs===0&&pending===0&&!discards.length:
      known(unit)&&r.penaltyMs===(pending+discards.length)*unit),"Faltan datos de la penalización original.");
    check(r.status!=="finished"||h5Duration(r)===r.durationMs+r.penaltyMs,
      "El tiempo oficial incluye otros ajustes. No se pueden sustituir desde esta solicitud.");
    const missed=count(passes,p=>!p.detected&&!p.discarded&&p.source!=="discard");
    check(score||mode==="time"||pending===missed,"No se puede asociar la penalización con seguridad. Deja la solicitud abierta.");
    const remaining=discards.filter(d=>canonical(d.checkpointId)!==control);
    const newPending=score?0:pending+(mode==="missing"?1:mode==="validate"&&!discard?-1:0);
    const penalized=remaining.length+newPending,penalty=penalized?unit*penalized:0;
    passes[i]={checkpointId:control,detected:validated,discarded:false,pending:!validated,
      state:validated?"validated":"pending",source:"review",passedAtMs:at,penaltyMs:validated||score?0:unit,
      reviewVersion:patch.resultRevision};
    // Never use the former discard time as a visit. Unknown times break both adjacent splits.
    if(format!=="linear")passes.sort((a,b)=>(a.passedAtMs||Infinity)-(b.passedAtMs||Infinity));
    let last=r.startedAtMs;
    passes.forEach((p,j)=>{
      const t=p.detected&&known(p.passedAtMs)?p.passedAtMs:null;
      p.order=j+1;p.elapsedMs=t?t-r.startedAtMs:null;
      p.splitMs=t&&last&&t>last?t-last:null;
      last=t;
    });
    hits=passes.filter(p=>p.detected).map(p=>p.checkpointId);
    const missing=ids.length-hits.length-remaining.length;
    Object.assign(patch,{controlPasses:passes,discardedControls:remaining,discardedControlCount:remaining.length,
      pendingControlCount:newPending,penalizedControlCount:penalized,penaltyMs:penalty,
      officialDurationMs:h5Duration({...r,officialDurationMs:null,penaltyMs:penalty}),
      controlMissingCount:missing,controlCompletionPct:Math.round(1000*hits.length/ids.length)/10,
      controlValidation:(score&&r.status==="finished")||hits.length===ids.length?"complete":hits.length||remaining.length?"partial":"none_detected"});
    if(format!=="linear")patch.routePoints=["START",...passes.map(p=>p.checkpointId),"FINISH"];
    for(const [key,source] of Object.entries({controlGpsLiveCount:"gps",controlQrCount:"qr",controlTrackRecoveryCount:"gps_track_recovery",controlReviewCount:"review"}))
      patch[key]=count(passes,p=>p.detected&&p.source===source);
  }
  patch.controlDetectedCount=hits.length;
  if(score){
    try{
      const previousHits=ctx.paper?ids.filter((id,j)=>r.classicMarks[j]==="ok"):
        r.controlPasses.filter(p=>p.detected).map(p=>canonical(p.checkpointId));
      const previous=calculateScore(h.scoreRules,ids,previousHits,r.durationMs);
      if(!r.score||["net","gross","deduction","hits","tie"].some(k=>previous[k]!==r.score[k]))throw Error("Datos incompatibles");
      patch.score=calculateScore(h.scoreRules,ids,hits,r.durationMs);
    }
    catch{check(false,"No se puede reproducir la puntuación original con las reglas guardadas.");}
  }
  return {decision,patch};
}

function impact(h,rows,uid,patch){
  const rank=list=>classify(list.map(r=>({...r,courseFormat:h.courseFormat||"linear",
    classificationVersion:h.classificationVersion===2?2:1,officialDurationMs:h5Duration(r)})),h);
  const old=rank(rows),next=rank(rows.map(r=>r.runnerUid===uid?{...r,...patch}:r));
  const table=c=>{
    const route=new Map(Object.values(c.byRoute).flat().map(r=>[r.runnerUid,r.rank]));
    return new Map(c.general.map(r=>[r.runnerUid,{r,place:{general:r.rank,route:route.get(r.runnerUid)??null}}]));
  };
  const a=table(old),b=table(next),moves=[];
  for(const [id,{r,place}] of a){
    const to=b.get(id).place;
    if(place.route!==to.route||place.general!==to.general)
      moves.push({slot:r.participantId||r.runnerUid,route:r.routeId||"—",from:place,to});
  }
  const metrics=({r,place})=>({state:resultReason(r),official:h5Duration(r),penalty:r.penaltyMs??null,
    points:r.score?.net??null,hits:r.controlDetectedCount??null,version:r.resultRevision||0,...place});
  return {before:metrics(a.get(uid)),after:metrics(b.get(uid)),moves};
}
module.exports={proposal,impact};
