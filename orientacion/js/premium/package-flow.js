import {setRaceInfoContext} from "../../../js/v2/race/race-info-ui.js?v=2.0.78";
import '../../../js/v2/bootstrap.js';
import {doc,onSnapshot,collection,query,where} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import {httpsCallable} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js';
let review={id:'',members:[],invites:[],membersReady:false,invitesReady:false,error:''},reviewUnsubs=[];
let publishedDesign=null,downloadUrl=null,privateUrl=null,exportUid="";
function exportSessionCurrent(){
 const auth=globalThis.MILITOPO_V2_AUTH;
 return Boolean(exportUid&&auth?.uid===exportUid&&["organizer","super_admin"].includes(auth.role));
}
function releasePrivateExport(){
 if(privateUrl)URL.revokeObjectURL(privateUrl);
 privateUrl=null;exportUid="";publishedDesign=null;
 dialog?.querySelector("[data-private-zip]")?.remove();
}
let eventId='',header=null,unsub=null,running=false,roster=[],dialog=null,percentage=0,previousFocus=null;
const currentId=()=>String(document.getElementById('eventId')?.value||'').trim();
const ready=()=>Boolean(header?.registrationClosed===true&&header.status==='published'&&eventId===currentId());
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function call(name,data){const services=await globalThis.MILITOPO_V2.firebase();return (await httpsCallable(services.functions,name)(data)).data;}
function installStyle(){if(document.getElementById('mp-package-style'))return;const style=document.createElement('style');style.id='mp-package-style';style.textContent=`
.mp-package-dialog{box-sizing:border-box;position:fixed;inset:0;width:100vw;max-width:none;height:100dvh;max-height:none;margin:0;border:0;padding:24px;background:#0d271d;color:#fff;z-index:2147483647;overflow:auto;font-family:system-ui,sans-serif}
.mp-package-dialog::backdrop{background:#0d271d}.mp-package-dialog:not([open]){display:none}.mp-package-dialog[open]{display:grid;place-items:center}.mp-package-card{width:min(100%,520px);text-align:center}.mp-package-card h1{font-size:clamp(24px,5vw,36px);margin:22px 0 12px}.mp-package-card p{line-height:1.6;color:#d6e5dc;overflow-wrap:anywhere}.mp-package-card a[download]{display:inline-block;padding:12px;color:#f3d787;font-weight:700}.mp-package-card progress{width:100%;height:16px;accent-color:#e4ae3f}.mp-package-percent{font-size:52px;color:#efbd54;font-weight:800}.mp-package-card button{display:block;width:100%;min-height:52px;margin-top:14px;border:0;border-radius:14px;padding:14px;background:#e4ae3f;color:#10291e;font:700 16px system-ui;cursor:pointer}.mp-package-spinner{width:44px;height:44px;border:4px solid #476457;border-top-color:#e4ae3f;border-radius:50%;margin:auto;animation:mp-package-spin 1s linear infinite}@keyframes mp-package-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.mp-package-spinner{animation:none}}
.mp-registration{padding:18px;margin:16px 0;border:1px solid #cfdbc9;border-radius:16px;background:#f0f5ed;color:#163b29}.mp-registration button{min-height:48px;padding:12px;border:0;border-radius:10px;background:#174b33;color:white;font-weight:700}.mp-registration p{font-size:14px;line-height:1.5}

.mp-registration{box-sizing:border-box;width:100%;max-width:100%;padding:clamp(16px,3vw,28px);background:#f7faf6;border:1px solid #d7e4d9;border-radius:22px;box-shadow:0 12px 32px #10291e12}
.mp-close-heading small{font-size:10px;letter-spacing:.1em;font-weight:800;color:#667b6c}.mp-close-heading h2{font-size:26px;margin:8px 0;color:#163b29}.mp-close-heading p{color:#5d7163}
.mp-close-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:20px 0}.mp-close-stats article{padding:16px;border-radius:16px;background:#e8f0e8;display:grid;gap:5px;color:#174b33}.mp-close-stats strong{font-size:30px}.mp-close-stats span{font-size:12px;line-height:1.4}
.mp-close-table{overflow-x:auto;border:1px solid #dbe5dc;border-radius:14px;margin:12px 0 22px}.mp-close-table table{border-collapse:collapse;width:100%;font-size:13px;text-align:left}.mp-close-table th{padding:12px;background:#e6eee5;color:#234b34}.mp-close-table td{padding:12px;border-top:1px solid #dbe5dc;overflow-wrap:anywhere;color:#234532}.mp-close-table tr:nth-child(even){background:#edf3ed}
.mp-close-warning{padding:16px;border-radius:14px;background:#fff1e7;border:1px solid #f0d3bb;margin:20px 0;color:#803b25}.mp-registration button.mp-close-danger,.mp-package-card button.mp-close-danger{background:#b42e31;color:white;width:100%;min-height:54px;border-radius:14px}.mp-registration button:disabled{opacity:.55;cursor:default}.mp-package-card button.mp-close-cancel{background:#25493a;color:white}
#mpRegistrationReview{display:none}
`;document.head.appendChild(style);}
function openDialog(){installStyle();previousFocus=document.activeElement;dialog=document.createElement('dialog');dialog.className='mp-package-dialog';dialog.setAttribute('aria-labelledby','mp-package-title');dialog.addEventListener('cancel',e=>e.preventDefault());document.body.appendChild(dialog);dialog.showModal();}
function closeDialog(){releasePrivateExport();if(downloadUrl){URL.revokeObjectURL(downloadUrl);downloadUrl=null;}dialog?.close();dialog?.remove();dialog=null;running=false;roster=[];publishedDesign=null;previousFocus?.focus?.();refreshControls();}
function screen(title,message,{done=false,error=false}={}){
 dialog.innerHTML=`<section class="mp-package-card mp-package-export ${done?'is-complete':error?'is-error':'is-preparing'}">${!done&&!error?'<div class="mp-package-spinner" aria-hidden="true"></div>':''}<small>MILITOPO · MATERIAL DE CARRERA</small><h1 id="mp-package-title">${esc(title)}</h1><p role="status">${esc(message)}</p>${!error?`<div class="mp-package-percent">${done?100:percentage}%</div><small>AVANCE ESTIMADO</small><progress max="100" value="${done?100:percentage}" aria-label="Preparación del ZIP"></progress>`:''}${done?'<p>Comprueba el archivo en Descargas. El navegador no puede confirmar por sí solo que se haya guardado.</p><button data-confirm>CONFIRMO QUE HE DESCARGADO EL ARCHIVO</button>':error?'<button data-confirm>VOLVER Y REVISAR</button>':''}</section>`;
 dialog.querySelector('[data-confirm]')?.addEventListener('click',closeDialog);dialog.querySelector('button')?.focus();
}
function progress(done,total,label){if(!dialog)return;percentage=Math.max(percentage,Math.min(90,Math.round(5+85*Math.max(0,done)/Math.max(1,total))));screen('Preparando tu ZIP',label||'Reuniendo los archivos…');}
function compression(percent){if(!dialog)return;percentage=Math.max(percentage,Math.min(99,Math.round(90+Number(percent||0)*.09)));screen('Comprimiendo el material','Terminando el archivo. Mantén esta pantalla abierta.');}
async function download(){
 if(running)return {ok:false,error:'Hay una descarga en curso'};
 running=true;percentage=0;openDialog();document.getElementById("zipProgressBox")?.remove();screen('Comprobando participantes','Verificando el cierre y los recorridos en Firebase…');
 const id=currentId(),uid=globalThis.MILITOPO_V2_AUTH?.uid;
 exportUid=uid;
 try{
  const result=await call('getOrientationPackageRoster',{eventId:id});
  if(!uid||uid!==exportUid||!exportSessionCurrent()||id!==currentId())throw new Error('La carrera seleccionada ha cambiado. Vuelve a abrir la descarga.');
  if(!result.punchMethod && header?.punchMethod==="classic")throw new Error("Actualiza la función getOrientationPackageRoster antes de descargar las tarjetas.");
  if(result.punchMethod==="classic"&&(result.rosterVersion!==(result.courseFormat==="mixed"?5:result.courseFormat==="score"?4:result.courseFormat==="free"?3:2)||(header?.courseFormat==="free"&&result.courseFormat!=="free")))throw new Error("Actualiza getOrientationPackageRoster en Firebase para descargar el material nominal.");
  if(header?.courseFormat==="free"&&result.courseFormat!=="free")throw new Error("Actualiza getOrientationPackageRoster antes de imprimir el orden libre.");
  if((header?.courseFormat==="score"||result.courseFormat==="score")&&(!result.scoreRules||result.courseFormat!=="score"))throw new Error("Actualiza getOrientationPackageRoster antes de imprimir Score.");
  if(result.punchMethod==="classic"&&!Number.isInteger(result.scheduleVersion))throw Error("Actualiza getOrientationPackageRoster en Firebase para imprimir los turnos.");
  if((header?.courseFormat==="mixed"||result.courseFormat==="mixed")&&
      (result.courseFormat!=="mixed"||result.participants?.some(m=>!m.mixedBlocks?.length)))
    throw Error("Faltan bloques mixtos. Comprueba el despliegue de getOrientationPackageRoster.");
  publishedDesign=result;
  roster=result.participants||[];if(!roster.length)throw new Error('No hay participantes confirmados.');
  const old=globalThis.__MILITOPO_SUPPRESS_ZIP_TOAST__;globalThis.__MILITOPO_SUPPRESS_ZIP_TOAST__=true;
  let output;try{output=await globalThis.generateZip();}finally{globalThis.__MILITOPO_SUPPRESS_ZIP_TOAST__=old;}
  if(!output?.ok)throw new Error(output?.error||'No se pudo generar el ZIP.');
  if(!exportSessionCurrent()||id!==currentId())throw new Error("Ha cambiado la cuenta o la carrera.");
  const warnings=output.warnings||[];
  screen(warnings.length?'ZIP preparado con avisos':'ZIP preparado',`${output.filename}. Descarga enviada al navegador.${warnings.length?' Revisa estas incidencias: '+warnings.join(' · '):''}`,{done:true});
  if(output.privateBlob){
   checkPrintedGrid(result);
   privateUrl=URL.createObjectURL(output.privateBlob);
   const privateLink=document.createElement("a");
   dialog.querySelector("[data-confirm]").textContent="CERRAR DESCARGAS";
   privateLink.href=privateUrl;privateLink.download=output.privateName;
   privateLink.dataset.privateZip="";
   privateLink.textContent="Descargar ZIP privado · Meta y montaje";
   privateLink.style.cssText="display:block;padding:13px;border:1px solid #d8b45f;border-radius:14px;color:#ffe09b;text-align:center;font-weight:800";
   privateLink.addEventListener("click",event=>{
    try{checkPrintedGrid(result)}catch(error){event.preventDefault();releasePrivateExport();screen("Vuelve a abrir la descarga",error.message,{error:true})}
   });
   const notice=document.createElement("p");
   notice.textContent="Solo para la organización. Guarda este segundo archivo aparte. Entrega a cada corredor únicamente su PDF individual.";
   dialog.querySelector("[data-confirm]").before(notice,privateLink);
  }
  if(output.blob){
   downloadUrl=URL.createObjectURL(output.blob);
   const link=document.createElement('a');
   link.href=downloadUrl;link.download=output.filename;link.textContent='Guardar otra copia del ZIP';
   dialog.querySelector('[data-confirm]').before(link);
  }
  // El enlace privado vive solo mientras esté abierto este diálogo.
  const {privateBlob,...publicReceipt}=output;
  publishedDesign=null;
  return publicReceipt;
 }catch(error){releasePrivateExport();screen('No se ha completado la descarga',error?.message||String(error),{error:true});return {ok:false,error:String(error?.message||error)};}
}
function confirmClosure(review){
 return new Promise(resolve=>{
  dialog.innerHTML=`<section class="mp-package-card"><small>CIERRE DE INSCRIPCIONES</small><h1 id="mp-package-title">¿Cerrar participantes?</h1><div class="mp-close-stats"><article><strong>${Number(review.participantCount)||0}</strong><span>Confirmados con recorrido</span></article><article><strong>${Number(review.pendingCount)||0}</strong><span>Invitaciones sin responder</span></article></div><p>Las invitaciones pendientes quedarán bloqueadas. No podrás añadir ni retirar participantes. El ZIP incluirá únicamente a los participantes confirmados con su recorrido.</p>${header?.punchMethod==="classic"?"<p>Después del cierre, puedes asignar las horas en 04 Turnos de salida e imprimir en 05 Paquete del organizador.</p>":""}<p>Este cierre no inicia ni finaliza la carrera. Revisa la tabla antes de confirmar; no hay opción de reabrir las inscripciones.</p><button class="mp-close-danger" data-accept-close>SÍ, CERRAR PARTICIPANTES</button><button class="mp-close-cancel" data-cancel-close>VOLVER A REVISAR</button></section>`;
  dialog.querySelector('[data-accept-close]').onclick=()=>resolve(true);
  const cancel=dialog.querySelector('[data-cancel-close]');cancel.onclick=()=>resolve(false);cancel.focus();
 });
}
async function closeRegistration(){
 if(running)return;const id=currentId();
 running=true;openDialog();screen('Revisando inscripciones','Comprobando participantes e invitaciones pendientes…');
 try{
  const review=await call('closeOrientationRegistration',{eventId:id,preview:true});
  if(id!==currentId())throw new Error('La carrera seleccionada ha cambiado. Vuelve a revisar el cierre.');
  if(review.confirmationToken){
   if(!await confirmClosure(review)){closeDialog();return;}
   screen('Cerrando participantes','Aplicando el cierre confirmado…');
   await call('closeOrientationRegistration',{eventId:id,confirmationToken:review.confirmationToken});
  }
  if(header?.punchMethod==="classic"){
   screen('Participantes cerrados','En Gestionar carrera, guarda los horarios en 04 Turnos de salida. Después descarga las tarjetas en 05 Paquete del organizador. Si prefieres salida manual, puedes ir al 05 directamente.',{done:true});
   return;
  }
  screen('Participantes cerrados','Descarga el ZIP desde Gestionar carrera. Después abre LIVE para iniciar cuando comience la actividad.',{error:true});dialog.querySelector('button').textContent='VOLVER A LA CARRERA';
  const live=document.createElement('button');live.textContent='IR A LIVE PARA INICIAR';live.className='mp-live-shortcut';live.onclick=()=>{closeDialog();openLive();};dialog.querySelector('.mp-package-card').appendChild(live);
 }catch(error){screen('No se pudieron cerrar las inscripciones',error?.message||String(error),{error:true});}
}

