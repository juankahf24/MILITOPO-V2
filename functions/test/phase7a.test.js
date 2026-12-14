"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {classify,h5Duration,resultReason}=require("../classification-policy");
const {trackEvidence,sampleForMap}=require("../track-evidence");
const {trackPatch,distanceMeters}=require("../p03-track-reconcile");
const {calculateScore}=require("../score");
const {officialResult}=require("../classic-results");
const event={status:"finished",courseFormat:"linear",classificationVersion:2};
const row=(id,ms,extra={})=>({runnerUid:id,participantId:id,routeId:"R01",status:"finished",durationMs:ms,courseFormat:"linear",classificationVersion:2,...extra});
const rows=[row("1",9000),row("2",10000,{routeId:"R02"}),row("3",3000,{status:"incomplete"}),row("4",null,{status:"not_started"})];
const ranks=list=>list.map(x=>x.rank);
test("dos recorridos sin puesto común, tampoco para las bajas",()=>{
 const c=classify(rows,event);
 assert.deepEqual(ranks(c.general),[null,null,null,null]);
 assert.deepEqual(ranks(c.byRoute.R01),[1,null,null]);
 assert.deepEqual(ranks(c.byRoute.R02),[1]);
 assert(c.general.every(x=>x.gapToLeaderMs===null));
});
test("lineal histórica conserva el reglamento anterior",()=>{
 const old=rows.map(r=>({...r,classificationVersion:undefined}));
 const c=classify(old,{...event,classificationVersion:undefined});
 assert.deepEqual(ranks(c.general),[1,2,3,null]);
 assert.deepEqual(ranks(c.byRoute.R01),[1,2,null]);
 assert.equal(h5Duration(old[2]),3000);
});
test("no perder filas sin recorrido ni asignarles un puesto común",()=>{
 const c=classify([...rows,row("5",1000,{routeId:null})],event);
 assert.equal(c.general.length,5);assert.equal(c.general.at(-1).rank,null);
});
test("tiempo con penalización, empate y distancia al líder",()=>{
 const c=classify([row("1",1000,{penaltyMs:900000}),row("2",901000),row("3",903000),row("4",null)],event);
 assert.deepEqual(ranks(c.general),[1,1,3,null]);
 assert.deepEqual(c.general.map(r=>r.gapToLeaderMs),[0,0,2000,null]);
 assert.equal(h5Duration({...c.general[0],officialDurationMs:901000}),901000);
 assert.equal(resultReason(c.general[0]),"penalized");
});
test("incompleto, sincronización, abandono y sin salida son distintos",()=>{
 assert.equal(h5Duration(rows[2]),null);assert.equal(resultReason(rows[2]),"incomplete");
 assert.equal(resultReason({...rows[2],syncWarning:true}),"sync");
 assert.equal(resultReason({...rows[2],finishReason:"runner_manual_incomplete"}),"withdrawn");
 assert.equal(resultReason(rows[3]),"absent");
});
test("libre mantiene el orden de puestos sin clasificar incompletos",()=>{
 const r=classify(rows.map(x=>({...x,courseFormat:"free"})),{...event,courseFormat:"free"});
 assert.deepEqual(ranks(r.byRoute.R01),[1,null,null]);assert(r.byRouteOnly);
});
const ids=["B01","B02"],rules={minutes:30,penalty:5,points:{B01:10,B02:30,B03:50},tie:"time"};
test("Score, límites exactos y control fuera de recorrido",()=>{
 assert.deepEqual([1800,1801,1860,1861,2400].map(t=>calculateScore(rules,ids,ids,t*1000).net),[40,35,35,30,0]);
 assert.equal(calculateScore(rules,ids,["B02","B02","B03"],0).net,30);
});
test("Score, desempate por tiempo o por aciertos",()=>{
 for(const tie of ["time","controls"]){
 const sc=(id,t,vis)=>row(id,t,{courseFormat:"score",score:calculateScore({...rules,tie},ids,vis,t)});
 const a=sc("A",1500000,["B02"]),b=sc("B",1861000,ids);
 const result=classify([a,b,{...a,participantId:"C",status:"incomplete"}],{...event,courseFormat:"score"});
 assert.equal(result.general[0].participantId,tie==="time"?"A":"B");
 assert.deepEqual(ranks(result.general),[1,2,null]);
 }
});
test("tarjetas en papel, solo la válida tiene puesto",()=>{
 const base={points:ids,start:1,finish:51,marks:["ok","ok"],route:"R01",slot:"1"};
 const cards=[{}, {marks:["ok","wrong"]},{finish:null},{start:null,finish:null}].map((x,i)=>officialResult("E",{}, {...base,...x,slot:String(i+1)},1));
 assert.deepEqual(cards.map(resultReason),["valid","invalid","withdrawn","absent"]);
 assert.deepEqual(ranks(classify(cards,{punchMethod:"classic",status:"finished"}).general),[1,null,null,null]);
});
const pt=(at,y=0)=>({at,seq:at,lat:38+y,lng:-1});
test("51 segundos sin señal no añaden 111 metros ni cambian tiempos",()=>{
 const p=[pt(1000),pt(52000,.001)],e=trackEvidence(p,1000,52000);
 assert.equal(e.missingMs,51000);assert.equal(e.distanceM,null);
 assert.equal(distanceMeters(p),0);
 const patch=trackPatch(p,"abc","rev",0,1,0,1000,52000);
 assert.deepEqual(patch.gpsEvidence,e);assert.equal(patch.trackDistanceM,0);
 for(const key of ["status","durationMs","officialDurationMs","controlPasses","rank"])assert(!(key in patch));
});
test("bordes, salto, bloque ausente, datos inválidos y reloj invertido",()=>{
 assert.equal(distanceMeters([pt(1),pt(30001,.001)]),111);
 assert.equal(distanceMeters([pt(1),pt(30002,.001)]),0);
 assert.equal(distanceMeters([pt(1),pt(2,.005)]),0);
 assert.equal(distanceMeters([pt(1),{...pt(2,.001),breakBefore:true}]),0);
 assert.equal(distanceMeters([pt(1),null,pt(3,.001)]),0);
 assert.equal(distanceMeters([pt(2),pt(1,.001)]),0);
 assert.equal(trackEvidence([pt(2),pt(12,.001)],1,20).missingMs,9);
 assert.equal(trackEvidence([pt(1),pt(2)],1,2).distanceM,0);
});
test("reducción para el mapa conserva cortes intermedios",()=>{
 const p=Array.from({length:12001},(_,i)=>pt(i+1));
 p[1].breakBefore=true;const out=sampleForMap(p);
 assert.equal(out.length,6000);assert(out[1].breakBefore);
 assert.equal(out.at(-1).at,12001);assert(!p[2].breakBefore);
});
