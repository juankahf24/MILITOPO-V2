import {doc,getDoc,writeBatch,serverTimestamp} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import {getAuth,updateProfile} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js';
import {openProfilePhotoMenu} from './profile-photo-ui.js?v=v2-r8l-profile-photo-square-20261009';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fields=[['bio','BIOGRAFÍA','text',180],['city','CIUDAD','text',80],['country','PAÍS','text',60],['birthDate','FECHA DE NACIMIENTO','date'],['gender','GÉNERO','select'],['weightKg','PESO (kg)','number',400],['heightCm','ALTURA (cm)','number',250]];
// Una fecha civil no debe cambiar de día al cambiar de zona horaria.
function todayLocal(){
 const now=new Date();
 return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
}
function ageAt(birth,today=todayLocal()){
 if(typeof birth!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(birth)||birth>today)return null;
 const [year,month,day]=birth.split('-').map(Number);
 const date=new Date(Date.UTC(year,month-1,day));
 if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return null;
 const years=Number(today.slice(0,4))-year-Number(today.slice(5)<birth.slice(5));
 return years>=0&&years<=120?years:null;
}
function legacyAge(p){
 if(p.birthDate||p.age==null||p.age==='')return null;
 const n=Number(p.age);
 return Number.isInteger(n)&&n>=0&&n<=120?n:null;
}
function ageText(n){return n==null?'Sin indicar':n===1?'1 año':n+' años';}
export function validatePersonalProfile(values,previous={}){
 const displayName=String(values.displayName||'').trim();
 if(!displayName||displayName.length>80)throw Error('Introduce un nombre de entre 1 y 80 caracteres.');
 const personal={};
 for(const [key,label,type,max] of fields){
  const raw=String(values[key]??'').trim();
  if(type==='date'){
   if(raw&&ageAt(raw)===null)throw Error('Comprueba la fecha de nacimiento. Debe ser válida, sin superar hoy ni los 120 años.');
   if(raw)personal.birthDate=raw;
   else if(legacyAge(previous)!==null)personal.age=legacyAge(previous);
  }else if(type==='number'){
   const n=raw===''?null:Number(raw.replace(',','.'));
   if(n!==null&&(!Number.isFinite(n)||n<(key==='heightCm'?50:1)||n>max))throw Error(`Revisa ${label.toLowerCase()}.`);
   personal[key]=n;
  }else{
   if(type==='select'&&!['','Hombre','Mujer','No binario','Prefiero no indicarlo'].includes(raw))throw Error('Selecciona una opción de género válida.');
   if(max&&raw.length>max)throw Error(`${label}: máximo ${max} caracteres.`);
   personal[key]=raw;
  }
 }
 return {displayName,personal};
}
function profileField([key,label,type,max],p){
 const value=escape(p[key]??'');
 if(type==='date')return `<label class="mp-birth">${label}<input type="date" lang="es" name="birthDate" max="${todayLocal()}" autocomplete="bday" value="${value}" aria-describedby="mp-age-note"></label>
  <div class="mp-age"><span>EDAD</span><output aria-label="Edad calculada" id="mp-age-note" aria-live="polite"></output></div>`;
 if(type==='select')return `<label class="mp-gender">${label}<select name="${key}">${['','Hombre','Mujer','No binario','Prefiero no indicarlo'].map(v=>`<option value="${v}" ${p[key]===v?'selected':''}>${v||'Sin indicar'}</option>`).join('')}</select></label>`;
 const attrs=type==='number'?`step=".1" min="${key==='heightCm'?50:1}" max="${max}"`:`maxlength="${max}"`;
 return `<label>${label}<input name="${key}" type="${type}" ${attrs} value="${value}"></label>`;
}
function styles(){if(document.getElementById('mp-personal-style'))return;const s=document.createElement('style');s.id='mp-personal-style';s.textContent=`
.mp-personal{background:#fff;color:#193c2a;border:1px solid #d9e5da;border-radius:22px;padding:clamp(18px,3vw,26px);margin:18px 0;box-shadow:0 8px 28px #153c2210;text-align:left;min-width:0}.mp-personal h2{font:800 22px/1.2 system-ui;margin:0 0 18px;color:#193c2a}.mp-personal dl{margin:0}.mp-personal dl>div{display:grid;grid-template-columns:minmax(95px,.7fr) minmax(0,1.3fr);gap:14px;padding:13px 0;border-top:1px solid #e2eae1}.mp-personal dt{font:750 11px/1.5 system-ui;letter-spacing:.04em;color:#718071}.mp-personal dd{font:500 15px/1.5 system-ui;margin:0;overflow-wrap:anywhere;color:#244b34}.mp-personal button,.mp-personal-modal button{min-height:48px;border:0;border-radius:12px;padding:12px 18px;background:#1d5738;color:#fff;font:800 13px/1.4 system-ui;cursor:pointer}.mp-personal>button{width:100%;margin-top:18px}
.mp-personal-modal{position:fixed;inset:0;z-index:2147483500;background:#071d15b8;display:grid;place-items:center;padding:16px;overflow:auto;box-sizing:border-box}.mp-personal-editor{background:#f8faf6;color:#193c2a;width:min(100%,580px);max-height:calc(100dvh - 32px);overflow:auto;padding:22px;box-sizing:border-box;border-radius:24px;font-family:system-ui}.mp-personal-editor h2{margin:0;font-size:24px}.mp-personal-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:18px}.mp-personal-form label{display:grid;gap:7px;font-size:11px;font-weight:800;color:#476551;min-width:0}.mp-personal-form label:first-child,.mp-personal-form label:nth-child(2){grid-column:1/-1}.mp-personal-form input,.mp-personal-form select{width:100%;min-height:46px;box-sizing:border-box;background:#fff;border:1px solid #cbdbcd;border-radius:10px;padding:10px;font:16px system-ui;color:#193c2a}.mp-personal-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:18px}.mp-personal-editor button:disabled{opacity:.55}.mp-personal-editor .mp-personal-cancel{background:#e1e9df;color:#244b34}.mp-personal-editor [role=status]{font-size:14px;line-height:1.5}.mp-personal-editor>button{margin-top:14px;background:#e4c16d;color:#193c2a}
@media(max-width:390px){.mp-personal-form{grid-template-columns:minmax(0,1fr)}.mp-personal-form label{grid-column:1!important}.mp-personal dl>div{grid-template-columns:90px minmax(0,1fr)}}

/* El formulario mantiene contraste propio frente al tema general y al autocompletado de Safari. */
html body .mp-personal-modal .mp-personal-editor h2{color:#193c2a!important;text-shadow:none!important}
html body .mp-personal-modal .mp-personal-form input,html body .mp-personal-modal .mp-personal-form select,html body .mp-personal-modal .mp-personal-form option{color:#173c29!important;-webkit-text-fill-color:#173c29!important;caret-color:#173c29!important;opacity:1!important;background:#fff!important;text-shadow:none!important;color-scheme:light}
html body .mp-personal-modal .mp-personal-form input:-webkit-autofill{-webkit-text-fill-color:#173c29!important;-webkit-box-shadow:0 0 0 1000px #fff inset!important}
.mp-personal-editor button.mp-personal-photo{position:relative;display:grid;place-items:center;width:108px;height:108px;min-height:108px;margin:18px auto 22px;padding:0;border:3px solid #cfaa55;border-radius:30px;background:#254b35;color:#fff;box-shadow:0 0 0 6px #d2b66b24;overflow:visible}
.mp-personal-photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:26px}.mp-personal-photo-initials{font:850 30px system-ui}.mp-personal-photo-pencil{position:absolute;right:-8px;bottom:-8px;width:34px;height:34px;display:grid;place-items:center;border:3px solid #f8faf6;border-radius:50%;background:#1d5738;color:white}.mp-personal-photo-pencil svg{width:18px;height:18px}
.mp-personal-saved{position:fixed;z-index:2147483501;top:50%;left:50%;transform:translate(-50%,-50%);width:min(82vw,360px);padding:24px;box-sizing:border-box;text-align:center;color:#fff;background:#174a32;border:1px solid #79b591;border-radius:22px;box-shadow:0 14px 65px #061d1680;pointer-events:none}.mp-personal-saved strong{color:#f0ce87!important;font:850 18px system-ui}.mp-personal-saved p{color:#e5f1e5!important;line-height:1.5}
#rhPersonalProfile .mp-personal{background:linear-gradient(145deg,#223d31,#1b2c24)!important;color:#e8eee4;border-color:#6f8c744d;box-shadow:0 8px 24px #0002}
#rhPersonalProfile .mp-personal h2,#rhPersonalProfile .mp-personal dd{color:#edf3e8!important;text-shadow:none!important}
#rhPersonalProfile .mp-personal dt{color:#acc2ad!important}#rhPersonalProfile .mp-personal dl>div{border-top-color:#77907a38}#rhPersonalProfile .mp-personal>button{background:#d4ba77;color:#173323}

.mp-personal-modal{grid-template-columns:minmax(0,1fr)}
.mp-personal-modal .mp-personal-editor,.mp-personal-form :is(input,select,.mp-age){min-width:0;max-width:100%}
.mp-personal-form .mp-age{display:grid;align-content:start;gap:7px;min-width:0;font:800 11px/1.3 system-ui}
.mp-personal-form .mp-age output{display:flex;align-items:center;min-height:46px;padding:8px 11px;box-sizing:border-box;font:700 15px/1.25 system-ui;background:#21442f;color:#f8df99;border:1px solid #a6925a;border-radius:10px;overflow-wrap:anywhere}
.mp-personal-modal .mp-birth input{color-scheme:dark;min-height:46px;font-size:16px!important;text-align:left!important}
.mp-personal-modal .mp-birth input::-webkit-date-and-time-value{text-align:left}
.mp-personal-form .mp-gender{grid-column:1/-1}
.mp-personal-actions{flex-wrap:wrap}
.mp-personal dt{overflow-wrap:anywhere}
`;document.head.appendChild(s);}
export function personalProfileHtml(data={},email=''){
 styles();const p=data.preferences?.personalProfile||{};
 const age=p.birthDate?ageAt(p.birthDate):legacyAge(p);
 const birth=p.birthDate&&age!==null?p.birthDate.split('-').reverse().join('/'):'';
 const row=(label,value)=>`<div><dt>${label}</dt><dd>${escape(value===null||value===undefined||value===''?'Sin indicar':value)}</dd></div>`;
 return `<section class="mp-personal"><h2>Datos del perfil</h2><dl>${row('NOMBRE',data.displayName)}${row('BIOGRAFÍA',p.bio)}${row('CIUDAD',p.city)}${row('PAÍS',p.country)}${row('FECHA DE NACIMIENTO',birth)}${row('EDAD',ageText(age))}${row('GÉNERO',p.gender)}${row('PESO',p.weightKg==null?'':p.weightKg+' kg')}${row('ALTURA',p.heightCm==null?'':p.heightCm+' cm')}${row('CORREO',email||data.email)}</dl><button type="button" data-personal-edit>EDITAR PERFIL</button></section>`;
}
const PROFILE_SAVE_TIMEOUT_MS=15000;
function profileWithin(promise,ms,message){
 return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(message)),Math.max(1,ms));Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});
}
function verifySession(app,user){if(!user?.uid||getAuth(app).currentUser?.uid!==user.uid)throw Error('La sesión ha cambiado. Vuelve a abrir el perfil.');if(!navigator.onLine)throw Error('Necesitas conexión para guardar el perfil.');}
export async function openPersonalPhoto({app,firestore,user,onSaved}){
 verifySession(app,user);const snap=await getDoc(doc(firestore,'users',user.uid)),data=snap.data()||{};
 openProfilePhotoMenu({name:data.displayName||user.displayName||'Usuario',photoURL:data.photoURL||user.photoURL||'',canChange:true,onSave:async blob=>{
  verifySession(app,user);const {getStorage,ref,uploadBytes,getDownloadURL}=await import('https://www.gstatic.com/firebasejs/12.19.0/firebase-storage.js');const target=ref(getStorage(app),`avatars/${user.uid}/profile.jpg`);await uploadBytes(target,blob,{contentType:'image/jpeg',cacheControl:'public,max-age=3600'});verifySession(app,user);const url=await getDownloadURL(target),photoURL=`${url}${url.includes('?')?'&':'?'}v=${Date.now()}`;
  const batch=writeBatch(firestore);batch.update(doc(firestore,'users',user.uid),{photoURL,updatedAt:serverTimestamp()});await batch.commit();await updateProfile(user,{photoURL});await onSaved?.();
 }});
}
function editorPhotoHtml(data,user){
 const name=String(data.displayName||user.displayName||'M').trim(),initials=name.split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase();
 const url=String(data.photoURL||user.photoURL||'');
 return `<span class="mp-personal-photo-initials">${escape(initials)}</span>${/^https:\/\//i.test(url)?`<img src="${escape(url)}" alt="Foto de perfil" referrerpolicy="no-referrer">`:''}<span class="mp-personal-photo-pencil" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m16 3 5 5-12 12-6 1 1-6L16 3ZM14 5l5 5"/></svg></span>`;
}
function showPersonalSaved(overlay,message){
 overlay.querySelector('.mp-personal-saved')?.remove();const note=document.createElement('div');note.className='mp-personal-saved';note.setAttribute('role','status');note.setAttribute('aria-live','polite');
 const title=document.createElement('strong');title.textContent='✓ PERFIL GUARDADO';const detail=document.createElement('p');detail.textContent=message;note.append(title,detail);overlay.appendChild(note);setTimeout(()=>note.remove(),3200);
}
export async function openPersonalProfileEditor(options){
 const {app,firestore,user,onSaved}=options;verifySession(app,user);styles();if(document.querySelector('.mp-personal-modal'))return;
 const snap=await profileWithin(getDoc(doc(firestore,'users',user.uid)),8000,'No se pudo cargar el perfil. Comprueba la conexión e inténtalo de nuevo.');verifySession(app,user);const data=snap.data()||{},p=data.preferences?.personalProfile||{},previous=document.activeElement;
 const overlay=document.createElement('div');overlay.className='mp-personal-modal';overlay.innerHTML=`<section class="mp-personal-editor" role="dialog" aria-modal="true" aria-labelledby="mp-personal-title"><h2 id="mp-personal-title">Editar perfil</h2><p>El mismo perfil para organizar y correr.</p><button type="button" class="mp-personal-photo" data-photo aria-label="Ver o editar foto de perfil">${editorPhotoHtml(data,user)}</button><form><div class="mp-personal-form"><label>NOMBRE<input name="displayName" maxlength="80" required value="${escape(data.displayName||user.displayName||'')}"></label>${fields.map(field=>profileField(field,p)).join('')}</div><p role="status" aria-live="polite"></p><div class="mp-personal-actions"><button type="button" class="mp-personal-cancel">CANCELAR</button><button type="submit">GUARDAR CAMBIOS</button></div></form></section>`;
 let busy=false,closed=false,saved=false;const close=(returnToProfile=false)=>{if(closed)return;closed=true;document.removeEventListener('keydown',key);overlay.remove();const target=returnToProfile?document.querySelector('.mpp-home.is-open .mp-personal,#rhPersonalProfile .mp-personal'):null;if(target){target.querySelector('[data-personal-edit]')?.focus?.({preventScroll:true});target.scrollIntoView?.({block:'start',behavior:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}else previous?.focus?.({preventScroll:true});};const key=e=>{if(document.querySelector('.m2-photo-ui,.m2-photo-viewer'))return;if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const nodes=[...overlay.querySelectorAll('button:not(:disabled),input,select')],first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};
 document.body.appendChild(overlay);document.addEventListener('keydown',key);overlay.querySelector('input').focus();overlay.querySelector('.mp-personal-cancel').onclick=()=>close();
 const status=overlay.querySelector('[role=status]');
 const birth=overlay.querySelector('[name=birthDate]'),age=overlay.querySelector('#mp-age-note');
 const updateAge=()=>{
  const years=birth.value?ageAt(birth.value):legacyAge(p);
  age.textContent=birth.validity.badInput||birth.value&&years===null?'Revisa la fecha':years!==null?ageText(years)+(birth.value?'':' · anterior'):'Automática con la fecha';
 };
 birth.addEventListener('input',updateAge);
 birth.addEventListener('change',updateAge);
 updateAge();
 const photo=overlay.querySelector('[data-photo]');
 const bindPhotoFallback=()=>photo.querySelector('img')?.addEventListener('error',e=>e.target.remove(),{once:true});bindPhotoFallback();
 photo.onclick=()=>openPersonalPhoto({...options,onSaved:async()=>{
  await onSaved?.();const fresh=await getDoc(doc(firestore,'users',user.uid));verifySession(app,user);photo.innerHTML=editorPhotoHtml(fresh.data()||{},user);bindPhotoFallback();
 }}).catch(e=>status.textContent=e.message);
 overlay.querySelector('form').onsubmit=async e=>{e.preventDefault();if(busy||saved)return;const values=Object.fromEntries(new FormData(e.currentTarget));try{
  const {displayName,personal}=validatePersonalProfile(values,p);verifySession(app,user);busy=true;overlay.querySelectorAll('button').forEach(b=>b.disabled=!b.classList?.contains('mp-personal-cancel'));overlay.querySelector('.mp-personal-cancel').textContent='CERRAR';status.textContent='Guardando…';
  const deadline=Date.now()+PROFILE_SAVE_TIMEOUT_MS;let committing=false;const wait=promise=>profileWithin(promise,deadline-Date.now(),committing?'Firebase aún no ha confirmado el guardado. Puedes cerrar y comprobar el perfil al recuperar la conexión.':'No se pudo contactar con Firebase. Comprueba la conexión e inténtalo de nuevo.');
  const latest=await wait(getDoc(doc(firestore,'users',user.uid)));verifySession(app,user);const source=latest.data()||{},username=String(source.usernameKey||source.username||'').replace(/^@/,'');const batch=writeBatch(firestore);
  batch.update(doc(firestore,'users',user.uid),{displayName,'preferences.personalProfile':personal,updatedAt:serverTimestamp()});
  if(username){const directory=doc(firestore,'usernames',username),d=await wait(getDoc(directory));if(d.exists()){if(d.data().uid!==user.uid)throw Error('No se pudo comprobar tu usuario.');batch.update(directory,{displayName,updatedAt:serverTimestamp()});}}
  verifySession(app,user);committing=true;await wait(batch.commit());
  saved=true;if(!closed){status.textContent='Perfil guardado. Los cambios se han confirmado en Firebase.';showPersonalSaved(overlay,'Configuración guardada correctamente.');overlay.querySelector('button[type=submit]').textContent='GUARDADO';overlay.querySelectorAll('input,select').forEach(input=>input.disabled=true);setTimeout(()=>close(true),1800);}
  // La confirmación del servidor no depende de refrescar otras vistas o de Auth.
  const warn=message=>{if(!closed)status.textContent='Perfil guardado. '+message;};
  void profileWithin(Promise.resolve().then(()=>{verifySession(app,user);return updateProfile(user,{displayName});}),5000,'Sin sincronización de sesión').catch(()=>warn('El nombre de sesión se actualizará al volver a entrar.'));
  void profileWithin(Promise.resolve().then(()=>{verifySession(app,user);return onSaved?.({displayName,personal});}),5000,'Sin actualización de vista').catch(()=>warn('Vuelve a abrir el perfil para ver los cambios.'));

 }catch(error){if(!closed)status.textContent=error?.message||String(error);}finally{busy=false;if(!closed)overlay.querySelectorAll('button').forEach(b=>b.disabled=saved&&!b.classList?.contains('mp-personal-cancel'));}};
}
