"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createPunchReviews}=require("../punch-reviews");
const {calculateScore}=require("../score");
class Failure extends Error{constructor(code,msg){super(msg);this.code=code;}}
const valid={mode:"validate",reason:"Comprobado por el juez de control."};
const reject={mode:"reject",reason:"Se confirma la lectura original."};
async function setup(format="linear",paper=false){
  const event={ownerUid:"org",eventName:"Prueba",status:"finished",courseFormat:format,classificationVersion:2,
    publishedAt:{seconds:60},scoreRules:{minutes:1,penalty:5,tie:"controls",points:{B1:10,B2:20,B3:30}},
    ...(paper?{classicResultsVersion:1,punchMethod:"classic"}:{liveRunId:"run"})};
  const ids=["B1","B2","B3"],score=format==="score",penaltyMs=paper||score?0:900000;
  if(format==="mixed")event.publishedMixedCourses=[{id:"R1",blocks:[
    {type:"linear",controls:["B1","B2"]},{type:"free",controls:["B3"]}]}];
  const r={eventId:"E",ownerUid:"org",runnerUid:"a",participantId:"P1",routeId:"R1",courseFormat:format,
    startedAtMs:100000,finishedAtMs:200000,durationMs:100000,classificationVersion:2,
    status:paper&&!score?"incomplete":"finished",officialDurationMs:paper&&!score?null:100000+penaltyMs,
    controlExpectedCount:3,controlDetectedCount:2,penaltyMs,
    score:score?calculateScore(event.scoreRules,ids,["B1","B3"],100000):null,
    ...(paper?{punchMethod:"classic",classicCardVersion:2,classicOutcome:score?"valid":"invalid",
      classicMarks:["ok","wrong","ok"],routePoints:ids}:
      {routePoints:["START",...ids,"FINISH"],runId:"run",penaltyPerControlMs:900000,pendingControlCount:score?0:1,
       controlPasses:ids.map((checkpointId,i)=>({checkpointId,passedAtMs:[110000,null,180000][i],detected:i!==1,source:["qr","pending","gps"][i]}))})};
  const data=new Map([["events/E",event],["events/E/results/a",r],["events/E/results/b",
    {...r,status:"finished",runnerUid:"b",participantId:"P2",durationMs:110000,officialDurationMs:110000,penaltyMs:0,classicOutcome:paper?"valid":null}]]);
  const ref=path=>({path,doc:k=>ref(path+"/"+k),collection:k=>ref(path+"/"+k),where:()=>ref(path),orderBy:()=>ref(path),limit:()=>ref(path)});
  const snap=(path,row)=>({id:path.split("/").pop(),data:()=>structuredClone(row)});
  let chain=Promise.resolve(),breakWrite=false;
  const db={collection:ref,runTransaction:fn=>{
    const op=chain.then(async()=>{
      const writes=new Map();
      const out=await fn({
        get:async({path})=>{
          assert.equal(writes.size,0,"Firestore exige leer antes de escribir");
          if(path.split("/").length%2===0)return snap(path,data.get(path));
          return {docs:[...data].filter(([p])=>p.startsWith(path+"/")&&!p.slice(path.length+1).includes("/")).map(([p,r])=>snap(p,r))};
        },
        create:({path},v)=>{assert(!data.has(path));writes.set(path,v);},
        update:({path},v)=>{assert(data.has(path));writes.set(path,{...data.get(path),...v});}
      });
      if(breakWrite&&writes.size){breakWrite=false;throw Error("Fallo simulado");}
      for(const [k,v] of writes)data.set(k,structuredClone(v));return out;
    });
    chain=op.catch(()=>{});return op;
  }};
  const fn=createPunchReviews({db,HttpsError:Failure,requireVerified:q=>q.auth,cleanEventId:x=>x,
    publicationStructureVersion:t=>String(t?.seconds||""),canonicalControlId:id=>String(id).toUpperCase(),
    assertManagerForEvent:a=>{if(!["org","admin"].includes(a.uid))throw new Failure("permission-denied");}});
  let id;
  const call=(action,args={},uid="org")=>fn({auth:{uid},data:{id,action,account:uid,eventId:"E",...args}});
  const {key}=await call("mine",{},"a");
  id=(await call("submit",{key,reason:"missing",comment:"Revisar",control:"B2"},"a")).id;
  await call("review");
  const preview=(decision=valid,user)=>call("preview",{decision},user);
  const apply=(p,user)=>call("apply",{decision:p.decision,token:p.token},user);
  return {r,event,call,preview,apply,read:()=>data.get("events/E/results/a"),data,fail:()=>{breakWrite=true;}};
}
test("Previa sin escritura, cambio de puesto y copia privada completa del original",async()=>{
  const {data,preview,apply,read,r,call}=await setup(),initial=structuredClone(data);
  const p=await preview();assert.deepEqual(data,initial);assert.equal(p.moves.length,2);
  assert.equal(p.before.general,2);assert.equal(p.after.general,1);
  assert.equal(p.before.penalty,900000);assert.equal(p.after.penalty,0);
  await apply(p);assert.equal(read().resultRevision,1);assert.equal(read().officialDurationMs,100000);
  assert.equal(read().controlPasses[1].passedAtMs,null);assert.equal(read().controlPasses[2].splitMs,null);
  assert.deepEqual([...data].find(([k])=>k.endsWith("/history/original"))[1],r);
  const q=await call("detail");assert.equal(q.original.source,"pending");assert.equal(q.resolverUid,"org");
  const mine=(await call("mine",{},"a")).requests[0];
  assert.equal(mine.status,"accepted");assert.equal(mine.resolution.reason,valid.reason);
  assert(!("resolverUid" in mine||"affected" in mine||"original" in mine));
});
test("Rechazar deja resultado, cabecera y puestos intactos",async()=>{
  const {preview,apply,data,read,r,event}=await setup(),p=await preview(reject);
  assert.deepEqual(p.moves,[]);assert.equal((await apply(p)).status,"rejected");
  assert.deepEqual(read(),r);assert.deepEqual(data.get("events/E"),event);
});
test("Dos revisores y doble envío se serializan. Un solo cambio",async()=>{
  const {preview,apply,read}=await setup(),p=await preview(),other=await preview(reject,"admin");
  const outcomes=await Promise.allSettled([apply(p),apply(other,"admin"),apply(p)]);
  assert.equal(outcomes[1].reason.code,"aborted");assert(outcomes[2].value.duplicate);
  assert.equal(read().resultRevision,1);
});
test("Fallo al confirmar y reintento sin escrituras parciales",async()=>{
  const {data,preview,apply,fail}=await setup(),p=await preview(),before=structuredClone(data);
  fail();await assert.rejects(apply(p),/Fallo simulado/);assert.deepEqual(data,before);
  assert.equal((await apply(p)).status,"accepted");
});
test("Rechaza vista obsoleta, actor ajeno, motivo alterado o en blanco",async()=>{
  const {preview,apply,data}=await setup(),p=await preview();
  await assert.rejects(preview(valid,"a"),{code:"permission-denied"});
  await assert.rejects(apply(p,"admin"),{code:"aborted"});
  await assert.rejects(apply({...p,decision:reject}),{code:"aborted"});
  await assert.rejects(preview({...valid,reason:" "}),{code:"invalid-argument"});
  data.get("events/E/results/b").officialDurationMs=99999;
  await assert.rejects(apply(p),{code:"aborted"});
});
test("Hora válida, límites, orden y cambio de hora sin cambiar el tiempo de llegada",async()=>{
  const {preview,apply,read,r}=await setup();
  for(const at of [0,90000,109000,180001,210000])await assert.rejects(preview({...valid,at}));
  r.controlPasses[1]={checkpointId:"B2",detected:true,source:"qr",passedAtMs:130000};
  r.pendingControlCount=0;r.penaltyMs=0;r.officialDurationMs=100000;
  await apply(await preview({...valid,mode:"time",at:140000}));
  assert.equal(read().controlPasses[2].splitMs,40000);assert.equal(read().officialDurationMs,100000);
});
test("Descarte, penalización no duplicada y sin reutilizar la hora del descarte",async()=>{
  const {r,preview,apply,read}=await setup();
  r.controlPasses[1]={checkpointId:"B2",detected:false,source:"discard",passedAtMs:140000};
  r.discardedControls=[{checkpointId:"B2"}];r.discardedControlCount=1;r.pendingControlCount=0;
  await apply(await preview());assert.equal(read().penaltyMs,0);assert.equal(read().discardedControlCount,0);
  assert.equal(read().controlPasses[1].passedAtMs,null);
});
for(const paper of [true,false])for(const format of ["linear","score","free"])
 test(format+(paper?" · tarjeta":" · móvil")+" con varios recorridos",async()=>{
  const {event,r,preview,apply,read,data}=await setup(format,paper);
  data.get("events/E/results/b").routeId="R2";
  const p=await preview({...valid,mode:paper?"ok":"validate"});
  assert.equal(p.after.general,null);assert.equal(p.after.route,1);await apply(p);
  assert.equal(read().controlDetectedCount,3);
  if(paper){assert.equal(read().classicOutcome,"valid");assert.equal(read().classicCardVersion,2);}
  if(format==="score"){assert.equal(read().score.net,55);assert.equal(read().score.deduction,5);}
  else if(paper)assert.equal(data.get("events/E").resultFinishedCount,2);
  assert.equal(event.resultsRevision,undefined);assert.equal(r.resultRevision,undefined);
 });
