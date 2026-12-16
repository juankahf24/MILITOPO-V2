"use strict";
const {proposal,impact}=require("./review-correction");
const {createHash}=require("node:crypto");

function digest(...parts){
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
const list=a=>Array.isArray(a)?a:[];
const number=n=>Number.isFinite(n)&&n>=0?n:null;
const reasons=["missing","time","discard","mark","other"];

// A closed publication owns a separate queue. Only a confirmed decision may change a result.
function createPunchReviews({db,HttpsError,requireVerified,cleanEventId,assertManagerForEvent,canonicalControlId:code,publicationStructureVersion:stamp}){
  function check(condition,message,error="failed-precondition"){
    if(!condition)throw new HttpsError(error,message);
  }
  function resultContext(eventId,h,publication,uid,r){
    check(r&&r.runnerUid===uid&&r.eventId===eventId&&r.ownerUid===h.ownerUid,
      "No se puede identificar el resultado de esta cuenta.","permission-denied");
    const paper=r.punchMethod==="classic";
    check(paper===(h.punchMethod==="classic")&&
      (paper||!!r.runId&&r.runId===h.liveRunId),"El resultado no coincide con esta edición.");
    check(["incomplete","finished"].includes(r.status)&&r.startedAtMs>0&&r.participantId&&r.routeId,
      "Faltan datos de salida o de asignación para abrir una revisión.");
    const controls=list(r.routePoints).map(code).filter(id=>id&&id!=="START"&&id!=="FINISH");
    check(controls.length&&controls.length===new Set(controls).size,"No hay una lista inequívoca de balizas en este resultado.");
    const key=digest(publication,uid,r.participantId,r.routeId,r.startedAtMs,r.classicCardVersion||0,[...controls].sort());
    return {key,paper,controls};
  }
  const receipt=q=>({id:q.id,control:q.control,status:q.status,created:q.created,reviewedAt:q.reviewedAt||null,
    reason:q.reason,comment:q.comment,resolution:q.resolution||null});
  const summary=q=>({id:q.id,control:q.control,status:q.status,created:q.created,name:q.name,route:q.route,slot:q.slot,paper:q.paper});
  function evidence(h,r,ctx,control){
    const passes=list(r.controlPasses);
    const rows=ctx.controls.map((id,i)=>{
      if(ctx.paper)return {id,source:r.classicMarks?.[i]||"pending"};
      const p=passes.find(x=>code(x.checkpointId)===id)||{};
      const discard=list(r.discardedControls).find(x=>code(x.checkpointId)===id);
      const source=discard||p.discarded?"discard":p.detected===true?p.source||"hit":"pending";
      return {id,source,at:number(p.passedAtMs??discard?.discardedAtMs),distance:number(p.distanceM),
        accuracy:number(p.gpsAccuracyM),received:number(p.receivedAtMs),offline:p.queuedOffline===true,
        closestAt:number(p.closestAtMs),closest:number(p.closestDistanceM),closestAccuracy:number(p.closestAccuracyM)};
    });
    const pos=ctx.controls.indexOf(control),current=rows[pos];
    const ordered=(r.courseFormat||"linear")==="linear";
    const view={current,ordered,start:number(r.startedAtMs),finish:number(r.finishedAtMs),sync:r.syncWarning===true};
    if(r.courseFormat==="mixed"){
      const blocks=require("./mixed-course").resultBlocks(h,r,ctx.controls);
      const k=blocks?.findIndex(b=>b.controls.includes(control));
      if(k>=0)view.block={number:k+1,type:blocks[k].type,controls:blocks[k].controls};
    }
    if(ctx.paper){
      const pin=list(h.classicPunchAssignments).find(a=>code(a.control)===control)?.pin;
      view.pin=pin?{id:String(pin.id||""),sample:!!pin.sample,holes:list(pin.holes).filter(p=>
        Number.isFinite(p?.x)&&Number.isFinite(p?.y)).map(({x,y})=>({x,y}))}:null;
      view.card=r.classicCardVersion||null;
      view.before=rows[pos-1]||null;
      view.after=rows[pos+1]||null;
    }else{
      // Do not infer the order of an unrecorded visit in Free or Score.
      const visits=rows.filter(p=>p.at>0&&p.source!=="pending");
      if(ordered){
        view.before=rows.slice(0,pos).reverse().find(p=>visits.includes(p))||null;
        view.after=rows.slice(pos+1).find(p=>visits.includes(p))||null;
      }else if(current.at){
        visits.sort((a,b)=>a.at-b.at);
        view.before=visits.filter(p=>p.at<current.at).pop()||null;
        view.after=visits.find(p=>p.at>current.at)||null;
      }
    }
    return view;
  }
  return async request=>{
    const actor=requireVerified(request),d=request.data||{},eventId=cleanEventId(d.eventId);
    check(d.account===actor.uid,"La sesión ha cambiado. Abre de nuevo la carrera.","permission-denied");
    const runner=["mine","submit"].includes(d.action);
    check(runner||["count","list","detail","review","preview","apply"].includes(d.action),"Acción desconocida.","invalid-argument");
    const ref=db.collection("events").doc(eventId);
    return db.runTransaction(async tx=>{
      const h=(await tx.get(ref)).data();
      check(h,"Carrera no disponible.","not-found");
      if(!runner)assertManagerForEvent(actor,h);
      check(["finished","archived"].includes(h.status),"Las revisiones se abren al finalizar la carrera.");
      const published=stamp(h.publishedAt);
      check(published||h.liveRunId,"El histórico no identifica la publicación.");
      const publication=digest(eventId,h.ownerUid,published,h.liveRunId||"");
      const queue=ref.collection("reviewEditions").doc(publication).collection("requests");
      const getResult=async uid=>(await tx.get(ref.collection("results").doc(uid))).data();
      if(runner){
        const uid=actor.uid,r=await getResult(uid),ctx=resultContext(eventId,h,publication,uid,r);
        if(d.action==="mine"){
          const snap=await tx.get(queue.where("runnerUid","==",uid));
          return {resultRevision:r.resultRevision||0,key:ctx.key,controls:ctx.controls,route:r.routeId,slot:r.participantId,
            name:r.displayName||r.username||r.participantId,eventName:h.eventName||eventId,
            runId:r.runId||"",start:r.startedAtMs,paper:ctx.paper,
            publishedMs:published?Math.floor(h.publishedAt.seconds*1000+(h.publishedAt.nanoseconds||0)/1e6):null,
            requests:snap.docs.map(s=>s.data()).filter(q=>q.key===ctx.key).map(receipt)};
        }
        check(ctx.key===d.key,"La edición o el resultado ha cambiado. Vuelve a abrir el histórico.","aborted");
        const control=code(d.control);
        check(ctx.controls.includes(control),"Baliza ajena al recorrido.","invalid-argument");
        const id=digest(ctx.key,control),doc=queue.doc(id),prior=(await tx.get(doc)).data();
        if(prior)return receipt(prior);
        const comment=typeof d.comment==="string"?d.comment.trim():"";
        check(reasons.includes(d.reason)&&comment&&comment.length<=500&&
          (ctx.paper?!["discard","time"].includes(d.reason):d.reason!=="mark"),
          "Elige un motivo y escribe un comentario de hasta 500 caracteres.","invalid-argument");
        const q={id,publication,key:ctx.key,eventId,runnerUid:uid,route:r.routeId,slot:r.participantId,
          name:r.displayName||r.username||r.participantId,paper:ctx.paper,control,reason:d.reason,comment,
          status:"pending",created:Date.now()};
        tx.create(doc,q);
        return receipt(q);
      }
      if(d.action==="count"){
        const agg=await tx.get(queue.where("status","in",["pending","reviewing"]).count());
        return {total:agg.data().count};
      }
      if(d.action==="list"){
        check(!d.cursor||/^[a-f0-9]{64}$/.test(d.cursor),"Página no válida.","invalid-argument");
        let page=queue.orderBy("__name__");
        if(d.cursor)page=page.startAfter(d.cursor);
        const rows=(await tx.get(page.limit(101))).docs;
        return {rows:rows.slice(0,100).map(s=>summary(s.data())),next:rows.length>100?rows[99].id:null};
      }
      check(typeof d.id==="string"&&/^[a-f0-9]{64}$/.test(d.id),"Solicitud no válida.","invalid-argument");
      const doc=queue.doc(d.id),q=(await tx.get(doc)).data();
      check(q&&q.publication===publication,"La solicitud ya no está disponible.","not-found");
      const r=await getResult(q.runnerUid),ctx=resultContext(eventId,h,publication,q.runnerUid,r);
      check(q.key===ctx.key&&ctx.controls.includes(q.control),"Ha cambiado la asignación. Actualiza la lista.","aborted");
      if(d.action==="apply"&&q.resolution){
        check(q.token===d.token&&q.resolverUid===actor.uid,"Otro gestor ya resolvió esta solicitud. Actualiza la bandeja.","aborted");
        return {ok:true,duplicate:true,status:q.status,resolution:q.resolution};
      }
      if(d.action==="preview"||d.action==="apply"){
        check(q.status==="reviewing"&&!q.resolution,"Actualiza la bandeja. La solicitud debe estar en revisión.","aborted");
        const {decision,patch}=proposal(h,r,ctx,q.control,d.decision||{},check);
        // Replay the same classification as 07, including members without a result.
        const [results,members]=await Promise.all([tx.get(ref.collection("results")),tx.get(ref.collection("members"))]);
        const roster=new Map(members.docs.map(m=>[m.id,m.data()]));
        const rows=results.docs.map(s=>{
          const row=s.data(),member=roster.get(s.id)||{};
          roster.delete(s.id);
          return {...row,runnerUid:s.id,routeId:row.routeId||member.routeId||member.courseId||null,
            participantId:row.participantId||member.participantId||member.webParticipantId||null};
        });
        if(h.classicResultsVersion!==1)for(const [uid,m] of roster){
          if((m.status||"active")==="active")rows.push({runnerUid:uid,status:"not_started",
            routeId:m.routeId||m.courseId||null,participantId:m.participantId||m.webParticipantId||null});
        }
        const report=impact(h,rows,q.runnerUid,patch);
        // Bind the preview to the actor, publication, all ranked documents and the exact operation.
        const versions=results.docs.map(s=>[s.id,stamp(s.updateTime),s.data().resultRevision||0]);
        const token=digest(q.id,q.key,q.reviewedAt,actor.uid,decision,report,versions,h.resultsRevision||0,
          r.controlPasses||null,r.classicMarks||null,r.activeTrackRevision||null,h.scoreRules||null);
        if(d.action==="preview")return {decision,...report,token};
        check(d.token===token,"Han cambiado los resultados o la propuesta. Calcula otra vista previa.","aborted");
        const at=Date.now(),status=patch?"accepted":"rejected";
        const resolution={...decision,decidedAt:at,before:report.before,after:report.after};
        const record={status,resolution,resolverUid:actor.uid,token,affected:report.moves};
        if(patch){
          const result=ref.collection("results").doc(q.runnerUid);
          // The exact pre-change document stays private. No manager comments go into public standings.
          tx.create(doc.collection("history").doc("original"),r);
          tx.update(result,{...patch,lastReviewAtMs:at,updatedAt:new Date(at)});
          const updated=rows.map(row=>row.runnerUid===q.runnerUid?{...row,...patch}:row);
          const total=state=>updated.filter(row=>row.status===state).length;
          const header={resultsRevision:(h.resultsRevision||0)+1,resultsRevisedAt:new Date(at)};
          if(patch.status&&patch.status!==r.status){
            header.resultFinishedCount=total("finished");
            header.resultIncompleteCount=total("incomplete");
          }
          tx.update(ref,header);
          record.editionRevision=header.resultsRevision;
        }
        tx.update(doc,record);
        return {ok:true,status,resolution};
      }
      // Solo para el detalle del gestor, antes de cualquier escritura.
      const design=await require("./private-punches").managerDesign(tx,ref,h);
      if(d.action==="review"&&q.status==="pending"){
        const update={status:"reviewing",reviewedAt:Date.now(),reviewerUid:actor.uid};
        tx.update(doc,update);
        Object.assign(q,update);
      }
      const view=evidence(design,r,ctx,q.control);
      let original=null;
      if(q.status==="accepted"){
        const saved=(await tx.get(doc.collection("history").doc("original"))).data();
        if(saved)original=evidence(h,saved,resultContext(eventId,h,publication,q.runnerUid,saved),q.control).current;
      }
      return {...summary(q),...receipt(q),runnerUid:q.runnerUid,runId:r.runId||"",evidence:view,original,
        resolverUid:q.resolverUid||null,editionRevision:q.editionRevision||null,affected:q.affected||[]};
    });
  };
}
module.exports={createPunchReviews};