function reason(){
 if(!header||eventId!==currentId())return 'Selecciona una carrera y espera a que se compruebe su estado.';
 if(header.status!=='published')return 'El ZIP se descarga con la carrera publicada, después de cerrar participantes y antes de iniciar.';
 return header.registrationClosed===true?'Participantes cerrados. ZIP disponible con las asignaciones confirmadas.':'ZIP bloqueado: entra en Invitar participantes → 02 Cerrar participantes y confirma el cierre.';
}
function stopReview(){reviewUnsubs.forEach(fn=>fn());reviewUnsubs=[];review={id:'',members:[],invites:[],membersReady:false,invitesReady:false,error:''};}
async function watchReview(){
 const body=document.getElementById('r1WorkspaceBody');
 if(!eventId||body?.dataset.r5Tab!=='roster'||!body.closest('[data-premium-tool="participants"]')){if(review.id)stopReview();return;}
 if(review.id===eventId)return;
 stopReview();const id=eventId;review.id=id;
 try{
  const {firestore}=await globalThis.MILITOPO_V2.firebase();if(review.id!==id)return;
  const failed=()=>{if(review.id!==id)return;review.error='No se pudo comprobar el resumen. Revisa la conexión y vuelve a abrir esta pestaña.';refreshControls();};
  reviewUnsubs.push(onSnapshot(collection(firestore,'events',id,'members'),snap=>{if(review.id!==id)return;review.members=snap.docs.map(d=>({...d.data(),id:d.id}));review.membersReady=true;refreshControls();},failed));
  reviewUnsubs.push(onSnapshot(query(collection(firestore,'invitations'),globalThis.MILITOPO_V2_AUTH?.role==='super_admin'?where('eventId','==',id):where('createdBy','==',globalThis.MILITOPO_V2_AUTH.uid)),snap=>{if(review.id!==id)return;review.invites=snap.docs.filter(d=>d.data().eventId===id).map(d=>({...d.data(),id:d.id}));review.invitesReady=true;refreshControls();},failed));
 }catch(_){if(review.id===id){review.error='No se pudo cargar el resumen. Vuelve a abrir esta pestaña.';refreshControls();}}
}
function openLive(){
 globalThis.MILITOPO_PREMIUM?.get?.('event-builder')?.close?.();
 queueMicrotask(()=>{
  globalThis.MILITOPO_PREMIUM?.get?.('organizer-home')?.close?.();
  globalThis.MILITOPO_R1_SHELL?.premiumModule?.('live');
 });
 return true;
}
function registrationHtml(){
 const closed=header?.registrationClosed===true,loaded=review.id===eventId&&review.membersReady&&review.invitesReady&&!review.error;
 const active=review.members.filter(m=>String(m.status||'active')==='active');
 const pending=review.invites.filter(i=>String(i.status||'pending')==='pending');
 const removed=review.members.length-active.length;
 const name=row=>row.displayName||row.targetDisplayName||(row.username?'@'+row.username:'')||(row.targetUsername?'@'+row.targetUsername:'')||row.email||row.targetEmail||row.uid||row.id;
 const own=header?.ownerUid===globalThis.MILITOPO_V2_AUTH?.uid,all=globalThis.MILITOPO_V2_AUTH?.role==="super_admin";
 const row=(m,confirmed)=>`<li><div><strong>${esc(name(m))}</strong>${m.username&&m.displayName?`<small>@${esc(m.username)}</small>`:""}${confirmed?`<span>Plaza <b>${esc(m.participantId||m.webParticipantId||'Sin asignar')}</b> · Recorrido <b>${esc(m.routeId||m.courseId||'Sin asignar')}</b></span>`:`<span>${closed?'Bloqueada por cierre':'Sin responder'}</span>`}</div>${own&&confirmed&&m.id!==globalThis.MILITOPO_V2_AUTH?.uid?`<button type="button" data-contact-runner="${esc(m.id)}" aria-label="Enviar mensaje a ${esc(name(m))}">Mensaje</button>`:""}</li>`;
 const title=closed?"Bloqueadas":"Pendientes";
 return `<header class="mp-close-heading"><small>INSCRIPCIONES · ${closed?'CERRADAS':'REVISIÓN'}</small><h2>${closed?'Lista definitiva':'Revisa las plazas'}</h2><p>${closed?'Consulta las asignaciones del grupo.':'Comprueba las plazas y los recorridos antes de cerrar.'}</p></header>${review.error?`<p role="alert">${esc(review.error)}</p>`:!loaded?'<p role="status">Comprobando participantes e invitaciones…</p>':`<div class="mt-stat"><div><strong>${active.length}</strong>Confirmados</div><div><strong>${pending.length}</strong>${all?title:'Mis '+title.toLowerCase()}</div></div>
 <input data-review-search type="search" aria-label="Buscar en la lista" autocomplete="off" placeholder="Nombre, plaza o recorrido">
 <p data-result hidden role="status">Sin coincidencias en esta lista.</p>
 <details open><summary>Confirmados · ${active.length}</summary><ul>${active.map(m=>row(m,true)).join('')||'<li>Sin plazas confirmadas.</li>'}</ul></details>
 <details open><summary>${all?'Invitaciones':'Mis invitaciones'} ${title.toLowerCase()} · ${pending.length}</summary><ul>${pending.map(m=>row(m,false)).join('')||'<li>Ninguna en esta lista.</li>'}</ul></details>
 ${removed?`<p>Fuera del paquete por retirada · ${removed}</p>`:''}`}

 <div class="mp-close-warning"><strong>${closed?'Inscripciones bloqueadas':'Qué ocurrirá al cerrar'}</strong><p>No se podrán añadir ni retirar participantes. Las invitaciones sin responder ya no podrán aceptarse. El ZIP incluirá a los participantes confirmados con recorrido; la carrera seguirá publicada hasta que la inicies.</p></div><button class="mp-close-danger" data-close-registration ${closed||!loaded||!active.length||header?.status!=='published'||running?'disabled':''}>${closed?'🔒 PARTICIPANTES CERRADOS':'CERRAR PARTICIPANTES'}</button>${closed&&header?.punchMethod==='classic'?'<p>En Gestionar carrera, configura 04 Turnos de salida si quieres imprimir las horas. Descarga las tarjetas en 05 Paquete del organizador.</p>':closed?'<p>Descarga el ZIP desde Gestionar carrera → Paquete del organizador.</p><button class="mp-live-shortcut" data-open-live>IR A LIVE PARA INICIAR →</button>':''}`;
}
function refreshControls(){
 const closed=header?.registrationClosed===true&&eventId===currentId();
 document.querySelectorAll('[data-mpb-registration-cta]').forEach(button=>{
  if(closed&&header?.punchMethod==='classic'){
   button.removeAttribute('data-mpb-open-live');button.removeAttribute('data-mpb-open-participants');
   button.setAttribute('data-mpb-download-package','');button.textContent='DESCARGAR TARJETAS';
   const note=button.closest('.mpb-preflight-action-card')?.querySelector('p');if(note)note.textContent='Inscripciones cerradas. Las tarjetas llevan el nombre y el recorrido de cada participante.';
   return;
  }
  button.removeAttribute('data-mpb-download-package');
  button.toggleAttribute('data-mpb-open-live',closed);button.toggleAttribute('data-mpb-open-participants',!closed);
  button.classList.toggle('mpb-registration-start',closed);button.textContent=closed?'▶ INICIAR CARRERA':'INVITAR PARTICIPANTES →';
  const note=button.closest('.mpb-preflight-action-card')?.querySelector('p');if(note)note.textContent=closed?'Participantes cerrados. Descarga el ZIP y abre LIVE para iniciar la carrera.':'Las invitaciones ya están habilitadas.';
 });
 document.querySelectorAll('.mpb-live-shortcut').forEach(card=>card.hidden=closed);
 const panel=document.getElementById('m2Invitations');
 if(panel){
  const label=panel.querySelector('.m2-user-picker>label');if(label?.firstChild?.nodeType===3)label.firstChild.textContent='BUSCAR USUARIOS';
  let box=document.getElementById('mpRegistrationReview');if(!box){box=document.createElement('section');box.id='mpRegistrationReview';box.className='mp-registration';}
  if(box.parentNode!==panel.parentNode||box.previousElementSibling!==panel)panel.insertAdjacentElement('afterend',box);
  const html=registrationHtml();if(box._view!==html){const old=box.querySelector('[data-review-search]'),val=box.dataset.race===eventId?old?.value||'':'',focused=old&&old===document.activeElement;
  box.dataset.race=eventId;box._view=html;box.innerHTML=html;
  const search=box.querySelector('[data-review-search]');
  if(search){
   const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
   search.value=val;
   search.oninput=()=>{
    const q=norm(search.value);let matches=0;
    for(const d of box.querySelectorAll('details')){
     let hits=0;
     for(const li of d.querySelectorAll('li')){
      li.hidden=!!q&&(!li.firstElementChild||!norm(li.firstElementChild.innerText||li.firstElementChild.textContent).includes(q));
      if(!li.hidden)hits++;
     }
     if(q&&hits)d.open=true;
     d.hidden=!!q&&!hits;matches+=hits;
    }
    box.querySelector('[data-result]').hidden=!q||!!matches;
   };
   search.oninput();if(focused)search.focus({preventScroll:true});
  }
  for(const b of box.querySelectorAll('[data-contact-runner]'))b.onclick=async()=>{
   const event=eventId,uid=globalThis.MILITOPO_V2_AUTH?.uid;b.disabled=true;
   try{
    const {openMailbox}=await import('../ui/private-support.js?v=2.1.71');
    const svc=await globalThis.MILITOPO_V2.firebase();
    if(b.isConnected&&event===currentId()&&uid===svc.auth.currentUser?.uid)openMailbox({...svc,manager:true},{event,peer:b.dataset.contactRunner});
   }catch{if(b.isConnected)b.textContent="Reintentar"}finally{b.disabled=false}
  };
  
box.querySelector('[data-close-registration]')?.addEventListener('click',closeRegistration);box.querySelector('[data-open-live]')?.addEventListener('click',openLive);}
  if(header?.registrationClosed===true){panel.querySelectorAll('#m2InviteCreate,#m2InviteSelectedCreate,#m2InviteBulkCreate').forEach(b=>b.disabled=true);const status=panel.querySelector('#m2InviteStatus');if(status)status.textContent='Inscripciones cerradas. Las invitaciones pendientes ya no podrán aceptarse.';}
 }
 document.querySelectorAll('[data-mpp-action="download-package"]').forEach(button=>{
  if(button.closest('.mp-step'))return;
  const enabled=ready()&&!running;button.disabled=!enabled;button.setAttribute('aria-disabled',String(!enabled));button.textContent=enabled?'DESCARGAR ZIP':'🔒 ZIP BLOQUEADO';
  const note=button.closest('[data-management-kind="package"]')?.querySelector('#mpp-reason-package');if(note)note.textContent=reason();
 });
}