test("No completar un abandono ni adivinar una penalización",async()=>{
 const {r,preview,apply,read}=await setup();
 r.status="incomplete";r.finishReason="runner_manual_incomplete";r.officialDurationMs=null;
 r.penaltyMs=123;await assert.rejects(preview());r.penaltyMs=900000;
 await apply(await preview());assert.equal(read().status,"incomplete");assert.equal(read().officialDurationMs,null);
});
test("Dos controles sucesivos conservan sus originales y caduca la segunda vista previa",async()=>{
 const {preview,apply,call,read,data}=await setup();
 const {key}=await call("mine",{},"a");
 const {id}=await call("submit",{key,reason:"time",comment:"Hora",control:"B3"},"a");
 await call("review",{id});
 const second={id,decision:{mode:"time",at:190000,reason:"Hora acreditada"}};
 const stale=await call("preview",second);
 await apply(await preview());
 await assert.rejects(call("apply",{...second,token:stale.token}),{code:"aborted"});
 const current=await call("preview",second);
 await call("apply",{...second,token:current.token});
 assert.equal(read().resultRevision,2);
 const copies=[...data].filter(([k])=>k.endsWith("/history/original")).map(([,v])=>v.resultRevision||0);
 assert.deepEqual(copies,[0,1]);
 assert.equal((await call("mine",{},"a")).requests.length,2);
});
test("Una tarjeta válida que pierde la marca queda sin puesto y sin tiempo oficial",async()=>{
 const {preview,apply,r,read}=await setup("linear",true);
 Object.assign(r,{classicMarks:["ok","ok","ok"],classicOutcome:"valid",status:"finished",officialDurationMs:100000,controlDetectedCount:3});
 const p=await preview({...valid,mode:"wrong"});assert.equal(p.after.route,null);
 await apply(p);assert.equal(read().classicOutcome,"invalid");assert.equal(read().officialDurationMs,null);
});
test("En libre se reordena por la hora comprobada y al invalidar se restaura la penalización",async()=>{
 const {preview,apply,read}=await setup("free");
 await apply(await preview({...valid,at:190000}));assert.deepEqual(read().routePoints,["START","B1","B3","B2","FINISH"]);
 const f=await setup("free");
 Object.assign(f.r,{penaltyMs:0,pendingControlCount:0,officialDurationMs:100000,controlDetectedCount:3});
 Object.assign(f.r.controlPasses[1],{detected:true,passedAtMs:150000,source:"qr"});
 await f.apply(await f.preview({...valid,mode:"missing"}));assert.equal(f.read().penaltyMs,900000);
 assert.equal(f.read().controlDetectedCount,2);
});
test("Score sin reglas conservadas no acepta una rectificación",async()=>{
 const {event,preview}=await setup("score");delete event.scoreRules;
 await assert.rejects(preview(),{code:"failed-precondition"});
});

