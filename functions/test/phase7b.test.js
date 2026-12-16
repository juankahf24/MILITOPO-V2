"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createPunchReviews}=require("../punch-reviews");
const {officialResult}=require("../classic-results");
class Failure extends Error{constructor(code,msg){super(msg);this.code=code;}}
const denied={code:"permission-denied"},old={code:"aborted"},invalid={code:"invalid-argument"},closed={code:"failed-precondition"};
function fixture(paper=false,format="linear"){
  const header={scoreRules:{minutes:30,penalty:5,tie:"time",points:{B01:10,B02:20,B03:30}},ownerUid:"org",eventName:"Prueba",status:"finished",publishedAt:{seconds:72,nanoseconds:1},
    ...(paper?{punchMethod:"classic",classicPunchAssignments:[{control:"B02",pin:{id:"PIN-X",holes:[{x:1,y:2}]}}]}:{liveRunId:"run"})};
  const r=paper?officialResult("E",header,{uid:"a",displayName:"Ana",slot:"P1",route:"R1",version:2,
    marks:["ok","wrong","missing"],points:["B01","B02","B03"],start:100,finish:200,courseFormat:format},1):
    {eventId:"E",ownerUid:"org",runnerUid:"a",status:"finished",routeId:"R1",participantId:"P1",displayName:"Ana",
      runId:"run",startedAtMs:100000,finishedAtMs:200000,courseFormat:format,
      routePoints:["START","B01","B02","B03","FINISH"],controlPasses:[
        {checkpointId:"B01",source:"qr",detected:true,passedAtMs:112000,secret:"QR-CONTENT"},
        {checkpointId:"B02",detected:false,closestDistanceM:4,closestAtMs:121000},
        {checkpointId:"B03",source:"gps",detected:true,passedAtMs:142000}]};
  const docs=new Map([["events/E",header],["events/E/results/a",r],["events/E/results/b",{...r,runnerUid:"b",participantId:"P2"}]]);
  const ref=(path,query={})=>({path,query,
    doc:id=>ref(path+"/"+id),collection:id=>ref(path+"/"+id),
    where:(field,op,value)=>ref(path,{...query,field,op,value}),
    orderBy:key=>ref(path,{...query,key}),startAfter:cursor=>ref(path,{...query,cursor}),
    count:()=>ref(path,{...query,count:true}),limit:max=>ref(path,{...query,max})});
  const read=(path,data)=>({id:path.split("/").pop(),data:()=>structuredClone(data)});
  const writes=[];
  const tx={get:async({path,query:q})=>{
    if(!path.endsWith("/requests"))return read(path,docs.get(path));
    const rows=[...docs].filter(([p,v])=>p.startsWith(path+"/")&&(!q.cursor||v.id>q.cursor)&&
      (!q.field||(q.op==="in"?q.value.includes(v[q.field]):q.value===v[q.field]))).sort(([a],[b])=>a<b?-1:1);
    return q.count?read(path,{count:rows.length}):{docs:rows.slice(0,q.max??rows.length).map(([p,v])=>read(p,v))};
  },create:({path},v)=>{assert(!docs.has(path));writes.push(path);docs.set(path,structuredClone(v));},
  update:({path},patch)=>{assert(docs.has(path));writes.push(path);Object.assign(docs.get(path),patch);}};
  let tail=Promise.resolve();
  const db={collection:k=>ref(k),runTransaction:f=>{
    const op=tail.then(()=>f(tx));tail=op.catch(()=>{});return op;
  }};
  const fn=createPunchReviews({db,HttpsError:Failure,cleanEventId:x=>x,canonicalControlId:v=>String(v).toUpperCase(),
    publicationStructureVersion:t=>t?t.seconds+":"+t.nanoseconds:"",
    requireVerified:req=>{if(!req.auth.verified)throw new Failure("unauthenticated");return req.auth;},
    assertManagerForEvent:(a,h)=>{if(a.uid!=="admin"&&a.uid!==h.ownerUid)throw new Failure("permission-denied");}});
  const call=(uid,action,args={})=>fn({auth:{uid,verified:uid!=="guest"},data:{eventId:"E",account:uid,action,...args}});
  const submit=(key,opts={})=>call("a","submit",{key,reason:"missing",comment:"  Pasé por allí  ",control:"B02",...opts});
  return {r,header,docs,writes,call,submit};
}
test("Doble envío, reintento y dos gestores conservan una sola solicitud y la primera toma en revisión",async()=>{
  const {call,submit,r,header,writes,docs}=fixture(),before=structuredClone([header,r]);
  const {key}=await call("a","mine");
  const [q,retry]=await Promise.all([submit(key),submit(key,{comment:"Otro texto"})]);
  assert.deepEqual(q,retry);assert.equal(q.comment,"Pasé por allí");
  assert.equal((await call("org","count")).total,1);
  const [first,second]=await Promise.all(["org","admin"].map(uid=>call(uid,"review",{id:q.id})));
  assert.deepEqual(first,second);assert.equal(docs.get(writes[0]).reviewerUid,"org");
  assert.equal((await submit(key)).status,"reviewing");
  assert.equal((await call("a","mine")).requests[0].reviewedAt,first.reviewedAt);
  assert.equal((await call("admin","count")).total,1);
  assert.equal(writes.length,2);assert(writes.every(p=>p.startsWith("events/E/reviewEditions/")));
  assert.deepEqual([header,r],before);
});
test("Aislamiento por cuenta, acción, propietario y sesión",async()=>{
  const {call,submit}=fixture();
  const {key}=await call("a","mine");
  const q=await submit(key,{runnerUid:"b",route:"R99",status:"approved"});
  assert.equal(q.status,"pending");
  assert.deepEqual((await call("b","mine",{runnerUid:"a"})).requests,[]);
  await assert.rejects(call("b","submit",{key}),old);
  await assert.rejects(call("b","mine",{account:"a"}),denied);
  await assert.rejects(call("other","mine"),denied);
  await assert.rejects(call("guest","mine"),{code:"unauthenticated"});
  for(const action of ["list","count","detail","review"])await assert.rejects(call("b",action,{id:q.id}),denied);
  await assert.rejects(call("org","approve",{id:q.id}),invalid);
  await assert.rejects(call("org","detail",{id:"../other"}),invalid);
});
test("Edición, salida, plaza y recorrido incompatibles",async()=>{
  const {call,submit,header,r}=fixture();
  const {key}=await call("a","mine");await submit(key);
  header.status="live";await assert.rejects(call("a","mine"),closed);
  header.status="archived";assert.equal((await call("org","count")).total,1);
  header.publishedAt.nanoseconds++;
  assert.equal((await call("org","count")).total,0);await assert.rejects(submit(key),old);
  header.publishedAt.nanoseconds--;r.routeId="R2";await assert.rejects(submit(key),old);
  r.routeId="R1";r.participantId="P3";await assert.rejects(submit(key),old);
  r.status="not_started";await assert.rejects(call("a","mine"),closed);
  r.status="incomplete";r.runId="stale";await assert.rejects(call("a","mine"),closed);
});
test("Controles y texto se validan en servidor",async()=>{
  const {call,submit,writes}=fixture(),{key}=await call("a","mine");
  for(const control of ["START","FINISH","B99",""])await assert.rejects(submit(key,{control}),invalid);
  for(const comment of ["   ","a".repeat(501),42])await assert.rejects(submit(key,{comment}),invalid);
  for(const reason of ["mark","approve",""])await assert.rejects(submit(key,{reason}),invalid);
  assert.equal(writes.length,0);
});
test("Evidencia lineal, hora de QR y muestra GPS sin revelar el código ni resolver",async()=>{
  const {call,submit}=fixture(),{key}=await call("a","mine"),{id}=await submit(key);
  const q=await call("org","detail",{id}),v=q.evidence;
  assert.equal(v.before.source,"qr");assert.equal(v.before.at,112000);assert.equal(v.after.source,"gps");
  assert.equal(v.current.closest,4);assert.equal(v.current.source,"pending");
  assert(!JSON.stringify(q).includes("QR-CONTENT"));assert.equal(q.status,"pending");
});
for(const mode of ["free","score"])test(mode+" sin hora no inventa anterior ni posterior",async()=>{
  const {call,submit,r}=fixture(false,mode),{key}=await call("a","mine"),{id}=await submit(key);
  const read=async()=> (await call("org","detail",{id})).evidence;
  assert.equal((await read()).before,undefined);assert.equal((await read()).after,undefined);
  r.controlPasses[1]={checkpointId:"B02",passedAtMs:120000,detected:true,source:"gps"};
  assert.equal((await read()).before.id,"B01");assert.equal((await read()).after.id,"B03");
});
test("Pinzas · resultado real del generador de tarjetas, plantilla solo en detalle del gestor",async()=>{
  const {header,call,submit}=fixture(true);
  const {key}=await call("a","mine");
  await assert.rejects(submit(key,{reason:"discard"}),invalid);
  const q=await submit(key,{reason:"mark"});
  const detail=await call("org","detail",{id:q.id});
  assert.equal(detail.evidence.current.source,"wrong");
  assert.equal(detail.evidence.pin.id,"PIN-X");assert.equal(detail.evidence.card,2);
  assert(!JSON.stringify([q,await call("a","mine"),await call("org","list")]).includes("PIN-X"));
  delete header.classicPunchAssignments;
  assert.equal((await call("org","detail",{id:q.id})).evidence.pin,null);
});
test("La bandeja pagina sin repetir ni perder elementos",async()=>{
  const {call,submit,r}=fixture();
  r.routePoints=Array.from({length:105},(_,i)=>"B"+(i+1));
  const {key}=await call("a","mine");
  for(const control of r.routePoints)await submit(key,{control});
  const first=await call("org","list"),last=await call("org","list",{cursor:first.next});
  assert.equal(first.rows.length,100);assert.equal(last.next,null);
  assert.equal(new Set([...first.rows,...last.rows].map(q=>q.id)).size,105);
});

test("9A.1 · la plantilla privada no viaja al corredor en las reclamaciones",async()=>{
  const {header,docs,call,submit}=fixture(true);
  docs.set("events/E/private/classicPunches",{version:1,assignments:header.classicPunchAssignments});
  delete header.classicPunchAssignments;
  const mine=await call("a","mine"),q=await submit(mine.key,{reason:"mark"});
  await assert.rejects(call("a","detail",{id:q.id}),{code:"permission-denied"});
  const view=await call("org","review",{id:q.id});
  assert.equal(view.evidence.pin.id,"PIN-X");
  assert(!JSON.stringify([mine,q,await call("a","mine")]).includes("PIN-X"));
  assert.equal(header.classicPunchAssignments,undefined);
});