async function watchEvent(){const id=currentId();if(id===eventId){refreshControls();watchReview();return}if(exportUid&&eventId)releasePrivateExport();finishDialog?.close();unsub?.();unsub=null;eventId=id;header=null;stopReview();refreshControls();if(!id)return;
 try{const {firestore}=await globalThis.MILITOPO_V2.firebase();if(id!==eventId)return;unsub=onSnapshot(doc(firestore,'events',id),snap=>{if(id!==eventId)return;header=snap.exists()?snap.data():null;if(header)setRaceInfoContext({...header,eventId:id},true);refreshControls();globalThis.dispatchEvent(new Event("militopo:registration-state"));},()=>{header=null;refreshControls();});}catch(_){header=null;}
}
const isClassic=id=>Boolean(id&&id===currentId()&&eventId===id&&header?.punchMethod==="classic");
let finishDialog=null;
async function openFinish(id){
 const uid=globalThis.MILITOPO_V2_AUTH?.uid;
 const isCurrent=()=>Boolean(uid&&globalThis.MILITOPO_V2_AUTH?.uid===uid&&isClassic(id)&&ready());
 if(!isCurrent())throw new Error("Selecciona una carrera clásica publicada con inscripciones cerradas.");
 const {openClassicFinish}=await import("./classic-finish.js?v=2.1.36");
 if(isCurrent()&&!finishDialog?.open)finishDialog=openClassicFinish({eventId:id,call,isCurrent});
}
function checkPrintedGrid(design){
 if(!exportSessionCurrent()||design.eventId!==currentId()||!ready()||(header.startGridVersion||0)!==design.scheduleVersion)
   throw Error("La carrera o los turnos han cambiado. Vuelve a descargar el paquete actualizado.");
}
globalThis.MILITOPO_PACKAGE=Object.freeze({reportConfig:id=>id===eventId&&id===currentId()?{format:header?.courseFormat,values:header?.scoreRules?.points,paper:isClassic(id)}:{},checkPrintedGrid,ready,reason,isClassic,openFinish,openLive,download,publishedDesign:()=>publishedDesign,progress,compression,active:()=>running,roster:()=>roster});
installStyle();setInterval(watchEvent,1200);watchEvent();

globalThis.addEventListener("militopo:v2-auth-signed-out",releasePrivateExport);
globalThis.addEventListener("militopo:v2-auth-ready",()=>{if(exportUid&&!exportSessionCurrent())releasePrivateExport();finishDialog?.close();unsub?.();unsub=null;eventId="";header=null;stopReview();watchEvent();});