test("Mixta exige hora acreditada y respeta tanto la secuencia lineal como la frontera del bloque",async()=>{
  const {preview,apply,read,call}=await setup("mixed");
  assert.equal((await call("detail")).evidence.block.number,1);
  await assert.rejects(preview(),/hora verificable/);
  for(const at of [105000,110000,180000,190000])await assert.rejects(preview({...valid,at}),/orden de los bloques/);
  await apply(await preview({...valid,at:140000}));
  assert.equal(read().mixedBlocks.length,2);
  assert.equal(read().penaltyMs,0);
  assert.equal(read().controlPasses[2].splitMs,40000);
});
test("Mixta permite invertir visitas dentro del mismo bloque libre sin adelantar el bloque",async()=>{
  const {preview,apply,read,event}=await setup("mixed");
  event.publishedMixedCourses[0].blocks=[{type:"linear",controls:["B1"]},{type:"free",controls:["B2","B3"]}];
  await assert.rejects(preview({...valid,at:105000}),/orden de los bloques/);
  await apply(await preview({...valid,at:190000}));
  assert.deepEqual(read().routePoints,["START","B1","B3","B2","FINISH"]);
});
test("Mixta con pinzas rectifica la casilla sin crear hora ni acreditar el orden",async()=>{
  const {preview,apply,read,event}=await setup("mixed",true);
  const mark={...valid,mode:"ok"};
  const blocks=event.publishedMixedCourses[0].blocks;
  blocks[0].controls.reverse();
  await assert.rejects(preview(mark),/bloques publicados/);
  blocks[0].controls.reverse();
  await apply(await preview(mark));
  assert.equal(read().classicOutcome,"valid");
  assert.deepEqual(read().classicMarks,["ok","ok","ok"]);
  assert.equal(read().orderVerified,false);
  assert.equal(read().controlPasses,undefined);
});
