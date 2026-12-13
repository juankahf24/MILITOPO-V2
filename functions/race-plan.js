"use strict";
const {randomBytes}=require("node:crypto");

// Only raster pages are accepted. Build a fixed PDF without embedded files, actions or links.
function sheet(value,width,height){
  if(typeof value!=="string"||value.length>5400000)throw Error();
  const bytes=Buffer.from(value,"base64");
  if(bytes.length<100 || bytes.readUInt16BE()!==0xffd8 || bytes.readUInt16BE(bytes.length-2)!==0xffd9)throw Error();
  for(let i=2;i+10<bytes.length;){
    const tag=bytes.readUInt16BE(i),size=bytes.readUInt16BE(i+2);
    if((tag>>8)!==255||size<2||tag===0xffda)break;
    if(tag===0xffc0||tag===0xffc2){
      if(bytes.readUInt16BE(i+5)===height&&bytes.readUInt16BE(i+7)===width&&bytes[i+9]===3)return bytes;
      break;
    }
    i+=size+2;
  }
  throw Error();
}
function buildPdf(pages){
  const sections=[],offsets=[0];
  let length=0;
  function put(content){
    const b=Buffer.isBuffer(content)?content:Buffer.from(content,"latin1");
    length+=b.length;sections.push(b);
  }
  function obj(body,stream){
    const num=offsets.length;
    offsets.push(length);put(num+" 0 obj\n<< "+body);
    if(stream){put(" /Length "+stream.length+" >>\nstream\n");put(stream);put("\nendstream");}
    else put(" >>");
    put("\nendobj\n");
  }
  put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj("/Type /Catalog /Pages 2 0 R");
  obj("/Type /Pages /Count 2 /Kids [3 0 R 6 0 R]");
  for(const [index,w,h] of [[0,2376,1680],[1,1680,2376]]){
    const W=(w/8*72/25.4).toFixed(4),H=(h/8*72/25.4).toFixed(4),id=4+3*index;
    obj(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im ${id} 0 R >> >> /Contents ${id+1} 0 R`);
    obj(`/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,sheet(pages[index],w,h));
    obj("",Buffer.from(`q ${W} 0 0 ${H} 0 0 cm /Im Do Q`));
  }
  const pos=length;
  put("xref\n0 9\n0000000000 65535 f \n");
  for(const offset of offsets.slice(1))put(String(offset).padStart(10,"0")+" 00000 n \n");
  put("trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n"+pos+"\n%%EOF\n");
  if(length>6000000)throw Error();
  return Buffer.concat(sections);
}
function publication(header){
  const t=header?.publishedAt||header?.createdAt;
  return Number.isFinite(t?.seconds)?t.seconds+"."+(t.nanoseconds||0):null;
}
function active(h,l){
  return h?.status==="published"&&!h.registrationClosed&&l?.ownerUid===h.ownerUid&&
    !!publication(h)&&l?.publication===publication(h)&&!!l?.secret;
}
function averages(courses){
  const routes=[...new Map(courses.map(c=>[c.routeId,c.metrics])).values()];
  const mean=values=>values.length&&values.every(x=>Number.isFinite(x)&&x>0)?values.reduce((a,b)=>a+b,0)/values.length:null;
  const distance=mean(routes.map(m=>m?.distanceKm));
  const names=["Baja","Media","Alta"];
  const level=mean(routes.map(m=>names.map(x=>x.toUpperCase()).indexOf(String(m?.difficulty||"").trim().toUpperCase())+1));
  return {distance,level:level?names[Math.round(level)-1]:null};
}
function racePlan({db,bucket,requireVerified,cleanEventId,assertManagerForEvent,loadRouteCatalog,HttpsError}){
  const file=key=>bucket().file("racePlans/"+key+".pdf");
  const remove=key=>file(key).delete({ignoreNotFound:true}).catch(()=>{});
  async function manage(req){
    const user=requireVerified(req),{action,eventId,secret,pages,zone}=req.data||{};
    const ref=db.collection("events").doc(cleanEventId(eventId)),link=ref.collection("system").doc("raceLink");
    const check=async tx=>{
      const [event,snap]=await Promise.all([tx.get(ref),tx.get(link)]);
      const h=event.data(),l=snap.data();
      if(!h)throw new HttpsError("not-found","Carrera no disponible.");
      assertManagerForEvent(user,h);
      if(h.status!=="published"||h.registrationClosed)throw new HttpsError("failed-precondition","Inscripciones cerradas.");
      if(action!=="info"&&(!active(h,l)||secret!==l.secret))throw new HttpsError("failed-precondition","Recupera el enlace activo antes de continuar.");
      return {h,l};
    };
    if(action==="info")return db.runTransaction(async tx=>{
      const {h,l}=await check(tx);
      const {courses}=await loadRouteCatalog(ref,h,tx);
      return {...averages(courses),plan:active(h,l)?l.plan||null:null};
    });
    if(!["prepare","remove"].includes(action))throw new HttpsError("invalid-argument","Acción desconocida.");
    const {l}=await db.runTransaction(check);
    let plan=null;
    if(action==="prepare"){
      if(typeof zone!=="string"||!zone.trim()||zone.length>100||/[\r\n]/.test(zone))throw new HttpsError("invalid-argument","Indica la localidad de la carrera.");
      let pdf;
      try{pdf=buildPdf(pages)}catch{throw new HttpsError("invalid-argument","Revisa las imágenes y el tamaño del plano.");}
      plan={key:randomBytes(32).toString("hex"),zone:zone.trim()};
      await file(plan.key).save(pdf,{resumable:false,metadata:{contentType:"application/pdf",cacheControl:"private, no-store"}});
    }
    try{
      await db.runTransaction(async tx=>{
        const current=await check(tx);
        if(current.l.plan?.key!==l.plan?.key)throw new HttpsError("aborted","El plano ha cambiado. Abre otra vez las invitaciones.");
        tx.update(link,{plan});
      });
    }catch(error){if(plan)await remove(plan.key);throw error}
    if(l.plan?.key)await remove(l.plan.key);
    return {plan};
  }
  async function download(req,res){
    res.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"sandbox"});
    if(!["GET","HEAD"].includes(req.method))return res.status(405).end();
    const {id,key}=req.query;
    try{
      if(typeof id!=="string"||typeof key!=="string"||!/^[a-f0-9]{64}$/.test(key))throw Error();
      const ref=db.collection("events").doc(cleanEventId(id));
      const [h,l]=await db.getAll(ref,ref.collection("system").doc("raceLink"));
      if(!active(h.data(),l.data())||l.data()?.plan?.key!==key)throw Error();
      res.set({"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="MILITOPO_Plano.pdf"'});
      if(req.method==="HEAD")return res.status(200).end();
      const [bytes]=await file(key).download();
      return res.status(200).send(bytes);
    }catch{return res.status(404).end()}
  }
  return {manage,download,remove};
}
module.exports={racePlan};
