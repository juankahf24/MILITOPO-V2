"use strict";
// Fase 9A.1. Por defecto solo inventario. No se imprimen marcas ni nombres.
const {isDeepStrictEqual}=require("node:util");
const {privateRef}=require("../private-punches");
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function plan(header,secret){
  if(!header)return "absent";
  if(own(header,"classicPunches"))return "conflict";
  if(!own(header,"classicPunchAssignments"))return "clean";
  const list=header.classicPunchAssignments;
  if(!Array.isArray(list)||list.length>80)return "conflict";
  if(header.status==="live")return "live";
  if(!list.length)return "empty";
  if(secret!==undefined){
    if(secret?.version!==1||!isDeepStrictEqual(secret.assignments,list))return "conflict";
    return "duplicate";
  }
  return "move";
}
async function inspect(tx,ref,apply,FieldValue){
  const header=(await tx.get(ref)).data();
  const key=privateRef(ref);
  const old=header?.classicPunchAssignments;
  const secret=Array.isArray(old)&&old.length?(await tx.get(key)).data():undefined;
  const action=plan(header,secret);
  if(apply&&["move","duplicate","empty"].includes(action)){
    if(action==="move")tx.create(key,{version:1,assignments:old});
    // Traslado atómico. No se modifican estado, horarios, participantes o resultados.
    tx.update(ref,{classicPunchAssignments:FieldValue.delete()});
  }
  return action;
}
async function run(){
  const {services,FieldValue}=require("./_admin-common");
  const {db,projectId}=services();
  const args=process.argv.slice(2);
  if(projectId!=="militopo-v2-dev"||args.length>1||args.length&&!["--check","--apply"].includes(args[0]))
    throw new Error("Proyecto o modo incorrecto. Usa --check o --apply en militopo-v2-dev.");
  const apply=args[0]==="--apply";
  console.log(projectId,apply?"Traslado y comprobación":"Solo lectura");
  async function scan(write){
    let cursor=null;const totals={};
    for(;;){
      let query=db.collection("events").orderBy("__name__").select("classicPunchAssignments","classicPunches","status").limit(80);
      if(cursor)query=query.startAfter(cursor);
      const page=await query.get();
      for(const doc of page.docs){
        const h=doc.data();
        if(!own(h,"classicPunchAssignments")&&!own(h,"classicPunches"))continue;
        const action=await db.runTransaction(tx=>inspect(tx,doc.ref,write,FieldValue));
        totals[action]=(totals[action]||0)+1;
        if(["live","conflict"].includes(action))console.log("Revisar",doc.id,action);
      }
      if(page.size<80)break;
      cursor=page.docs.at(-1);
    }
    console.log(write?"Procesadas":"Pendientes",totals);
    return totals;
  }
  const pending=await scan(false);
  if(pending.conflict||pending.live)throw new Error("Hay una carrera en directo o datos en conflicto. Sin cambios.");
  if(apply){
    await scan(true);
    const left=await scan(false);
    if(Object.keys(left).length)throw new Error("Quedan carreras pendientes. Revisa antes de continuar.");
    console.log("Comprobación completada. No quedan plantillas en las cabeceras.");
  }
}
if(require.main===module)run().catch(error=>{console.error(error.message);process.exitCode=1});
module.exports={plan,inspect};
