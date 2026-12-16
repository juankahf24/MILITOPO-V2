"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {managerDesign}=require("../private-punches");
const {plan,inspect}=require("../admin/migrate-private-punches");
const {createFieldOperations}=require("../field-operations");
const secret=[{control:"B01",pin:{id:"P-ONLY",holes:[{x:0,y:1}]}}];
const key={version:1,assignments:secret};
const event={ownerUid:"org",punchMethod:"classic",status:"published",registrationClosed:true};
const legacy={...event,classicPunchAssignments:secret};
function store(header=event,privateData){
  const paths=[],writes=[];
  const ref=path=>({path,id:path.split("/").at(-1),collection:id=>ref(path+"/"+id),doc:id=>ref(path+"/"+id)});
  const data=new Map([["events/E",header],["events/E/private/classicPunches",privateData]]);
  const tx={get:async r=>{
    paths.push(r.path);
    if(r.path.endsWith("/checkpoints"))return {docs:[{id:"B01",data:()=>({lat:38,lon:-1})}]};
    if(r.path.endsWith("/courses"))return {docs:[]};
    return {exists:!!data.get(r.path),data:()=>structuredClone(data.get(r.path))};
  },create:(r,d)=>writes.push([r.path,d]),update:(r,d)=>writes.push([r.path,d])};
  return {tx,ref:ref("events/E"),paths,writes,db:{collection:ref,runTransaction:fn=>fn(tx)}};
}
test("Plantilla privada preferente, sin modificar la cabecera",async()=>{
  const {tx,ref}=store(legacy,key);
  const old={...legacy,classicPunchAssignments:[]};
  const result=await managerDesign(tx,ref,old);
  assert.deepEqual(result.classicPunchAssignments,secret);
  assert.deepEqual(old.classicPunchAssignments,[]);
});
test("Compatibilidad antigua y ausencia de lecturas para móvil",async()=>{
  const {tx,ref,paths}=store(legacy);
  await managerDesign(tx,ref,{punchMethod:"mobile"});assert.equal(paths.length,0);
  assert.deepEqual((await managerDesign(tx,ref,legacy)).classicPunchAssignments,secret);
  assert.deepEqual((await managerDesign(tx,ref,event)).classicPunchAssignments,[]);
});
test("Migración con simulación, traslado y reintento sin duplicados",async()=>{
  const {tx,ref,writes}=store(legacy);
  const field={delete:()=>"DELETE"};
  assert.equal(await inspect(tx,ref,false,field),"move");assert.equal(writes.length,0);
  assert.equal(await inspect(tx,ref,true,field),"move");
  assert.deepEqual(writes,[["events/E/private/classicPunches",key],["events/E",{classicPunchAssignments:"DELETE"}]]);
  assert.equal(plan(event,key),"clean");assert.equal(plan(legacy,key),"duplicate");
  assert.equal(plan({...event,classicPunchAssignments:[]},key),"empty");
});
test("Conflicto, datos anómalos y directo detienen la operación",async()=>{
  for(const [h,p] of [[legacy,{version:1,assignments:[]}],[{...legacy,status:"live"}],[{...legacy,classicPunchAssignments:42}],[{...legacy,classicPunches:{}}]]){
    const {tx,ref,writes}=store(h,p);assert(["conflict","live"].includes(await inspect(tx,ref,true,{})));
    assert.equal(writes.length,0);
  }
});
test("Montaje comprueba al gestor antes de consultar la plantilla",async()=>{
  const {db,paths}=store(event,key);
  const call=createFieldOperations({db,HttpsError:Error,requireVerified:q=>q.auth,cleanEventId:a=>a,
    assertManagerForEvent:(a,h)=>{if(a.uid!==h.ownerUid&&a.role!=="super_admin")throw Error("denied")}});
  const get=auth=>call({auth,data:{eventId:"E",action:"read"}});
  for(const uid of ["runner","other"])await assert.rejects(get({uid}),/denied/);
  assert(!paths.some(x=>x.includes("/private/")));
  for(const auth of [{uid:"org"},{uid:"admin",role:"super_admin"}])assert.equal((await get(auth)).design.points[0].pin.id,"P-ONLY");
});
