/* La cola queda separada por cuenta, carrera y publicación. */
const prefix=uid=>"militopo:field:1:"+encodeURIComponent(uid)+":";
const running=new Map();
const changed="militopo:field-change";
export function allowed(uid){
  const a=globalThis.MILITOPO_V2_AUTH;
  return !!uid && a?.uid===uid && a.emailVerified && ["organizer","super_admin"].includes(a.role);
}
export function localRecord(uid,eventId){
  const key=prefix(uid)+eventId;
  const read=()=>JSON.parse(localStorage.getItem(key)||"null");
  function write(value){
    if(!allowed(uid))throw Error("La sesión de organización ha cambiado.");
    localStorage.setItem(key,JSON.stringify(value));
    window.dispatchEvent(new CustomEvent(changed,{detail:key}));
  }
  function listen(fn,signal){
    addEventListener(changed,e=>{if(e.detail===key)fn()},{signal});
    addEventListener("storage",e=>{if(e.key===key)fn()},{signal});
  }
  function queue(id,patch){
    const value=read(),base=value?.state.points[id]||{version:0,stage:"pending",issue:""};
    if(!value?.design.points.some(p=>p.id===id))throw Error("Recarga el diseño de la carrera.");
    const prior=value.pending[id];
    if(prior?.conflict)throw Error("Resuelve primero la diferencia con el servidor.");
    value.pending[id]={version:base.version,stage:prior?.stage??base.stage,issue:prior?.issue??base.issue,
      ...patch,op:crypto.randomUUID(),at:Date.now()};
    write(value);
  }
  function resolve(id,keep,expected){
    const value=read(),row=value.pending[id];
    if(!row?.conflict)return;
    if(expected&&(row.op!==expected.op||(value.state.points[id]?.version||0)!==expected.version||value.state.generation!==expected.generation))
      throw Error("El estado cambió mientras revisabas la ficha. Abre otra vez la baliza.");
    if(!keep)delete value.pending[id];
    else{
      row.version=value.state.points[id]?.version||0;
      row.op=crypto.randomUUID();
      delete row.conflict;
    }
    write(value);
  }
  return {key,read,write,queue,listen,resolve};
}

async function remote(uid,eventId,body){
  const [{httpsCallable},services]=await Promise.all([
    import("https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js"),globalThis.MILITOPO_V2.firebase()
  ]);
  if(!allowed(uid))throw Error("Sesión finalizada.");
  const answer=await httpsCallable(services.functions,"orientationFieldOperations",{timeout:18000})({...body,eventId});
  if(!allowed(uid))throw Error("La sesión ha cambiado.");
  return answer.data;
}
export function sync(uid,eventId,action="read",call=remote){
  const disk=localRecord(uid,eventId);
  if(!navigator.onLine||!allowed(uid))return Promise.resolve();
  const prior=running.get(disk.key);
  if(prior)return prior.then(()=>sync(uid,eventId,action,call));
  async function send(command){
    const before=disk.read(),generation=before?.state.generation;
    const response=await call(uid,eventId,{generation:generation||"",...command});
    const latest=disk.read();
    if(latest && latest.state.generation!==response.state.generation && Object.keys(latest.pending).length){
      // Conservar una copia aislada de la publicación antigua. Nunca reenviar al nuevo diseño.
      localStorage.setItem(disk.key.replace("field:1:","field:archive:")+":"+latest.state.generation,JSON.stringify(latest));
    }
    const pending=latest?.state.generation===response.state.generation?latest.pending:{};
    const value={state:response.state,phase:response.phase,design:response.design||latest?.design,pending,syncedAt:Date.now()};
    for(const [id,row] of Object.entries(pending)){
      const server=value.state.points[id];
      if(server?.op===row.op){delete pending[id];continue;}
      // Una segunda edición local puede haberse guardado mientras se enviaba la primera.
      if(command.id===id && server?.op===command.op && row.version===command.version)row.version=server.version;
      if(row.version!==(server?.version||0)&&server&&server.stage===row.stage&&server.issue===row.issue){delete pending[id];continue;}
      if(row.version!==(server?.version||0))row.conflict="Otro dispositivo ha actualizado este punto.";
    }
    disk.write(value);
  }
  async function run(){
    if(action==="clear")await send({action,confirm:true});
    else if(action==="read"||!disk.read())await send({action:"read"});
    for(const id of Object.keys(disk.read()?.pending||{})){
      const row=disk.read().pending[id];
      if(!row||row.conflict||!navigator.onLine)continue;
      try{await send({action:"save",id,op:row.op,version:row.version,stage:row.stage,issue:row.issue});}
      catch(e){
        if(!["functions/failed-precondition","functions/invalid-argument","functions/not-found"].includes(e.code))throw e;
        const value=disk.read();
        if(value.pending[id]?.op===row.op){value.pending[id].conflict=e.message;disk.write(value);}
      }
    }
  }
  const task=run().finally(()=>running.delete(disk.key));
  running.set(disk.key,task);
  return task;
}

export async function resumePending(uid){
  if(!allowed(uid)||!navigator.onLine)return;
  for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix(uid)))){
    const eventId=key.slice(prefix(uid).length);
    try{
      const cached=localRecord(uid,eventId).read();
      if(Object.values(cached?.pending||{}).some(r=>!r.conflict))await sync(uid,eventId);
    }catch(e){console.warn("Montaje pendiente",e.code||e.name);}
  }
}
