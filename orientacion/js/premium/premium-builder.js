import * as mixed from "./mixed-editor.js?v=2.1.34";
import {punchIssue} from "./punch-catalog.js?v=2.1.10";
/* MILITOPO Premium · P2B/P2C/P3/P2D/P2E · asistente + IOF + recorridos + itinerario + preflight + publicación */
import { doc, setDoc, writeBatch, deleteField, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const premium=globalThis.MILITOPO_PREMIUM;
if(!premium)throw new Error("MILITOPO Premium core no disponible");

const DRAFT_KEY="militopo_premium_builder_draft_v4";
const EVENT_DRAFT_PREFIX="militopo_premium_builder_event_draft_v3:";
const META_PREFIX="militopo_premium_event_meta_v1:";
const MANAGER_ROLES=new Set(["organizer","super_admin"]);
const steps=["TIPO","DATOS","PLANO","HORARIO","UBICACIÓN","CONTROLES + IOF","RECORRIDOS","ITINERARIO","PREFLIGHT"];
const stepHints=["Modalidad","Identidad","Cartografía","Programa","Encuentro","Puntos y símbolos","Diseño manual","Distancia real","Comprobación final"];
const state={
  root:null,opened:false,step:0,busy:false,routeBusy:false,draft:null,mode:"create",eventId:"",auth:globalThis.MILITOPO_V2_AUTH||null,
  printLayer:null,printAdjust:false,printFocusPending:false,planMap:null,planBase:null,planMarker:null,
  locationMap:null,locationBase:null,locationMarker:null,locationPressTimer:null,locationResults:[],precisionMap:null,precisionMarker:null,precisionPoint:null,
  controlMap:null,controlBase:null,controlMarkers:null,selectedControlId:"START",controlsPhase:"placement",controlMethod:"map",atakPreview:null,atakFileName:"",
  routeMap:null,routeBase:null,routeMarkers:null,routeLine:null,selectedRouteId:"R01",routeDraftControls:[],
  itineraryMap:null,itineraryBase:null,itineraryLayer:null,itineraryMarkers:null,itineraryDraftPoints:[],itineraryDirty:false,
  blockerMessage:"",importState:null,packageBusy:false,publishing:false,publicationError:null,publicationEpoch:0,draftOwnerUid:""
};
const $=(s,r=document)=>r.querySelector(s);

function esc(v){return String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;")}
function role(){return String(state.auth?.role||globalThis.MILITOPO_V2_AUTH?.role||"").toLowerCase()}
function canManage(){return Boolean((state.auth?.uid||globalThis.MILITOPO_V2_AUTH?.uid)&&MANAGER_ROLES.has(role()))}
function bridge(){return premium.get("legacy-bridge")}
function r2(){return globalThis.MILITOPO_R2_BRIDGE||null}
function legacyControlCount(){const n=Number(document.getElementById("controlCount")?.value);return Number.isFinite(n)&&n>0?Math.min(80,Math.trunc(n)):25}
function legacyControlsPerRoute(){const n=Number(document.getElementById("controlsPerRoute")?.value);return Number.isFinite(n)&&n>0?Math.min(30,Math.trunc(n)):8}
function nowLocalRounded(){const d=new Date(Date.now()+60*60*1000);d.setMinutes(Math.ceil(d.getMinutes()/15)*15,0,0);const p=n=>String(n).padStart(2,"0");return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`}
function plusHours(local,h){const d=new Date(local);if(Number.isNaN(d.getTime()))return "";d.setHours(d.getHours()+h);const p=n=>String(n).padStart(2,"0");return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`}
let maskDialog = null;
function freshDraft(){const start=nowLocalRounded(),controlCount=legacyControlCount();return {planMask:null,planContourLegend:null,planScale:10000,printMarginMm:5,pdfPlanCenterManual:null,raceType:"competition",courseFormat:"linear",scoreRules:newScore(),punchMethod:"mobile",name:"",description:"",participantCount:20,controlCount,mapLayer:"pnoa",mapCenterLat:"40.4168",mapCenterLon:"-3.7038",mapZoom:12,mapAreaConfirmed:true,customMapId:"",customMapName:"",customMapFormat:"",startAt:start,endAt:plusHours(start,4),locationName:"",lat:"",lon:"",googleMapType:"satellite",locationZoom:16,routeCount:1,controlsPerRoute:Math.min(controlCount,legacyControlsPerRoute()),itineraries:{},timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone||"Europe/Madrid"}}
function newDraftStorageKey(){return DRAFT_KEY+":"+encodeURIComponent(currentDraftOwner())}
function draftStorageKey(){return state.mode==="resume"&&state.eventId?EVENT_DRAFT_PREFIX+state.eventId:newDraftStorageKey()}
function currentDraftOwner(){return String((state.auth||globalThis.MILITOPO_V2_AUTH)?.uid||"")}
function draftBelongsToCurrent(raw){return Boolean(raw&&typeof raw==="object"&&!Array.isArray(raw)&&(raw._localOwnerUid&&raw._localOwnerUid===currentDraftOwner()))}
// Posiciones locales, independientes del marco del PDF y de las coordenadas del diseño.
let viewports=Object.create(null);
function mapView(map,kind){
  const draft=state.draft,owner=state.draftOwnerUid,key=kind+(kind==="route"||kind==="itinerary"?":"+state.selectedRouteId:"");
  const layer=draft.mapLayer==="custom"?"custom:"+String(draft.customMapId||""):draft.mapLayer;
  const pos=viewports[key];
  const restore=pos&&pos.layer===layer&&Number.isFinite(pos.lat)&&Math.abs(pos.lat)<=85&&
    Number.isFinite(pos.lng)&&Math.abs(pos.lng)<=180&&Number.isFinite(pos.zoom)&&pos.zoom>=1&&pos.zoom<=25;
  if(restore)map.setView([pos.lat,pos.lng],pos.zoom,{animate:false});
  const remember=()=>{
    if(!state.opened||draft!==state.draft||owner!==currentDraftOwner()||state[kind+"Map"]!==map)return;
    const c=map.getCenter(),zoom=map.getZoom();
    if(Number.isFinite(c.lat)&&Number.isFinite(c.lng)&&Number.isFinite(zoom))viewports[key]={lat:c.lat,lng:c.lng,zoom,layer};
  };
  map.on("moveend",remember);
  return Boolean(restore);
}
function partialEdits(d){
  return Boolean(d.pendingRouteEditor||d.pendingItineraryEditor||Object.keys(d.pendingRouteEditors||{}).length||
    Object.keys(d.pendingItineraryEditors||{}).length||(d.courseFormat==="mixed"&&Object.entries(d.mixedEdits||{}).some(([id,e])=>
      JSON.stringify(e.blocks)!==JSON.stringify(d.mixedCourses?.[id])&&(d.mixedCourses?.[id]||e.blocks?.some(b=>b.controls.length)))));
}
// El paso, el zoom y el punto seleccionado son locales y no ensucian la ficha.
function content89(draft){
  const {_builderPosition,_localOwnerUid,...data}=draft||{};
  return JSON.stringify(data);
}
function saveIndicator(message,tone){
  const retry=state.root?.querySelector("[data-retry89]");
  if(retry){
    retry.hidden=!["failed","conflict"].includes(tone);
    retry.textContent=tone==="conflict"?"Comparar versiones":"Reintentar sincronización";
  }
  const n=state.root?.querySelector?.("[data-save-indicator]");
  if(n){n.textContent=message;n.dataset.tone=tone}
}
function draftSaveStatus(message,error=false,tone="local"){
  state.localSaveMessage=message;state.localSaveError=error;
  state.saveTone=error?"error":tone;
  saveIndicator(message,state.saveTone);
  const node=state.root?.querySelector?.("[data-mpb-local-save]");
  if(node){node.textContent=message;node.classList.toggle("mpb-save-error",error);node.setAttribute("role",error?"alert":"status")}
}
function readDraft(key=DRAFT_KEY){
  try{const raw=JSON.parse((key===DRAFT_KEY?(localStorage.getItem(newDraftStorageKey())||localStorage.getItem(DRAFT_KEY)):localStorage.getItem(key))||"null");return draftBelongsToCurrent(raw)?{...freshDraft(),...raw}:freshDraft()}
  catch(_){return freshDraft()}
}
function hasRecoverableDraft(){try{return draftBelongsToCurrent(JSON.parse(localStorage.getItem(newDraftStorageKey())||localStorage.getItem(DRAFT_KEY)||"null"))}catch(_){return false}}
function saveDraft(){
  if(!state.draft)return false;
  if(state.hydrating)return true;
  if(state.mode==="create"&&state.freshPristine&&hasRecoverableDraft()){draftSaveStatus("Borrador anterior disponible · recupera o empieza a editar uno nuevo");return true;}
  const uid=currentDraftOwner();
  if(!uid||state.draftOwnerUid!==uid){draftSaveStatus("Sesión cambiada. Vuelve a abrir el borrador con su cuenta.",true);return false}
  try{
    const key=draftStorageKey(),previous=localStorage.getItem(key);
    // No sobrescribir un borrador identificado de otra cuenta en este dispositivo.
    if(previous){let parsed;try{parsed=JSON.parse(previous)}catch(_){throw new Error("La copia local no es legible; se conserva sin sobrescribir")}
      if(!draftBelongsToCurrent(parsed))throw new Error("Hay un borrador de otra cuenta en este dispositivo")}
    state.draft._localOwnerUid=uid;
    // Posición local del asistente. Nunca se envía en la ficha de la carrera.
    const _builderPosition={views:viewports,step:state.step,phase:state.controlsPhase,control:state.selectedControlId,route:state.selectedRouteId};
    const serialized=JSON.stringify({...state.draft,_builderPosition});
    if(serialized!==previous)localStorage.setItem(key,serialized);
    const edited=serialized!==previous&&content89(state.draft)!==content89(previous?JSON.parse(previous):null);
    if(edited&&state.opened&&state.eventId&&!state.busy&&!state.publishing)queueEdits89();
    if(edited||!state.localSaveMessage||state.localSaveError||!navigator.onLine)
      draftSaveStatus(!navigator.onLine?"Sin conexión · guardado solo aquí":state.eventId?"Guardado aquí · pendiente de sincronizar":"Borrador en este dispositivo",false,state.eventId||!navigator.onLine?"pending":"local");
    return true;
  }catch(error){console.warn("[MILITOPO Premium Builder] almacenamiento local",error);draftSaveStatus("No se pudo guardar aquí. Mantén esta pantalla abierta y revisa el almacenamiento o la cuenta.",true);return false}
}
function clearDraft(key=draftStorageKey()){try{localStorage.removeItem(key)}catch(_){}}
// Comparar solo el diseño, sin convertir un simple cambio de pestaña en un guardado.
let initialDesign60="", seenCopy60=null;
function designSignature60(){
  try{return state.eventId?JSON.stringify(r2()?.pendingDesign54(state.eventId)||null):""}catch{return ""}
}
function rememberDesign60(){
  initialDesign60=designSignature60();
  try{seenCopy60=state.eventId?localStorage.getItem(recoveryKey54()):null}catch{seenCopy60=null}
}
function preserveBeforeSuspend(){
  if(!state.opened||!state.draft||state.publishing||state.busy||state.hydrating||currentDraftOwner()!==state.draftOwnerUid)return;
  syncInputs();preservePendingEditor();
  if(!state.eventId||!["draft","prepared"].includes(lifecycleStatus()))return;
  if((seenCopy60||idle89||designSignature60()!==initialDesign60)&&!retainDesign54())
    draftSaveStatus("No se pudo proteger el diseño. Mantén abierto el asistente y revisa el espacio disponible.",true);
}
function pendingResumeRoute(draft){
  if(draft.courseFormat==="mixed"){
    const pending=Object.keys(draft.mixedEdits||{}).find(id=>JSON.stringify(draft.mixedEdits[id]?.blocks)!==JSON.stringify(draft.mixedCourses?.[id]));
    if(pending)return pending;
  }
  return draft.pendingItineraryEditor?.id||draft.pendingRouteEditor?.id||Object.keys(draft.pendingItineraryEditors||{})[0]||Object.keys(draft.pendingRouteEditors||{})[0]||routeId(1);
}
function validMetadataDates(draft){return Number.isFinite(new Date(draft.startAt).getTime())&&Number.isFinite(new Date(draft.endAt).getTime())}

function localDateTime(iso){if(!iso)return "";const d=new Date(iso);if(Number.isNaN(d.getTime()))return "";const p=n=>String(n).padStart(2,"0");return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`}
function mapsUrl(d=state.draft){const lat=Number(d.lat),lon=Number(d.lon);if(Number.isFinite(lat)&&lat>=-90&&lat<=90&&Number.isFinite(lon)&&lon>=-180&&lon<=180&&String(d.lat??"").trim()!==""&&String(d.lon??"").trim()!=="")return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lon}`)}`;const q=String(d.locationName||"").trim();return q?`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`:""}
function mapsEmbedUrl(d=state.draft){const lat=Number(d.lat),lon=Number(d.lon),hasCoords=String(d.lat??"").trim()!==""&&String(d.lon??"").trim()!==""&&Number.isFinite(lat)&&Number.isFinite(lon),q=hasCoords?`${lat},${lon}`:(String(d.locationName||"").trim()||"Madrid, España"),z=Math.max(4,Math.min(21,Math.round(Number(d.locationZoom)||16)));return `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=${z}&output=embed`}
function fmtDate(local){if(!local)return "—";const d=new Date(local);if(Number.isNaN(d.getTime()))return local;return new Intl.DateTimeFormat("es-ES",{dateStyle:"medium",timeStyle:"short"}).format(d)}
const courseLabels = {linear:"Lineal", free:"Orden libre",score:"Score",mixed:"Mixta"};
function newScore(){return {minutes:30,penalty:5,tie:"time",points:{}}}
function scoreMode(){return state.draft.courseFormat==="score"}
function mixedMode(){return state.draft?.courseFormat==="mixed"}
function freeOrder(){return mixedMode()||scoreMode()||state.draft.courseFormat==="free"}
function scoreConfig(){
  const rules=state.draft.scoreRules??=newScore();
  rules.points??={};
  return rules;
}
function validScorePoint(value){return Number.isInteger(value)&&value>=1&&value<=9999;}
function scoreProblem(step){
  if(!scoreMode())return "";
  const {minutes,penalty,tie,points}=scoreConfig();
  if(step===3 && (!Number.isInteger(minutes)||minutes<1||minutes>1440||!Number.isInteger(penalty)||penalty<0||penalty>9999||!["time","controls"].includes(tie)))return "Indica entre 1 y 1440 minutos y de 0 a 9999 puntos de penalización. Usa números enteros.";
  if(step===5){
    const bad=(snapshot()?.controls||[]).find(({id})=>!validScorePoint(points[id]));
    if(bad)return "Abre Puntos de las balizas y guarda de 1 a 9999 puntos por baliza. Revisa "+bad.id+".";
  }
  return "";
}
function scoreSchedule(){
  const {minutes,penalty,tie}=scoreConfig();
  return `<div class="mpb-card mpb-form-card"><div class="mpb-section-label">SCORE · TIEMPO PERSONAL</div>
    <p>El reloj empieza con cada salida. Cada minuto de retraso iniciado resta puntos, sin bajar de cero.</p>
    <div class="mpb-form mpb-form-two">
    <label class="mpb-field"><span>LÍMITE EN MINUTOS</span><input type="number" inputmode="numeric" min="1" max="1440" data-score="minutes" value="${esc(minutes)}"></label>
    <label class="mpb-field"><span>PUNTOS POR MINUTO DE RETRASO</span><input type="number" inputmode="numeric" min="0" max="9999" data-score="penalty" value="${esc(penalty)}"></label></div>
    <label class="mpb-field"><span>DESEMPATE</span><select data-score="tie"><option value="time">Menor tiempo</option><option value="controls" ${tie==="controls"?"selected":""}>Más aciertos y luego menor tiempo</option></select></label></div>`;
}
function assignmentIds(){return (snapshot()?.controls||[]).map(p=>p.id);}
function assignmentButtons(){
  const ids=assignmentIds(),draft=state.draft;
  const ready=ids.length>0&&ids.length===Number(draft.controlCount);
  function button(action,label,done){
    const status=done?"Guardado":"Pendiente";
    return `<button type="button" class="mpb-btn mpb-btn-soft mpb-assignment" ${action} aria-haspopup="dialog">
      <span>${label}</span><b class="mpb-check ${done?"is-saved":""}"><i aria-hidden="true">${done?"✓":"○"}</i>${status}</b>
    </button>`;
  }
  const scores=scoreMode()?button("data-score-workshop","Puntos de las balizas · Score",ready&&ids.every(id=>validScorePoint(draft.scoreRules?.points?.[id]))):"";
  const pins=draft.punchMethod==="classic"?button("data-punch-workshop","Asignar pinzas a las balizas",ready&&!punchIssue(ids,draft.classicPunches)):"";
  const privacy=pins?`<small style="display:flex;align-items:center;gap:7px;color:#edcf89;padding:7px 2px;line-height:1.35"><svg aria-hidden="true" width="16" height="18" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="7" width="12" height="10" rx="2"/><path d="M5 7V4a3 3 0 0 1 6 0v3M8 11v2"/></svg>Plantilla de corrección · Solo organización</small>`:"";
  return scores+pins+privacy;
}
function saveAssignment(draft,key,value){
  if(!state.opened||state.step!==5||draft!==state.draft||state.draftOwnerUid!==currentDraftOwner()||!canManage()||!printEditable())return false;
  const previous=draft[key];
  draft[key]=value;
  state.freshPristine=false;
  if(!saveDraft()){draft[key]=previous;return false;}
  state.blockerMessage="";
  const block=$("[data-assignments]",state.root);
  if(block)block.innerHTML=assignmentButtons();
  footer();
  return true;
}
function openScoreWorkshop(){
  if(!scoreMode()||document.querySelector("dialog.mpb-score-dialog"))return;
  const draft=state.draft,ids=assignmentIds(),editable=printEditable();
  if(!ids.length){notify("Crea primero las balizas del recorrido.");return;}
  const dialog=document.createElement("dialog");
  dialog.className="mp-punch mpb-score-dialog";
  dialog.setAttribute("aria-labelledby","mpbScoreTitle");
  dialog.innerHTML=`<header><h2 id="mpbScoreTitle">Puntos de las balizas</h2><button type="button" data-close aria-label="Cerrar sin guardar">×</button></header>
    <p>Asigna entre 1 y 9999 puntos a cada baliza. Solo suman las que visite el corredor en su recorrido.</p>
    <form novalidate><div data-controls></div><p role="status"></p>
    <button data-save type="submit" ${editable?"":"hidden"}>Guardar puntos en el borrador</button></form>`;
  const inputs=new Map(),list=dialog.querySelector("[data-controls]"),status=dialog.querySelector("[role=status]");
  for(const id of ids){
    const label=document.createElement("label"),input=document.createElement("input");
    input.type="number";input.inputMode="numeric";input.min="1";input.max="9999";input.required=true;
    input.dataset.scorePoint=id;input.value=draft.scoreRules?.points?.[id]??10;input.readOnly=!editable;
    inputs.set(id,input);label.append("Baliza "+id,input);list.append(label);
  }
  dialog.querySelector("[data-close]").onclick=()=>dialog.close();
  dialog.querySelector("form").onsubmit=e=>{
    e.preventDefault();
    if(!editable||!scoreMode())return;
    if(assignmentIds().join("|")!==ids.join("|")){status.textContent="Las balizas han cambiado. Vuelve a abrir la asignación.";return;}
    const points={};
    for(const [id,input] of inputs){
      if(!validScorePoint(input.valueAsNumber)){
        status.textContent=id+" necesita un número entero de 1 a 9999.";
        input.focus();return;
      }
      points[id]=input.valueAsNumber;
    }
    if(!saveAssignment(draft,"scoreRules",{...scoreConfig(),points})){
      status.textContent="No se pudo guardar. Conserva esta ventana abierta e inténtalo de nuevo.";return;
    }
    dialog.close();
  };
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
}
function scoreMax(ids){return ids.reduce((n,id)=>n+Number(scoreConfig().points[id]||0),0)}
const punchLabels = {mobile:"Móvil · GPS o QR",classic:"Clásico · pinzas y tarjeta"};
function formatLabel(draft){return courseLabels[draft.courseFormat] || "Modalidad desconocida";}
function punchLabel(draft){return punchLabels[draft.punchMethod] || "Fichaje desconocido";}
function mapLabel(v){return ({mapant:"MAPANT",ign:"IGN",pnoa:"AÉREO",custom:"PLANO ORIENTACIÓN"})[v]||"MAPANT"}
function validCoords(){const la=String(state.draft.lat??"").trim(),lo=String(state.draft.lon??"").trim();if(!la||!lo)return false;const a=Number(la),o=Number(lo);return Number.isFinite(a)&&a>=-90&&a<=90&&Number.isFinite(o)&&o>=-180&&o<=180}
function validWorkCenter(){if(!String(state.draft.mapCenterLat??"").trim()||!String(state.draft.mapCenterLon??"").trim())return false;const a=Number(state.draft.mapCenterLat),o=Number(state.draft.mapCenterLon);return Number.isFinite(a)&&a>=-90&&a<=90&&Number.isFinite(o)&&o>=-180&&o<=180}
function activeCustomMap(){
  const m=runtimeCustomMap(),d=state.draft;
  return d?.mapLayer==="custom"&&d.customMapId&&String(m?.id)!==String(d.customMapId)?null:m;
}
function runtimeCustomMap(){try{return globalThis.MILITOPO_ORIENTATION_CUSTOM_MAP?.getActive?.()||null}catch(_){return null}}
function snapshot(){try{return r2()?.getSnapshot?.()||null}catch(_){return null}}
function pointPlaced(p){if(!p||p.lat===null||p.lon===null||p.lat===""||p.lon===""||p.lat===undefined||p.lon===undefined)return false;const lat=Number(p.lat),lon=Number(p.lon);return Number.isFinite(lat)&&lat>=-90&&lat<=90&&Number.isFinite(lon)&&lon>=-180&&lon<=180}
function controlOrder(s=snapshot()){if(!s)return [];const controls=[...(s.controls||[])].sort((a,b)=>String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));return [s.points?.find?.(p=>p.id==="START"),...controls,s.points?.find?.(p=>p.id==="FINISH")].filter(Boolean)}
function controlsComplete(s=snapshot()){const list=controlOrder(s);return Boolean(list.length&&list.every(pointPlaced))}
function iofSummary(){try{return r2()?.getIofSummary?.()||{total:0,complete:0,pending:[],allComplete:false}}catch(_){return {total:0,complete:0,pending:[],allComplete:false}}}
// El resumen mantiene el orden de trabajo sin abrir una ficha por baliza.
function firstPendingIofPoint(points){
  const summary=iofSummary();
  const pending=new Set(summary.pending);
  const first=points.find(p=>pending.has(p.id));
  if(first)return first.id;
  if(summary.allComplete&&summary.total===points.length)return "START";
  // Compatibilidad si el puente todavía no tiene un resumen para esta carrera.
  return points.find(p=>!r2()?.getIofModel?.(p.id)?.complete)?.id||"START";
}
function routeId(index){return `R${String(index).padStart(2,"0")}`}
function routeTargetCount(){const participants=Math.max(1,Math.min(30,Math.trunc(Number(state.draft?.participantCount)||1)));return Math.max(1,Math.min(participants,Math.trunc(Number(state.draft?.routeCount)||1)))}
function controlsPerRoute(){const available=snapshot()?.controls?.filter(pointPlaced).length||state.draft?.controlCount||1;return Math.max(1,Math.min(Math.max(1,available),Math.trunc(Number(state.draft?.controlsPerRoute)||1)))}
function routeDetails(id){try{return r2()?.getRouteDetails?.(id)||null}catch(_){return null}}
// F2.18 · Comprobaciones sobre el modelo de puntos/recorridos existente.
// No se crea una segunda estructura de datos ni se alteran carreras guardadas.
function pointDesignProblem(s=snapshot()){
  if(!s||!Array.isArray(s.points)||!Array.isArray(s.controls))return "No se ha cargado la estructura de controles de esta carrera.";
  const ids=s.points.map(p=>String(p?.id||"").trim()),unique=new Set(ids);
  if(ids.some(id=>!id)||unique.size!==ids.length)return "Hay identificadores de puntos vacíos o duplicados. Revisa las balizas.";
  for(const id of ["START","FINISH"]){
    const p=s.points.find(p=>p.id===id);
    if(!p)return `Falta ${id==="START"?"SALIDA":"LLEGADA"} en el diseño.`;
    if(!pointPlaced(p))return `${id==="START"?"SALIDA":"LLEGADA"} no tiene coordenadas válidas.`;
  }
  const count=Number(state.draft?.controlCount);
  if(!Number.isInteger(count)||count<1||s.controls.length!==count)
    return `El diseño tiene ${s.controls.length} balizas y la configuración exige ${Number.isInteger(count)?count:"un número válido"}.`;
  for(const p of s.controls){
    const id=String(p?.id||"").trim();
    if(!id||id==="START"||id==="FINISH")return "Hay una baliza con identificador reservado o vacío.";
    if(!pointPlaced(p))return `La baliza ${id} no tiene coordenadas válidas.`;
    if(s.points.filter(q=>q.id===id&&q.type==="BALIZA").length!==1)return `La baliza ${id} no coincide con el diseño de puntos.`;
  }
  return "";
}
function sameControls(a,b){
  const key=ids=>JSON.stringify(freeOrder()&&!mixedMode()?[...ids].sort():ids);
  return key(a)===key(b);
}
function routeEditIssue(id,d=routeDetails(id),per=controlsPerRoute()){
  const draft=state.draft;
  if(!draft)return "";
  const saved=d?.controls||[];
  let ids;
  if(mixedMode()){
    const blocks=draft.mixedEdits?.[id]?.blocks;
    if(!Array.isArray(blocks)||JSON.stringify(blocks)===JSON.stringify(draft.mixedCourses?.[id]))return "";
    ids=mixed.flatten(blocks);
  }else{
    const pending=draft.pendingRouteEditors?.[id]||draft.pendingRouteEditor;
    if(pending?.id!==id||!Array.isArray(pending.controls)||sameControls(saved,pending.controls))return "";
    ids=pending.controls;
  }
  const removed=saved.filter(x=>!ids.includes(x)),missing=per-ids.length;
  const intro=removed.length?'Has quitado '+removed.join(', ')+'. ':'';
  const adjust=missing>0?(missing===1?'Falta 1 baliza.':'Faltan '+missing+' balizas.'):
    missing<0?'Selecciona exactamente '+per+' balizas.':mixedMode()?mixed.problem(draft.mixedEdits[id].blocks,per):'';
  return id+' · '+intro+(adjust|| (d?'Actualiza el recorrido para continuar.':'Guarda el recorrido para continuar.'));
}
function routeDesignProblem(id,s=snapshot()){
  const d=routeDetails(id),per=controlsPerRoute();
  const issue=routeEditIssue(id,d,per);
  if(issue)return issue;
  if(!d||!Array.isArray(d.controls)||d.controls.length!==per)return `${id}: guarda exactamente ${per} balizas.`;
  const controls=d.controls.map(String),unique=new Set(controls);
  if(mixedMode()){
    const error=mixed.savedProblem(state.draft,id,controls);
    if(error)return `${id} · ${error}`;
  }
  if(unique.size!==controls.length||controls.some(pid=>!pid||pid==="START"||pid==="FINISH"))return `${id}: hay balizas repetidas o referencias inválidas.`;
  const available=new Map((s?.controls||[]).map(p=>[String(p.id),p]));
  for(const pid of controls){if(!available.has(pid)||!pointPlaced(available.get(pid)))return `${id}: la baliza ${pid} ya no existe o no tiene coordenadas válidas.`;}
  // getRouteDetails expone los puntos guardados de la ruta en su orden original.
  const expected=["START",...controls,"FINISH"];
  if(!Array.isArray(d.points)||d.points.length!==expected.length||d.points.some((p,i)=>p.id!==expected[i]||!pointPlaced(p)))
    return `${id}: la geometría guardada no coincide con SALIDA, balizas y LLEGADA.`;
  return "";
}
function itineraryDesignProblem(id,s=snapshot()){
  const it=savedItinerary(id);
  if(!it?.saved||!Array.isArray(it.points)||it.points.length<2)return `${id}: guarda el itinerario.`;
  if(it.points.some(p=>!pointPlaced(p)))return `${id}: hay vértices con coordenadas inválidas.`;
  const d=routeDetails(id),expected=["START",...(d?.controls||[]),"FINISH"];
  const anchors=it.points.filter(p=>p.anchorId);
  if(anchors.length!==expected.length)return `${id}: faltan anclajes del recorrido; revisa el itinerario.`;
  const byId=new Map((s?.points||[]).map(p=>[String(p.id),p]));
  for(let i=0;i<expected.length;i++){
    const p=anchors[i],ref=byId.get(expected[i]);
    if(String(p.anchorId)!==expected[i]||!pointPlaced(ref)||haversineMeters(p,ref)>2)
      return `${id}: las balizas han cambiado. Revisa o modifica el itinerario y pulsa ACTUALIZAR ITINERARIO.`;
  }
  if(it.points[0]!==anchors[0]||it.points[it.points.length-1]!==anchors[anchors.length-1])
    return `${id}: el itinerario debe comenzar en SALIDA y terminar en LLEGADA.`;
  return "";
}
function routesComplete(){const s=snapshot();return !pointDesignProblem(s)&&Array.from({length:routeTargetCount()},(_,i)=>routeDesignProblem(routeId(i+1),s)).every(x=>!x)}
function lifecycleStatus(){return String(globalThis.MILITOPO_V2_EVENT_STATUS?.status||bridge()?.shell?.current?.().status||"draft").toLowerCase()}
function lifecycleLabel(value=lifecycleStatus()){return ({draft:"BORRADOR",prepared:"PREPARADO",published:"PUBLICADA",live:"EN DIRECTO",finished:"FINALIZADA",archived:"FINALIZADA"})[String(value||"draft").toLowerCase()]||String(value||"").toUpperCase()}
function preflightReady(){return preflightItems().every(x=>x.ok)}

function haversineMeters(a,b){const R=6371000,toRad=x=>x*Math.PI/180,la1=toRad(Number(a.lat)),la2=toRad(Number(b.lat)),dLa=toRad(Number(b.lat)-Number(a.lat)),dLo=toRad(Number(b.lon)-Number(a.lon));const h=Math.sin(dLa/2)**2+Math.cos(la1)*Math.cos(la2)*Math.sin(dLo/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(h)))}
function pathMeters(points=[]){let total=0;for(let i=1;i<points.length;i++)total+=haversineMeters(points[i-1],points[i]);return total}
function formatKm(m){return Number.isFinite(m)?`${(m/1000).toFixed(m>=10000?1:2)} km`:"—"}
function routeAnchorPoints(id=state.selectedRouteId){const d=routeDetails(id),snap=snapshot(),byId=new Map((snap?.points||[]).map(p=>[p.id,p]));if(!d||!Array.isArray(d.controls))return [];return ["START",...d.controls,"FINISH"].map(pid=>{const p=byId.get(pid);return pointPlaced(p)?{lat:Number(p.lat),lon:Number(p.lon),anchorId:pid}:null}).filter(Boolean)}
function savedItinerary(id=state.selectedRouteId){const raw=state.draft?.itineraries?.[id];return raw&&Array.isArray(raw.points)?raw:null}
function itineraryComplete(id){return !routeDesignProblem(id)&&!itineraryDesignProblem(id)}
function itinerariesComplete(){for(let i=1;i<=routeTargetCount();i++)if(!itineraryComplete(routeId(i)))return false;return routeTargetCount()>0}
function itinerarySummary(id=state.selectedRouteId){const direct=pathMeters(routeAnchorPoints(id)),draft=state.itineraryDraftPoints?.length?state.itineraryDraftPoints:routeAnchorPoints(id),real=pathMeters(draft),diff=direct>0?((real-direct)/direct*100):0;return {direct,real,diff}}

function hydrateExisting(eventId){
  const ctx=bridge()?.shell?.current?.()||{};let meta=null,eventDraft=null;
  try{meta=JSON.parse(localStorage.getItem(META_PREFIX+eventId)||"null")}catch(_){ }
  try{const raw=JSON.parse(localStorage.getItem(EVENT_DRAFT_PREFIX+eventId)||"null");if(draftBelongsToCurrent(raw))eventDraft=raw}catch(_){ }
  const base=freshDraft(),snap=snapshot();
  const print=globalThis.MILITOPO_PRINT_SETTINGS?.get?.();
  if(print?.eventId===eventId)Object.assign(base,print);
  if(meta)Object.assign(base,{mixedCourses:mixed.unpack(meta.mixedCourses),scoreRules:meta.scoreRules||base.scoreRules,raceType:meta.raceType||base.raceType,courseFormat:meta.courseFormat||base.courseFormat,punchMethod:meta.punchMethod||base.punchMethod,description:meta.description||"",...(meta.mapSelection?{mapLayer:meta.mapSelection?.layer||base.mapLayer,mapCenterLat:meta.mapSelection?.workCenter?.lat??"",mapCenterLon:meta.mapSelection?.workCenter?.lon??"",mapZoom:meta.mapSelection?.workCenter?.zoom??13,mapAreaConfirmed:Boolean(meta.mapSelection?.workCenter),customMapId:meta.mapSelection?.customMap?.id||"",customMapName:meta.mapSelection?.customMap?.name||"",customMapFormat:meta.mapSelection?.customMap?.format||""}:{}),startAt:localDateTime(meta.scheduledStartAt)||base.startAt,endAt:localDateTime(meta.scheduledEndAt)||base.endAt,timeZone:meta.timeZone||base.timeZone,locationName:meta.meetingPoint?.name||"",lat:meta.meetingPoint?.lat??"",lon:meta.meetingPoint?.lon??"",routeCount:meta.premiumRouteCount||base.routeCount,controlsPerRoute:meta.premiumControlsPerRoute||base.controlsPerRoute,itineraries:meta.premiumItineraries||base.itineraries||{}});
  if(meta){for(const key of ["planScale","printMarginMm","pdfPlanCenterManual","planContourLegend","planMask"])if(Object.hasOwn(meta,key))base[key]=meta[key];}
  if(meta?._pinOwnerUid===currentDraftOwner()&&Array.isArray(meta?.classicPunchAssignments))base.classicPunches=Object.fromEntries(meta.classicPunchAssignments.map(a=>[a.control,a.pin]));
  if(eventDraft)Object.assign(base,eventDraft);
  // La estructura cargada es la referencia; los ajustes locales pendientes se aplican al guardarlos.
  if(print?.eventId===eventId){
    for(const key of ["planScale","printMarginMm","pdfPlanCenterManual"])base[key]=print[key];
    if(print.planContourLegend)base.planContourLegend=print.planContourLegend;
  }
  base.name=String(base.name||ctx.eventName||document.getElementById("eventName")?.value||"").trim();
  const legacyCount=Number(document.getElementById("participantCount")?.value);if(Number.isFinite(legacyCount)&&legacyCount>0&&!eventDraft?.participantCount)base.participantCount=Math.min(100,legacyCount);
  if(snap?.controls?.length)base.controlCount=snap.controls.length;
  if(snap?.routeCount)base.routeCount=Math.max(Number(base.routeCount)||1,Number(snap.routeCount)||1);
  if(snap?.controlsPerRoute)base.controlsPerRoute=Math.min(base.controlCount,Math.max(1,Number(snap.controlsPerRoute)||1));
  return base;
}
function savedPosition(){
  const pos=state.draft?._builderPosition;
  if(!pos||state.draft._localOwnerUid!==currentDraftOwner()||!Number.isInteger(pos.step)||
     pos.step<0||pos.step>=steps.length||(!state.eventId&&pos.step>=5))return null;
  return pos;
}
function restorePosition(requested){
  const pos=savedPosition();
  viewports=Object.create(null);
  if(pos?.views&&typeof pos.views==="object")for(const [key,value] of Object.entries(pos.views)){
    if(/^(plan|location|control|(?:route|itinerary):R[0-9]{2})$/.test(key))viewports[key]=value;
  }
  state.localSaveMessage="";state.localSaveError=false;state.saveTone="local";
  const explicit=Number.isInteger(requested)&&requested>=0&&requested<steps.length;
  state.step=explicit?requested:(pos?.step??(state.mode==="resume"?suggestedResumeStep():0));
  const snap=snapshot(),points=controlOrder(snap);
  const selected=pos&&points.find(p=>p.id===pos.control);
  state.selectedControlId=selected?.id||points.find(p=>!pointPlaced(p))?.id||
    (points.length?firstPendingIofPoint(points):snap?.selectedPointId)||"START";
  state.controlsPhase=state.step===5&&pos?.step===5&&["iof","pdf"].includes(pos.phase)?pos.phase:"placement";
  state.controlMethod="map";state.coordFormat="utm";state.atakPreview=null;state.atakFileName="";
  const route=pos?.route;
  state.selectedRouteId=typeof route==="string"&&/^R\d{2}$/.test(route)&&
    Number(route.slice(1))>=1&&Number(route.slice(1))<=routeTargetCount()?route:pendingResumeRoute(state.draft);
  if(state.step>6){
    const pending=Array.from({length:routeTargetCount()},(_,i)=>routeId(i+1)).find(id=>routeEditIssue(id));
    if(pending){state.step=6;state.selectedRouteId=pending}
  }
  loadRouteDraft(state.selectedRouteId);
  state.blockerMessage="";
  if(state.step===7&&!freeOrder())loadItineraryDraft(state.selectedRouteId);
}
function suggestedResumeStep(){
  if(String(state.draft.name||"").trim().length<3)return 1;
  if(!state.draft.mapAreaConfirmed||!validWorkCenter())return 2;
  const a=new Date(state.draft.startAt),b=new Date(state.draft.endAt);if(Number.isNaN(a.getTime())||Number.isNaN(b.getTime())||b<=a)return 3;
  if(!validCoords())return 4;
  if(!controlsComplete()||!iofSummary().allComplete)return 5;
  if(!routesComplete())return 6;
  return 7;
}

function ensure(){
  if(state.root?.isConnected)return state.root;
  const root=document.createElement("section");root.id="militopoPremiumBuilder";root.className="mpb";root.setAttribute("aria-hidden","true");
  root.innerHTML=`<div class="mpb-shell">
    <aside class="mpb-rail">
      <div class="mpb-brand"><span class="mpb-brand-mark">M</span><div><small>MILITOPO</small><strong>CREADOR DE CARRERA</strong></div></div>
      <div class="mpb-rail-intro"><span>PREPARACIÓN GUIADA</span><strong data-mpb-title>NUEVA CARRERA</strong><p>Un paso cada vez. MILITOPO conserva el trabajo mientras avanzas.</p></div>
      <nav class="mpb-progress" data-mpb-progress aria-label="Pasos de creación"></nav>
      <div class="mpb-rail-status"><span data-mpb-rail-percent>0%</span><div><small>PROGRESO</small><strong data-mpb-rail-current>TIPO</strong></div></div>
    </aside>
    <section class="mpb-stage">
      <div class="io53-feedback" hidden role="status" aria-live="polite"></div>
      <header class="mpb-stage-head"><div><small data-mpb-stage-kicker>DISEÑO DE CARRERA</small><strong data-mpb-stage-title>TIPO</strong></div></header>
      <p class="mpb-save-status" data-mpb-local-save role="status" aria-live="polite"></p><main class="mpb-body" data-mpb-body></main>
      <footer class="mpb-foot" data-mpb-foot></footer>
    </section>
  </div>`;
  root.addEventListener("click",onClick);root.addEventListener("input",onInput);root.addEventListener("change",onInput);document.body.appendChild(root);state.root=root;return root;
}
// Tareas visuales limitadas a una vista del asistente. Los guardados
// y las sincronizaciones de la carrera tienen un ciclo de vida independiente.
let viewGeneration=0,locationSearch=null,refreshTimer=null;
const viewTimers=new Set();
function laterInView(fn,delay){
  const generation=viewGeneration;
  const timer=setTimeout(()=>{
    viewTimers.delete(timer);
    if(state.opened&&generation===viewGeneration)fn();
  },delay);
  viewTimers.add(timer);
  return timer;
}
function frameInView(fn){
  const generation=viewGeneration;
  requestAnimationFrame(()=>{if(state.opened&&generation===viewGeneration)fn()});
}
function queueViewRefresh(step,refresh){
  if(!state.opened||state.step!==step||refreshTimer!==null)return;
  refreshTimer=laterInView(()=>{refreshTimer=null;refresh()},20);
}
function cancelLocationSearch(){
  if(!locationSearch)return;
  locationSearch.abort();locationSearch=null;
  const btn=$("[data-mpb-location-search]",state.root);
  if(btn){btn.disabled=false;btn.textContent="BUSCAR"}
}
function destroyMaps(){
  viewGeneration++;
  for(const timer of viewTimers)clearTimeout(timer);
  viewTimers.clear();refreshTimer=null;state.pdfFocus=null;
  cancelLocationSearch();
  if(state.locationPressTimer){clearTimeout(state.locationPressTimer);state.locationPressTimer=null}
  closePrecisionPicker();try{state.planMap?.remove?.()}catch(_){ }try{state.locationMap?.remove?.()}catch(_){ }try{state.controlMap?.remove?.()}catch(_){ }try{state.routeMap?.remove?.()}catch(_){ }
  state.printLayer=null;
  state.planMap=null;state.planBase=null;state.planMarker=null;state.locationMap=null;state.locationBase=null;state.locationMarker=null;state.controlMap=null;state.controlBase=null;state.controlMarkers=null;state.routeMap=null;state.routeBase=null;state.routeMarkers=null;state.routeLine=null;try{state.itineraryMap?.remove?.()}catch(_){ }state.itineraryMap=null;state.itineraryBase=null;state.itineraryLayer=null;state.itineraryMarkers=null;
}
const stepArt=[
  '<svg aria-hidden="true" class="mpb-tab-art" style="color:#f8cf78" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="2" fill="currentColor"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2" fill="currentColor" fill-opacity=".4"/></svg>',
  '<svg aria-hidden="true" class="mpb-tab-art" style="color:#92ccff" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="3" fill="currentColor" fill-opacity=".16"/><path d="M9 8h6m-6 4h6m-6 4h4"/></svg>',
  '<svg aria-hidden="true" class="mpb-tab-art" style="color:#7de7be" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3Z" fill="currentColor" fill-opacity=".2"/><path d="M8 3v15m8-12v15"/><path d="m3 14 4-4 5 3 8-5" stroke="#ffe0a2" stroke-dasharray="2 3"/></svg>',
  '<svg aria-hidden="true" class="mpb-tab-art" style="color:#f9b883" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity=".18"/><path d="M12 6v6l4 2" stroke="#fff0cb"/></svg>',
  '<svg aria-hidden="true" class="mpb-tab-art" style="color:#ff9d90" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0Z" fill="currentColor" fill-opacity=".25"/><circle cx="12" cy="10" r="2.8" fill="currentColor"/></svg>',
  '<svg aria-hidden="true" class="mpb-tab-art" style="color:#ffc878" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18v16H3z" fill="#ff9e43" fill-opacity=".78"/><path d="M4 5h16L4 19Z" fill="#fff5df" stroke="none"/></svg>',
  '<svg aria-hidden="true" class="mpb-tab-art" style="color:#7be3d3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6h11a4 4 0 0 1 0 8H8a3 3 0 0 0 0 6h10"/><circle cx="5" cy="6" r="3" fill="#19372e"/><circle cx="19" cy="20" r="2" fill="currentColor"/></svg>',
  '<svg aria-hidden="true" class="mpb-tab-art" style="color:#c3b0ff" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 19 5-12 6 8 5-10"/><g fill="#282842"><circle cx="4" cy="19" r="2.2"/><circle cx="9" cy="7" r="2.2"/><circle cx="15" cy="15" r="2.2"/><circle cx="20" cy="5" r="2.2"/></g></svg>',
  '<svg aria-hidden="true" class="mpb-tab-art" style="color:#91e4aa" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 2 8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5Z" fill="currentColor" fill-opacity=".2"/><path d="m8 12 3 3 5-6" stroke="#cdffdd"/></svg>'
];
function progress(){
  const target=$("[data-mpb-progress]",ensure());
  const names=["Tipo","Datos","Plano","Horario","Ubicación","Controles + IOF","Recorridos",freeOrder()?"Revisión":"Itinerario","Preflight"];
  const buttons=steps.map((label,i)=>{
    const active=i===state.step,done=i<state.step;
    const hint=i===7&&mixedMode()?"Bloques":i===7&&freeOrder()?"Balizas":stepHints[i];
    return `<button type="button" data-mpb-jump="${i}" ${active?'aria-current="step"':""} aria-label="Paso ${i+1} de 9 · ${esc(names[i])}" class="${active?"is-active":done?"is-done":""}">
      ${stepArt[i]}<span class="mpb-progress-copy"><small>${esc(hint)}</small><b><span class="mpb-number">${i+1}</span> ${esc(names[i])}</b></span>
    </button>`;
  }).join("");
  const key=`${state.step}/${state.draft.courseFormat}`;
  if(target.dataset?.view!==key){
    target.innerHTML=buttons;
    if(target.dataset)target.dataset.view=key;
  }
  requestAnimationFrame(()=>{
    const active=target.querySelector('[aria-current="step"]');
    if(!active||!target.isConnected)return;
    const a=active.getBoundingClientRect(),b=target.getBoundingClientRect();
    const horizontal=getComputedStyle(target).flexDirection==="row";
    target.scrollBy({left:horizontal?a.left-b.left+(a.width-b.width)/2:0,
      top:horizontal?0:a.top-b.top+(a.height-b.height)/2,behavior:guideMotion()});
  });
  const pct=Math.round((state.step)/(steps.length-1)*100),current=names[state.step].toUpperCase();
  const p=$("[data-mpb-rail-percent]",state.root),c=$("[data-mpb-rail-current]",state.root),st=$("[data-mpb-stage-title]",state.root);if(p)p.textContent=`${pct}%`;if(c)c.textContent=current;if(st)st.textContent=current;
}
function continueIssue(){
  if(state.step===steps.length-1)return "";
  if(state.step===5){
    if(state.controlsPhase==="placement")return controlsPlacementMessage();
    if(state.controlsPhase==="iof")return stepIssue(5,false);
  }
  return validateStep();
}
function footer(){
  const body=$("[data-mpb-body]",ensure()),f=$("[data-mpb-foot]",ensure()),last=state.step===steps.length-1;
  if(f)f.innerHTML="";if(!body)return;
  const placing=state.step===5&&state.controlsPhase==="placement";const reason=continueIssue(),locked=Boolean(reason);
  clearGuide(body);
  const inIof=state.step===5&&state.controlsPhase==="iof";
  if(!inIof)$(".io53-feedback",state.root).hidden=true;
  const forward=locked?(inIof?"VER PENDIENTES":"CONTINUAR · PENDIENTE"):state.busy?"PREPARANDO…":placing?"CONTINUAR A IOF":inIof?"IR AL PLANO PDF":inPdf()?"IR A RECORRIDOS":"CONTINUAR";
  const pendingLabel=locked?"Ver qué falta para continuar. "+reason:forward;
  const back=`<button type="button" class="mpb-flow-btn mpb-flow-back" data-mpb-back ${state.step===0||state.busy||state.publishing?"disabled":""}><span>←</span><b>${inIof?"COLOCACIÓN":inPdf()?"FICHAS IOF":"ATRÁS"}</b></button>`;
  const next=last?`<button type="button" class="mpb-flow-btn mpb-flow-next" data-mpb-publish-shortcut ${state.busy||state.publishing||lifecycleStatus()==="published"?"disabled":""}><b>${lifecycleStatus()==="published"?"PUBLICADA":"REVISAR PUBLICACIÓN"}</b><span>✓</span></button>`:`<button type="button" class="mpb-flow-btn mpb-flow-next ${locked?"is-locked":""}" data-mpb-next aria-label="${esc(pendingLabel)}" ${state.busy||state.publishing?"disabled":""}><b>${forward}</b><span>${locked?"🔒":"→"}</span></button>`;
  const save=`<button type="button" class="mpb-flow-btn mpb-flow-exit" data-mpb-save-exit ${state.busy||state.publishing?"disabled":""}><span>▣</span><b>${state.busy?"GUARDANDO…":"GUARDAR Y SALIR"}</b></button>`;
  const msg=state.blockerMessage||"";
  const existing=body.querySelector(".mpb-flow-actions");
  if(existing){
    // F2.25: conservar los nodos de botones al perder foco de un input. El
    // evento 'change' de Safari ocurre entre pointerdown y click: reconstruir
    // el footer en ese momento se comía la pulsación (incluso PUBLICAR).
    const backButton=existing.querySelector("[data-mpb-back]");
    if(backButton)backButton.querySelector("b").textContent=inIof?"COLOCACIÓN":inPdf()?"FICHAS IOF":"ATRÁS";
    if(backButton)backButton.disabled=state.step===0||state.busy||state.publishing;
    const saveButton=existing.querySelector("[data-mpb-save-exit]");
    if(saveButton){saveButton.disabled=state.busy||state.publishing;const label=saveButton.querySelector("b");if(label)label.textContent=state.busy?"GUARDANDO…":"GUARDAR Y SALIR";}
    const nextButton=existing.querySelector("[data-mpb-next],[data-mpb-publish-shortcut]");
    if(nextButton){
      nextButton.disabled=state.busy||state.publishing||(last&&lifecycleStatus()==="published");
      nextButton.classList.toggle("is-locked",!last&&locked);
      if(!last)nextButton.setAttribute("aria-label",pendingLabel);
      const icon=nextButton.querySelector("span");
      if(icon)icon.textContent=last?"✓":locked?"🔒":"→";
      const label=nextButton.querySelector("b");if(label)label.textContent=last?(lifecycleStatus()==="published"?"PUBLICADA":"REVISAR PUBLICACIÓN"):forward;
    }
    const blocker=existing.querySelector(".mpb-flow-blocker");
    if(!msg)blocker?.remove();
    else if(blocker){const label=blocker.querySelector("span");if(label)label.textContent=msg;}
    else existing.insertAdjacentHTML("beforeend",`<div class="mpb-flow-blocker"><strong>FALTA PARA CONTINUAR</strong><span>${esc(msg)}</span></div>`);
    return;
  }
  body.insertAdjacentHTML("beforeend",`<div class="mpb-flow-actions" aria-label="Navegación del asistente">${back}${next}${save}${msg?`<div class="mpb-flow-blocker"><strong>FALTA PARA CONTINUAR</strong><span>${esc(msg)}</span></div>`:""}</div>`);
}

function field(id,label,type="text",value="",extra=""){return `<label class="mpb-field"><span>${label}</span><input id="${id}" type="${type}" value="${esc(value)}" ${extra}></label>`}

// El diagnóstico solo lee el borrador. Corregir vuelve a validar antes de mover el foco.
async function builderHelp(origin){
 const step=state.step,uid=currentDraftOwner(),event=state.eventId,phase=state.controlsPhase;
 const valid=()=>state.opened&&state.step===step&&state.eventId===event&&currentDraftOwner()===uid&&canManage()&&(step!==5||state.controlsPhase===phase);
 const disabled=()=>state.busy||state.routeBusy||state.publishing;
 try{
  const {openGuide}=await import("../ui/private-support.js?v=2.1.95");
  if(!valid())return;
  const placing=step===5&&phase==="placement";
  const topic=["type","data","map","time","place",placing||inPdf()?"points":"iof","routes",freeOrder()?"review":"path","publish"][step];
  const note={extra:[formatLabel(state.draft),punchLabel(state.draft)].join(" · ")};
  const items=step===8?preflightItems():[],pending=items.filter(x=>!x.ok),first=pending[0];
  const reason=step===8?first?.detail:step===5?continueIssue():stepIssue(step);
  if(step===6)note.extra+=" · "+state.selectedRouteId+" · "+state.routeDraftControls.length+"/"+controlsPerRoute()+" balizas";
  if(step===5&&phase==="iof"){const io=iofSummary();note.extra+=" · "+io.complete+"/"+io.total+" fichas confirmadas"}
  if(disabled()){
   note.label="En curso";note.message="Espera a que termine la operación para continuar.";
  }else if(step===8&&lifecycleStatus()==="published"){
   note.label="Publicada";note.message="Ya puedes gestionar la carrera y consultar las inscripciones.";
  }else if(first||reason){
   note.pending=true;note.label=first?"Pendientes · "+pending.length+" de "+items.length:"Para continuar";
   const describe=x=>{
    if(x.step===5&&x.label==="Aviso · encuadre PDF")return "Paso 6 · Guarda el encuadre del PDF.";
    if(x.label==="Datos de carrera")return "Paso 2 · Pon un nombre de al menos 3 caracteres.";
    if(x.label==="Horario")return "Paso 4 · Indica el inicio y un final posterior.";
    return "Paso "+(x.step+1)+" · "+x.label+" — "+x.detail;
   };
   note.message=first?describe(first):reason;
   if(pending.length>1)note.others=pending.slice(1).map(describe);
   note.action=first?"Revisar el paso "+(first.step+1):"Ver qué falta";
   note.go=()=>{
    if(!valid()||disabled())return;
    if(first){
     const issue=preflightItems().find(x=>!x.ok&&x.label===first.label&&x.step===first.step);
     if(issue)void jump(issue.step,issue.label);
     else notify("El requisito ya ha cambiado. Revisa la lista actual.");
     return;
    }
    preservePendingEditor();
    const problem=continueIssue();
    if(!problem){notify("Paso completado.");return}
    let category="";
    if(step===5&&!placing&&!controlsPlacementMessage()){
     if(scoreMode()&&scoreProblem(5)===problem)category="Score";
     else if(state.draft.punchMethod==="classic"&&punchIssue(assignmentIds(),state.draft.classicPunches)===problem)category="Pinzas asignadas";
    }
    guideMissing(step,problem,category);
   };
  }else{
   note.label=step===8?"Publicación":"En este paso";
   note.message=step===8?publicationAvailability(true):placing?"Los puntos están colocados. Continúa con las fichas IOF.":inPdf()?"Encuadre guardado. Puedes editar la visibilidad o pasar a Recorridos.":step===5?"Fichas completas. Continúa con el plano PDF.":"Sin requisitos pendientes. Puedes continuar.";
  }
  if([5,8].includes(step)){
   const cov=pdfCoverage(),id=cov?.out[0]||cov?.near[0];
   note.warning=pdfWarning(cov);
   if(id&&placing&&!disabled())note.locate=()=>{if(valid()&&!disabled())locatePdfPoint(id)};
  }
  openGuide({topic,origin,valid,context:note,getServices:()=>globalThis.MILITOPO_V2.firebase()});
 }catch{notify("No se pudo abrir la ayuda. Vuelve a intentarlo con conexión.")}
}


function stepHead(n,title,copy,tag="CONFIGURACIÓN"){return `<div class="mpb-step-copy"><div class="mpb-step-eyebrow"><span>${esc(tag)}</span><b>${String(n).padStart(2,"0")} / ${String(steps.length).padStart(2,"0")}</b><button type="button" class="hc-open" data-mpb-guide aria-label="Ayuda del paso ${n}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5Q8 2 2 4v15q6-2 10 1 4-3 10-1V4q-6-2-10 1v15M5 8l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1"/></svg>Ayuda</button></div><span class="mt-save" data-save-indicator data-tone="${esc(state.saveTone||"local")}" role="status">${esc(state.localSaveMessage||"")}</span><button type="button" data-retry89 ${["failed","conflict"].includes(state.saveTone)?"":"hidden"}>${state.saveTone==="conflict"?"Comparar versiones":"Reintentar sincronización"}</button><h2>${title}</h2><p>${copy}</p></div>`}

function renderType(){return `<section class="mpb-step">${stepHead(1,"Competición","Configuración del recorrido y de la tarjeta del corredor.","MODALIDAD")}
  <label class="mpb-field"><span>ORDEN DE LAS BALIZAS</span>
    <select id="mpbCourseFormat" ${printEditable()?"":"disabled"}>
      <option value="linear">Lineal</option>
      <option value="free" ${state.draft.courseFormat==="free"?"selected":""}>Orden libre</option>
      <option value="score" ${scoreMode()?"selected":""}>Score · por puntos</option>
      <option value="mixed" ${mixedMode()?"selected":""}>Mixta · por bloques</option>
    </select>
    <small>${mixedMode()?"Combina tramos lineales y libres en cada recorrido. Todas las balizas son obligatorias. Con pinzas se comprueban las marcas. Para acreditar el orden entre bloques necesitas un control de paso adicional.":scoreMode()?"Visita las balizas que elijas de tu recorrido y valida la meta. Configura tiempo y descuento por minuto iniciado en el paso 4 y puntos en el 6. Gana la mayor puntuación neta.":freeOrder()?"Visita todas las balizas asignadas en cualquier orden y después valida la llegada. Cada baliza cuenta una sola vez.":"Sigue el orden asignado desde la salida hasta la meta. Con pinzas se revisan las marcas, sin acreditar el orden de paso."}</small>
  </label>
  <label class="mpb-field"><span>MÉTODO DE FICHAJE</span><select id="mpbPunchMethod" ${printEditable()?"":"disabled"}><option value="mobile">Móvil · GPS o QR</option><option value="classic" ${state.draft.punchMethod==="classic"?"selected":""}>Clásico · pinzas y tarjeta</option></select><small>Las marcas de pinza son provisionales hasta contrastarlas con las tarjetas reales. Con móvil, el GPS registra la proximidad y el QR sirve de respaldo. Con pinzas, el corredor perfora una tarjeta en cada baliza. Tras publicar, invita a los corredores y cierra las inscripciones. El paquete del organizador incluirá sus tarjetas. En Control de meta podrás registrar las horas y corregir las tarjetas impresas.</small></label>${state.mode==="create"&&hasRecoverableDraft()?`<button type="button" class="mpb-restore-local" data-mpb-restore-local>RECUPERAR BORRADOR LOCAL GUARDADO</button>`:""}</section>`}
function renderData(){return `<section class="mpb-step">${stepHead(2,"Dale identidad a la carrera","Nombre, descripción y capacidad prevista. Esta información acompañará al evento durante todo su ciclo.")}
  <div class="mpb-card mpb-form-card"><div class="mpb-form">${field("mpbName","NOMBRE DE LA CARRERA","text",state.draft.name,'maxlength="140" autocomplete="off" placeholder="Ej. Sierra Norte · Jornada 1"')}<label class="mpb-field mpb-field-wide"><span>DESCRIPCIÓN <em>OPCIONAL</em></span><textarea id="mpbDescription" maxlength="500" placeholder="Información breve para los participantes">${esc(state.draft.description)}</textarea></label>${field("mpbParticipants","PLAZAS PREVISTAS","number",state.draft.participantCount,'min="1" max="100" inputmode="numeric"')}</div></div>
  <div class="mpb-insight"><span>CONFIGURACIÓN ACTIVA</span><strong>${esc(formatLabel(state.draft))} · ${esc(punchLabel(state.draft))}</strong></div></section>`}
function customLibraryOptions(){const src=document.getElementById("orientationGeoTiffLibrary");if(!src)return `<option value="">— Sin plano guardado —</option>`;const selected=String(state.draft.customMapId||activeCustomMap()?.id||"");const renderNode=node=>{if(node.tagName==="OPTGROUP")return `<optgroup label="${esc(node.label)}">${[...node.children].map(renderNode).join("")}</optgroup>`;if(node.tagName==="OPTION")return `<option value="${esc(node.value)}" ${String(node.value)===selected?"selected":""}>${esc(node.textContent||"")}</option>`;return ""};return [...src.children].map(renderNode).join("")||`<option value="">— Sin plano guardado —</option>`}
function printEditable(){return !state.eventId||["draft","prepared"].includes(lifecycleStatus());}
function printSettings(){return {planMask:state.draft?.planMask||null,planContourLegend:state.draft?.planContourLegend||null,planScale:Number(state.draft?.planScale)===7500?7500:10000,printMarginMm:Math.min(15,Math.max(5,Number(state.draft?.printMarginMm)||5)),pdfPlanCenterManual:state.draft?.pdfPlanCenterManual||null};}
function applyPrintSettings(){
  const context=bridge()?.shell?.current?.()||{};
  if(!state.eventId||String(context.eventId||"")!==String(state.eventId))return false;
  const api=globalThis.MILITOPO_PRINT_SETTINGS,current=api?.get?.(),desired=printSettings();
  if(current&&["planScale","printMarginMm","pdfPlanCenterManual","planContourLegend","planMask"].every(k=>JSON.stringify(current[k])===JSON.stringify(desired[k])))return true;
  return api?.set?.(desired)===true;
}
function printGeometry(){
  const view=state.planMap?.getCenter();
  const fallback=validWorkCenter()?{lat:Number(state.draft.mapCenterLat),lon:Number(state.draft.mapCenterLon)}:
    view?{lat:view.lat,lon:view.lng}:null;
  const settings=printSettings();
  if(state.printAdjust)settings.pdfPlanCenterManual=state.pendingFrame;
  return globalThis.MILITOPO_PRINT_SETTINGS?.geometry?.(settings,printPoints(),fallback);
}
// Usa la misma proyección, centro, margen, escala y zona de símbolos que el PDF.
function pdfCoverage(points=controlOrder(),geometry=printGeometry()){
  if(!geometry?.bounds||(!inPdf()&&!state.draft.pdfPlanCenterManual))return null;
  const placed=points.filter(pointPlaced).map(p=>({id:p.id,lat:Number(p.lat),lon:Number(p.lon)}));
  const g=globalThis.MILITOPO_PRINT_SETTINGS.geometry({...printSettings(),pdfPlanCenterManual:geometry.center},placed);
  const {north,south,east,west}=g.bounds;
  const out=[],near=[];
  for(const p of g.outside){
    const outside=p.lat>north||p.lat<south||p.lon<west||p.lon>east;
    (outside?out:near).push(p.id);
  }
  return {out,near,placed,g};
}
function pdfWarning(c){
  if(!c)return "";
  const codes=ids=>ids.map(id=>id==="START"?"Salida":id==="FINISH"?"Meta":id).join(", ");
  return [c.out.length?"Fuera del PDF · "+codes(c.out):"",
    c.near.length?"A menos de 10 mm del borde · "+codes(c.near)+". El símbolo podría cortarse.":""].filter(Boolean).join("  ");
}
function locatePdfPoint(id){
  const point=controlOrder().find(p=>p.id===id);
  if(!point||!pointPlaced(point))return;
  state.selectedControlId=id;
  state.blockerMessage="";
  if(state.controlsPhase!=="placement"){state.controlsPhase="placement";render()}
  const focus=()=>{
    if(state.step!==5||id!==state.selectedControlId||!state.controlMap)return;
    refreshControlsUi();
    state.controlMap.setView([Number(point.lat),Number(point.lon)],Math.max(16,state.controlMap.getZoom()),{animate:false});
    $("#mpbControlsMap",state.root)?.scrollIntoView?.({block:"center"});
  };
  if(state.controlMap)focus();else state.pdfFocus=focus;
}
let acceptedCoverage="",pendingCoverage=null;
function coverageKey(c){
  if(!c?.out.length)return "";
  const ids=new Set(c.out);
  return JSON.stringify([c.g.bounds,c.placed.filter(p=>ids.has(p.id))]);
}
async function allowPdfOverflow(){
  if(pendingCoverage)return false;
  const c=pdfCoverage(),key=coverageKey(c);
  if(!key){acceptedCoverage="";return true}
  if(key===acceptedCoverage)return true;
  const token={},draft=state.draft,phase=state.controlsPhase;
  pendingCoverage=token;
  try{
    const list=c.out.slice(0,8).map(id=>id==="START"?"Salida":id==="FINISH"?"Meta":id);
    const remaining=c.out.length-list.length;
    const message="Fuera del encuadre · "+list.join(", ")+(remaining?" y "+remaining+" más":"")+
      ".\n\n"+(c.out.length===1?"Este punto no aparecerá":"Estos puntos no aparecerán")+
      " en el plano impreso. Puedes corregir el encuadre antes de publicar.";
    const yes=globalThis.MILITOPO_CONFIRM?await globalThis.MILITOPO_CONFIRM(message,{
      title:"REVISAR PLANO PDF",confirmText:"CONTINUAR IGUALMENTE",cancelText:"IR AL PUNTO PENDIENTE"
    }):globalThis.confirm?.(message+"\n¿Continuar igualmente?");
    if(token!==pendingCoverage||!state.opened||state.step!==5||state.draft!==draft||
      state.controlsPhase!==phase||currentDraftOwner()!==state.draftOwnerUid)return false;
    if(key!==coverageKey(pdfCoverage())){notify("El encuadre ha cambiado. Vuelve a comprobarlo.");return false}
    if(!yes){locatePdfPoint(c.out[0]);return false}
    acceptedCoverage=key;
    return true;
  }finally{if(pendingCoverage===token)pendingCoverage=null}
}
function pdfHint(c){
  if(!c)return "PDF · encuadre pendiente";
  if(c.out.length)return "PDF · "+c.out.length+" fuera";
  if(c.near.length)return "PDF · "+c.near.length+" al borde";
  return c.placed.length?"PDF · todo dentro":"Ver encuadre PDF";
}
function pdfWarningPanel(c){
  if(!c||!c.out.length&&!c.near.length)return "";
  return `<div style="background:#19261d;border:1px solid ${c.out.length?"#f59680":"#ebc970"};color:#fff3dc;border-radius:13px;padding:10px 12px;line-height:1.5;font-size:13px;margin:6px 0;max-height:26vh;overflow:auto">
    <strong>${esc(pdfWarning(c))}</strong>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
    ${[...c.out,...c.near].map(id=>`<button type="button" data-pdf-locate="${esc(id)}" style="border:1px solid currentColor;border-radius:10px;background:transparent;color:${c.out.includes(id)?"#ffab98":"#ffdc90"};padding:6px 10px">Ver ${esc(pointLabel({id}))}</button>`).join("")}
    <button type="button" data-mpb-print-review class="mpb-btn mpb-btn-soft">Revisar encuadre</button></div></div>`;
}
function updatePdfCoverage(c=pdfCoverage()){
  const panel=$("[data-pdf-alert]",state.root);
  if(panel)panel.innerHTML=pdfWarningPanel(c);
  const button=$("[data-pdf-fit]",state.root);
  if(button){
    button.textContent=pdfHint(c);
    button.style.color=c?.out.length?"#ffab98":c?.near.length?"#ffdc90":"#c3ffc8";
  }
}
function drawPdfFrame(layer,c){
  if(!c)return;
  const b=c.g.bounds,corners=[[b.south,b.west],[b.north,b.east]];
  const options={interactive:false,fill:false,lineJoin:"round"};
  L.rectangle(corners,{...options,weight:5,color:"#fff",opacity:.88}).addTo(layer);
  L.rectangle(corners,{...options,weight:3,color:"#11643d",dashArray:"10 5"}).addTo(layer);
}
function placementNote(id,action){
  const c=pdfCoverage(),label=pointLabel({id});
  return label+(c?.out.includes(id)?" fuera del PDF":c?.near.includes(id)?" cerca del borde del PDF":" "+action);
}
function inPdf(){return state.step===5&&state.controlsPhase==="pdf"}
function printPoints(){
  return controlOrder().filter(pointPlaced).map(p=>({id:p.id,lat:Number(p.lat),lon:Number(p.lon)}));
}
function pdfIssue(){
  if(!printEditable())return "";
  return state.printAdjust?"Guarda el ajuste del borde o pulsa Cancelar.":!state.draft.pdfPlanCenterManual?"Confirma el encuadre del PDF antes de continuar.":"";
}
function renderRunnerPdf(){
 return `<div class="mp87-pdf mpb-step-map">
    <label class="mpb-field"><span>ESCALA DEL PDF IMPRESO</span><select id="mpbPrintScale" ${printEditable()?"":"disabled"}><option value="7500" ${Number(state.draft.planScale)===7500?"selected":""}>1:7.500 · 1 cm = 75 m</option><option value="10000" ${Number(state.draft.planScale)!==7500?"selected":""}>1:10.000 · 1 cm = 100 m</option></select><small>A4 horizontal · Tamaño real (100 %).</small></label>
  <div class="mpb-map-preview-wrap mp86-wrap"><div id="mpbPlanMap" class="mpb-plan-map" aria-label="Encuadre con salida, balizas y llegada"></div>
    <div class="mp86-tools" hidden><span>Arrastra la cruz para mover el borde</span><button type="button" data-frame-cancel>Cancelar</button><button type="button" data-accept-frame>Guardar encuadre</button></div></div>
  ${printFramePanel()}
  <div data-plan-contours>${contourLegendField()}</div>
  <div class="mpb-card mpb-runner-plan"><div class="mpb-section-label"><span>PLANO DEL CORREDOR</span></div>
  <p>Oculta terreno o deja ventanas y pasillos visibles en el PDF individual y en el mapa del corredor.</p>
  <button type="button" class="mpb-btn mpb-btn-soft" data-edit-plan-mask aria-describedby="mpbMaskHelp" ${maskEditorBlocker()?"disabled":""}>Editar visibilidad del plano</button>
  <p id="mpbMaskHelp" role="status" ${maskEditorBlocker()?"":"hidden"}>${maskEditorBlocker()}</p></div>
 </div>`;
}
async function initRunnerPdf(){
 const generation=viewGeneration;
 if(!inPdf()||!state.opened||!globalThis.L)return;
 await ensureSelectedMapReady();
 if(generation!==viewGeneration||!inPdf()||!state.opened)return;
 const el=$("#mpbPlanMap",state.root);
 if(!el)return;
 if(state.draft.mapLayer==="custom"&&!activeCustomMap()){
   el.textContent="Abre Plano orientación en el paso 3 y vuelve a seleccionar tu plano.";
   return;
 }
 const g=printGeometry();if(!g)return;
 const map=state.planMap=L.map(el,{maxZoom:25,zoomSnap:.25,zoomDelta:.5}).setView([g.center.lat,g.center.lon],15);
 replacePlanBase();
 frameInView(()=>{map.invalidateSize({pan:false});renderPrintFrame();fitPrintFrame(map);focusPrintMap()});
}
function printFramePanel(){return `<section class="mp86-frame">
  <header><strong>Encuadre del PDF</strong><span>A4 horizontal</span></header>
  <ol><li>Comprueba el marco verde. Puedes centrarlo en los controles o cambiar la escala.</li>
  <li>Pulsa <b>Ajustar borde</b>. Arrastra la cruz del centro para mover el rectángulo verde. La escala determina su tamaño.</li>
  <li>Guarda el encuadre y, si quieres ocultar terreno, edita la visibilidad más abajo.</li></ol>
  <p data-mpb-print-status role="status"></p>
  <div class="mpb-print-actions">
  <button type="button" class="mpb-btn mpb-btn-soft" data-fit-points ${printEditable()?"":"disabled"}>Centrar en controles</button>
  <button type="button" class="mpb-btn mpb-btn-gold" data-save-suggestion ${state.draft.pdfPlanCenterManual||!printEditable()?"hidden":""}>Usar este encuadre</button><button type="button" class="mpb-btn mpb-btn-soft" data-mpb-print-adjust ${printEditable()?"":"disabled"}>Ajustar borde</button><button type="button" class="mpb-btn mpb-btn-ghost" data-frame-cancel hidden>Cancelar</button>
  <button type="button" data-see-frame>Ver borde</button></div></section>`;}
// Un solo dibujo para la zona, el encuadre, la colocación y la máscara del corredor.
function paintOrientation(ctx,id,x,y,selected=false){
  ctx.save();ctx.translate(x,y);ctx.lineJoin="round";
  const ink="#9b259f",start=id==="START",end=id==="FINISH";
  if(selected){ctx.beginPath();ctx.arc(0,0,13,0,Math.PI*2);ctx.strokeStyle="#ffcc51";ctx.lineWidth=3;ctx.stroke()}
  ctx.beginPath();
  if(start){ctx.moveTo(0,-10);ctx.lineTo(-9,6);ctx.lineTo(9,6);ctx.closePath()}
  else{
    ctx.arc(0,0,end?10:8,0,Math.PI*2);
    if(end){ctx.moveTo(6,0);ctx.arc(0,0,6,0,Math.PI*2)}
  }
  ctx.strokeStyle="#ffffff";ctx.lineWidth=4;ctx.stroke();
  ctx.strokeStyle=ink;ctx.lineWidth=2.3;ctx.stroke();
  if(!start&&!end){
    ctx.font="bold 13px sans-serif";ctx.textAlign="left";ctx.textBaseline="middle";
    ctx.strokeStyle="#fff";ctx.lineWidth=3.5;ctx.strokeText(id,12,-4);
    ctx.fillStyle=ink;ctx.fillText(id,12,-4);
  }
  ctx.restore();
}
function orientationIcon(id,selected=false){
 const el=document.createElement("canvas");
 el.width=138;el.height=68;el.style.cssText="display:block;width:69px!important;height:34px!important;max-width:none!important;pointer-events:none";
 el.dataset.orientation=id;
 const ctx=el.getContext("2d");ctx.scale(2,2);paintOrientation(ctx,id,17,17,selected);
 return L.divIcon({html:el,className:"mp87-symbol",iconSize:[34,34],iconAnchor:[17,17]});
}
function drawOrientationPoints(layer){
 for(const p of printPoints())L.marker([p.lat,p.lon],{icon:orientationIcon(p.id),interactive:false,keyboard:false,title:pointLabel(p)}).addTo(layer);
}
function renderPrintFrame(){
  const g=printGeometry();if(!g)return;
  if(!inPdf()){
    if(state.planMap&&state.step===2){
      state.printLayer?.remove();
      state.printLayer=L.layerGroup().addTo(state.planMap);
      drawOrientationPoints(state.printLayer);
    }
    return;
  }
  const quick=$("[data-save-suggestion]",state.root);
  if(quick)quick.hidden=state.printAdjust||Boolean(state.draft.pdfPlanCenterManual)||!printEditable();
  const toolbar=$(".mp86-tools",state.root);
  if(toolbar)toolbar.hidden=!state.printAdjust;
  const toggle=$("[data-mpb-print-adjust]",state.root);
  if(toggle)toggle.textContent=state.printAdjust?"Guardar encuadre":"Ajustar borde";
  const cancel=$(".mpb-print-actions [data-frame-cancel]",state.root);
  if(cancel)cancel.hidden=!state.printAdjust;
  const editor=$("[data-edit-plan-mask]",state.root);
  const reason=maskEditorBlocker();
  if(editor)editor.disabled=Boolean(reason);
  const help=$("#mpbMaskHelp",state.root);
  if(help){help.textContent=reason;help.hidden=!reason;}
  const note=$("[data-mpb-print-status]",state.root);
  if(note)note.textContent=`${state.printAdjust?"Ajuste en curso":state.draft.pdfPlanCenterManual?"Encuadre guardado":"Pendiente de guardar"} · 1:${g.planScale.toLocaleString("es-ES")} · ${Math.round(g.terrainWidthM)} × ${Math.round(g.terrainHeightM)} m`;
  if(note&&state.eventId){
    const warning=pdfWarning(pdfCoverage(controlOrder(),g));
    if(warning)note.textContent+=" · "+warning;
  }
  if(!state.planMap||!globalThis.L)return;
  if(state.printLayer)state.printLayer.remove();state.printLayer=L.layerGroup().addTo(state.planMap);
  const rectangle=L.rectangle([[g.bounds.south,g.bounds.west],[g.bounds.north,g.bounds.east]],{color:"#00b965",weight:3,fillOpacity:0.035,interactive:false,dashArray:"8 5"}).addTo(state.printLayer);
  drawOrientationPoints(state.printLayer);
  if(state.printAdjust){
    const map=state.planMap,center=map.latLngToLayerPoint([g.center.lat,g.center.lon]);
    const placed=printPoints().map(p=>map.latLngToLayerPoint([p.lat,p.lon]));
    const offset=[[0,0],[0,-50],[0,50],[-54,0],[54,0]].find(([dx,dy])=>
      placed.every(p=>Math.abs(center.x+dx-p.x-10)>42||Math.abs(center.y+dy-p.y)>31))||[0,0];
    const marker=L.marker([g.center.lat,g.center.lon],{draggable:true,title:"Arrastra el centro del PDF",icon:L.divIcon({className:"mpb-print-center",html:'<svg viewBox="0 0 44 44" aria-hidden="true" focusable="false"><path d="M22 4v36M4 22h36M16 10l6-6 6 6M16 34l6 6 6-6M10 16l-6 6 6 6M34 16l6 6-6 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>' ,iconSize:[44,44],iconAnchor:[22-offset[0],22-offset[1]]})}).addTo(state.printLayer);marker.on("drag",()=>{const ll=marker.getLatLng(),next=globalThis.MILITOPO_PRINT_SETTINGS?.geometry?.({...printSettings(),pdfPlanCenterManual:{lat:ll.lat,lon:ll.lng}},g.pts);if(next)rectangle.setBounds([[next.bounds.south,next.bounds.west],[next.bounds.north,next.bounds.east]])});marker.on("dragend",()=>{const ll=marker.getLatLng().wrap();state.pendingFrame={lat:Math.max(-85,Math.min(85,ll.lat)),lon:ll.lng};renderPrintFrame()});}
}
function fitPrintFrame(map){const g=printGeometry();if(!g||!map)return;const bounds=L.latLngBounds([[g.bounds.south,g.bounds.west],[g.bounds.north,g.bounds.east]]);map.fitBounds(bounds,{paddingTopLeft:[22,24],paddingBottomRight:[22,state.printAdjust?106:28],maxZoom:18,animate:false});}
function focusPrintMap(){
  const el=state.root?.querySelector("#mpbPlanMap");
  if(!state.printFocusPending||!state.opened||!inPdf()||!state.planMap||!el?.isConnected||state.planMap.getContainer?.()!==el)return;
  state.printFocusPending=false;
  state.planMap.invalidateSize();fitPrintFrame(state.planMap);
  el.setAttribute("tabindex","-1");el.focus({preventScroll:true});
  el.scrollIntoView({block:"center",inline:"nearest",behavior:globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
}
function showPrintMap(){
  if(!inPdf()){
    const reason=controlsPlacementMessage();
    if(reason){guideMissing(5,reason);return}
    state.step=5;state.controlsPhase="pdf";state.printFocusPending=true;render();saveDraft();return;
  }
  state.printFocusPending=true;renderPrintFrame();focusPrintMap();
}


function contourLegendField(){
  const api=globalThis.MILITOPO_PRINT_SETTINGS;
  if(!api)return "";
  const {mapLayer,customMapId,planContourLegend}=state.draft;
  const source=api.contourSourceKey(mapLayer,customMapId);
  if(!source)return `<p class="mpb-field"><span>EQUIDISTANCIA</span><strong>${api.printContourText(mapLayer,customMapId,planContourLegend)}</strong></p>`;
  const value=planContourLegend?.source===source?planContourLegend.metres:"";
  return `<label class="mpb-field"><span>EQUIDISTANCIA SEGÚN LA LEYENDA (m)</span><input id="mpbContourInterval" type="number" step="any" min="0" inputmode="decimal" placeholder="Ej. 2,5" value="${esc(value)}" ${printEditable()?"":"disabled"}><small>Introduce el desnivel entre curvas consecutivas de este plano. Si lo dejas vacío, el PDF indicará «Consultar leyenda».</small></label>`;
}
function maskEditorBlocker(){
  if(!printEditable())return "El diseño publicado está bloqueado.";
  if(state.printAdjust||!state.draft.pdfPlanCenterManual)return "Ajusta y guarda primero el borde del PDF.";
  return "";
}
const planIcon=path=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
function layerRail(){
 const layers=[
 ["mapant","MAPANT","M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15m6-12v15","Orientación y curvas de nivel"],
 ["ign","IGN","M2 19 10 4l4 8 3-5 5 12z M7 10l3 2 3-2","Cartografía del IGN"],
 ["pnoa","Aéreo","M3 7h5l2-3h4l2 3h5v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0","Ortofoto del terreno"],
 ["custom","Plano orientación","M3 5h7l2 3h9v12H3z M12 11v6m-3-3h6","Biblioteca y archivos"]];
 return layers.map(([key,title,path,hint])=>`<button type="button" data-mpb-layer="${key}" aria-label="${title}" title="${hint}" aria-pressed="${state.draft.mapLayer===key}" ${key==="custom"?'aria-haspopup="dialog"':""}>${planIcon(path)}<span>${title}</span></button>`).join("");
}
function layerCaption(){
 const d=state.draft;
 return d.mapLayer==="custom"?(d.customMapName||"Selecciona un plano"):({mapant:"MAPANT · Mapa de orientación",pnoa:"PNOA · Fotografía aérea",ign:"IGN · Mapa topográfico"})[d.mapLayer];
}
function mapLibrary(){
 const modal=document.createElement("dialog"),draft=state.draft;
 modal.className="mp86-dialog";modal.setAttribute("aria-label","Plano orientación");
 modal.innerHTML=`<header><strong>Plano orientación</strong><button type="button" aria-label="Cerrar" data-close>×</button></header>
 <button type="button" data-new><b>＋ Cargar nuevo plano</b><small>GeoTIFF o KMZ georreferenciado</small></button>
 <input type="search" aria-label="Buscar plano" placeholder="Buscar por nombre">
 <div data-list></div><p role="status"></p>`;
 document.body.append(modal);
 const list=$("[data-list]",modal),search=$("input",modal),status=$("p",modal);
 const valid=()=>modal.open&&state.opened&&state.step===2&&state.draft===draft;
 function draw(){
  if(!valid())return;
  const options=Array.from(document.getElementById("orientationGeoTiffLibrary")?.options||[]).filter(o=>o.value&&!o.disabled&&o.textContent.toLowerCase().includes(search.value.trim().toLowerCase()));
  list.replaceChildren();
  for(const builtin of [true,false]){
   const rows=options.filter(o=>o.value.startsWith("builtin:")===builtin);
   if(!rows.length)continue;
   const h=document.createElement("h3");h.textContent=(builtin?"En MILITOPO":"En este dispositivo")+" · "+rows.length;list.append(h);
   for(const option of rows){
    const button=document.createElement("button");button.type="button";button.textContent=option.textContent;
    button.setAttribute("aria-pressed",String(draft.mapLayer==="custom"&&draft.customMapId===option.value));
    button.onclick=async()=>{
      if(!valid()||modal.dataset.busy)return;
      modal.dataset.busy="1";status.textContent="Abriendo plano…";search.disabled=true;
      for(const b of modal.querySelectorAll("button"))b.disabled=true;
      if(await selectCustomMap(option.value)){modal.close();return}
      if(!valid())return;
      delete modal.dataset.busy;status.textContent="No se pudo abrir. Comprueba el archivo o la conexión.";search.disabled=false;
      for(const b of modal.querySelectorAll("button"))b.disabled=false;
    };
    list.append(button);
   }
  }
  status.textContent=options.length?"":search.value?"Sin coincidencias.":"Sin planos disponibles. Puedes cargar uno nuevo.";
 }
 modal.oncancel=e=>{if(modal.dataset.busy)e.preventDefault()};
 modal.onclose=()=>modal.remove();
 $("[data-close]",modal).onclick=()=>modal.close();
 $("[data-new]",modal).onclick=()=>{modal.close();importPlan()};
 search.oninput=draw;modal.showModal();draw();
 Promise.resolve(globalThis.refreshOrientationMapLibrary?.()).then(()=>{if(!modal.dataset.busy)draw()}).catch(()=>{if(valid())status.textContent="No se pudo actualizar la lista. Puedes cargar un archivo."});
}
function renderPlan(){const importText=state.importState?.message||"";return `<section class="mpb-step mpb-step-map">${stepHead(3,"Plano de carrera","Selecciona la capa y toca el mapa para fijar la zona. En el paso 6 podrás ajustar el PDF con las balizas ya colocadas.","CARTOGRAFÍA")}
  <div class="mp86-inputs">
  <label class="mpb-field"><span>BALIZAS TOTALES</span><input id="mpbTotalControls" type="number" inputmode="numeric" min="1" max="80" step="1" value="${state.draft.controlCount}" ${printEditable()?"":"disabled"}><small>De 1 a 80 balizas, además de salida y llegada.</small></label>

  </div>
  <div class="mp86-choice"><nav aria-label="Capa base">${layerRail()}</nav>
  <div class="mpb-map-actions"><b data-layer-label>${esc(layerCaption())}</b><span>${state.draft.mapAreaConfirmed&&validWorkCenter()?`Zona · ${Number(state.draft.mapCenterLat).toFixed(4)}, ${Number(state.draft.mapCenterLon).toFixed(4)}`:"Toca el mapa para fijar la zona"}</span></div>
  <small data-mpb-import-status role="status">${esc(importText)}</small></div>
  <div class="mpb-map-preview-wrap mp86-wrap"><div id="mpbPlanMap" class="mpb-plan-map" aria-label="Vista previa del plano"></div>
  <button class="mp86-gps" type="button" data-mpb-map-geolocate aria-label="Centrar en mi ubicación">${planIcon("M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0")}</button>
  </div></section>`}
function renderSchedule(){return `<section class="mpb-step">${stepHead(4,"Programa la carrera","Define la ventana operativa del evento. La hora informa y prepara; nunca inicia la carrera automáticamente.","TIEMPO")}
  <div class="mpb-card mpb-form-card"><div class="mpb-form mpb-form-two">${field("mpbStart","INICIO","datetime-local",state.draft.startAt)}${field("mpbEnd","FINAL PREVISTO","datetime-local",state.draft.endAt)}</div></div>
  ${scoreMode()?scoreSchedule():""}
  <div class="mpb-schedule-preview"><div><small>INICIO</small><strong>${esc(fmtDate(state.draft.startAt))}</strong></div><span>→</span><div><small>FINAL PREVISTO</small><strong>${esc(fmtDate(state.draft.endAt))}</strong></div></div>
  <div class="mpb-insight"><span>CONTROL DEL ORGANIZADOR</span><strong>El estado EN DIRECTO siempre será manual</strong><p>La programación no cambia el estado por sí sola.</p></div></section>`}
function locationResultsHtml(){const rows=Array.isArray(state.locationResults)?state.locationResults:[];if(!rows.length)return "";return `<div class="mpb-location-results"><div class="mpb-section-label"><span>RESULTADOS</span><small>Selecciona el punto correcto</small></div>${rows.map((row,i)=>`<button type="button" data-mpb-location-result="${i}"><span>${i+1}</span><div><strong>${esc(row.title||row.displayName||"Ubicación")}</strong><small>${esc(row.displayName||"")}</small></div><b>SELECCIONAR</b></button>`).join("")}</div>`}
function renderLocation(){const embed=mapsEmbedUrl();return `<section class="mpb-step mpb-step-location">${stepHead(5,"Elige el punto de encuentro","Busca una dirección o ajusta el punto exacto en el mapa. Confirmar el punto es suficiente para continuar, sin hacer otra búsqueda.","UBICACIÓN")}
  <div class="mpb-location-layout"><div class="mpb-card mpb-location-search"><label class="mpb-field"><span>BUSCAR UBICACIÓN</span><div class="mpb-search-row"><input id="mpbLocationSearch" type="search" value="${esc(state.draft.locationName)}" maxlength="180" autocomplete="off" placeholder="Ej. Calle Mayor 10, Madrid · Casa de Campo · Cercedilla"><button type="button" class="mpb-btn mpb-btn-soft" data-mpb-location-search>BUSCAR</button></div></label>
    <small class="mpb-search-help">Escribe calle + ciudad, municipio, paraje o un lugar conocido. No necesitas introducir coordenadas.</small>
    <div class="mpb-location-actions"><button type="button" class="mpb-location-mini" data-mpb-geolocate>⌖ <span>MI UBICACIÓN</span></button><button type="button" class="mpb-location-mini" data-mpb-use-work-center ${validWorkCenter()?"":"disabled"}>◎ <span>CENTRO DEL PLANO</span></button></div>
    ${locationResultsHtml()}
    <div class="mpb-location-status"><span>${validCoords()?"UBICACIÓN SELECCIONADA":"SELECCIONA UNA UBICACIÓN"}</span><strong data-mpb-location-name>${esc(state.draft.locationName||"Madrid, España")}</strong><small data-mpb-location-help>${validCoords()?"Este punto será el centro inicial del mapa de CONTROLES.":"Busca un lugar o pulsa AJUSTAR PUNTO EXACTO y confirma el marcador."}</small></div></div>
    <div class="mpb-google-only"><iframe data-mpb-google-frame title="Google Maps · punto de encuentro" src="${esc(embed)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" aria-label="Google Maps"></iframe></div>
    <div class="mpb-location-precision-action"><button type="button" class="mpb-btn mpb-btn-primary" data-mpb-precision-open>⌖ AJUSTAR PUNTO EXACTO</button><p>Google Maps sirve para consultar el entorno y elegir MAPA / SATÉLITE. Para fijar el punto con precisión, toca «AJUSTAR PUNTO EXACTO» y después el lugar exacto: sin mantener pulsado.</p></div></div></section>`}

function pointLabel(p){if(!p)return "PUNTO";return p.id==="START"?"SALIDA":p.id==="FINISH"?"LLEGADA":`BALIZA ${String(p.id).replace(/^B/,"")}`}
function mapMarkerType(id){return id==="START"?"start":id==="FINISH"?"finish":"control"}
function mapMarkerLabel(id){if(id==="START"||id==="FINISH")return "";return String(id||"").replace(/^B/,"")}
// SVG markers use an identical square viewBox and Leaflet anchor on every map.
// Keeping text inside SVG avoids legacy CSS squeezing numbers into vertical columns.
function mapMarkerHtml(id,{selected=false,order=null,variant="default"}={}){
  const type=mapMarkerType(id),label=esc(mapMarkerLabel(id));
  const focus=selected?'<circle cx="16" cy="16" r="14.1" fill="none" stroke="#ffffff" stroke-width="1.8"/>':"";
  const shape=type==="start"
    ?'<path d="M16 5.8 L5.7 25.2 L26.3 25.2 Z" fill="#ffffff" stroke="#248854" stroke-width="2.6" stroke-linejoin="round"/>'
    :type==="finish"
      ?'<circle cx="16" cy="16" r="11" fill="#ffffff" stroke="#c94c48" stroke-width="2.5"/><circle cx="16" cy="16" r="7.2" fill="none" stroke="#c94c48" stroke-width="2.1"/>'
      :`<circle cx="16" cy="16" r="11" fill="${selected?"#fff4d8":"#fffcf5"}" stroke="${selected?"#b47a0f":"#d3a028"}" stroke-width="2.5"/><text x="16" y="19.1" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="${label.length>=3?"8":"9.5"}" font-weight="800" fill="#17271e">${label}</text>`;
  const number=Number.isFinite(order)&&type==="control"?`<circle cx="26.2" cy="5.8" r="5.2" fill="#173d2b" stroke="#ffffff" stroke-width="1"/><text x="26.2" y="8.2" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="6.4" font-weight="800" fill="#ffffff">${order}</text>`:"";
  return `<svg class="mpb-pin-svg" viewBox="0 0 32 32" width="28" height="28" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(type==="start"?"Salida":type==="finish"?"Llegada":`Baliza ${label}`)}">${focus}${shape}${number}</svg>`;
}
function mapMarkerIcon(html){return L.divIcon({html,className:"mpb-geometry-icon",iconSize:[28,28],iconAnchor:[14,14]})}
function optionHtml(options,current){return (options||[]).map(o=>`<option value="${esc(o.value)}" ${String(o.value)===String(current||"")?"selected":""}>${esc(o.label||o.text||"—")}</option>`).join("")}
function nextPendingIof(id,list,summary){
  const remaining=new Set(summary.pending);
  const start=list.findIndex(p=>p.id===id);
  for(let offset=1;offset<=list.length;offset++){
    const p=list[(start+offset)%list.length];
    if(p.id!==id&&remaining.has(p.id))return p;
  }
}
function iofPointName(p){
  return p.id==="START"?"Salida":p.id==="FINISH"?"Llegada":"Baliza "+String(p.id).replace(/^B/,"");
}
function iofRibbon(list,io){
  const pending=new Set(io.pending);
  return `<div class="io53-count"><span>Fichas IOF confirmadas</span><strong>${io.complete} <small>de ${io.total}</small></strong></div>
    <div class="io53-meter" aria-hidden="true"><i style="width:${100*io.complete/Math.max(1,io.total)}%"></i></div>
    <nav class="mpb-control-strip io53-strip" aria-label="Elegir punto">${list.map(p=>{
      const active=state.selectedControlId===p.id,done=!pending.has(p.id)&&io.total===list.length;
      return `<button type="button" data-mpb-point="${esc(p.id)}" class="${active?"is-selected":""} ${done?"is-saved":""}" aria-pressed="${active}" aria-label="${esc(iofPointName(p))}, ${done?"confirmada":"pendiente"}"><span aria-hidden="true">${done?"✓":"○"}</span>${esc(p.id==="START"?"Salida":p.id==="FINISH"?"Llegada":p.id)}</button>`;
    }).join("")}</nav>`;
}
// En el paso 6 todavía no se conoce el orden de cada recorrido.
// Usar la misma imagen, incluido el recorte de tinta, que el PDF del corredor.
let wideIofPreview=false;
function iofPrintPreview(id){
  const first=id==="START"?"Salida":id==="FINISH"?"Llegada":"";
  const points=state.draft?.courseFormat==="score"?state.draft.scoreRules?.points?.[id]:null;
  const labels=[points!=null?"Pts":"A",..."BCDEFGH"];
  const values=[first||String(points??""),first?(id==="FINISH"?"META":""):id];
  return `<section class="io82" data-io82="${esc(id)}" aria-label="Vista previa de la descripción IOF">
    <button class="io82-zoom" type="button" aria-expanded="${wideIofPreview}" aria-controls="io82Row">
      <span>Vista previa IOF</span><span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/></svg><span data-zoom-label>${wideIofPreview?"Reducir":"Ampliar"}</span></span>
    </button>
    <div id="io82Row" class="io82-row" aria-busy="true">${labels.map((k,i)=>`<div class="io82-col"><b>${k}</b><div class="io82-cell">${esc(values[i]||"")}</div></div>`).join("")}</div>
    <small role="status" hidden></small></section>`;
}
function iofPreviewText(cell,value,first){
  const s=String(value||"");
  if(!s)return;
  const special=first&&["Salida","Llegada"].includes(s);
  // Ajustar códigos largos al ancho disponible sin recortar letras.
  const shape=special
    ?(s==="Salida"?'<path d="M50 20 80 72 20 72Z"/>':'<circle cx="50" cy="50" r="19"/><circle cx="50" cy="50" r="33"/>')
    :`<text x="50" y="61" fill="#111414" stroke="none" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="${Math.min(35,128/s.length)}">${esc(s)}</text>`;
  cell.innerHTML=`<svg viewBox="0 0 100 100" fill="none" stroke="#111414" stroke-width="4" role="img" aria-label="${esc(s)}">${shape}</svg>`;
}
async function mountIofPrintPreview(panel){
  const box=panel?.querySelector("[data-io82]");
  if(!box)return;
  const button=box.querySelector("button");
  button.onclick=()=>{
    wideIofPreview=button.getAttribute("aria-expanded")!=="true";
    button.setAttribute("aria-expanded",String(wideIofPreview));
    button.querySelector("[data-zoom-label]").textContent=wideIofPreview?"Reducir":"Ampliar";
  };
  const id=box.dataset.io82, cells=box.querySelectorAll(".io82-cell"),row=box.querySelector(".io82-row");
  for(let i=0;i<2;i++)iofPreviewText(cells[i],cells[i].textContent,i===0);
  const model=r2()?.getIofModel?.(id),values=model?.printSymbols||[];
  const bad=[];
  // Cada render conserva sus propias celdas, incluso al cambiar rápido de baliza.
  await Promise.all(values.map(async(value,i)=>{
    const cell=cells[i+2];
    if(!value)return;
    if(!/^<svg[\s>]/i.test(value)){iofPreviewText(cell,value,false);return;}
    try{
      const {symbolImage}=await import("../pdf/runner-print.js?v=2.1.93");
      const image=new Image();
      image.alt="Símbolo IOF "+("CDEFGH"[i]);
      image.src=await symbolImage(value,i===1?model.description?.d:"");
      if(box.isConnected)cell.replaceChildren(image);
    }catch{
      bad.push("CDEFGH"[i]);
      cell.textContent="!";
    }
  }));
  if(!box.isConnected)return;
  row.setAttribute("aria-busy","false");
  if(bad.length){
    const note=box.querySelector("small");
    note.hidden=false;note.textContent="Revisa los símbolos de "+bad.sort().join(", ")+". No se pudieron dibujar.";
  }
}
function iofEditorHtml(selected,list,io){
  if(!selected)return "";
  const id=selected.id,model=r2()?.getIofModel?.(id);
  if(!model)return '<p role="status">Cargando la ficha IOF…</p>';
  const special=id==="START"||id==="FINISH",index=list.findIndex(p=>p.id===id);
  const pending=nextPendingIof(id,list,io),nextName=pending?esc(iofPointName(pending)):"";
  const secondary=model.complete&&pending;
  const title=special?iofPointName(selected).toLowerCase():"baliza "+id.replace(/^B/,"");
  const hint=!model.baseOk?"Faltan "+(model.missing||[]).join(" y ")+". Revisa su posición.":model.complete?
    "Si cambias algún dato, vuelve a confirmar la ficha.":special?"Puedes confirmar este punto sin añadir símbolos.":"Elige los símbolos que describen el punto. Puedes dejar campos vacíos.";
  const fields=[["c","Similar"],["d","Elemento"],["e",model.description.g==="entre"||["combo_cruce","combo_union"].includes(model.description.f)?"2.º elemento":"Aspecto"],["f","Dimensión"],["g","Situación"],["h","Información"]];
  return `<section class="mpb-iof-card io53-card ${model.complete?"is-complete":"is-pending"}">
    <div class="io53-head"><h3 tabindex="-1">${esc(iofPointName(selected))}</h3>
      <span class="io53-state">${model.complete?"✓ Confirmada":model.baseOk?"Por confirmar":"Sin colocar"}</span></div>
    <p class="io53-hint">${esc(hint)}</p>
    ${iofPrintPreview(id)}
    <div class="io53-fields">${fields.map(([key,label])=>{
      const value=model.description?.[key],opts=model.options?.[key]||[];
      const current=opts.find(o=>o.value===value);
      return `<label class="${value?"filled":""}"><span><b>${key.toUpperCase()}</b>${label}</span>
        <select data-mpb-iof-field="${key}" data-mpb-iof-point="${esc(id)}" ${model.placed?"":"disabled"}>${optionHtml(opts,value)}</select>
        <span class="io53-value" aria-hidden="true">${esc(value?(current?.text||current?.label||value):"Elegir")}</span></label>`;
    }).join("")}</div>
    ${model.dimension&&model.placed?`<button type="button" class="io53-edit" data-mpb-measure="${esc(id)}">Editar medida de F</button>`:""}
    ${model.readableText?`<p class="io53-read">${esc(model.readableText)}</p>`:""}
    <label class="io53-note"><input type="text" aria-label="Nota opcional" data-mpb-iof-field="text" data-mpb-iof-point="${esc(id)}" value="${esc(model.description?.text||"")}" maxlength="120" ${model.placed?"":"disabled"} placeholder="Añadir nota opcional"></label>
    <div class="io53-actions">
    ${!model.baseOk?`<button type="button" class="io53-main" data-mpb-controls-phase="placement">Corregir posición</button>`:
      model.complete?(secondary?`<button type="button" class="io53-main" data-mpb-point="${esc(pending.id)}">Ir a ${nextName.toLowerCase()} <span>→</span></button>`:""):
      `<button type="button" class="io53-main" data-mpb-iof-save-next="${esc(id)}"><span>✓</span> Confirmar ${esc(title)}</button>
      <small>${pending?"Después · "+nextName:"Última ficha pendiente"}</small>`}
    <div class="io53-tools">
      ${index>0?`<button type="button" data-mpb-point="${esc(list[index-1].id)}">‹ Anterior</button>`:""}
      ${model.complete?`<button type="button" data-mpb-iof-pending="${esc(id)}">Marcar pendiente</button>`:pending?`<button type="button" data-mpb-point="${esc(pending.id)}">Dejar para luego ›</button>`:""}
    </div></div>
    ${io.allComplete?'<strong class="io53-done">✓ Todas las fichas IOF confirmadas</strong>':""}
  </section>`;
}
let lastIofConfirmation=-Infinity,iofWriting=false,iofFeedbackTimer;
function iofMutation(fn){
  iofWriting=true;
  try{return fn()}finally{iofWriting=false}
}
function iofGuide(message="",finish=false){
  const root=state.root,body=$("[data-mpb-body]",root),panel=$(".is-iof-only [data-mpb-controls-panel]",body);
  if(!panel)return;
  const strip=$(".io53-strip",panel),chip=$(".is-selected",strip);
  if(chip)strip.scrollLeft+=chip.getBoundingClientRect().left-strip.getBoundingClientRect().left-(strip.clientWidth-chip.offsetWidth)/2;
  const card=$(".io53-card",panel);
  if(card)card.classList.add("io53-arrive");
  const feedback=$(".io53-feedback",root);
  clearTimeout(iofFeedbackTimer);
  feedback.textContent=message;
  feedback.hidden=!message;
  if(message)iofFeedbackTimer=setTimeout(()=>{feedback.hidden=true;feedback.textContent=""},2400);
  frameInView(()=>{
    if(!panel.isConnected||!card?.isConnected||state.controlsPhase!=="iof")return;
    const target=finish?$(".io53-done",panel):panel;
    if(!target)return;
    const top=body.scrollTop+target.getBoundingClientRect().top-body.getBoundingClientRect().top;
    const focus=finish?$("[data-mpb-next]",body):$(".io53-head h3",panel);
    focus?.focus({preventScroll:true});
    body.scrollTo({top:Math.max(0,top-(finish?110:6)),behavior:guideMotion()});
  });
}
function browseIof(id,message="",finish=false){
  if(!controlOrder().some(p=>p.id===id))return;
  state.selectedControlId=id;
  refreshControlsUi();iofGuide(message,finish);
}
function saveIofAndNext(id){
  if(state.step!==5||state.controlsPhase!=="iof"||state.busy||state.publishing||state.selectedControlId!==id)return;
  const api=r2(),model=api?.getIofModel?.(id);
  if(!model||model.complete||performance.now()-lastIofConfirmation<420)return;
  const result=iofMutation(()=>api.setIofComplete(id,true));
  if(!result?.ok||!result.model?.complete){notify(result?.error||"No se pudo confirmar la ficha IOF.");return}
  lastIofConfirmation=performance.now();
  const io=result.summary,next=nextPendingIof(id,controlOrder(),io);
  browseIof(next?.id||id,"✓ "+iofPointName({id})+" confirmada · "+io.complete+"/"+io.total,io.allComplete);
}
function controlsPlacementMessage(){
  const list=controlOrder(),missing=list.filter(p=>!pointPlaced(p));
  if(!missing.length)return pointDesignProblem();
  return `Falta colocar ${missing.slice(0,6).map(pointLabel).join(", ")}${missing.length>6?"…":""} (${list.length-missing.length}/${list.length}).`;
}
function placementProgress(list,controls,iof){
  const done=controls.filter(pointPlaced).length,total=controls.length,left=total-done;
  const flag=(id,name)=>{
    const ok=pointPlaced(list.find(p=>p.id===id));
    return `<span class="${ok?"placed":""}">${ok?"✓":"○"} ${name}</span>`;
  };
  return `<section class="mp88-count" aria-label="Progreso de colocación">
    <div class="io53-count"><span>Balizas colocadas</span><strong>${done} <small>de ${total}</small></strong></div>
    <div class="io53-meter" role="progressbar" aria-label="Balizas colocadas" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${total}"><i style="width:${100*done/Math.max(1,total)}%"></i></div>
    <div class="mp88-flags">${flag("START","Salida")}<b role="status">${!left?"Todas colocadas":left===1?"Falta 1 baliza":"Faltan "+left+" balizas"}</b>${flag("FINISH","Llegada")}</div>
    <nav class="mpb-control-strip io53-strip" aria-label="Elegir punto para colocar">${list.map(p=>{
      const active=state.selectedControlId===p.id,ok=pointPlaced(p);
      const label=p.id==="START"?"Salida":p.id==="FINISH"?"Llegada":p.id;
      const confirmed=iof?.total===list.length&&!iof.pending?.includes(p.id);
      return `<button type="button" class="${active?"is-selected":""} ${ok?"is-saved":""}" data-mpb-point="${esc(p.id)}" aria-pressed="${active}" aria-label="${esc(label)}, ${ok?"colocado":"pendiente"}${confirmed?", IOF confirmada":""}"><span aria-hidden="true">${ok?"✓":"○"}</span>${esc(label)}</button>`;
    }).join("")}</nav>
  </section>`;
}
function controlsPanelHtml(s=snapshot()){
  const list=controlOrder(s),placed=list.filter(pointPlaced).length,total=list.length,controls=s?.controls||[],selected=list.find(p=>p.id===state.selectedControlId)||list[0],iof=iofSummary(),positionMode=state.controlsPhase!=="iof";
  if(!positionMode){
    if(selected)state.selectedControlId=selected.id;
    return iofRibbon(list,iof)+iofEditorHtml(selected,list,iof);
  }
  const methods=[{id:"map",icon:"map-pin",name:"SOBRE EL MAPA",detail:"Toca para situar cada punto"},{id:"manual",icon:"crosshair",name:"COORDENADAS",detail:"UTM o latitud / longitud"},{id:"atak",icon:"atak",name:"IMPORTAR ATAK",detail:"Archivo GPX de waypoints"}];
  const methodCards=`<div class="mpb-placement-methods">${methods.map(m=>`<button type="button" class="mpb-placement-method ${state.controlMethod===m.id?"is-active":""}" data-mpb-control-method="${m.id}" aria-pressed="${state.controlMethod===m.id}">${m.id==="atak"?'<img src="../assets/atak.png" alt="Logo ATAK" loading="lazy">':`<span class="mpb-method-symbol">${m.id==="map"?"⌖":"UTM"}</span>`}<strong>${m.name}</strong><small>${m.detail}</small></button>`).join("")}</div>`;
  const selectedUtm=String(selected?.utm||""),lat=pointPlaced(selected)?Number(selected.lat).toFixed(6):"",lon=pointPlaced(selected)?Number(selected.lon).toFixed(6):"";
  const coordinateCard=`<div class="mpb-coordinates-card"><div class="mpb-section-label"><span>${esc(pointLabel(selected))}</span><small>WGS84</small></div><div class="mpb-coordinate-switch"><button type="button" data-mpb-coord-format="utm" class="${state.coordFormat!=="latlon"?"is-current":""}">UTM</button><button type="button" data-mpb-coord-format="latlon" class="${state.coordFormat==="latlon"?"is-current":""}">LATITUD / LONGITUD</button></div>${state.coordFormat==="latlon"?`<div class="mpb-coordinate-fields"><label>LATITUD<input id="mpbPointLat" type="text" inputmode="decimal" autocomplete="off" placeholder="40.416800" value="${esc(lat)}"></label><label>LONGITUD<input id="mpbPointLon" type="text" inputmode="decimal" autocomplete="off" placeholder="-3.703800" value="${esc(lon)}"></label></div>`:`<label class="mpb-coordinate-utm">COORDENADA UTM<input id="mpbPointUtm" type="text" autocapitalize="characters" spellcheck="false" autocomplete="off" placeholder="30T 463941 4106198" value="${esc(selectedUtm)}"></label>`}<p>Selecciona SALIDA, una baliza o LLEGADA; introduce sus coordenadas y guarda. Las dos formas quedan sincronizadas en MILITOPO.</p><button class="mpb-btn mpb-btn-primary" type="button" data-mpb-save-coordinates>GUARDAR PUNTO Y SIGUIENTE →</button></div>`;
  const preview=state.atakPreview;
  const atakCard=`<div class="mpb-atak-panel"><div class="mpb-atak-brand"><img src="../assets/atak.png" alt="ATAK"><div><strong>IMPORTACIÓN ATAK · GPX</strong><small>Recupera START, FINISH y B01–B${String(controls.length).padStart(2,"0")}</small></div></div><button type="button" class="mpb-btn mpb-btn-soft" data-mpb-choose-atak>SELECCIONAR ARCHIVO GPX</button><input id="mpbAtakFile" type="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" hidden><small>El archivo se analiza antes de aplicar ningún cambio.</small>${preview?`<div class="mpb-atak-summary"><strong>${esc(state.atakFileName||"Archivo GPX")}</strong><b>${preview.matches.length} coincidencia${preview.matches.length===1?"":"s"}</b>${preview.error?`<p class="is-error">${esc(preview.error)}</p>`:""}<div class="mpb-atak-points">${preview.matches.map(p=>`<span>✓ ${esc(p.id)}</span>`).join("")}</div>${preview.skipped.length?`<p>${preview.skipped.length} punto(s) omitidos: ${esc(preview.skipped.slice(0,5).map(x=>`${x.id} (${x.reason})`).join(" · "))}</p>`:""}</div><button type="button" class="mpb-btn mpb-btn-primary" data-mpb-apply-atak ${preview.matches.length?"":"disabled"}>REVISADO · IMPORTAR ${preview.matches.length} PUNTOS</button>`:""}</div>`;
  return `<div class="mp88-panel-note">Fichas IOF · ${iof.complete}/${iof.total}</div><p class="mpb-placement-label">¿CÓMO QUIERES COLOCAR LOS PUNTOS?</p>${methodCards}<div class="mpb-selected-control"><div><small>PUNTO ACTIVO</small><strong>${esc(pointLabel(selected))}</strong><span>${pointPlaced(selected)?"Colocado. Puedes corregir su posición o pasar a otro.":"Aún no colocado."}</span></div><b>${pointPlaced(selected)?"✓":"+"}</b></div>${state.controlMethod==="manual"?coordinateCard:state.controlMethod==="atak"?atakCard:`<p class="mpb-controls-hint">Toca el mapa para colocar <strong>${esc(pointLabel(selected))}</strong>. Después elige el siguiente punto; puedes alternar a coordenadas o ATAK cuando quieras.</p>`}<div class="mpb-control-actions"><button type="button" class="mpb-btn mpb-btn-ghost" data-mpb-fit-controls>VER TODOS</button><button type="button" class="mpb-btn mpb-btn-danger" data-mpb-clear-point ${pointPlaced(selected)?"":"disabled"}>BORRAR PUNTO</button></div><p class="mpb-controls-hint ${placed===total?"is-done":""}">${placed===total?"Todos los puntos colocados. Pulsa CONTINUAR A IOF para editar sus descripciones.":controlsPlacementMessage()}</p>`;
}
function changeControlsPhase(phase){
  if(!["placement","pdf","iof"].includes(phase)||phase===state.controlsPhase||state.busy||state.publishing)return;
  if(phase!=="placement"&&controlsPlacementMessage()){guideMissing(5,controlsPlacementMessage());return}
  if(inPdf()&&state.printAdjust){notify("Guarda el ajuste o pulsa Cancelar antes de cambiar de pestaña.");return}
  if(phase==="pdf"&&stepIssue(5,false)){guideMissing(5,stepIssue(5,false));return}
  if(phase==="iof"&&!iofSummary().pending.includes(state.selectedControlId))state.selectedControlId=firstPendingIofPoint(controlOrder());
  state.controlsPhase=phase;state.blockerMessage="";render();checkpoint86();
  if(phase==="iof")iofGuide();
}
function getExportMapLayer(eventId){
  if(!state.draftOwnerUid||state.draftOwnerUid!==currentDraftOwner())return null;
  return String(eventId||"")&&String(state.eventId||"")===String(eventId)&&["mapant","ign","pnoa","custom"].includes(state.draft?.mapLayer)?state.draft.mapLayer:null;
}
function controlMapHint(){

  const label=pointLabel({id:state.selectedControlId||"START"});
  return state.controlMethod==="map"?`TOCA EL PLANO PARA COLOCAR ${label}`:`PUNTO ACTIVO: ${label}`;
}
function updateControlMapHint(){const el=$("[data-mpb-control-map-hint]",state.root);if(el)el.textContent=controlMapHint();}
function renderControls(){
  const actions=inPdf()?"":assignmentButtons();
  return `<section class="mpb-step mpb-step-controls">${stepHead(6,"Controles y descripciones IOF","Coloca los puntos, confirma sus fichas IOF y ajusta el plano del corredor.","DISEÑO TÉCNICO")}
  ${actions&&!inPdf()?`<div class="mpb-punch-block" data-assignments>${actions}</div>`:""}
  <nav class="mpb-control-substeps mp87-tabs" aria-label="Diseño del recorrido">
  ${[["placement","Colocación"],["iof","Fichas IOF"],["pdf","Plano PDF"]].map(([key,title],i)=>`<button type="button" class="${state.controlsPhase===key?"is-active":""}" data-mpb-controls-phase="${key}" aria-pressed="${state.controlsPhase===key}"><small>0${i+1}</small>${title}</button>`).join("")}</nav>
  ${state.controlsPhase==="placement"?`<div data-mp88-progress>${placementFromSnapshot()}</div>`:""}
  ${inPdf()?renderRunnerPdf():`<div data-pdf-alert role="status" aria-live="polite">${pdfWarningPanel(pdfCoverage())}</div>${controlLayoutHtml()}`}</section>`;
}
function placementLayerMenu(){
  const choices=[["ign","IGN"],["pnoa","Aéreo"],["mapant","MAPANT"]];
  if(state.draft.customMapId)choices.push(["custom",state.draft.customMapName||"Plano orientación"]);
  return `<div class="mp88-layers">
    <button type="button" data-mp88-toggle aria-controls="mp88List" aria-expanded="false" aria-label="Capas de colocación">${planIcon("M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5")}</button>
    <div id="mp88List" role="group" aria-label="Capa de referencia" hidden>
      <small>Solo para colocar</small>
      ${choices.map(([id,label])=>`<button type="button" data-mp88-base="${id}" aria-pressed="${id===state.draft.mapLayer}">${esc(label)}</button>`).join("")}
    </div>
  </div>`;
}
function togglePlacementLayers(show){
  const menu=$("#mp88List",state.root);
  if(!menu)return false;
  const wasOpen=!menu.hidden;
  menu.hidden=!show;
  $("[data-mp88-toggle]",state.root).setAttribute("aria-expanded",String(!!show));
  return wasOpen;
}
function changePlacementLayer(kind){
  const map=state.controlMap;
  if(!map||state.step!==5||state.controlsPhase!=="placement")return;
  const custom=runtimeCustomMap();
  if(kind==="custom"&&(!state.draft.customMapId||custom?.id!==state.draft.customMapId||!custom.url||!custom.bounds)){
    notify("Abre tu plano en el paso 3 para usarlo en este dispositivo.");return;
  }
  let layer;
  try{
    layer=kind==="custom"?L.imageOverlay(custom.url,custom.bounds,{interactive:false}):
      kind==="mapant"?createMapantPreview({maxZoom:25}):createIgnPreview(kind);
    layer.addTo(map);
    state.controlBase?.remove();
    state.controlBase=layer;
  }catch(e){layer?.remove?.();notify("No se pudo cambiar de capa.");return}
  for(const button of state.root.querySelectorAll("[data-mp88-base]"))button.setAttribute("aria-pressed",String(button.dataset.mp88Base===kind));
  const label=$(".mpb-controls-map-wrap .mpb-map-badge small",state.root);
  if(label)label.textContent=mapLabel(kind);
  togglePlacementLayers(false);
}
function controlLayoutHtml(){
  const positionMode=state.controlsPhase!=="iof";
  return `<div class="mpb-controls-layout ${positionMode?"":"is-iof-only"}"><aside class="mpb-controls-panel mpb-card" data-mpb-controls-panel>${controlsPanelHtml()}</aside>${positionMode?`<div class="mpb-controls-map-wrap"><div id="mpbControlsMap" class="mpb-controls-map" aria-label="Mapa para colocar controles"></div>${placementLayerMenu()}${state.draft.pdfPlanCenterManual?`<button type="button" data-pdf-fit aria-label="Mostrar encuadre del PDF" style="position:absolute;right:60px;top:10px;z-index:650;background:#102419dc;color:#fff4ce;font-size:12px;border:1px solid currentColor;border-radius:10px;padding:9px 12px;font-weight:800">Ver PDF</button>`:""}<div class="mpb-map-badge"><small>${esc(mapLabel(state.draft.mapLayer))}</small><strong data-mpb-control-map-hint role="status">${esc(controlMapHint())}</strong></div></div>`:""}</div>`;
}

function existingRouteCount(){return Number(snapshot()?.routeCount)||0}
// F2.28: el render no debe sobrescribir la edición de un recorrido guardado.
function ensureRouteSelection(){
  const previous=state.selectedRouteId;
  const count=routeTargetCount();
  const n=Math.max(1,Math.min(count,Number(String(previous||"R01").replace(/\D/g,""))||1));
  const selected=routeId(n);
  if(previous!==selected||!Array.isArray(state.routeDraftControls)){
    state.selectedRouteId=selected;
    const pending=state.draft?.pendingRouteEditors?.[selected]||(state.draft?.pendingRouteEditor?.id===selected?state.draft.pendingRouteEditor:null);
    const saved=routeDetails(selected);
    state.routeDraftControls=pending?.id===selected&&Array.isArray(pending.controls)?[...pending.controls]:Array.isArray(saved?.controls)?[...saved.controls]:[];
  }
}
function routeListHtml(){const count=routeTargetCount(),per=controlsPerRoute();return `<div class="mpb-route-list">${Array.from({length:count},(_,i)=>{const id=routeId(i+1),d=routeDetails(id),ok=Boolean(d&&!routeDesignProblem(id));return `<button type="button" data-mpb-route="${id}" class="${id===state.selectedRouteId?"is-selected":""} ${ok?"is-complete":""}"><span>${ok?"✓":String(i+1).padStart(2,"0")}</span><div><strong>${id}</strong><small>${ok?`${d.controls.length} controles · completo`:"Pendiente"}</small></div></button>`}).join("")}</div>`}
function mixedEditor(){
  return mixed.edit(state.draft,state.selectedRouteId,state.routeDraftControls);
}
function refreshMixed(){
  if(mixedMode())state.routeDraftControls=mixed.flatten(mixedEditor().blocks);
}
function updateMixed(fn){
  if(!mixedMode()||state.routeBusy||state.busy||!printEditable()||state.step!==6)return;
  const message=fn(mixedEditor());
  if(message){notify(message);return}
  refreshMixed();
  state.blockerMessage="";
  preservePendingEditor();
  saveDraft();
  renderKeepScroll();
}
function bindMixed(body){
  mixed.bind(body,(action,i,j)=>updateMixed(e=>{
    if(action==="delete")return mixed.toggle(e,e.blocks[i].controls[j],controlsPerRoute());
    return mixed.change(e,action,i,j,controlsPerRoute());
  }),(...coords)=>updateMixed(e=>mixed.move(e,...coords)));
}
function routeOrderHtml(){
  if(mixedMode())return mixed.html(mixedEditor(),controlsPerRoute(),esc);
  if(freeOrder())return `<div class="mpb-route-order"><span class="is-fixed">${scoreMode()?scoreMax(state.routeDraftControls)+" pts":"ORDEN LIBRE"}</span>${state.routeDraftControls.slice().sort().map(id=>`<button type="button" data-mpb-route-control="${esc(id)}">${esc(id)}<i>×</i></button>`).join("")}</div>`;
  const per=controlsPerRoute();return `<div class="mpb-route-order"><span class="is-fixed">SALIDA</span>${Array.from({length:per},(_,i)=>{const id=state.routeDraftControls[i];return id?`<button type="button" data-mpb-route-control="${esc(id)}"><b>${i+1}</b>${esc(id)}<i>×</i></button>`:`<span class="is-empty"><b>${i+1}</b>CONTROL</span>`}).join("")}<span class="is-fixed ${state.routeDraftControls.length===per?"is-connected":"is-waiting"}">${state.routeDraftControls.length===per?"✓ LLEGADA":"○ LLEGADA PENDIENTE"}</span></div>`}
function routeControlsHtml(){const controls=(snapshot()?.controls||[]).filter(pointPlaced).sort((a,b)=>String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));return `<div class="mpb-route-control-grid">${controls.map(p=>{const idx=state.routeDraftControls.indexOf(p.id);return `<button type="button" data-mpb-route-control="${esc(p.id)}" class="${idx>=0?"is-selected":""}"><span>${idx>=0?(freeOrder()?"✓":idx+1):"+"}</span><strong>${esc(p.id)}${scoreMode()?" · "+Number(scoreConfig().points[p.id])+" pts":""}</strong></button>`}).join("")}</div>`}
function renderRoutesStep(){ensureRouteSelection();refreshMixed();const issue=routeEditIssue(state.selectedRouteId),target=routeTargetCount(),existing=existingRouteCount(),per=controlsPerRoute(),complete=Array.from({length:target},(_,i)=>!routeDesignProblem(routeId(i+1))).filter(Boolean).length;return `<section class="mpb-step mpb-step-routes">${stepHead(7,"Crea los recorridos manualmente",mixedMode()?"Selecciona un bloque y toca sus balizas en el mapa o en la lista. La línea discontinua une solo los tramos lineales.":scoreMode()?"Selecciona qué balizas puntúan en cada recorrido. Cada corredor decide cuáles visitar.":freeOrder()?"Selecciona las balizas obligatorias de cada recorrido. El orden de selección no afecta a la carrera.":"Elige cada recorrido y añade las balizas en el orden exacto de paso. MILITOPO no genera recorridos automáticamente.","RECORRIDOS")}
  <div class="mpb-route-layout"><aside class="mpb-route-panel mpb-card">
    <div class="mpb-route-config"><label><span>Nº DE RECORRIDOS</span><input id="mpbRouteCount" type="number" min="1" max="${Math.max(1,Math.min(30,Number(state.draft.participantCount)||1))}" value="${target}"></label><label><span>BALIZAS / RECORRIDO</span><input id="mpbControlsPerRoute" type="number" min="1" max="${Math.max(1,state.draft.controlCount)}" value="${per}"></label></div>
    <div class="mpb-section-label"><span>RECORRIDOS</span><small>${complete}/${target} completos</small></div>${routeListHtml()}
    <div class="mpb-route-builder"><div class="mpb-route-builder-head"><div><span>EDITANDO</span><strong>${esc(state.selectedRouteId)}</strong></div><b>${state.routeDraftControls.length}/${per}</b></div>
      ${issue?`<p role="status" class="mpb-route-pending">${esc(issue)}</p>`:""}
      <div class="mpb-route-edit-actions"><button type="button" data-mpb-route-undo ${state.routeDraftControls.length?"":"disabled"}>${mixedMode()?"QUITAR ÚLTIMA":"↶ DESHACER ÚLTIMO"}</button><button type="button" data-mpb-route-restore ${routeDetails(state.selectedRouteId)?"":"disabled"}>↺ RESTAURAR GUARDADO</button><button type="button" class="is-danger" data-mpb-route-clear ${state.routeDraftControls.length?"":"disabled"}>LIMPIAR RECORRIDO</button></div>
      <small class="mpb-route-edit-help">${mixedMode()?"El bloque dorado recibe las balizas. Arrastra por el asa o usa las flechas para mover bloques y balizas. Pulsa × para quitar una baliza. Guarda cada recorrido antes de salir para sincronizar sus bloques.":"Puedes editar un recorrido guardado: añade las balizas nuevas, toca una seleccionada para quitarla o pulsa DESHACER ÚLTIMO. Los cambios no sustituyen el recorrido guardado hasta pulsar ACTUALIZAR RECORRIDO. LIMPIAR elimina el recorrido completo solo con confirmación."}</small>${routeOrderHtml()}<div class="mpb-section-label"><span>AÑADIR BALIZAS</span><small>${mixedMode()?"Bloque "+(mixedEditor().active+1):freeOrder()?"Sin orden":"En orden"}</small></div>${routeControlsHtml()}
      <button type="button" class="mpb-btn mpb-btn-primary mpb-route-save" data-mpb-save-route ${state.routeDraftControls.length===per&&!state.routeBusy&&(!mixedMode()||!mixed.problem(mixedEditor().blocks,per))?"":"disabled"}>${state.routeBusy?"GUARDANDO RECORRIDO…":routeDetails(state.selectedRouteId)?"ACTUALIZAR RECORRIDO":"GUARDAR RECORRIDO"}</button>
    </div>
  </aside><div class="mpb-route-map-wrap"><div id="mpbRouteMap" class="mpb-route-map" aria-label="Vista del recorrido manual"></div><div class="mpb-map-badge"><small>${esc(state.selectedRouteId)}</small><strong>${state.routeDraftControls.length}/${per} BALIZAS</strong></div></div></div></section>`}
function itineraryRouteListHtml(){const count=routeTargetCount();return `<div class="mpb-itinerary-route-list">${Array.from({length:count},(_,i)=>{const id=routeId(i+1),done=itineraryComplete(id);return `<button type="button" data-mpb-itinerary-route="${id}" class="${id===state.selectedRouteId?"is-selected":""} ${done?"is-complete":""}"><span>${done?"✓":String(i+1).padStart(2,"0")}</span><strong>${id}</strong></button>`}).join("")}</div>`}
function reconcileItineraryPoints(points,anchors){
  if(!Array.isArray(points)||!points.length)return anchors.map(p=>({...p}));
  // Conservar los vértices de cada tramo que mantiene sus dos controles y su sentido.
  const segments=new Map();let previous=null,vertices=[];
  for(const p of points){
    if(p.anchorId){
      if(previous)segments.set(JSON.stringify([previous,p.anchorId]),vertices);
      previous=p.anchorId;vertices=[];
    }else vertices.push({...p,lat:Number(p.lat),lon:Number(p.lon),anchorId:null});
  }
  const result=[];
  anchors.forEach((p,i)=>{
    if(i)result.push(...(segments.get(JSON.stringify([anchors[i-1].anchorId,p.anchorId]))||[]));
    result.push({...p});
  });
  return result;
}
function loadItineraryDraft(id){
  state.selectedRouteId=String(id||"R01");
  const saved=savedItinerary(state.selectedRouteId),pending=state.draft?.pendingItineraryEditors?.[state.selectedRouteId]||(state.draft?.pendingItineraryEditor?.id===state.selectedRouteId?state.draft.pendingItineraryEditor:null);
  const source=(pending?.id===state.selectedRouteId&&Array.isArray(pending.points)?pending.points:saved?.points)?.map(p=>({lat:Number(p.lat),lon:Number(p.lon),anchorId:p.anchorId||null}));
  state.itineraryDraftPoints=reconcileItineraryPoints(source,routeAnchorPoints(state.selectedRouteId));
  state.itineraryDirty=Boolean(pending?.id===state.selectedRouteId)||(Boolean(source)&&(source.length!==state.itineraryDraftPoints.length||source.some((p,i)=>{const q=state.itineraryDraftPoints[i];return p.anchorId!==q.anchorId||p.lat!==q.lat||p.lon!==q.lon})));
}

function mixedPreview(){
  return mixed.styles+Array.from({length:routeTargetCount()},(_,i)=>{
    const id=routeId(i+1),issue=routeDesignProblem(id);
    return issue?`<div class="mpb-insight">${esc(issue)}</div>`:mixed.preview(id,state.draft.mixedCourses[id],esc);
  }).join("");
}
function renderItinerary(){
  if(mixedMode())return `<section class="mpb-step">${stepHead(8,"Revisa los bloques","Sigue las flechas en cada bloque lineal. Dentro de un bloque libre, visita todas las balizas en el orden que prefieras.","MIXTA")}${mixedPreview()}</section>`;
  if(freeOrder()){
    const snapshotNow=snapshot();
    return `<section class="mpb-step">${stepHead(8,"Revisa cada recorrido",scoreMode()?"Solo puntúan las balizas asignadas. La llegada es obligatoria.":"Desde la salida, cada corredor elige su camino. Debe fichar todas las balizas asignadas antes de llegar a meta. Los códigos se muestran como referencia.",scoreMode()?"SCORE":"ORDEN LIBRE")}
      ${Array.from({length:routeTargetCount()},(_,i)=>{
        const id=routeId(i+1),issue=routeDesignProblem(id,snapshotNow);
        return `<div class="mpb-insight"><span>${esc(id)} · ${scoreMode()&&!issue?scoreMax(routeDetails(id).controls)+" PUNTOS POSIBLES":scoreMode()?"SCORE":"BALIZAS OBLIGATORIAS"}</span><strong>${esc(issue||routeDetails(id).controls.slice().sort().map(k=>scoreMode()?k+" ("+scoreConfig().points[k]+")":k).join(" · "))}</strong></div>`;
      }).join("")}</section>`;
  }
  if(!state.itineraryDraftPoints.length)loadItineraryDraft(state.selectedRouteId);const sum=itinerarySummary(),count=routeTargetCount(),done=Array.from({length:count},(_,i)=>itineraryComplete(routeId(i+1))).filter(Boolean).length;return `<section class="mpb-step mpb-step-itinerary">${stepHead(8,"Dibuja el itinerario real","MILITOPO parte de la línea directa entre controles. Toca el mapa para añadir vértices por los caminos reales y ajusta el recorrido a lo que se puede transitar.","ITINERARIO REAL")}<div class="mpb-itinerary-layout"><aside class="mpb-itinerary-panel mpb-card"><div class="mpb-section-label"><span>RECORRIDO</span><small>${done}/${count} guardados</small></div>${itineraryRouteListHtml()}<div class="mpb-itinerary-metrics"><article><small>DISTANCIA DIRECTA</small><strong>${formatKm(sum.direct)}</strong></article><article><small>ITINERARIO ESTIMADO</small><strong>${formatKm(sum.real)}</strong></article><article><small>DIFERENCIA</small><strong>${sum.direct?`${sum.diff>=0?"+":""}${sum.diff.toFixed(0)} %`:"—"}</strong></article></div><div class="mpb-itinerary-actions"><button type="button" data-mpb-itinerary-undo ${state.itineraryDraftPoints.some(p=>!p.anchorId)?"":"disabled"}>↶ DESHACER VÉRTICE</button><button type="button" data-mpb-itinerary-reset>↺ VOLVER A LÍNEA DIRECTA</button></div><p class="mpb-itinerary-help">Toca el mapa cerca del tramo que quieras desviar. MILITOPO insertará un vértice en ese segmento. Los puntos de control permanecen fijos. Al finalizar la carrera, se comparará el GPS de cada corredor con el itinerario guardado de su recorrido. Es una referencia de análisis, no una obligación de seguir ese camino ni una ruta óptima certificada.</p><button type="button" class="mpb-btn mpb-btn-primary" data-mpb-itinerary-save>${savedItinerary(state.selectedRouteId)?"ACTUALIZAR":"GUARDAR"} ITINERARIO ${esc(state.selectedRouteId)}</button></aside><div class="mpb-itinerary-map-wrap"><div id="mpbItineraryMap" class="mpb-itinerary-map" aria-label="Editor del itinerario real"></div><div class="mpb-map-badge mpb-map-badge-bottom"><small>${esc(state.selectedRouteId)}</small><strong>TOCA PARA AÑADIR VÉRTICES</strong></div></div></div></section>`}
function printPreflight(){const g=printGeometry(),ok=Boolean(state.draft.pdfPlanCenterManual),warning=pdfWarning(pdfCoverage(controlOrder(),g));return {label:warning?"Aviso · encuadre PDF":"Impresión del plano",ok,detail:warning||(ok&&g?`Encuadre guardado · 1:${g.planScale.toLocaleString("es-ES")} · A4 horizontal`:"Guarda el encuadre en el paso 6 · PDF."),step:5};}
function preflightItems(){const s=snapshot(),pinProblem=state.draft.punchMethod==="classic"?punchIssue((s?.controls||[]).map(p=>p.id),state.draft.classicPunches):"",io=iofSummary(),routeCount=routeTargetCount(),pointError=pointDesignProblem(s),routeErrors=Array.from({length:routeCount},(_,i)=>routeDesignProblem(routeId(i+1),s)),itineraryErrors=freeOrder()?[]:Array.from({length:routeCount},(_,i)=>itineraryDesignProblem(routeId(i+1),s)),routeDone=routeErrors.filter(x=>!x).length,itDone=itineraryErrors.filter((x,i)=>!x&&!routeErrors[i]).length,a=new Date(state.draft.startAt),b=new Date(state.draft.endAt);return [
  {label:"Datos de carrera",ok:String(state.draft.name||"").trim().length>=3,detail:[state.draft.name||"Nombre pendiente",formatLabel(state.draft),punchLabel(state.draft)].join(" · "),step:1},
  {label:"Plano y zona",ok:["mapant","ign","pnoa","custom"].includes(state.draft.mapLayer)&&state.draft.mapAreaConfirmed&&validWorkCenter()&&(state.draft.mapLayer!=="custom"||Boolean(activeCustomMap())),detail:`${mapLabel(state.draft.mapLayer)} · zona ${validWorkCenter()?"fijada":"pendiente"}`,step:2},
  printPreflight(),
  ...(scoreMode()?[{label:"Score",ok:!scoreProblem(3)&&!scoreProblem(5),step:scoreProblem(3)?3:5,detail:scoreProblem(3)||scoreProblem(5)||`${scoreConfig().minutes} min · −${scoreConfig().penalty} pts/min · ${scoreConfig().tie==="time"?"menor tiempo":"aciertos y tiempo"}`}]:[]),
  {label:"Horario",ok:!Number.isNaN(a.getTime())&&!Number.isNaN(b.getTime())&&b>a,detail:`${fmtDate(state.draft.startAt)} → ${fmtDate(state.draft.endAt)}`,step:3},
  {label:"Punto de encuentro",ok:validCoords(),detail:validCoords()?(state.draft.locationName||"Punto exacto seleccionado"):"Ubicación pendiente",step:4},
  {label:"Controles",ok:!pointError,detail:pointError||`${controlOrder(s).length} puntos colocados y válidos`,step:5},
  {label:"Descripciones IOF",ok:io.allComplete,detail:`${io.complete}/${io.total} completas`,step:5},
  ...(state.draft.punchMethod==="classic"?[{label:"Pinzas asignadas",step:5,ok:!pinProblem,detail:pinProblem||"Cada baliza tiene su marca."}]:[]),
  {label:"Recorridos",ok:!pointError&&routeDone===routeCount&&routeCount>0,detail:pointError||routeErrors.find(Boolean)||`${routeDone}/${routeCount} válidos`,step:6},
  freeOrder()?{label:mixedMode()?"Bloques mixtos":scoreMode()?"Recorridos Score":"Orden libre",ok:!pointError&&routeDone===routeCount&&routeCount>0,detail:pointError||routeErrors.find(Boolean)||`${routeDone} recorridos · ${scoreMode()?"balizas opcionales":"todas las balizas obligatorias"}`,step:7}:{label:"Itinerarios reales",ok:!pointError&&routeDone===routeCount&&itDone===routeCount&&routeCount>0,detail:pointError||routeErrors.find(Boolean)||itineraryErrors.find(Boolean)||`${itDone}/${routeCount} válidos`,step:7}
]}
function waitingForSave(){
  return state.publishWait && publicationIsCurrent(state.publishWait);
}
function publicationAvailability(ready=preflightReady(),editable=["draft","prepared"].includes(lifecycleStatus())){
  if(waitingForSave())return "Esperando a Firebase. Al terminar podrás confirmar la publicación.";
  if(state.publishing)return "Publicación en curso. Espera a que termine.";
  if(!navigator.onLine)return "Sin conexión. Recupera Internet para publicar.";
  if(!editable)return "El estado actual no permite publicar esta carrera.";
  if(state.publicationError&&publicationIsCurrent(state.publicationError.token))return state.publicationError.message;
  if(!ready)return "Completa los requisitos pendientes antes de publicar.";
  return "Disponible para publicar tras tu confirmación.";
}
function refreshPublicationAvailability(){
  if(!state.opened)return;
  const button=state.root?.querySelector("[data-mpb-publish]");if(!button)return;
  const ready=preflightReady(),editable=["draft","prepared"].includes(lifecycleStatus());
  button.disabled=!!waitingForSave()||!ready||!editable||state.publishing||!navigator.onLine;
  button.setAttribute("aria-disabled",String(button.disabled));
  button.setAttribute("aria-busy",String(!!waitingForSave()||state.publishing));
  button.textContent=waitingForSave()?"GUARDANDO EN FIREBASE…":state.publishing?"PUBLICANDO…":"PUBLICAR CARRERA";
  const note=state.root.querySelector("#mpbPublishAvailability");if(note)note.textContent=publicationAvailability(ready,editable);
}
function renderReview(){
  const printing=printPreflight(),items=preflightItems(),done=items.filter(x=>x.ok).length,pct=Math.round(done/items.length*100),all=done===items.length,status=lifecycleStatus(),published=status==="published",registrationClosed=Boolean(globalThis.MILITOPO_PACKAGE?.ready()),canPublish=["draft","prepared"].includes(status);return `<section class="mpb-step mpb-step-preflight">${stepHead(9,"Revisión final y publicación","MILITOPO comprueba el diseño completo. Publica la carrera cuando el diseño esté completo. El material se descarga desde Gestionar carrera después de cerrar participantes.","PREFLIGHT")}
  <div class="mpb-preflight-hero ${all?"is-ready":"is-pending"}"><div><span>PREPARACIÓN DE LA CARRERA</span><strong>${pct}% ${all?"LISTA":"COMPLETA"}</strong><p>${all?"El diseño está completo. Puedes publicar la carrera. El ZIP se habilitará en Gestionar carrera al cerrar participantes.":`${items.length-done} requisitos pendientes antes de publicar.`}</p></div><b>${pct}%</b></div>
  <div class="mpb-preflight-list">${items.map(x=>`<article class="${x.ok?"is-ok":"is-pending"}"><span>${x.ok?"✓":"!"}</span><div><strong>${esc(x.label)}</strong><small>${esc(x.detail)}</small></div>${x.ok?`<b>COMPLETO</b>`:`<button type="button" data-mpb-jump="${x.step}" data-mpb-correct="${esc(x.label)}">CORREGIR →</button>`}</article>`).join("")}</div>
  <div class="mpb-card mpb-print-settings"><strong>IMPRESIÓN DEL PLANO</strong><p>${esc(printing.detail)}</p><button type="button" class="mpb-btn mpb-btn-ghost" data-mpb-print-review>${printing.ok?"REVISAR ENCUADRE":"AJUSTAR ENCUADRE"}</button></div>
  ${mixedMode()?mixedPreview():""}
  <div class="mpb-preflight-actions">
    <article class="mpb-preflight-action-card is-publish"><div><small>ESTADO · ${esc(lifecycleLabel(status))}</small><strong>${published?"CARRERA PUBLICADA":"PUBLICAR CARRERA"}</strong><p>${published?(registrationClosed?(state.draft.punchMethod==="classic"?"Descarga las tarjetas de los participantes confirmados.":"Participantes cerrados. Descarga el ZIP y abre LIVE para iniciar la carrera."):"Las invitaciones ya están habilitadas."):"Pulsa una vez. Primero guardaremos los cambios y después te pediremos confirmación."}</p></div>${published?`<button type="button" data-mpb-registration-cta ${registrationClosed&&state.draft.punchMethod==="classic"?'data-mpb-download-package':registrationClosed?'data-mpb-open-live class="mpb-registration-start"':"data-mpb-open-participants"}>${registrationClosed?(state.draft.punchMethod==="classic"?"DESCARGAR TARJETAS":"▶ INICIAR CARRERA"):"INVITAR PARTICIPANTES →"}</button>`:`<button type="button" data-mpb-publish aria-busy="${!!waitingForSave()||state.publishing}" aria-disabled="${!!waitingForSave()||!all||!canPublish||state.publishing||!navigator.onLine}" aria-describedby="mpbPublishAvailability" ${all&&canPublish&&!waitingForSave()&&!state.publishing&&navigator.onLine?"":"disabled"}>${waitingForSave()?"GUARDANDO EN FIREBASE…":state.publishing?"PUBLICANDO…":"PUBLICAR CARRERA"}</button><p id="mpbPublishAvailability" role="status" aria-live="polite">${esc(publicationAvailability(all,canPublish))}</p>`}</article>
  </div>
  ${published&&!registrationClosed&&state.draft.punchMethod!=="classic"?`<article class="mpb-preflight-action-card mpb-live-shortcut"><div><small>SIGUIENTE PASO · LIVE</small><strong>PREPARAR EL INICIO DE LA CARRERA</strong><p>Cierra participantes y descarga el ZIP antes de iniciar. LIVE comprobará las asignaciones y pedirá confirmación.</p></div><button type="button" data-mpb-open-live>IR A LIVE PARA INICIAR →</button></article>`:""}
  ${!all?`<div class="mpb-insight"><span>PUBLICACIÓN BLOQUEADA</span><strong>Completa primero los requisitos pendientes</strong><p>La publicación se habilita al completar los requisitos.</p></div>`:""}
</section>`}

function render(){
  if(state.step!==5)acceptedCoverage="";
  if(!inPdf()){state.printAdjust=false;state.printFocusPending=false}
  destroyMaps();draftSaveStatus(state.localSaveMessage||(state.draft._localOwnerUid?"Borrador recuperado en este dispositivo":state.eventId?"Diseño abierto":"Guardado local al editar"),Boolean(state.localSaveError),state.saveTone);const title=$("[data-mpb-title]",ensure());if(title)title.textContent=state.eventId?"PREPARAR CARRERA":"NUEVA CARRERA";progress();
  const body=$("[data-mpb-body]",ensure());body.innerHTML=[renderType,renderData,renderPlan,renderSchedule,renderLocation,renderControls,renderRoutesStep,renderItinerary,renderReview][state.step]();footer();body.scrollTop=0;
  if(state.step===5&&state.controlsPhase==="iof")void mountIofPrintPreview(body);
  if(mixedMode()&&state.step===6)bindMixed(body);
  if(state.step===2)laterInView(initPlanMap,40);if(inPdf())laterInView(initRunnerPdf,40);if(state.step===5&&state.controlsPhase==="placement")laterInView(initControlsMap,40);if(state.step===6)laterInView(initRoutesMap,40);if(state.step===7&&!freeOrder())laterInView(initItineraryMap,40);
}
function syncInputs(){
  const v=id=>$("#"+id,state.root)?.value;
  if($("#mpbName",state.root))state.draft.name=String(v("mpbName")||"").trimStart();if($("#mpbDescription",state.root))state.draft.description=String(v("mpbDescription")||"");if($("#mpbParticipants",state.root))state.draft.participantCount=Math.max(1,Math.min(100,Number(v("mpbParticipants"))||1));
  if($("#mpbStart",state.root))state.draft.startAt=String(v("mpbStart")||"");if($("#mpbEnd",state.root))state.draft.endAt=String(v("mpbEnd")||"");if($("#mpbLocationSearch",state.root)){if(!validCoords())state.draft.locationName=String(v("mpbLocationSearch")||"").trimStart();else if(!String(state.draft.locationName||"").trim())state.draft.locationName="Punto seleccionado en el mapa";}
  if($("#mpbRouteCount",state.root)){state.draft.routeCount=Math.max(1,Math.min(Math.max(1,Math.min(30,Number(state.draft.participantCount)||1)),Math.trunc(Number(v("mpbRouteCount"))||1)))}
  if($("#mpbControlsPerRoute",state.root))state.draft.controlsPerRoute=Math.max(1,Math.min(Math.max(1,state.draft.controlCount),Math.trunc(Number(v("mpbControlsPerRoute"))||1)));
  saveDraft();
}
function validateStep(step=state.step){
  syncInputs();return stepIssue(step);
}
function stepIssue(step,includePdf=true){

  if(step===3&&scoreMode()&&scoreProblem(3))return scoreProblem(3);
  if(step===1&&state.draft.name.trim().length<3)return "Pon un nombre de al menos 3 caracteres.";
  if(step===2&&mixedMode()&&Number(state.draft.controlCount)<2)return "Mixta requiere al menos dos balizas. Aumenta las balizas totales.";
  if(step===2){if(!["mapant","ign","pnoa","custom"].includes(state.draft.mapLayer))return "Selecciona el plano de la carrera.";if(state.draft.mapLayer==="custom"&&!activeCustomMap())return "Carga o selecciona un plano propio antes de continuar.";if(!state.draft.mapAreaConfirmed||!validWorkCenter())return "Fija la zona de trabajo tocando el mapa o usando tu ubicación."}
  if(step===3){const a=new Date(state.draft.startAt),b=new Date(state.draft.endAt);if(Number.isNaN(a.getTime())||Number.isNaN(b.getTime()))return "Indica el inicio y el final previsto.";if(b<=a)return "El final previsto debe ser posterior al inicio."}
  if(step===4&&!validCoords())return "Selecciona una ubicación: busca un lugar o pulsa AJUSTAR PUNTO EXACTO y confirma el marcador.";
  if(step===5&&mixedMode()&&Number(state.draft.controlCount)<2)return "Mixta requiere al menos dos balizas.";
  if(step===5){
    const placement=controlsPlacementMessage();
    if(placement)return placement;

    if(scoreMode()&&scoreProblem(5))return scoreProblem(5);
    if(state.draft.punchMethod==="classic"){
      const problem=punchIssue(assignmentIds(),state.draft.classicPunches);
      if(problem)return problem;
    }
    const io=iofSummary();
    if(!io.allComplete&&!io.pending.length)return "Espera a que se carguen las descripciones IOF y revísalas.";
    if(!io.allComplete)return `Revisa la ficha de ${iofPointName({id:firstPendingIofPoint(controlOrder())}).toLowerCase()} y pulsa Confirmar. Fichas pendientes · ${io.pending.length}.`;
    if(includePdf&&pdfIssue())return pdfIssue();
  }
  if(step===6&&mixedMode()&&controlsPerRoute()<2)return "Selecciona al menos dos balizas por recorrido.";
  if(step===6&&!routesComplete()){const s=snapshot(),specific=pointDesignProblem(s)||Array.from({length:routeTargetCount()},(_,i)=>routeDesignProblem(routeId(i+1),s)).find(Boolean);if(specific)return specific;const per=controlsPerRoute(),pending=[];for(let i=1;i<=routeTargetCount();i++){const id=routeId(i),d=routeDetails(id);if(!d||d.controls?.length!==per)pending.push(id)}return `Pendiente: guardar ${pending.slice(0,6).join(", ")}${pending.length>6?"…":""}.`}
  if(step===7&&freeOrder()&&!routesComplete())return "Revisa las balizas de cada recorrido en el paso 7.";
  if(step===7&&!freeOrder()&&!itinerariesComplete()){const s=snapshot(),specific=pointDesignProblem(s)||Array.from({length:routeTargetCount()},(_,i)=>routeDesignProblem(routeId(i+1),s)||itineraryDesignProblem(routeId(i+1),s)).find(Boolean);if(specific)return specific;const pending=[];for(let i=1;i<=routeTargetCount();i++){const id=routeId(i);if(!itineraryComplete(id))pending.push(id)}return `Pendiente: guardar itinerario real de ${pending.slice(0,6).join(", ")}${pending.length>6?"…":""}.`}
  return "";
}
function notify(msg){if(bridge()?.toast?.(msg)!==true){const n=document.createElement("div");n.className="mpb-toast";n.textContent=msg;document.body.appendChild(n);setTimeout(()=>n.remove(),2800)}}

async function ensureEventForControls(exiting=false){
  if(state.eventId)return true;if(state.busy)return false;state.busy=true;footer();
  try{
    const b=bridge();if(!b?.event?.createDraftDirect){notify("El creador todavía no está listo. Cierra y vuelve a abrir MILITOPO.");return false}
    const created=await b.event.createDraftDirect();if(created!==true)return false;await new Promise(r=>setTimeout(r,100));applyLegacyBasics();try{b.event.saveRules()}catch(error){console.warn("[MILITOPO Premium Builder] reglas",error)}applySelectedPlan();await new Promise(r=>setTimeout(r,120));
    const id=String(b.shell.current?.().eventId||document.getElementById("eventId")?.value||"").trim();if(!id){notify("No se pudo identificar el borrador creado.");return false}
    const oldKey=newDraftStorageKey();state.eventId=id;state.mode="resume";applyPrintSettings();if(saveDraft()){try{localStorage.removeItem(oldKey)}catch(_){ }}if(exiting)return true;await syncMetadata(id);state.selectedControlId="START";notify("Borrador creado. Ahora diseña los controles.");return true;
  }finally{state.busy=false;footer()}
}
function guideMotion(){return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches?"instant":"smooth"}
function clearGuide(body){
  body.querySelector(".mpb-guide")?.remove();
  const old=body.querySelector(".mpb-missing");
  if(old){
    old.classList.remove("mpb-missing");
    if(old.getAttribute("aria-describedby")==="mpbGuide")old.removeAttribute("aria-describedby");
  }
}
function missingTarget(step,category=""){
  const d=state.draft;
  if(step===1)return "#mpbName";
  if(step===2){
    if(category==="Plano y zona"){
      if(!["mapant","ign","pnoa","custom"].includes(d.mapLayer))return "[data-mpb-layer]";
      if(d.mapLayer==="custom"&&!activeCustomMap())return '[data-mpb-layer="custom"]';
      return "#mpbPlanMap";
    }
    if(mixedMode()&&Number(d.controlCount)<2)return "#mpbTotalControls";

    if(!["mapant","ign","pnoa","custom"].includes(d.mapLayer))return "[data-mpb-layer]";
    if(d.mapLayer==="custom"&&!activeCustomMap())return '[data-mpb-layer="custom"]';
    return "#mpbPlanMap";
  }
  if(step===3){
    if(scoreMode()&&scoreProblem(3)&&category!=="Horario"){
      const {minutes,penalty}=scoreConfig();
      if(!Number.isInteger(minutes)||minutes<1||minutes>1440)return '[data-score="minutes"]';
      if(!Number.isInteger(penalty)||penalty<0||penalty>9999)return '[data-score="penalty"]';
      return '[data-score="tie"]';
    }
    return Number.isNaN(new Date(d.startAt).getTime())?"#mpbStart":"#mpbEnd";
  }
  if(step===4)return d.locationName?.trim()?"[data-mpb-precision-open]":"#mpbLocationSearch";
  if(step===5){
    if(!controlsPlacementMessage()&&pdfIssue()&&(!stepIssue(5,false)||["Impresión del plano","Aviso · encuadre PDF"].includes(category))){
      state.controlsPhase="pdf";return "[data-mpb-print-adjust]";
    }
    const points=controlOrder(),missing=points.find(p=>!pointPlaced(p));
    if(category==="Score"||(!category&&!missing&&scoreMode()&&scoreProblem(5)))return "[data-score-workshop]";
    if(category==="Pinzas asignadas"||(!category&&!missing&&d.punchMethod==="classic"&&punchIssue(assignmentIds(),d.classicPunches)))return "[data-punch-workshop]";
    if(missing||pointDesignProblem()){
      state.controlsPhase="placement";
      state.selectedControlId=missing?.id||points[0]?.id||"START";
      return "[data-mpb-point].is-selected";
    }
    state.controlsPhase="iof";
    state.selectedControlId=firstPendingIofPoint(points);
    return ".mpb-iof-card";
  }
  if(step===6&&mixedMode()&&controlsPerRoute()<2)return "#mpbControlsPerRoute";
  if(step===6||step===7){
    const problem=step===6?routeDesignProblem:itineraryDesignProblem;
    const id=Array.from({length:routeTargetCount()},(_,i)=>routeId(i+1)).find(id=>problem(id))||state.selectedRouteId;
    if(state.step!==step||state.selectedRouteId!==id){
      if(step===6)loadRouteDraft(id);else loadItineraryDraft(id);
    }
    return step===6?"[data-mpb-route].is-selected":"[data-mpb-itinerary-route].is-selected";
  }
  return ".mpb-step";
}
function guideMissing(step,reason,category=""){
  if(step>=6&&pointDesignProblem()){step=5;reason=pointDesignProblem();category=""}
  if(step===7&&(freeOrder()||!routesComplete())){step=6;reason=validateStep(6);category=""}
  if(step===5&&mixedMode()&&Number(state.draft.controlCount)<2){step=2;reason=validateStep(2);category=""}
  if(step===5&&["Pinzas asignadas","Score"].includes(category))state.controlsPhase="placement";
  if(step===5&&category==="Descripciones IOF"){
    const missing=controlsPlacementMessage();
    reason=missing||`Revisa y confirma la ficha de ${iofPointName({id:firstPendingIofPoint(controlOrder())}).toLowerCase()}.`;
  }
  if(step===2&&category==="Plano y zona")reason=state.draft.mapLayer==="custom"&&!activeCustomMap()?"Carga tu plano para continuar.":"Revisa el plano y fija la zona de trabajo tocando el mapa.";
  if(step===3&&category==="Horario")reason="Completa el inicio y el final previsto. El final debe ser posterior al inicio.";
  if(step===5&&category==="Controles")reason=controlsPlacementMessage()||reason;
  if(step>=5&&!state.eventId){step=4;reason="Confirma el punto de encuentro y pulsa Continuar para crear el borrador.";category=""}
  const selector=missingTarget(step,category);
  state.blockerMessage="";
  const redraw=state.step!==step||step>=5;
  state.step=step;
  if(redraw)render();else footer();
  saveDraft();
  const body=$("[data-mpb-body]",state.root);
  const target=$(selector,body)||$(".mpb-step",body);
  if(!target){notify(reason);return}
  const alert=document.createElement("div");
  alert.className="mpb-guide";alert.id="mpbGuide";alert.setAttribute("role","alert");
  const heading=document.createElement("strong");
  heading.textContent=`PASO ${step+1} · ${steps[step]}`;
  const detail=document.createElement("span");
  detail.textContent=reason;
  alert.append(heading,detail);
  const anchor=target.closest(".mpb-map-preview-wrap,.mpb-field,.mpb-control-strip,.mpb-route-list,.mpb-itinerary-route-list,.mpb-map-choice,.mpb-print-settings,.mpb-location-precision-action,[data-assignments]")||target;
  anchor.before(alert);
  target.classList.add("mpb-missing");
  if(!target.hasAttribute("aria-describedby"))target.setAttribute("aria-describedby",alert.id);
  if(!target.matches("input,select,button,textarea,[tabindex]"))target.tabIndex=-1;
  requestAnimationFrame(()=>{
    if(!alert.isConnected)return;
    target.focus({preventScroll:true});
    if(target.matches('input[type="text"],input:not([type]),input[type="search"]'))target.select();
    const strip=target.closest(".mpb-control-strip");
    if(strip)strip.scrollLeft+=target.getBoundingClientRect().left-strip.getBoundingClientRect().left-(strip.clientWidth-target.offsetWidth)/2;
    const list=target.closest(".mpb-route-list,.mpb-itinerary-route-list");
    if(list&&list.scrollHeight>list.clientHeight)list.scrollTop+=target.getBoundingClientRect().top-list.getBoundingClientRect().top-6;
    alert.scrollIntoView({block:"start",behavior:guideMotion()});
  });
}
async function next(){
  preservePendingEditor();
  const problem=continueIssue();
  if(problem){guideMissing(state.step,problem);return}
  if(inPdf()&&!await allowPdfOverflow())return;
  state.blockerMessage="";
  if(state.step===5&&state.controlsPhase==="iof"){
    state.controlsPhase="pdf";render();checkpoint86();return;
  }
  if(state.step===5&&state.controlsPhase==="placement"){
    state.controlsPhase="iof";
    state.selectedControlId=firstPendingIofPoint(controlOrder());
    render();checkpoint86();iofGuide();return;
  }
  if(state.step===4){if(!await ensureEventForControls())return}state.step=Math.min(steps.length-1,state.step+1);if(state.step===5)state.controlsPhase="placement";if(state.step===6){state.draft.controlsPerRoute=Math.min(state.draft.controlCount,controlsPerRoute());ensureRouteSelection();loadRouteDraft(state.selectedRouteId)}if(state.step===7&&!freeOrder())loadItineraryDraft(state.selectedRouteId);saveDraft();render();checkpoint86()}
function back(){preservePendingEditor();if(state.step===5&&state.controlsPhase!=="placement"){changeControlsPhase(inPdf()?"iof":"placement");return}syncInputs();state.blockerMessage="";state.step=Math.max(0,state.step-1);
  if(state.step===5)state.controlsPhase="pdf";
  if(state.step===6){ensureRouteSelection();loadRouteDraft(state.selectedRouteId)}
  render()}
async function jump(n,category=""){
  preservePendingEditor();syncInputs();n=Number(n);
  if(!Number.isInteger(n)||n<0||n>=steps.length||n===state.step)return;
  if(category){
    const item=preflightItems().find(item=>item.step===n&&item.label===category&&!item.ok);
    const reason=validateStep(n);
    if(reason||item){
      const specific=["Score","Pinzas asignadas","Descripciones IOF","Recorridos","Itinerarios reales"].includes(category);
      guideMissing(n,specific&&item?item.detail:reason||item.detail,category);return;
    }
  }
  if(n>state.step){
    for(let i=state.step;i<n;i++){
      if(i===5&&!state.eventId&&!(await ensureEventForControls()))return;
      const err=validateStep(i);
      if(err){guideMissing(i,err);return}
      if(i===5&&state.step===5&&!await allowPdfOverflow())return;
    }
    if(n===5&&!state.eventId&&!(await ensureEventForControls()))return;
  }
  state.blockerMessage="";if(n===5&&state.step!==5)state.controlsPhase="placement";state.step=n;if(state.step===6){ensureRouteSelection();loadRouteDraft(state.selectedRouteId)}if(state.step===7&&!freeOrder())loadItineraryDraft(state.selectedRouteId);render();checkpoint86()}

/* Cartografía estable reutilizada por PLANO, CONTROLES y RECORRIDOS. */
function createMapantPreview(options={}){return globalThis.MILITOPO_MAPANT.create(L,{maxNativeZoom:18,detectRetina:false,layers:"spain_mapant",styles:"",format:"image/png",transparent:false,version:"1.1.1",attribution:"© MapAnt / Trailmap",minZoom:0,maxZoom:22,tileSize:256,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:6,...options})}
function createIgnPreview(kind){const aerial=kind==="pnoa",maxZoom=25,nativeMax=aerial?19:17,minSourceZoom=5,template=aerial?"https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{-y}.jpeg":"https://tms-mapa-raster.ign.es/1.0.0/mapa-raster/{z}/{x}/{-y}.jpeg",attribution=aerial?"© PNOA Máxima Actualidad · IGN":"© Instituto Geográfico Nacional";const Persistent=L.GridLayer.extend({initialize(opts={}){L.GridLayer.prototype.initialize.call(this,opts);this._cache=new Map()},_url(z,x,y){const n=2**z,wx=((x%n)+n)%n,ty=n-1-y;return template.replace("{z}",z).replace("{x}",wx).replace("{-y}",ty)},_load(url){if(this._cache.has(url))return this._cache.get(url);const p=new Promise((resolve,reject)=>{const i=new Image();i.decoding="async";i.onload=()=>resolve(i);i.onerror=()=>reject(new Error("tile"));i.src=url});this._cache.set(url,p);if(this._cache.size>96){const k=this._cache.keys().next().value;if(k)this._cache.delete(k)}p.catch(()=>{if(this._cache.get(url)===p)this._cache.delete(url)});return p},createTile(coords,done){const size=this.getTileSize(),c=document.createElement("canvas");c.width=size.x;c.height=size.y;const ctx=c.getContext("2d",{alpha:false});ctx.fillStyle=aerial?"#c9c9c1":"#e9e5d8";ctx.fillRect(0,0,size.x,size.y);const requested=coords.z;const draw=async source=>{const z=Math.max(minSourceZoom,Math.min(source,nativeMax,requested)),scale=2**(requested-z),px=Math.floor(coords.x/scale),py=Math.floor(coords.y/scale),n=2**z;if(py<0||py>=n){done(null,c);return}try{const img=await this._load(this._url(z,px,py)),ox=((coords.x%scale)+scale)%scale,oy=((coords.y%scale)+scale)%scale,sw=img.naturalWidth/scale,sh=img.naturalHeight/scale;ctx.imageSmoothingEnabled=true;try{ctx.imageSmoothingQuality="high"}catch(_){ }ctx.drawImage(img,ox*sw,oy*sh,sw,sh,0,0,size.x,size.y);done(null,c)}catch(_){if(z>minSourceZoom){draw(z-1);return}done(null,c)}};draw(Math.min(requested,nativeMax));return c}});return new Persistent({attribution,maxNativeZoom:nativeMax,minZoom:0,maxZoom,tileSize:256,keepBuffer:aerial?8:6,updateWhenIdle:false,updateWhenZooming:true})}
function previewLayer(mapantOptions){if(state.draft.mapLayer==="mapant")return createMapantPreview(mapantOptions);if(state.draft.mapLayer==="ign")return createIgnPreview("ign");if(state.draft.mapLayer==="pnoa")return createIgnPreview("pnoa");const custom=activeCustomMap();if(state.draft.mapLayer==="custom"&&custom?.url&&custom?.bounds)return L.imageOverlay(custom.url,custom.bounds,{opacity:1,interactive:false});return createMapantPreview(mapantOptions)}
function setWorkCenter(lat,lon,zoom,confirmed=true){const a=Number(lat),o=Number(lon);if(!Number.isFinite(a)||!Number.isFinite(o))return;state.draft.mapCenterLat=a.toFixed(6);state.draft.mapCenterLon=o.toFixed(6);state.draft.mapZoom=Math.max(4,Math.min(25,Number(zoom)||13));state.draft.mapAreaConfirmed=Boolean(confirmed);saveDraft();if(state.step===2)footer()}
async function initPlanMap(){if(state.step!==2||!state.opened||!globalThis.L)return;
  if(state.draft.mapLayer==="custom"&&!activeCustomMap()){
    const generation=viewGeneration,id=state.draft.customMapId;
    await ensureSelectedMapReady();
    if(generation!==viewGeneration||!state.opened||state.step!==2)return;
    if(state.draft.mapLayer==="custom"&&state.draft.customMapId===id&&!activeCustomMap())
      notify("No se encontró el plano guardado. Vuelve a elegirlo en Plano orientación. Se muestra el mapa de referencia.");
  }
  const el=$("#mpbPlanMap",state.root);if(!el)return;destroyMaps();let center=[40.4168,-3.7038],zoom=12;const custom=activeCustomMap();if(validWorkCenter()){center=[Number(state.draft.mapCenterLat),Number(state.draft.mapCenterLon)];zoom=Number(state.draft.mapZoom)||13}else if(state.draft.mapLayer==="custom"&&custom?.bounds){const b=L.latLngBounds(custom.bounds);center=[b.getCenter().lat,b.getCenter().lng];zoom=14;setWorkCenter(center[0],center[1],zoom,true)}state.planMap=L.map(el,{zoomControl:true,maxZoom:25,zoomSnap:.25,zoomDelta:.5,bounceAtZoomLimits:false}).setView(center,zoom);replacePlanBase();if(!mapView(state.planMap,"plan")&&state.draft.mapLayer==="custom"&&custom?.bounds){try{state.planMap.fitBounds(custom.bounds,{padding:[18,18],maxZoom:19,animate:false});const c=state.planMap.getCenter();setWorkCenter(c.lat,c.lng,state.planMap.getZoom(),true)}catch(_){}}if(validWorkCenter())state.planMarker=L.circleMarker([Number(state.draft.mapCenterLat),Number(state.draft.mapCenterLon)],{radius:7,weight:3,color:"#fff",fillColor:"#f59e0b",fillOpacity:1}).addTo(state.planMap);state.planMap.on("click",e=>{if(state.printAdjust)return;setWorkCenter(e.latlng.lat,e.latlng.lng,state.planMap.getZoom(),true);if(state.planMarker)state.planMarker.setLatLng(e.latlng);else state.planMarker=L.circleMarker(e.latlng,{radius:7,weight:3,color:"#fff",fillColor:"#f59e0b",fillOpacity:1}).addTo(state.planMap);renderPrintFrame();const line=$(".mpb-map-actions span",state.root);if(line)line.textContent=`ZONA FIJADA · ${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)}`});state.planMap.on("zoomend",()=>{if(validWorkCenter()){state.draft.mapZoom=state.planMap.getZoom();saveDraft()}});frameInView(()=>{state.planMap?.invalidateSize?.({pan:false});renderPrintFrame();focusPrintMap()})}
function renderControlMarkers(){
  const coverage=pdfCoverage();
  updatePdfCoverage(coverage);
  if(!state.controlMap||!state.controlMarkers)return;
  state.controlMarkers.clearLayers();
  drawPdfFrame(state.controlMarkers,coverage);
  controlOrder().filter(pointPlaced).forEach(p=>{
    const outside=coverage?.out.includes(p.id);
    if(outside||coverage?.near.includes(p.id))L.circleMarker([Number(p.lat),Number(p.lon)],{
      radius:21,weight:4,interactive:false,fill:false,color:outside?"#d32720":"#e19400"
    }).addTo(state.controlMarkers);
    const marker=L.marker([Number(p.lat),Number(p.lon)],{
      icon:orientationIcon(p.id,p.id===state.selectedControlId),
      draggable:printEditable(),bubblingMouseEvents:false,
      title:`${pointLabel(p)} · arrastra para mover`
    }).addTo(state.controlMarkers);
    marker.on("click",ev=>{try{L.DomEvent.stopPropagation(ev.originalEvent||ev)}catch(_){}state.selectedControlId=p.id;refreshControlsUi()});
    marker.on("dragstart",()=>{state.selectedControlId=p.id;updateControlMapHint()});
    marker.on("dragend",()=>{
      const ll=marker.getLatLng();
      if(r2()?.placePoint?.(p.id,ll.lat,ll.lng)!==true){notify("No se pudo mover el punto. Comprueba los permisos de la carrera.");refreshControlsUi();return}
      if(p.id==="START"||p.id==="FINISH")r2()?.setIofComplete?.(p.id,true);
      state.selectedControlId=p.id;refreshControlsUi();notify(placementNote(p.id,"actualizada"));
    });
  });
}
function fitControls(){const pts=controlOrder().filter(pointPlaced);if(!state.controlMap)return;if(pts.length){const bounds=L.latLngBounds(pts.map(p=>[Number(p.lat),Number(p.lon)]));state.controlMap.fitBounds(bounds,{padding:[34,34],maxZoom:18,animate:true})}else if(validWorkCenter())state.controlMap.setView([Number(state.draft.mapCenterLat),Number(state.draft.mapCenterLon)],Math.max(13,Number(state.draft.mapZoom)||13))}
async function ensureSelectedMapReady(){if(state.draft.mapLayer!=="custom"||activeCustomMap()||!state.draft.customMapId)return true;try{if(typeof globalThis.activateOrientationCustomMap==="function")await globalThis.activateOrientationCustomMap(state.draft.customMapId);return Boolean(activeCustomMap())}catch(error){console.warn("[MILITOPO Premium Builder] restaurar plano propio",error);return false}}
function updateGooglePreview(){const frame=$("[data-mpb-google-frame]",state.root);if(frame)frame.src=mapsEmbedUrl()}
function setMeetingPoint(lat,lon,{name="",zoom=16}={}){const a=Number(lat),o=Number(lon);if(!Number.isFinite(a)||!Number.isFinite(o))return false;state.draft.lat=a.toFixed(6);state.draft.lon=o.toFixed(6);state.locationResults=[];state.draft.locationZoom=Math.max(4,Math.min(21,Math.round(Number(zoom)||16)));if(String(name||"").trim())state.draft.locationName=String(name).trim();else if(!String(state.draft.locationName||"").trim())state.draft.locationName="Punto seleccionado en el mapa";const searchField=$("#mpbLocationSearch",state.root);if(searchField)searchField.value=state.draft.locationName;saveDraft();if(state.locationMap){state.locationMap.setView([a,o],Math.max(13,Number(zoom)||16),{animate:true});if(state.locationMarker)state.locationMarker.setLatLng([a,o]);else state.locationMarker=L.marker([a,o],{interactive:false}).addTo(state.locationMap)}updateGooglePreview();const nameEl=$("[data-mpb-location-name]",state.root),help=$("[data-mpb-location-help]",state.root);if(nameEl)nameEl.textContent=state.draft.locationName||"Punto seleccionado";const status=$(`.mpb-location-status > span`,state.root);if(status)status.textContent="UBICACIÓN SELECCIONADA";if(help)help.textContent="Punto exacto guardado. Este será el centro inicial del mapa de controles.";state.blockerMessage="";footer();return true}
function closePrecisionPicker(){
  try{state.precisionMap?.remove?.()}catch(_){ }
  state.precisionMap=null;state.precisionMarker=null;state.precisionPoint=null;
  state.root?.querySelector(".mpb-precision-overlay")?.remove();
}
function showCenterNotice(title,message,{kind="success",busy=false,autoClose=2500,icon="auto"}={}){
  const host=document.body||state.root;if(!host)return;
  host.querySelector(".mpb-center-notice")?.remove();
  host.querySelectorAll(".mpb-toast").forEach(el=>el.remove());
  const node=document.createElement("div");node.className=`mpb-center-notice is-${kind}${busy?" is-busy":""}`;
  node.setAttribute("role","status");node.setAttribute("aria-live","polite");
  const logo=icon==="militopo"
    ?`<div class="mpb-center-brand"><img src="../icons/militopo-512.png" width="80" height="80" alt="Topo MILITOPO"><span class="mpb-center-brand-state">${busy?"···":kind==="error"?"!":"✓"}</span></div>`
    :`<span class="mpb-center-notice-icon">${busy?"◌":kind==="success"?"✓":"!"}</span>`;
  node.innerHTML=`<div class="mpb-center-notice-card"><div class="mpb-center-kicker">MILITOPO · ORGANIZACIÓN</div>${logo}<strong>${esc(title)}</strong><p>${esc(message)}</p>${busy?'<div class="mpb-center-progress" aria-label="Operación en curso"><div></div></div>':""}</div>`;
  host.appendChild(node);
  if(autoClose>0)setTimeout(()=>{if(node.isConnected)node.remove()},autoClose);
  return node;
}
function openPrecisionPicker(){
  if(!state.opened||state.step!==4||!globalThis.L)return notify("El selector de punto exacto no está disponible.");
  closePrecisionPicker();
  const center=validCoords()?[Number(state.draft.lat),Number(state.draft.lon)]:validWorkCenter()?[Number(state.draft.mapCenterLat),Number(state.draft.mapCenterLon)]:[40.4168,-3.7038];
  state.precisionPoint={lat:center[0],lon:center[1]};
  const node=document.createElement("div");node.className="mpb-precision-overlay";node.setAttribute("role","dialog");node.setAttribute("aria-modal","true");node.setAttribute("aria-label","Seleccionar ubicación exacta");
  node.innerHTML=`<div class="mpb-precision-dialog"><header><div><small>UBICACIÓN · EDICIÓN PRECISA</small><strong>Selecciona el punto exacto</strong><p>Toca una vez el mapa o arrastra el marcador. Después confirma el punto.</p></div><button type="button" data-mpb-precision-cancel aria-label="Cerrar selector">×</button></header><div class="mpb-precision-map" id="mpbPrecisionMap"></div><footer><button type="button" class="mpb-btn mpb-btn-ghost" data-mpb-precision-cancel>CANCELAR</button><button type="button" class="mpb-btn mpb-btn-primary" data-mpb-precision-confirm>✓ CONFIRMAR ESTE PUNTO</button></footer><small class="mpb-precision-credit">Vista de ajuste: cartografía aérea PNOA/IGN. El resultado se mostrará en Google Maps.</small></div>`;
  state.root.appendChild(node);
  state.precisionMap=L.map(node.querySelector("#mpbPrecisionMap"),{zoomControl:true,maxZoom:21,zoomSnap:.5,bounceAtZoomLimits:false,tap:false}).setView(center,Math.max(14,Number(state.draft.locationZoom)||16));
  createIgnPreview("pnoa").addTo(state.precisionMap);
  const icon=L.divIcon({className:"mpb-precision-pin-wrapper",html:'<div class="mpb-precision-pin">●</div>',iconSize:[30,39],iconAnchor:[15,38]});
  state.precisionMarker=L.marker(center,{draggable:true,icon}).addTo(state.precisionMap);
  state.precisionMap.on("click",e=>{state.precisionPoint={lat:e.latlng.lat,lon:e.latlng.lng};state.precisionMarker?.setLatLng(e.latlng)});
  state.precisionMarker.on("dragend",e=>{const p=e.target.getLatLng();state.precisionPoint={lat:p.lat,lon:p.lng}});
  laterInView(()=>state.precisionMap?.invalidateSize(),90);
}
function confirmPrecisionPicker(){const point=state.precisionPoint,zoom=state.precisionMap?.getZoom()||16;if(!point)return;closePrecisionPicker();setMeetingPoint(point.lat,point.lon,{name:"Punto seleccionado en el mapa",zoom});showCenterNotice("PUNTO CONFIRMADO","Ubicación exacta guardada. El paso 6 partirá de este punto.")}
async function searchLocation(){cancelLocationSearch();syncInputs();const q=String(state.draft.locationName||"").trim();if(!q){notify("Escribe una calle, ciudad o lugar para buscarlo.");return}const controller=new AbortController();
  locationSearch=controller;
  const current=()=>locationSearch===controller&&!controller.signal.aborted&&state.opened&&state.step===4;
  const btn=$("[data-mpb-location-search]",state.root);if(btn){btn.disabled=true;btn.textContent="BUSCANDO…"}try{const url=`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=es&addressdetails=1&q=${encodeURIComponent(q)}`;const res=await fetch(url,{signal:controller.signal,headers:{Accept:"application/json"}});if(!res.ok)throw new Error(`HTTP ${res.status}`);const rows=await res.json();if(!current())return;state.locationResults=(Array.isArray(rows)?rows:[]).filter(row=>Number.isFinite(Number(row.lat))&&Number.isFinite(Number(row.lon))).map(row=>({lat:Number(row.lat),lon:Number(row.lon),displayName:String(row.display_name||q),title:String(row.name||row.display_name||q).split(",")[0]}));if(!state.locationResults.length){state.draft.lat="";state.draft.lon="";saveDraft();notify("No se encontraron resultados. Prueba con calle + municipio o un lugar más conocido.")}renderKeepScroll()}catch(error){if(!current())return;console.warn("[MILITOPO Premium Builder] búsqueda de ubicación",error);notify("No se pudo completar la búsqueda. Comprueba la conexión e inténtalo otra vez.")}finally{if(locationSearch===controller)cancelLocationSearch()}}
function selectLocationResult(index){const row=state.locationResults?.[Number(index)];if(!row)return;state.draft.locationName=row.displayName||state.draft.locationName;setMeetingPoint(row.lat,row.lon,{name:state.draft.locationName,zoom:16});state.locationResults=[];saveDraft();renderKeepScroll();notify("Ubicación seleccionada")}
async function initControlsMap(){if(state.step!==5||state.controlsPhase!=="placement"||!state.opened||!globalThis.L)return;const generation=viewGeneration;await ensureSelectedMapReady();if(generation!==viewGeneration||!state.opened)return;const el=$("#mpbControlsMap",state.root);if(!el)return;try{state.controlMap?.remove?.()}catch(_){ }const hasMeeting=validCoords();let center=hasMeeting?[Number(state.draft.lat),Number(state.draft.lon)]:validWorkCenter()?[Number(state.draft.mapCenterLat),Number(state.draft.mapCenterLon)]:[40.4168,-3.7038],zoom=hasMeeting?16:Math.max(7,Number(state.draft.mapZoom)||13);const pts=controlOrder().filter(pointPlaced);if(!hasMeeting&&!validWorkCenter()&&pts.length){center=[Number(pts[0].lat),Number(pts[0].lon)];zoom=15}state.controlMap=L.map(el,{zoomControl:true,maxZoom:25,zoomSnap:.25,zoomDelta:.5,bounceAtZoomLimits:false}).setView(center,zoom);state.controlMap.attributionControl?.setPrefix(false);state.controlBase=previewLayer();state.controlBase?.addTo?.(state.controlMap);const custom=activeCustomMap();if(state.draft.mapLayer==="custom"&&custom?.bounds&&!hasMeeting&&!validWorkCenter()&&!pts.length){try{state.controlMap.fitBounds(custom.bounds,{padding:[18,18],maxZoom:19,animate:false})}catch(_){ }}state.controlMarkers=L.layerGroup().addTo(state.controlMap);renderControlMarkers();state.controlMap.on("click",e=>{if(togglePlacementLayers(false))return;if(state.controlMethod==="map")placeSelectedControl(e.latlng.lat,e.latlng.lng)});const map=state.controlMap;laterInView(()=>{
    if(!map||map!==state.controlMap)return;
    map.invalidateSize?.();
    const focus=state.pdfFocus;state.pdfFocus=null;
    const restored=mapView(map,"control");if(focus)focus();else if(!restored)fitPrintFrame(map);
  },80)}
function nextWorkflowPoint(id){const list=controlOrder(),index=list.findIndex(p=>p.id===id);if(index<0)return list[0]?.id||"START";return list[Math.min(list.length-1,index+1)]?.id||id}
function savePointCoordinates(){
  const id=state.selectedControlId,api=r2();if(!api)return notify("El editor de coordenadas todavía no está disponible.");
  let point;
  if(state.coordFormat==="latlon"){
    const a=String($("#mpbPointLat",state.root)?.value||"").trim().replace(",","."),o=String($("#mpbPointLon",state.root)?.value||"").trim().replace(",",".");
    const lat=Number(a),lon=Number(o);if(!a||!o||!Number.isFinite(lat)||lat< -90||lat>90||!Number.isFinite(lon)||lon< -180||lon>180)return notify("Latitud o longitud no válida. Revisa los valores en grados decimales WGS84.");
    point={lat,lon};
  }else{
    const text=String($("#mpbPointUtm",state.root)?.value||"").trim();
    point=api.coordinatesFromUtm?.(text);
    if(!point)return notify("UTM no válida. Ejemplo: 30T 463941 4106198. Comprueba zona, banda y metros.");
  }
  if(api.placePoint?.(id,point.lat,point.lon)!==true)return notify("No se pudo guardar el punto. Comprueba los permisos de la carrera.");
  if(id==="START"||id==="FINISH")api.setIofComplete?.(id,true);
  state.selectedControlId=nextWorkflowPoint(id);refreshControlsUi();notify(`${pointLabel({id})} guardada en coordenadas exactas.`);
}
async function readAtakFile(file){
  if(!file)return;
  if(file.size>6*1024*1024)return notify("El GPX supera el máximo de 6 MB.");
  try{
    const raw=await file.text();const preview=r2()?.previewAtakGpx?.(raw);
    if(!preview)return notify("No se pudo interpretar el archivo ATAK.");
    state.atakPreview=preview;state.atakFileName=file.name;refreshControlsUi();
    if(!preview.matches.length)notify(preview.error||"Ningún punto coincide con los IDs de la carrera.");
  }catch(error){notify(`Error leyendo GPX: ${error?.message||error}`)}
}
async function applyAtakImport(){
  const preview=state.atakPreview;if(!preview?.matches?.length)return;
  const replaced=preview.matches.filter(p=>pointPlaced(snapshot()?.points?.find(x=>x.id===p.id))).length;
  const confirmText=`Se importarán ${preview.matches.length} puntos ATAK de ${state.atakFileName||"archivo GPX"}. ${replaced?`${replaced} puntos ya colocados serán sustituidos. `:""}${preview.skipped.length?`${preview.skipped.length} no coincidentes o duplicados se omitirán. `:""}Las descripciones IOF existentes se conservarán. ¿Confirmas?`;
  const ok=globalThis.MILITOPO_CONFIRM?await globalThis.MILITOPO_CONFIRM(confirmText,{title:"CONFIRMAR IMPORTACIÓN ATAK",confirmText:"IMPORTAR PUNTOS"}):globalThis.confirm?.(confirmText);
  if(!ok)return;
  const result=r2()?.applyAtakPreview?.(preview);
  if(!result?.ok)return notify(result?.error||"No se pudo importar el GPX.");
  state.atakPreview=null;state.atakFileName="";
  const first=controlOrder().find(p=>!pointPlaced(p));state.selectedControlId=first?.id||"START";
  renderKeepScroll();showCenterNotice("PUNTOS ATAK IMPORTADOS",`${result.imported} puntos actualizados. ${pdfWarning(pdfCoverage())||"Comprueba su posición antes de confirmar las fichas IOF."}`,{icon:"militopo"});
}
function placementFromSnapshot(){
  const s=snapshot();
  return placementProgress(controlOrder(s),s?.controls||[],iofSummary());
}
function refreshControlsUi(){
  updateControlMapHint();
  const bar=$("[data-mp88-progress]",state.root);
  if(bar){
    const old=$(".mpb-control-strip",bar)?.scrollLeft||0;
    bar.innerHTML=placementFromSnapshot();
    const strip=$(".mpb-control-strip",bar),active=$(".is-selected",strip);
    strip.scrollLeft=old;
    if(active)strip.scrollLeft=active.offsetLeft-strip.offsetLeft-(strip.clientWidth-active.offsetWidth)/2;
  }
  const panel=$("[data-mpb-controls-panel]",state.root);
  if(panel){
    const x=$(".mpb-control-strip",panel)?.scrollLeft||0;
    panel.innerHTML=controlsPanelHtml();
    void mountIofPrintPreview(panel);
    const strip=$(".mpb-control-strip",panel),active=strip?.querySelector(".is-selected");
    if(strip){
      strip.scrollLeft=x;
      if(active){
        const a=active.getBoundingClientRect(),b=strip.getBoundingClientRect();
        strip.scrollLeft+=Math.min(0,a.left-b.left)+Math.max(0,a.right-b.right);
      }
    }
  }
  renderControlMarkers();state.blockerMessage="";footer();
}
function placeSelectedControl(lat,lon){const api=r2();if(!api?.placePoint){notify("El editor de controles todavía se está iniciando.");return}const id=state.selectedControlId||"START";if(api.placePoint(id,lat,lon)!==true){notify("No se pudo colocar ese punto.");return}if(id==="START"||id==="FINISH")api.setIofComplete?.(id,true);state.selectedControlId=nextWorkflowPoint(id);notify(placementNote(id,"colocada"));refreshControlsUi()}
function clearSelectedControl(){const api=r2();if(!api?.clearPoint)return;const id=state.selectedControlId;if(!id)return;if(api.clearPoint(id)!==true)return;api.setIofComplete?.(id,false);refreshControlsUi();notify(`${pointLabel({id})} eliminada`)}

function renderKeepScroll(){const panel=state.root.querySelector(".mpb-route-panel")?.scrollTop||0;const body=$("[data-mpb-body]",state.root),y=body?.scrollTop||0;render();frameInView(()=>{const next=$("[data-mpb-body]",state.root);if(next)next.scrollTop=y;const side=state.root.querySelector(".mpb-route-panel");if(side)side.scrollTop=panel})}
function loadRouteDraft(id){state.selectedRouteId=String(id||"R01");const d=routeDetails(state.selectedRouteId),pending=state.draft?.pendingRouteEditors?.[state.selectedRouteId]||(state.draft?.pendingRouteEditor?.id===state.selectedRouteId?state.draft.pendingRouteEditor:null);state.routeDraftControls=pending?.id===state.selectedRouteId&&Array.isArray(pending.controls)?[...pending.controls]:d?.controls?[...d.controls]:[];refreshMixed();saveDraft()}
function toggleRouteControl(id){if(state.routeBusy||state.busy||state.step!==6||!printEditable())return;id=String(id||"");if(mixedMode())return updateMixed(e=>mixed.toggle(e,id,controlsPerRoute()));const idx=state.routeDraftControls.indexOf(id);if(idx>=0)state.routeDraftControls.splice(idx,1);else{const max=controlsPerRoute();if(state.routeDraftControls.length>=max){notify(`Este recorrido ya tiene ${max} balizas.`);return}state.routeDraftControls.push(id)}preservePendingEditor();renderKeepScroll()}
function undoRouteControl(){if(!state.routeDraftControls.length)return;if(mixedMode())return toggleRouteControl(state.routeDraftControls.at(-1));const removed=state.routeDraftControls.pop();preservePendingEditor();renderKeepScroll();notify(`${removed} retirada de la edición`)}
async function restoreRouteDraft(){const d=routeDetails(state.selectedRouteId);if(!d?.controls?.length){notify("Este recorrido todavía no tiene una versión guardada.");return}const ok=globalThis.MILITOPO_CONFIRM?await globalThis.MILITOPO_CONFIRM("Se descartarán los cambios que aún no has guardado y se restaurará la última versión guardada del recorrido.",{title:"RESTAURAR RECORRIDO",confirmText:"RESTAURAR"}):true;if(!ok)return;state.routeDraftControls=[...d.controls];if(mixedMode()){delete state.draft.mixedEdits?.[state.selectedRouteId];refreshMixed()}preservePendingEditor();renderKeepScroll();notify(`${state.selectedRouteId} restaurado desde la versión guardada`)}
async function clearRouteDraft(){const saved=routeDetails(state.selectedRouteId),hasDraft=state.routeDraftControls.length>0;if(!saved&&!hasDraft){notify("Este recorrido ya está vacío.");return}const text=saved?`Se borrará ${state.selectedRouteId} guardado y quedará PENDIENTE para que puedas crearlo de nuevo desde cero.`:`Se limpiará la edición actual de ${state.selectedRouteId}.`;const ok=globalThis.MILITOPO_CONFIRM?await globalThis.MILITOPO_CONFIRM(text,{title:"LIMPIAR RECORRIDO",confirmText:saved?"BORRAR Y REHACER":"LIMPIAR",danger:true}):true;if(!ok)return;if(saved){const removed=r2()?.deleteManualRoute?.(state.selectedRouteId);if(removed!==true){notify("No se pudo borrar el recorrido guardado.");return}if(state.draft.itineraries?.[state.selectedRouteId])delete state.draft.itineraries[state.selectedRouteId]}mixed.forget(state.draft,state.selectedRouteId);state.routeDraftControls=[];preservePendingEditor();renderKeepScroll();notify(`${state.selectedRouteId} limpio · listo para rehacer`) }
async function handleRouteCountChange(raw){if(state.routeBusy)return;const requested=Math.max(1,Math.min(Math.max(1,Math.min(30,Number(state.draft.participantCount)||1)),Math.trunc(Number(raw)||1))),existing=existingRouteCount(),previous=routeTargetCount();if(requested===previous)return;if(requested<existing){const removed=[];for(let i=existing;i>requested;i--)removed.push(routeId(i));const ok=globalThis.MILITOPO_CONFIRM?await globalThis.MILITOPO_CONFIRM(`Ahora hay ${existing} recorridos guardados. Al bajar a ${requested} se borrará ${removed.join(", ")} y también sus itinerarios guardados.`,{title:"REDUCIR NÚMERO DE RECORRIDOS",confirmText:`DEJAR ${requested} RECORRIDOS`,danger:true}):true;if(!ok){const input=$("#mpbRouteCount",state.root);if(input)input.value=String(previous);return}for(const id of removed){mixed.forget(state.draft,id);r2()?.deleteManualRoute?.(id);if(state.draft.itineraries?.[id])delete state.draft.itineraries[id];
    if(state.draft.pendingRouteEditors)delete state.draft.pendingRouteEditors[id];
    if(state.draft.pendingItineraryEditors)delete state.draft.pendingItineraryEditors[id]}}state.draft.routeCount=requested;r2()?.configureManualRoutes?.(requested,controlsPerRoute());ensureRouteSelection();loadRouteDraft(state.selectedRouteId);saveDraft();renderKeepScroll();notify(`Configuración actualizada: ${requested} recorrido${requested===1?"":"s"}`)}
function renderRouteMapContent(){
  if(!state.routeMap||!state.routeMarkers)return;
  state.routeMarkers.clearLayers();
  if(state.routeLine){try{state.routeLine.remove()}catch(_){ }state.routeLine=null}
  const snap=snapshot(),points=snap?.points||[],byId=new Map(points.map(p=>[p.id,p]));
  const ordered=["START",...state.routeDraftControls,...(state.routeDraftControls.length===controlsPerRoute()?["FINISH"]:[])].map(id=>byId.get(id)).filter(pointPlaced);
  const latlngs=ordered.map(p=>[Number(p.lat),Number(p.lon)]);
  if(mixedMode()){
    const edges=globalThis.MilitopoMixed.edges(mixedEditor().blocks,state.routeDraftControls.length===controlsPerRoute());
    const segments=edges.map(pair=>pair.map(id=>byId.get(id))).filter(pair=>pair.every(pointPlaced))
      .map(pair=>pair.map(p=>[Number(p.lat),Number(p.lon)]));
    if(segments.length){
      state.routeLine=L.layerGroup().addTo(state.routeMap);
      const opts={interactive:false,dashArray:"12 7",lineCap:"round"};
      L.polyline(segments,{...opts,color:"#fff",weight:7,opacity:.88}).addTo(state.routeLine);
      L.polyline(segments,{...opts,color:"#96126c",weight:4,opacity:1}).addTo(state.routeLine);
    }
  }else if(!freeOrder()&&latlngs.length>1){
    state.routeLine=L.polyline(latlngs,{weight:5,opacity:.96,color:"#d69b24",dashArray:"12 7",lineCap:"round",lineJoin:"round"}).addTo(state.routeMap);
  }
  (snap?.controls||[]).filter(pointPlaced).forEach(p=>{
    const idx=state.routeDraftControls.indexOf(p.id),selected=idx>=0;
    const html=mapMarkerHtml(p.id,{selected,order:selected&&!freeOrder()?idx+1:null,variant:"route"});
    const marker=L.marker([Number(p.lat),Number(p.lon)],{
      icon:mapMarkerIcon(html)
    }).addTo(state.routeMarkers);
    marker.on("click",ev=>{try{L.DomEvent.stopPropagation(ev)}catch(_){ }toggleRouteControl(p.id)});
  });
  ["START","FINISH"].forEach(id=>{
    const p=byId.get(id);if(!pointPlaced(p))return;
    const html=mapMarkerHtml(id,{variant:"route"});
    L.marker([Number(p.lat),Number(p.lon)],{
      icon:mapMarkerIcon(html),
      interactive:false
    }).addTo(state.routeMarkers);
  });
}

function initRoutesMap(){if(state.step!==6||!state.opened||!globalThis.L)return;const el=$("#mpbRouteMap",state.root);if(!el)return;let center=validCoords()?[Number(state.draft.lat),Number(state.draft.lon)]:validWorkCenter()?[Number(state.draft.mapCenterLat),Number(state.draft.mapCenterLon)]:[40.4168,-3.7038],zoom=validCoords()?16:Math.max(7,Number(state.draft.mapZoom)||13);const pts=controlOrder().filter(pointPlaced);state.routeMap=L.map(el,{zoomControl:true,maxZoom:25,zoomSnap:.25,zoomDelta:.5,bounceAtZoomLimits:false}).setView(center,zoom);state.routeBase=previewLayer();state.routeBase?.addTo?.(state.routeMap);state.routeMarkers=L.layerGroup().addTo(state.routeMap);renderRouteMapContent();if(!mapView(state.routeMap,"route")&&pts.length){try{state.routeMap.fitBounds(L.latLngBounds(pts.map(p=>[Number(p.lat),Number(p.lon)])),{padding:[38,38],maxZoom:17,animate:false})}catch(_){ }}laterInView(()=>state.routeMap?.invalidateSize?.(),80)}
async function saveCurrentRoute(){if(state.routeBusy||state.busy||state.step!==6||!printEditable())return;syncInputs();const api=r2(),per=controlsPerRoute();
  const draft=state.draft,id=state.selectedRouteId,blocks=mixedMode()?mixed.copy(mixedEditor().blocks):null;
  if(blocks){
    const error=mixed.problem(blocks,per);
    if(error||!printEditable()){notify(error||"Carrera bloqueada.");return}
    refreshMixed();
  }
  if(state.routeDraftControls.length!==per){notify(`Selecciona exactamente ${per} balizas.`);return}if(api?.configureManualRoutes?.(routeTargetCount(),per)!==true){notify("No se pudo guardar la configuración de recorridos.");return}
  const owner=state.draftOwnerUid,eventId=state.eventId,ids=[...state.routeDraftControls];
  const current=()=>state.opened&&state.step===6&&draft===state.draft&&id===state.selectedRouteId&&
    eventId===state.eventId&&owner===currentDraftOwner()&&owner===state.draftOwnerUid&&canManage()&&printEditable()&&
    per===controlsPerRoute()&&JSON.stringify(ids)===JSON.stringify(state.routeDraftControls);
  state.routeBusy=true;renderKeepScroll();try{
  const result=await api.createManualRoute?.(id,ids,current);
  if(!current())return;
  if(!result?.ok){notify(result?.error||"No se pudo guardar el recorrido.");return}if(draft!==state.draft||id!==state.selectedRouteId)return;
  if(blocks){(draft.mixedCourses??={})[id]=blocks;}
  else mixed.forget(draft,id);
  if(state.draft.pendingRouteEditor?.id===state.selectedRouteId)delete state.draft.pendingRouteEditor;
  if(state.draft.pendingRouteEditors)delete state.draft.pendingRouteEditors[state.selectedRouteId];
  saveDraft();showCenterNotice("RECORRIDO GUARDADO",`${state.selectedRouteId} se ha guardado correctamente con ${per} balizas.`,{icon:"militopo"});const n=Number(state.selectedRouteId.replace(/\D/g,""))||1;if(n<routeTargetCount())loadRouteDraft(routeId(n+1));else loadRouteDraft(state.selectedRouteId)}finally{state.routeBusy=false;renderKeepScroll()}}

function nearestItinerarySegment(latlng){if(!state.itineraryMap||state.itineraryDraftPoints.length<2)return 0;const p=state.itineraryMap.latLngToLayerPoint(latlng);let best=0,bestD=Infinity;for(let i=0;i<state.itineraryDraftPoints.length-1;i++){const a=state.itineraryMap.latLngToLayerPoint([state.itineraryDraftPoints[i].lat,state.itineraryDraftPoints[i].lon]),b=state.itineraryMap.latLngToLayerPoint([state.itineraryDraftPoints[i+1].lat,state.itineraryDraftPoints[i+1].lon]),dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1))),x=a.x+t*dx,y=a.y+t*dy,d=(p.x-x)**2+(p.y-y)**2;if(d<bestD){bestD=d;best=i}}return best}
// F2.28: el icono de Leaflet contiene un círculo real centrado en una zona
// táctil de 28px. El icono y su zona activa comparten el mismo centro.
function renderItineraryMapContent(){
  if(!state.itineraryMap)return;
  if(state.itineraryLayer){try{state.itineraryLayer.remove()}catch(_){ }state.itineraryLayer=null}
  if(state.itineraryMarkers){try{state.itineraryMarkers.remove()}catch(_){ }}
  state.itineraryMarkers=L.layerGroup().addTo(state.itineraryMap);
  const pts=state.itineraryDraftPoints;
  if(pts.length>1)state.itineraryLayer=L.polyline(pts.map(p=>[p.lat,p.lon]),{weight:6,opacity:.95,color:"#d99f29",lineCap:"round",lineJoin:"round"}).addTo(state.itineraryMap);
  pts.forEach((p,i)=>{
    const manual=!p.anchorId;
    const icon=manual
      ?L.divIcon({html:'<div class="mpb-itinerary-point is-manual" aria-hidden="true"></div>',className:"mpb-map-point-wrap mpb-itinerary-drag-marker",iconSize:[28,28],iconAnchor:[14,14]})
      :mapMarkerIcon(mapMarkerHtml(p.anchorId,{variant:"itinerary"}));
    const marker=L.marker([p.lat,p.lon],{draggable:manual,autoPan:false,riseOnHover:manual,bubblingMouseEvents:false,icon}).addTo(state.itineraryMarkers);
    if(!manual)return;
    const el=marker.getElement?.();
    if(el){el.setAttribute("title","Arrastra para mover este vértice");el.setAttribute("aria-label","Vértice del itinerario arrastrable");L.DomEvent?.disableClickPropagation?.(el)}
    marker.on("click",event=>{try{L.DomEvent.stopPropagation(event.originalEvent)}catch(_){ }});
    marker.on("drag",event=>{
      const ll=event.target.getLatLng();
      if(state.itineraryLayer){
        const moved=state.itineraryDraftPoints.map((point,j)=>j===i?[ll.lat,ll.lng]:[point.lat,point.lon]);
        state.itineraryLayer.setLatLngs(moved);
      }
    });
    marker.on("dragend",event=>{
      const ll=event.target.getLatLng();
      state.itineraryDraftPoints[i]={lat:ll.lat,lon:ll.lng,anchorId:null};
      state.itineraryDirty=true;
      preservePendingEditor();
      renderItineraryMapContent();
      refreshItineraryMetrics();
    });
  });
}
function refreshItineraryMetrics(){const metrics=$(".mpb-itinerary-metrics",state.root);if(!metrics)return;const sum=itinerarySummary();metrics.innerHTML=`<article><small>DISTANCIA DIRECTA</small><strong>${formatKm(sum.direct)}</strong></article><article><small>ITINERARIO ESTIMADO</small><strong>${formatKm(sum.real)}</strong></article><article><small>DIFERENCIA</small><strong>${sum.direct?`${sum.diff>=0?"+":""}${sum.diff.toFixed(0)} %`:"—"}</strong></article>`}
function initItineraryMap(){if(state.step!==7||!state.opened||!globalThis.L)return;const el=$("#mpbItineraryMap",state.root);if(!el)return;if(!state.itineraryDraftPoints.length)loadItineraryDraft(state.selectedRouteId);let center=validCoords()?[Number(state.draft.lat),Number(state.draft.lon)]:validWorkCenter()?[Number(state.draft.mapCenterLat),Number(state.draft.mapCenterLon)]:[40.4168,-3.7038];state.itineraryMap=L.map(el,{zoomControl:true,maxZoom:25,zoomSnap:.25,zoomDelta:.5,bounceAtZoomLimits:false}).setView(center,15);state.itineraryBase=previewLayer();state.itineraryBase?.addTo?.(state.itineraryMap);renderItineraryMapContent();if(!mapView(state.itineraryMap,"itinerary")&&state.itineraryDraftPoints.length>1){try{state.itineraryMap.fitBounds(L.latLngBounds(state.itineraryDraftPoints.map(p=>[p.lat,p.lon])),{padding:[36,36],maxZoom:17,animate:false})}catch(_){ }}state.itineraryMap.on("click",e=>{const i=nearestItinerarySegment(e.latlng);state.itineraryDraftPoints.splice(i+1,0,{lat:e.latlng.lat,lon:e.latlng.lng,anchorId:null});state.itineraryDirty=true;preservePendingEditor();renderItineraryMapContent();refreshItineraryMetrics()});laterInView(()=>state.itineraryMap?.invalidateSize?.(),80)}
function undoItineraryVertex(){for(let i=state.itineraryDraftPoints.length-1;i>=0;i--){if(!state.itineraryDraftPoints[i].anchorId){state.itineraryDraftPoints.splice(i,1);state.itineraryDirty=true;preservePendingEditor();renderKeepScroll();notify("Último vértice eliminado");return}}}
async function resetItineraryDraft(){const ok=globalThis.MILITOPO_CONFIRM?await globalThis.MILITOPO_CONFIRM(`Se eliminarán todos los vértices manuales de ${state.selectedRouteId} y volverás a la línea directa entre controles.`,{title:"VOLVER A LÍNEA DIRECTA",confirmText:"RESTABLECER",danger:true}):true;if(!ok)return;state.itineraryDraftPoints=routeAnchorPoints(state.selectedRouteId);state.itineraryDirty=true;preservePendingEditor();renderKeepScroll();notify(`${state.selectedRouteId} · línea directa restaurada`)}
function saveItinerary(){
  const id=state.selectedRouteId,previous=state.draft.itineraries,oldPending=state.draft.pendingItineraryEditor,oldPendings=state.draft.pendingItineraryEditors;
  const updating=Boolean(savedItinerary(id));
  state.draft.itineraries={...previous,[id]:{saved:true,updatedAt:new Date().toISOString(),points:state.itineraryDraftPoints.map(p=>({lat:Number(p.lat),lon:Number(p.lon),anchorId:p.anchorId||null})),...itinerarySummary()}};
  const problem=itineraryDesignProblem(id);
  if(problem){state.draft.itineraries=previous;state.blockerMessage=problem;footer();notify(problem);return}
  if(oldPending?.id===id)delete state.draft.pendingItineraryEditor;
  state.draft.pendingItineraryEditors={...oldPendings};delete state.draft.pendingItineraryEditors[id];
  if(!saveDraft()){
    state.draft.itineraries=previous;state.draft.pendingItineraryEditor=oldPending;state.draft.pendingItineraryEditors=oldPendings;
    state.itineraryDirty=true;state.blockerMessage="No se ha podido guardar el itinerario en este dispositivo. Mantén esta pantalla abierta e inténtalo de nuevo.";footer();notify(state.blockerMessage);return;
  }
  state.itineraryDirty=false;state.blockerMessage="";
  const n=Number(id.replace(/\D/g,""))||1;if(n<routeTargetCount())loadItineraryDraft(routeId(n+1));
  renderKeepScroll();
  showCenterNotice(updating?"ITINERARIO ACTUALIZADO":"ITINERARIO GUARDADO",`${id} guardado en este dispositivo.`,{icon:"militopo"});
}
function replacePlanBase(){
  const map=state.planMap;
  if(!map)return;
  state.planBase?.remove();
  const layer=previewLayer({limitMapZoom:false,maxZoom:25});
  // En el pellizco Leaflet escala las teselas cargadas hasta que termina el gesto.
  if(layer instanceof L.GridLayer)L.setOptions(layer,{updateWhenZooming:false,updateWhenIdle:true});
  state.planBase=layer.addTo(map);
}
function chooseLayer(layer,{refresh=false}={}){
  if(!refresh && state.draft.mapLayer===layer)return;
  state.draft.mapLayer=layer;
  if(layer==="custom"){
    const custom=activeCustomMap();
    if(custom){
      state.draft.customMapId=custom.id||"";
      state.draft.customMapName=custom.name||"";
      state.draft.customMapFormat=custom.format||"";
    }
  }
  for(const button of state.root.querySelectorAll("[data-mpb-layer]")){
    const selected=button.dataset.mpbLayer===layer;
    button.classList.toggle("is-selected",selected);
    button.setAttribute("aria-pressed",String(selected));
  }
  const caption=$("[data-layer-label]",state.root);
  if(caption)caption.textContent=layerCaption();
  if(layer!=="custom"){state.importState=null;const note=$("[data-mpb-import-status]",state.root);if(note)note.textContent=""}
  const legend=$("[data-plan-contours]",state.root);
  if(legend)legend.innerHTML=contourLegendField();
  state.freshPristine=false;
  replacePlanBase();
  saveDraft();
  footer();
}
async function selectCustomMap(id){
  if(!id)return;
  if(typeof globalThis.activateOrientationCustomMap!=="function"){notify("La biblioteca de planos aún no está lista.");return}
  const draft=state.draft;
  try{
    state.importState={message:"Cargando plano guardado…"};
    updateImportStatus();
    await globalThis.activateOrientationCustomMap(id);
    if(!state.opened||state.step!==2||state.draft!==draft)return;
    const custom=runtimeCustomMap();
    if(!custom||String(custom.id)!==String(id))throw new Error("Plano no disponible");
    state.draft.customMapId=custom.id;
    chooseLayer("custom",{refresh:true});
    if(custom.bounds && state.planMap){
      state.planMap.fitBounds(custom.bounds,{padding:[18,18],animate:false,maxZoom:19});
      const c=state.planMap.getCenter();setWorkCenter(c.lat,c.lng,state.planMap.getZoom(),true);
      state.planMarker?.setLatLng(c);renderPrintFrame();
      const line=$(".mpb-map-actions span",state.root);if(line)line.textContent="Zona · "+c.lat.toFixed(4)+", "+c.lng.toFixed(4);
    }
    const label=$('[data-mpb-layer="custom"] small',state.root);
    if(label)label.textContent=custom.name||"Plano propio";
    state.importState={message:`✓ ${custom.name||"Plano propio"}`};
    updateImportStatus();return true;
  }catch(error){state.importState={message:"No se pudo cargar ese plano."};updateImportStatus();return false}
}
function updateImportStatus(){const el=$("[data-mpb-import-status]",state.root);if(el&&state.importState?.message)el.textContent=state.importState.message}
function importPlan(){const input=document.getElementById("orientationGeoTiffInput");if(!input){notify("El importador de planos no está disponible todavía.");return}input.click()}
function geolocateWorkArea(){if(!navigator.geolocation){notify("Este dispositivo no ofrece ubicación.");return}const btn=$("[data-mpb-map-geolocate]",state.root);if(btn){btn.disabled=true;btn.setAttribute("aria-busy","true")}const generation=viewGeneration;navigator.geolocation.getCurrentPosition(pos=>{if(generation!==viewGeneration||!state.opened)return;setWorkCenter(pos.coords.latitude,pos.coords.longitude,Math.max(18,state.planMap?.getZoom()||0),true);if(state.planMap){state.planMap.setView([pos.coords.latitude,pos.coords.longitude],Number(state.draft.mapZoom),{animate:false});if(state.planMarker)state.planMarker.setLatLng([pos.coords.latitude,pos.coords.longitude]);else state.planMarker=L.circleMarker([pos.coords.latitude,pos.coords.longitude],{radius:7,weight:3,color:"#fff",fillColor:"#f59e0b",fillOpacity:1}).addTo(state.planMap)}renderPrintFrame();const line=$(".mpb-map-actions span",state.root);if(line)line.textContent=`ZONA FIJADA · ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`;if(btn){btn.disabled=false;btn.removeAttribute("aria-busy")}},()=>{if(generation!==viewGeneration||!state.opened)return;if(btn){btn.disabled=false;btn.removeAttribute("aria-busy")}notify("No se pudo obtener tu ubicación.")},{enableHighAccuracy:true,timeout:12000,maximumAge:15000})}
function geolocate(){if(!navigator.geolocation){notify("Este dispositivo no ofrece ubicación.");return}const btn=$("[data-mpb-geolocate]",state.root);if(btn){btn.disabled=true;btn.innerHTML="⌖ <span>LOCALIZANDO…</span>"}const generation=viewGeneration;navigator.geolocation.getCurrentPosition(pos=>{if(generation!==viewGeneration||!state.opened)return;setMeetingPoint(pos.coords.latitude,pos.coords.longitude,{name:state.draft.locationName||"Mi ubicación",zoom:16});if(btn){btn.disabled=false;btn.innerHTML="⌖ <span>MI UBICACIÓN</span>"}notify(`Ubicación obtenida · precisión ±${Math.round(pos.coords.accuracy||0)} m`)},err=>{if(generation!==viewGeneration||!state.opened)return;if(btn){btn.disabled=false;btn.innerHTML="⌖ <span>MI UBICACIÓN</span>"}notify(err.code===1?"Permite el acceso a ubicación para usar este botón.":"No se pudo obtener la ubicación.")},{enableHighAccuracy:true,timeout:12000,maximumAge:15000})}
function useWorkCenter(){if(!validWorkCenter())return;setMeetingPoint(state.draft.mapCenterLat,state.draft.mapCenterLon,{name:state.draft.locationName||"Punto de encuentro de la carrera",zoom:15});notify("Centro del plano usado como punto de encuentro.")}

async function syncMetadata(eventId,attempt=0,isCurrent=()=>true,stage=null){if(!isCurrent())return false;if(!validMetadataDates(state.draft)){draftSaveStatus("Borrador local conservado · completa las fechas para sincronizar");return false;}const custom=activeCustomMap(),iof=iofSummary();const assignments=state.draft.punchMethod==="classic"?(snapshot()?.controls||[]).filter(p=>state.draft.classicPunches?.[p.id]).map(p=>({control:p.id,pin:state.draft.classicPunches[p.id]})):[];
  const meta={...printSettings(),premiumSchemaVersion:5,eventName:String(state.draft.name||"").trim()||"Borrador "+eventId.slice(-5),participantCount:Math.max(1,Math.min(100,Number(state.draft.participantCount)||1)),raceType:state.draft.raceType,courseFormat:state.draft.courseFormat,mixedCourses:mixedMode()?mixed.pack(state.draft,routeTargetCount()):[],scoreRules:scoreMode()?scoreConfig():null,punchMethod:state.draft.punchMethod,description:String(state.draft.description||"").trim(),mapSelection:{layer:state.draft.mapLayer,label:mapLabel(state.draft.mapLayer),workCenter:{lat:Number(state.draft.mapCenterLat),lon:Number(state.draft.mapCenterLon),zoom:Number(state.draft.mapZoom)||13},customMap:state.draft.mapLayer==="custom"?{id:custom?.id||state.draft.customMapId||"",name:custom?.name||state.draft.customMapName||"",format:custom?.format||state.draft.customMapFormat||""}:null},scheduledStartAt:new Date(state.draft.startAt).toISOString(),scheduledEndAt:new Date(state.draft.endAt).toISOString(),timeZone:state.draft.timeZone||"Europe/Madrid",meetingPoint:{name:String(state.draft.locationName||"").trim(),lat:validCoords()?Number(state.draft.lat):null,lon:validCoords()?Number(state.draft.lon):null,mapsUrl:mapsUrl()},premiumControlCount:Number(state.draft.controlCount)||0,premiumIofComplete:iof.allComplete,premiumRouteCount:routeTargetCount(),premiumControlsPerRoute:controlsPerRoute(),premiumItineraries:state.draft.itineraries||{},updatedAtLocal:new Date().toISOString()};try{localStorage.setItem(META_PREFIX+eventId,JSON.stringify(meta))}catch(_){ }if(!navigator.onLine)return false;try{const auth=globalThis.MILITOPO_V2_AUTH||state.auth;if(!auth?.uid)return false;const {firestore}=await globalThis.MILITOPO_V2.firebase();if(!isCurrent()||!navigator.onLine)return false;if(currentDraftOwner()!==auth.uid||state.draftOwnerUid!==auth.uid||state.eventId!==eventId)return false;
  const eventRef=doc(firestore,"events",eventId);
  const fields={...meta,updatedAt:serverTimestamp()};
  if(stage){
    const classic=meta.punchMethod==="classic";
    if(classic)fields.classicPunchAssignments=deleteField();
    stage({fields:{...fields,controlCount:meta.premiumControlCount,controlsPerRoute:meta.premiumControlsPerRoute,maxUniqueRoutes:meta.premiumRouteCount},assignments:classic?assignments:null});
    return true;
  }
  if(meta.punchMethod==="classic"){
    // Las reglas rechazan el lote completo si la carrera ya no es editable.
    const batch=writeBatch(firestore);
    batch.set(eventRef,{...fields,classicPunchAssignments:deleteField()},{merge:true});
    batch.set(doc(eventRef,"private","classicPunches"),{version:1,assignments});
    await batch.commit();
  }else{
    await setDoc(eventRef,fields,{merge:true});
  }
  if(isCurrent())globalThis.dispatchEvent(new CustomEvent("militopo:draft-meta-saved",{detail:{eventId,uid:auth.uid,revision:meta.updatedAtLocal}}));
  return isCurrent()}catch(error){console.warn("[MILITOPO Premium Builder] metadata",error);if(attempt<2){await new Promise(r=>setTimeout(r,800*(attempt+1)));return syncMetadata(eventId,attempt+1,isCurrent,stage)}return false}}
function applyLegacyBasics(){applyPrintSettings();const name=document.getElementById("eventName"),count=document.getElementById("participantCount"),controls=document.getElementById("controlCount"),per=document.getElementById("controlsPerRoute"),routes=document.getElementById("maxUniqueRoutes");if(name){name.value=state.draft.name.trim();name.dispatchEvent(new Event("input",{bubbles:true}));name.dispatchEvent(new Event("change",{bubbles:true}))}if(count){count.value=String(Math.max(1,Math.min(100,Number(state.draft.participantCount)||1)));count.dispatchEvent(new Event("change",{bubbles:true}))}if(controls){controls.value=String(Math.max(1,Math.min(80,Number(state.draft.controlCount)||legacyControlCount())));controls.dispatchEvent(new Event("change",{bubbles:true}))}if(per)per.value=String(controlsPerRoute());if(routes)routes.value=String(routeTargetCount())}
function applySelectedPlan(){applyPrintSettings();try{globalThis.MILITOPO_MAP_CONTROL?.switchLayer?.(state.draft.mapLayer)}catch(e){console.warn("[MILITOPO Premium Builder] capa",e)}}
async function downloadOrganizerPackage(){
  if(!globalThis.MILITOPO_PACKAGE){notify("El gestor de descargas todavía no está disponible.");return}
  await globalThis.MILITOPO_PACKAGE.download();
}

function publicationToken(){
  const auth=state.auth||globalThis.MILITOPO_V2_AUTH;
  return {epoch:state.publicationEpoch,eventId:String(state.eventId||""),uid:String(auth?.uid||""),draft:state.draft};
}
function publicationIsCurrent(token){
  const auth=state.auth||globalThis.MILITOPO_V2_AUTH;
  return state.opened&&state.step===8&&state.publicationEpoch===token.epoch&&state.draft===token.draft&&
    Boolean(token.eventId&&token.uid&&auth?.emailVerified&&canManage())&&String(auth?.uid||"")===token.uid&&
    String(state.eventId||"")===token.eventId&&String(bridge()?.shell?.current?.().eventId||"")===token.eventId;
}
async function offerFieldHelp(token){
  const valid=()=>publicationIsCurrent(token)&&lifecycleStatus()==="published";
  if(!valid())return;
  const open=await globalThis.MILITOPO_CONFIRM(
    "Ya puedes invitar a los participantes. ¿Quieres abrir el mapa para montar las balizas?\n\nTambién podrás hacerlo después en Gestionar carrera, apartado 02.",
    {title:"CARRERA PUBLICADA",confirmText:"ABRIR MONTAJE Y RECOGIDA",cancelText:"QUIZÁS MÁS TARDE",danger:false}
  );
  if(!valid())return;
  const home=premium.get("organizer-home");
  if(!home?.afterPublication)throw new Error("No se pudo abrir la gestión.");
  close({returnHome:false});
  await home.afterPublication(token.eventId,token.uid,open);
}
// Wait for this draft's outstanding write. Never confirm a different race or overwrite another tab.
async function waitForSavedDesign(token,current){
  state.publishWait=token;
  refreshPublicationAvailability();
  const check=()=>{
    if(!current()||state.publishWait!==token||state.busy||!printEditable())throw new Error("La carrera o la pantalla ha cambiado.");
    if(!navigator.onLine)throw new Error("Sin conexión. Recupera Internet antes de publicar.");
    if(localStorage.getItem(recoveryKey54())!==seenCopy60)throw new Error("Hay otra copia de la carrera. Revisa la otra ventana antes de publicar.");
  };
  try{
    check();
    const previous=activeMetadataSave;
    const previousCopy=seenCopy60;
    if(previous)await previous;
    check();
    if(state.saveTone==="conflict")throw new Error("Pulsa Comparar versiones en la parte superior antes de publicar.");
    if(!previous||idle89||seenCopy60!==previousCopy){
      if(idle89||seenCopy60||designSignature60()!==initialDesign60){
        clearTimeout(idle89);idle89=0;
        clearTimeout(checkpointTimer);
        if(!retainDesign54())throw new Error("No se pudo guardar en el dispositivo. Revisa el almacenamiento.");
        clearTimeout(idle89);idle89=0;
        applyLegacyBasics();
        globalThis.MILITOPO_BUILDER_SAVE_BASICS?.();
        check();
        await syncCurrentDraftMetadata();
      }
    }
    check();
    if(state.saveTone==="conflict")throw new Error("Pulsa Comparar versiones antes de publicar.");
    if(seenCopy60||idle89||state.metadataSyncBusy||designSignature60()!==initialDesign60){
      throw new Error(state.localSaveMessage||"Aún hay cambios sin guardar. Reintenta la publicación.");
    }
  }finally{
    if(state.publishWait===token)state.publishWait=null;
    refreshPublicationAvailability();
  }
}
async function publishRace(){
  if(state.publishing||waitingForSave()||state.busy)return;
  if(!preflightReady()){notify("Completa el Preflight antes de publicar.");return}
  if(!navigator.onLine){notify("Necesitas conexión para publicar la carrera.");return}
  const token=publicationToken(),current=()=>publicationIsCurrent(token);
  if(!current()){notify("Carga la carrera y verifica tu sesión antes de publicar.");return}
  if(!["draft","prepared"].includes(lifecycleStatus())){notify("El estado actual no permite publicar esta carrera.");return}
  const refresh=globalThis.MILITOPO_V2_EVENT_LIFECYCLE_REFRESH,advance=globalThis.MILITOPO_V2_EVENT_LIFECYCLE_ADVANCE;
  if(typeof refresh!=="function"||typeof advance!=="function"){notify("Ciclo de vida no disponible.");return}
  // Lock before confirmation; all later work stays bound to this race/account/view.
  state.publicationError=null;
  try{
    await waitForSavedDesign(token,current);
    if(!current()||state.busy)return;
    if(!navigator.onLine||!printEditable()||!preflightReady())throw new Error(publicationAvailability());
  }catch(error){
    if(current()){
      const message="No se ha publicado. "+error.message;
      state.publicationError={token,message};
      refreshPublicationAvailability();
      showCenterNotice("PUBLICACIÓN EN PAUSA",message,{kind:"error",autoClose:4500});
    }
    return;
  }
  state.publishing=true;footer();refreshPublicationAvailability();
  let publicationNotice=null,confirmedPublication=false;
  const ensureCurrent=()=>{
    if(!current())throw new Error("La carrera, la sesión o la vista ha cambiado. Revisa el estado antes de volver a publicar.");
    if(!navigator.onLine)throw new Error("Sin conexión. Recupera Internet y comprueba el estado antes de reintentar.");
  };
  try{
    if(typeof globalThis.MILITOPO_CONFIRM!=="function")throw new Error("La confirmación no está disponible. Vuelve a intentarlo cuando termine la carga.");
    const ok=await globalThis.MILITOPO_CONFIRM(
      (pdfWarning(pdfCoverage())?pdfWarning(pdfCoverage())+"\n\n":"")+"¿Seguro que quieres PUBLICAR esta carrera?\n\nAl publicarla quedarán bloqueadas las balizas, controles, recorridos, itinerarios, el plano y la configuración de diseño. No podrás modificarlos en esta carrera; para otro diseño tendrás que crear un nuevo BORRADOR reutilizándola.\n\nNo se iniciará el seguimiento en directo.",
      {title:"PUBLICACIÓN DEFINITIVA · BLOQUEO DE DISEÑO",confirmText:"SÍ, PUBLICAR Y BLOQUEAR",danger:true}
    );
    if(!ok)return;
    ensureCurrent();
    publicationNotice=showCenterNotice("PUBLICANDO CARRERA", "Esperando la confirmación de Firebase. Mantén esta pantalla abierta.", {busy:true,autoClose:0,icon:"militopo"});
    if(!preflightReady())throw new Error("El diseño ha cambiado. Revisa los requisitos pendientes.");
    if(!await refresh())throw new Error("No se pudo comprobar el estado de la carrera. No se ha continuado la publicación.");
    ensureCurrent();
    let status=lifecycleStatus();
    if(status!=="published"){
      if(!["draft","prepared"].includes(status))throw new Error(`El estado ha cambiado a ${lifecycleLabel(status)}.`);
      applyLegacyBasics();r2()?.configureManualRoutes?.(routeTargetCount(),controlsPerRoute());
      try{bridge()?.event?.saveRules?.()}catch(_){}
      ensureCurrent();
      // Recheck the revision after consent with the same guarded writer as autosave.
      const unchanged=()=>current()&&navigator.onLine&&!localStorage.getItem(recoveryKey54());
      let write;
      if(!await syncMetadata(token.eventId,0,unchanged,fields=>{write={...fields,current:unchanged}})||!write)
        throw new Error("No se pudieron confirmar los datos. Revisa la conexión antes de reintentar.");
      const saved=await confirmCloudStructure(token.eventId,unchanged,write);
      if(!saved.ok){
        const [message,tone]=syncFailure89(saved.error);
        draftSaveStatus(message,false,tone);
        throw new Error(tone==="conflict"?"Hay otra versión. Pulsa Comparar versiones antes de publicar.":message);
      }
      ensureCurrent();
      // At most draft -> prepared -> published. Never advance blindly or start LIVE.
      for(let step=0;step<2;step++){
        if(!await refresh())throw new Error("No se pudo actualizar el estado de la carrera.");
        ensureCurrent();status=lifecycleStatus();
        if(status==="published")break;
        if(!["draft","prepared"].includes(status))throw new Error(`El estado ha cambiado a ${lifecycleLabel(status)}.`);
        const result=await advance({publicationOnly:true,publishConsentConfirmed:true,eventId:token.eventId,expectedFrom:status});
        ensureCurrent();
        if(result?.ok!==true)throw new Error(result?.error||"No se recibió confirmación del cambio de estado. Actualiza la aplicación antes de reintentar.");
        // Esperar la confirmación oficial antes de intentar otra transición; evita
        // exigir otro clic por una lectura/repaint tardío tras PREPARADO.
        let confirmed="";
        for(let confirmation=0;confirmation<5;confirmation++){
          if(confirmation)await new Promise(resolve=>setTimeout(resolve,300*confirmation));
          ensureCurrent();
          if(await refresh()){ensureCurrent();confirmed=lifecycleStatus();if(confirmed!==status)break;}
        }
        if(!confirmed||confirmed===status)throw new Error("No se ha confirmado el cambio en Firebase. Comprueba el estado de esta carrera antes de reintentar.");
        status=confirmed;
        if(status==="published")break;
      }
    }
    if(status!=="published")throw new Error(`No se completó la publicación · estado ${lifecycleLabel(status)}`);
    renderKeepScroll();
    confirmedPublication=true;
  }catch(error){
    console.error("[MILITOPO Premium Builder] publicar",error);
    if(current()){
      const message=`Publicación no confirmada: ${error?.message||error}`;
      state.publicationError={token,message};
      showCenterNotice("PUBLICACIÓN NO CONFIRMADA", message, {kind:"error",autoClose:6000,icon:"militopo"});
    }
  }finally{
    publicationNotice?.remove();
    state.publishing=false;if(current())footer();
    // Do not rebuild another race's form or move its scroll position.
    refreshPublicationAvailability();
  }
  // Un problema al cargar la ayuda no cambia el resultado de la publicación.
  if(confirmedPublication){
    try{await offerFieldHelp(token);}
    catch(error){
      if(current())showCenterNotice("CARRERA PUBLICADA","Abre Montaje y recogida desde Gestionar carrera.",{autoClose:6000,icon:"militopo"});
    }
  }
}
// Guardar incluso la edición intermedia del recorrido/itinerario, sin inventar
// un recorrido oficial hasta pulsar GUARDAR RECORRIDO / GUARDAR ITINERARIO.
function preservePendingEditor(){
  if(!state.draft||!state.selectedRouteId)return;
  const id=state.selectedRouteId;
  if(!mixedMode()&&state.step===6&&Array.isArray(state.routeDraftControls)){
    const saved=routeDetails(id)?.controls||[];
    const drafts=state.draft.pendingRouteEditors||{};
    if(!sameControls(saved,state.routeDraftControls)){
      drafts[id]={id,controls:[...state.routeDraftControls]};
    }else{
      delete drafts[id];
    }
    state.draft.pendingRouteEditors=drafts;
    if(state.draft.pendingRouteEditor?.id===id)delete state.draft.pendingRouteEditor;
  }
  if(state.step===7&&!freeOrder()&&Array.isArray(state.itineraryDraftPoints)){
    const drafts=state.draft.pendingItineraryEditors||{};
    if(state.itineraryDirty){
      drafts[id]={id,points:state.itineraryDraftPoints.map(p=>({lat:Number(p.lat),lon:Number(p.lon),anchorId:p.anchorId||null}))};
    }else{
      delete drafts[id];
    }
    state.draft.pendingItineraryEditors=drafts;
    if(state.draft.pendingItineraryEditor?.id===id)delete state.draft.pendingItineraryEditor;
  }
  saveDraft();
}
// F2.27 · Guardar y salir debe comprobar también el escritor C2 de balizas y
// recorridos, no solo los metadatos. No convierte ediciones sin GUARDAR en
// diseños oficiales: esas siguen protegidas localmente.
function confirmCloudStructure(eventId,isCurrent,write){
  return new Promise(resolve=>{
    const requestId=`f227-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let settled=false;
    let timer=null;
    const finish=(ok,error="")=>{if(settled)return;settled=true;clearTimeout(timer);globalThis.removeEventListener("militopo:v2-orientation-structure-save-result",onResult);resolve({ok:ok===true,error:String(error||"")})};
    const onResult=e=>{
      const d=e.detail||{};
      if(d.requestId!==requestId||d.eventId!==eventId)return;
      finish(d.ok===true&&isCurrent(),d.error);
    };
    globalThis.addEventListener("militopo:v2-orientation-structure-save-result",onResult);
    timer=setTimeout(()=>finish(false,"Sin confirmación de Firestore"),25000);
    if(!isCurrent()||globalThis.MILITOPO_REQUEST_DRAFT_SYNC?.(requestId,eventId,write)!==true)finish(false,"El contexto de la carrera cambió");
  });
}
// F2.25 · Guardar y salir de cualquier paso, sin validar requisitos de publicación.
// La copia local siempre se conserva; solo confirmar guardado en la nube tras respuesta de Firestore.
function recoveryKey54(){
  return "mt54:pending:"+encodeURIComponent(currentDraftOwner())+":"+encodeURIComponent(state.eventId);
}
function retainDesign54(){
  if(!state.eventId||!canManage()||state.draftOwnerUid!==currentDraftOwner()||!saveDraft())return false;
  try{
    const design=r2()?.pendingDesign54(state.eventId);
    if(!design)return false;
    const draft=JSON.parse(localStorage.getItem(draftStorageKey()));
    if(!draftBelongsToCurrent(draft))return false;
    const key=recoveryKey54(),raw=JSON.stringify({eventId:state.eventId,draft,design,saved:Date.now()});
    // Otra ventana puede haber guardado esta carrera. No sustituir su copia.
    if(localStorage.getItem(key)!==seenCopy60)return false;
    localStorage.setItem(key,raw);
    if(localStorage.getItem(key)!==raw)return false;
    seenCopy60=raw;
    return true;
  }catch{return false}
}
function restoreDesign54(){
  if(!state.eventId||!["draft","prepared"].includes(lifecycleStatus()))return false;
  try{
    const pending=JSON.parse(localStorage.getItem(recoveryKey54()));
    if(!pending)return false;
    if(pending.eventId!==state.eventId||!draftBelongsToCurrent(pending.draft)||
       !r2()?.restoreDesign54(state.eventId,pending.design))throw Error();
    // La ficha por ID puede ser más reciente que el último cambio de paso.
    const latest=JSON.parse(localStorage.getItem(draftStorageKey())||"null");
    Object.assign(state.draft,pending.draft,draftBelongsToCurrent(latest)?latest:{});
    return true;
  }catch{return null}
}
let retryExit55=null,cancelExit60=null;
function stopExit60(){cancelExit60?.()}
function wakeExit60(){
  if(!state.opened&&navigator.onLine&&retryExit55)void retryExit55();
}
async function finishExit55(reviewing=false){
  if(!retainDesign54()){
    try{
      if(localStorage.getItem(recoveryKey54())!==seenCopy60){
        draftSaveStatus("Hay otra copia en este dispositivo",true);
        notify("Otra ventana ha guardado cambios. Revisa esa copia antes de continuar.");return false;
      }
    }catch{}
    draftSaveStatus("No se pudo guardar en este dispositivo",true);
    notify("Revisa el espacio disponible. Conserva abierto el asistente.");return false;
  }
  stopExit60();
  const key=recoveryKey54(),raw=localStorage.getItem(key),draft=state.draft,id=state.eventId;
  let cancelled=false;const ownerRole=role();
  const uid=state.draftOwnerUid,revision=JSON.stringify(draft);
  const design=JSON.stringify(r2()?.pendingDesign54(id));
  let detached=false,working=false,done=false,timer,attempt=0;
  const valid=()=>{
    try{
      return !cancelled&&!done&&ownerRole===role()&&(state.auth||globalThis.MILITOPO_V2_AUTH)?.emailVerified&&canManage()&&currentDraftOwner()===uid&&state.draftOwnerUid===uid&&
        state.draft===draft&&state.eventId===id&&String(bridge()?.shell?.current?.().eventId||"")===id&&
        ["draft","prepared"].includes(lifecycleStatus())&&localStorage.getItem(key)===raw&&
        JSON.stringify(draft)===revision&&JSON.stringify(r2()?.pendingDesign54(id))===design;
    }catch{return false}
  };
  const refresh=()=>premium.get("organizer-home")?.onDraftSaved?.({eventId:id,eventName:String(draft.name||"").trim(),courseFormat:draft.courseFormat,punchMethod:draft.punchMethod});
  const stop=()=>{clearTimeout(timer);if(retryExit55===retry){retryExit55=null;cancelExit60=null}};
  const later=()=>{
    if(!valid()){stop();return}
    if(navigator.onLine&&attempt<2)timer=setTimeout(retry,[5000,20000][attempt++]);
  };
  const retry=async()=>{
    if(!valid()){stop();return false}
    if(working||!navigator.onLine)return false;
    working=true;
    clearTimeout(timer);
    try{
      let write;
      const ready=await syncMetadata(id,0,valid,fields=>{write={...fields,current:valid}});
      if(!ready||!write||!valid()){
        if(validMetadataDates(draft))later();else stop();
        return false;
      }
      const result=await confirmCloudStructure(id,valid,write);
      if(!valid())return false;
      if(result.ok){
        localStorage.removeItem(key);seenCopy60=null;done=true;stop();
        if(detached)refresh();
        return true;
      }
      if(/conflicto|cambiaron en la nube/i.test(result.error)){
        stop();
        if(detached)premium.get("organizer-home")?.refresh?.();
        if(reviewing&&state.opened&&!detached){
          const saved=await review55(valid,write);
          if(saved){done=true;refresh()}
          else if(state.opened)draftSaveStatus(syncFailure89(result.error)[0],false,"conflict");
          return saved;
        }
      }else if(/permiso|permission|propietario|editable|denied/i.test(result.error))stop();
      else later();
    }catch(e){later();console.warn("[MILITOPO] Borrador pendiente",e?.code||"sin confirmar")}
    finally{working=false}
    return false;
  };
  retryExit55=retry;
  cancelExit60=()=>{cancelled=true;stop()};
  const task=retry();
  let deadline;
  if(reviewing)await task;
  else await Promise.race([task,new Promise(resolve=>{deadline=setTimeout(resolve,1500)})]).finally(()=>clearTimeout(deadline));
  if(!state.opened)return true;
  if(!done&&!valid()){
    stop();draftSaveStatus("Hay cambios nuevos. Vuelve a guardar.",false,"pending");return false
  }
  if(reviewing&&!done){notify("Tu borrador sigue en este dispositivo.");return false}
  detached=true;
  close();
  refresh();
  notify(done?(partialEdits(draft)?"Guardado. La parte sin terminar queda en este dispositivo.":"Carrera guardada"):
    "Guardado en este dispositivo · pendiente de sincronizar");
  return true;
}

async function review55(current,write){
  const modal=document.createElement("dialog");
  modal.className="mt-save54";modal.setAttribute("aria-labelledby","mt54-title");
  modal.innerHTML=`<style>
  dialog.mt-save54{width:min(92vw,460px);max-height:85dvh;overflow:auto;box-sizing:border-box;background:linear-gradient(145deg,#223728,#0b1812);color:#faf5e7;padding:22px;border-radius:22px;border:1px solid #9a8b61;font:500 16px/1.45 system-ui}
  .mt-save54::backdrop{background:#010a06c9}
  .mt-save54 h2{color:#fff7e2;font:800 24px/1.18 system-ui;margin:6px 0 15px}
  .mt-save54 p{margin:12px 0;font:500 15px/1.45 system-ui}
  .mt-save54 strong{color:#a1e7ba}
  .mt-save54 button{display:block;width:100%;margin-top:10px;min-height:48px;color:#ffefcf;background:#15291f;border:1px solid #947e52;border-radius:14px;font:700 15px system-ui;padding:10px}
  .mt-save54 button[data-local]{color:#102015;background:linear-gradient(115deg,#ffe4a1,#ecb356)}
  .mt-save54 details{margin:8px 0;overflow-wrap:anywhere}
  .mt-save54 pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;color:#f6ead1}
  </style><strong>MILITOPO · BORRADOR</strong><h2 id="mt54-title">Comparar versiones</h2>
  <div data-review></div><p role="status"></p>
  <button data-compare>Revisar</button><button data-stay>Volver</button>`;
  document.body.append(modal);
  let saving=false;
  const note=modal.querySelector("[role=status]"),compare=modal.querySelector("[data-compare]");
  const closeIfChanged=()=>{if(!current())modal.close()};
  return new Promise(resolve=>{
    const timer=setInterval(closeIfChanged,600);
    const finish=action=>modal.close(action);
    modal.oncancel=e=>{if(saving)e.preventDefault()};
    modal.onclose=()=>{
      clearInterval(timer);modal.remove();
      if(!current()||modal.returnValue!=="saved"){resolve(false);return}
      localStorage.removeItem(recoveryKey54());
      seenCopy60=null;close();notify("Guardado en Firebase");resolve(true);
    };
    modal.querySelector("[data-stay]").onclick=()=>finish("stay");
    if(compare)compare.onclick=async()=>{
      if(saving||!current())return;
      compare.disabled=true;note.textContent="Leyendo versiones…";
      try{
        const review=await globalThis.MILITOPO_COMPARE_STRUCTURE(state.eventId,write);
        if(!current()||!modal.open)return;
        const panel=modal.querySelector("[data-review]");
        panel.replaceChildren();
        for(const row of review.differences){
          const el=document.createElement("details"),label=document.createElement("summary"),body=document.createElement("pre");
          label.textContent=row.id+" · "+(!row.local?"Solo en la nube":!row.cloud?"Solo en el dispositivo":"Diferencias");
          body.textContent=row.text;
          el.append(label,body);panel.append(el);
        }
        note.textContent=review.differences.length?"Abre cada fila para comparar. Reemplazar aplica la configuración, las balizas y los recorridos de este dispositivo, incluidos los cambios y eliminaciones. Se guarda una copia local de los datos de ambas versiones antes de reemplazar.":"Las fichas y recorridos coinciden. Puedes verificar de nuevo el guardado.";
        compare.textContent=review.differences.length?"Reemplazar diseño en la nube":"Verificar y guardar";
        compare.onclick=async()=>{
          if(saving||!current())return;
          if(review.differences.length&&!confirm("¿Sustituir la configuración, las balizas y los recorridos de la nube por los de este dispositivo?"))return;
          saving=true;modal.querySelectorAll("button").forEach(b=>b.disabled=true);
          let limit;try{await Promise.race([review.apply(write),new Promise((_,reject)=>{limit=setTimeout(reject,25000)})]);finish("saved")}
          catch{note.textContent="No se confirmó el reemplazo. Guarda otra vez para comparar de nuevo.";compare.remove()}
          finally{clearTimeout(limit);saving=false;modal.querySelectorAll("button").forEach(b=>b.disabled=false)}
        };
      }catch{note.textContent="No se pudo completar la comparación. Revisa la conexión y vuelve a intentarlo."}
      finally{compare.disabled=false}
    };
    modal.showModal();compare.click();
  });
}

async function saveAndExit(reviewing=false){
  if(state.busy||state.publishing||!state.opened)return false;
  if(state.mode==="create"&&state.freshPristine&&hasRecoverableDraft()){close();notify("Se conserva el borrador anterior. No has empezado a editar uno nuevo.");return true;}
  syncInputs();preservePendingEditor();
  if(!saveDraft()){
    notify("Safari no ha podido guardar el borrador en este dispositivo. No cierres todavía.");return false;
  }
  state.busy=true;footer();
  try{
    const editable=["draft","prepared"].includes(lifecycleStatus());
    if(state.eventId&&!editable){notify("Esta carrera ya no es editable. No se han guardado modificaciones.");return false;}
    if(state.eventId&&String(bridge()?.shell?.current?.().eventId||"")!==state.eventId){
      notify("La carrera seleccionada ha cambiado. Vuelve a abrir el diseño correcto antes de guardar.");return false;
    }
    if(state.eventId&&String(state.draft.name||"").trim().length<3){
      if(!retainDesign54()){notify("No se pudo guardar en el dispositivo. Revisa el espacio disponible.");return false}
      close();notify("Guardado aquí. Completa el nombre para sincronizar.");return true;
    }
    // Antes de existir un ID, la preparación puede estar incompleta: conservar localmente.
    if(!state.eventId){
      if(!navigator.onLine||String(state.draft.name||"").trim().length<3){
        close();notify("Borrador local guardado. Para guardarlo en Mis carreras, pon un nombre y conecta Internet.");return true;
      }
      applyLegacyBasics();
      // ensureEventForControls gestiona su propio bloqueo para evitar dos creaciones.
      state.busy=false;
      const created=await ensureEventForControls(true);
      state.busy=true;
      if(!created){
        if(!state.eventId&&canManage()&&state.draftOwnerUid===currentDraftOwner()&&saveDraft()&&hasRecoverableDraft()){
          close();notify("Borrador guardado en este dispositivo.");return true;
        }
        notify("No se pudo confirmar la copia. Conserva abierto el asistente.");return false;
      }
    }
    const eventId=String(state.eventId||"").trim();
    if(!eventId){notify("No se ha confirmado un ID de carrera. Conservamos el borrador local.");return false;}
    applyLegacyBasics();
    // Guardado de cabecera del motor existente, sin modificar la geometría ni navegar.
    if(globalThis.MILITOPO_BUILDER_SAVE_BASICS?.()===false){notify("No se pudo conservar la cabecera local. Revisa el espacio de Safari.");return false;}
    // No llamar a saveRules: ese botón histórico cambia de paso y puede alterar recorridos.
    return await finishExit55(reviewing);
  }catch(error){
    console.error("[MILITOPO F2.25] guardar y salir",error);
    if(state.opened)draftSaveStatus("No se confirmó el guardado en la nube",false,"failed");
    notify("No se pudo confirmar el guardado. Los cambios locales se conservan; inténtalo de nuevo.");
    return false;
  }finally{state.busy=false;if(state.opened)footer();}
}
async function finishBase(){for(let i=0;i<8;i++){const err=validateStep(i);if(err){state.step=i;render();notify(err);return}}if(state.busy)return;state.busy=true;footer();try{const id=String(state.eventId||bridge()?.shell?.current?.().eventId||"").trim();if(!id){notify("No hay un borrador cargado.");return}applyLegacyBasics();r2()?.configureManualRoutes?.(routeTargetCount(),controlsPerRoute());applySelectedPlan();const ok=await syncMetadata(id);if(!saveDraft()){notify("No se pudo conservar el borrador local. Mantén esta pantalla abierta.");return}close();setTimeout(()=>{notify(ok?"Diseño Premium guardado correctamente.":"Diseño guardado en el dispositivo. Se sincronizará cuando vuelva la conexión.");globalThis.dispatchEvent(new CustomEvent("militopo:premium-builder-p2c-complete",{detail:{eventId:id}}))},120)}finally{state.busy=false;if(state.opened)footer()}}

async function onInput(event){
  const target=event?.target;
  if(target)state.freshPristine=false;
  if(target?.dataset?.score){
    if(!printEditable())return;
    const cfg=scoreConfig(),{score}=target.dataset;
    const n=target.value===""?"":Number(target.value);
    if(score==="tie")cfg.tie=target.value;
    else if(["minutes","penalty"].includes(score))cfg[score]=n;
    state.blockerMessage=scoreProblem(state.step);saveDraft();footer();return;
  }
  if(target?.id==="mpbCourseFormat" && printEditable()){
    const wasMixed=mixedMode();
    state.draft.courseFormat=["free","score","mixed"].includes(target.value)?target.value:"linear";
    if(wasMixed!==mixedMode()){
      loadRouteDraft(state.selectedRouteId);
    }

    saveDraft();render();return;
  }
  if(target?.id==="mpbPunchMethod" && printEditable()){
    state.draft.punchMethod=target.value==="classic"?"classic":"mobile";saveDraft();return;
  }
  if(target?.id==="mpbTotalControls"){
    if(event.type!=="change" || !printEditable())return;
    const count=target.valueAsNumber,old=state.draft.controlCount;
    if(!Number.isInteger(count)||count<1||count>80){target.value=old;notify("Introduce entre 1 y 80 balizas.");return;}
    if(state.eventId && count!==old){
      const removed=(snapshot()?.controls||[]).filter(p=>Number(p.id.slice(1))>count);
      if(removed.some(p=>pointPlaced(p)||p.desc||state.draft.classicPunches?.[p.id]||state.draft.scoreRules?.points?.[p.id]) && !window.confirm("Se quitarán las últimas "+removed.length+" balizas de este diseño. ¿Continuar?")){target.value=old;return;}
      if(!r2()?.configureControls?.(count)){target.value=old;return;}
      for(const p of removed){
        delete state.draft.classicPunches?.[p.id];
        delete state.draft.scoreRules?.points?.[p.id];
      }
    }
    state.draft.controlCount=count;state.draft.controlsPerRoute=Math.min(count,state.draft.controlsPerRoute);saveDraft();footer();return;
  }
  if(target?.id==="mpbContourInterval"){
    if(event.type!=="change" || !printEditable())return;
    const source=globalThis.MILITOPO_PRINT_SETTINGS.contourSourceKey(state.draft.mapLayer,state.draft.customMapId);
    if(!source)return;
    const metres=target.valueAsNumber;
    if(target.validity.badInput || (target.value!=="" && !(metres>0))){
      notify("Introduce una equidistancia mayor que cero.");
      target.value=state.draft.planContourLegend?.source===source?state.draft.planContourLegend.metres:"";
      return;
    }
    state.draft.planContourLegend=target.value===""?null:{source,metres};
    applyPrintSettings();saveDraft();return;
  }
  if(target?.id==="mpbPrintScale"){
    if(event.type!=="change")return;
    if(!printEditable()){notify("El diseño publicado está bloqueado.");return}
    state.draft.planScale=Number(target.value)===7500?7500:10000;
    target.value=String(state.draft.planScale);
    applyPrintSettings();saveDraft();renderPrintFrame();if(inPdf()&&state.planMap)fitPrintFrame(state.planMap);footer();return;
  }
  if(target?.id==="mpbAtakFile"&&event.type==="change"){const file=target.files?.[0];await readAtakFile(file);target.value="";return}
  if(target?.id==="mpbRouteCount"){if(event?.type==="change")await handleRouteCountChange(target.value);return}
  if(target?.id==="mpbLocationSearch"&&event?.type==="input"){cancelLocationSearch();state.draft.locationName=String(target.value||"").trimStart();state.draft.lat="";state.draft.lon="";state.locationResults=[];saveDraft();state.blockerMessage="";
    $(".mpb-location-results",state.root)?.remove();
    const status=$(".mpb-location-status > span",state.root),name=$("[data-mpb-location-name]",state.root);
    if(status)status.textContent="SELECCIONA UNA UBICACIÓN";
    if(name)name.textContent=state.draft.locationName||"Busca un lugar";
    footer();return}
  if(event.type==="change" && target?.dataset?.mpbIofField==="f"){
    const id=target.dataset.mpbIofPoint, kind=target.value, api=r2();
    const model=api?.getIofModel(id);
    if(model?.options.f.some(option=>option.value===kind && option.manual)){
      target.value=model.description.f;
      api.editIofDimension(id,kind);
      return;
    }
  }
  if(event.type==="input"&&target?.dataset?.mpbIofField==="text"){
    const card=target.closest(".io53-card.is-complete");
    if(card){
      const changed=target.value!==target.defaultValue;
      card.querySelector(".io53-state").textContent=changed?"Por confirmar":"✓ Confirmada";
      card.classList.toggle("io53-editing",changed);
      const full=card.querySelector(".io53-done");
      if(full)full.hidden=changed;
    }
    return;
  }
  if(target?.matches?.("[data-mpb-iof-field]")&&event.type==="change"){
    const id=target.dataset.mpbIofPoint,key=target.dataset.mpbIofField;
    const result=iofMutation(()=>r2()?.updateIof?.(id,key,target.value));
    if(!result?.ok){notify(result?.error||"No se pudo actualizar la descripción IOF.");refreshControlsUi();return}
    // Al cerrar el teclado de iOS, conservar el botón que está recibiendo el toque.
    if(key==="text"){
      const panel=target.closest("[data-mpb-controls-panel]"),card=target.closest(".io53-card");
      const fresh=document.createElement("template");
      fresh.innerHTML=controlsPanelHtml();
      const other=fresh.content;
      for(const selector of [".io53-count",".io53-meter",".io53-head",".io53-hint"]){
        const replacement=other.querySelector(selector);
        if(replacement)panel.querySelector(selector)?.replaceWith(replacement);
      }
      const chip=panel.querySelector(".io53-strip .is-selected"),updated=other.querySelector(".io53-strip .is-selected");
      if(chip&&updated){chip.className=updated.className;chip.setAttribute("aria-label",updated.getAttribute("aria-label"));chip.innerHTML=updated.innerHTML}
      card.querySelector(".io53-read")?.remove();
      const read=other.querySelector(".io53-read");
      if(read)target.parentElement.before(read);
      if(card.classList.contains("is-complete")&&!result.model.complete){
        card.className=other.querySelector(".io53-card").className;
        card.querySelector(".io53-actions").replaceWith(other.querySelector(".io53-actions"));
        card.querySelector(".io53-done")?.remove();
      }
      state.blockerMessage="";footer();
    }else{
      const scroller=$("[data-mpb-body]",state.root),offset=scroller.scrollTop;
      refreshControlsUi();
      scroller.scrollTop=offset;
      if(matchMedia("(pointer:fine)").matches)state.root.querySelector(`[data-mpb-iof-field="${key}"]`)?.focus({preventScroll:true});
    }
    return;
  }
  if(target?.id==="mpbCustomMapLibrary"&&event.type==="change"){selectCustomMap(target.value);return}
  syncInputs();state.blockerMessage="";footer();
  if(state.step===3&&(target?.id==="mpbStart"||target?.id==="mpbEnd")){
    const preview=state.root.querySelectorAll(".mpb-schedule-preview strong");
    if(preview.length===2){preview[0].textContent=fmtDate(state.draft.startAt);preview[1].textContent=fmtDate(state.draft.endAt)}
    return;
  }
  if(event?.type==="change"&&state.step===6&&target?.id==="mpbControlsPerRoute"){preservePendingEditor();r2()?.configureManualRoutes?.(routeTargetCount(),controlsPerRoute());ensureRouteSelection();renderKeepScroll()}
}
async function onClick(e){
  const help=e.target.closest("[data-mpb-guide]");if(help){await builderHelp(help);return}
  const t=e.target.closest("button,a");if(!t)return;
  if(state.routeBusy&&state.step===6)return;
  if(t.matches("[data-score-workshop]")){openScoreWorkshop();return;}
  if(t.matches("[data-punch-workshop]")){
    const draft=state.draft;
    const valid=()=>state.opened && state.step===5 && state.draft===draft && canManage() && state.draftOwnerUid===currentDraftOwner();
    try{
      const {openPunchWorkshop}=await import("./punch-workshop.js?v=2.1.10");
      if(!valid())return;
      const controls=(snapshot()?.controls || []).map(p=>p.id);
      if(!controls.length){notify("Crea primero las balizas de este diseño.");return;}
      openPunchWorkshop({controls,assigned:draft.classicPunches,editable:printEditable(),save:pins=>{
        if(!valid() || !printEditable())return false;
        return saveAssignment(draft,"classicPunches",pins);
      }});
    }catch(error){notify("No se pudo abrir el catálogo de pinzas.");console.warn(error);}
    return;
  }
  if(t.matches("[data-edit-plan-mask]")){
    const draft = state.draft;
    const valid = () => state.opened && inPdf() && state.draft === draft &&
      state.draftOwnerUid === currentDraftOwner() && canManage() && !maskEditorBlocker();
    if (!valid() || maskDialog?.open) return;
    if (!globalThis.L) { notify("El mapa todavía no está disponible."); return; }
    try {
      const {openMaskEditor} = await import("./plan-mask-editor.js?v=2.1.90");
      if (!valid() || maskDialog?.open) return;
      maskDialog = openMaskEditor({
        center:state.planMap?.getCenter() || [Number(draft.mapCenterLat), Number(draft.mapCenterLon)],
        zoom:state.planMap?.getZoom() ?? (Number(draft.mapZoom) || 13),
        paintOrientation, value:draft.planMask, layer:previewLayer(), bounds:printGeometry()?.bounds,
        controls:controlOrder().filter(pointPlaced).map(p=>({id:p.id,lat:Number(p.lat),lng:Number(p.lon)})),
        save(mask) {
          if (!valid()) return false;
          const previous = draft.planMask;
          draft.planMask = mask;
          const pristine = state.freshPristine;
          state.freshPristine = false;
          if (!saveDraft()) {draft.planMask=previous;state.freshPristine=pristine;return false;}
          applyPrintSettings();checkpoint86();
          return true;
        }
      });
    } catch (error) {console.warn("[MILITOPO] Editor del plano",error);notify("No se pudo abrir el editor de visibilidad.");}
    return;
  }
  if(t.matches("[data-mpb-measure]")){
    const id=t.dataset.mpbMeasure, api=r2();
    api.editIofDimension(id,api.getIofModel(id).dimension);
    return;
  }
  if(t.matches("[data-mpb-restore-local],[data-mpb-layer]"))state.freshPristine=false;
  if(t.matches("[data-mp88-toggle]")){togglePlacementLayers(t.getAttribute("aria-expanded")!=="true");return}
  if(t.matches("[data-mp88-base]")){changePlacementLayer(t.dataset.mp88Base);return}
  if(t.matches("[data-pdf-fit]")){if(state.controlMap)fitPrintFrame(state.controlMap);return}
  if(t.matches("[data-pdf-locate]")){locatePdfPoint(t.dataset.pdfLocate);return}
  if(t.matches("[data-mpb-print-review]")){state.printAdjust=false;showPrintMap();return}
  if(t.matches("[data-fit-points],[data-save-suggestion]")){
    if(!inPdf()||!state.planMap||!printEditable())return;
    state.pendingFrame=globalThis.MILITOPO_PRINT_SETTINGS.geometry({...printSettings(),pdfPlanCenterManual:null},printPoints()).center;
    state.printAdjust=true;
    if(t.matches("[data-fit-points]")){showPrintMap();footer();return}
  }
  if(t.matches("[data-mpb-print-adjust],[data-accept-frame],[data-save-suggestion]")){
    if(!printEditable()||!state.planMap)return;
    if(!state.printAdjust){
      const center=state.planMap.getCenter().wrap();
      state.pendingFrame=state.draft.pdfPlanCenterManual||printGeometry()?.center||{lat:center.lat,lon:center.lng};
      state.printAdjust=true;showPrintMap();
    }else{
      const previous=state.draft.pdfPlanCenterManual;
      state.draft.pdfPlanCenterManual=state.pendingFrame;
      state.freshPristine=false;
      if(!saveDraft()){state.draft.pdfPlanCenterManual=previous;notify("No se pudo guardar el encuadre.");return}
      if(!validWorkCenter()||!state.draft.mapAreaConfirmed){
        setWorkCenter(state.pendingFrame.lat,state.pendingFrame.lon,state.planMap.getZoom(),true);
      }
      state.printAdjust=false;applyPrintSettings();renderPrintFrame();fitPrintFrame(state.planMap);checkpoint86();
    }
    footer();return;
  }
  if(t.matches("[data-frame-cancel]")){state.printAdjust=false;renderPrintFrame();fitPrintFrame(state.planMap);footer();return}
  if(waitingForSave()&&t.matches("[data-mpb-save-exit],[data-mpb-back],[data-mpb-jump],[data-retry89]"))state.publishWait=null;
  if(t.matches("[data-retry89]")){
    if(state.saveTone==="conflict"){
      if(!navigator.onLine){notify("Conéctate para comparar. Tu copia sigue en este dispositivo.");return}
      clearTimeout(checkpointTimer);clearTimeout(idle89);idle89=0;
      await saveAndExit(true);
    }else checkpoint86(0);
    return
  }
  if(t.matches("[data-mpb-save-exit]")){await saveAndExit(state.saveTone==="conflict");return}
  if((state.busy||state.publishing)&&t.matches("[data-mpb-next],[data-mpb-back],[data-mpb-jump],[data-mpb-publish-shortcut]"))return;
  if(t.matches("[data-mpb-publish-shortcut]")){
    const pending=preflightItems().find(item=>!item.ok);
    if(pending){await jump(pending.step,pending.label);return}
    const publish=state.root.querySelector("[data-mpb-publish]");
    publish?.focus({preventScroll:true});
    publish?.scrollIntoView?.({behavior:guideMotion(),block:"center"});return
  }if(t.matches("[data-mpb-next]")){await next();return}if(t.matches("[data-mpb-back]")){back();return}if(t.matches("[data-mpb-jump]")){if(t.getAttribute("aria-current")!=="step")await jump(t.dataset.mpbJump,t.dataset.mpbCorrect);return}
  if(t.matches("[data-mpb-precision-open]")){openPrecisionPicker();return}if(t.matches("[data-mpb-precision-cancel]")){closePrecisionPicker();return}if(t.matches("[data-mpb-precision-confirm]")){confirmPrecisionPicker();return}
  if(t.matches("[data-mpb-restore-local]")){state.draft=readDraft();state.freshPristine=false;restorePosition();render();notify("Borrador local recuperado.");return}if(t.matches("[data-see-frame]")){showPrintMap();return}
  if(t.matches("[data-mpb-layer]")){if(t.dataset.mpbLayer==="custom")mapLibrary();else chooseLayer(t.dataset.mpbLayer);return}if(t.matches("[data-mpb-import-plan]")){importPlan();return}if(t.matches("[data-mpb-map-geolocate]")){geolocateWorkArea();return}if(t.matches("[data-mpb-location-search]")){await searchLocation();return}if(t.matches("[data-mpb-location-result]")){selectLocationResult(t.dataset.mpbLocationResult);return}if(t.matches("[data-mpb-geolocate]")){geolocate();return}if(t.matches("[data-mpb-use-work-center]")){useWorkCenter();return}
  if(t.matches("[data-mpb-control-method]")){state.controlMethod=t.dataset.mpbControlMethod;state.atakPreview=null;state.atakFileName="";renderKeepScroll();return}
  if(t.matches("[data-mpb-coord-format]")){state.coordFormat=t.dataset.mpbCoordFormat;refreshControlsUi();return}
  if(t.matches("[data-mpb-save-coordinates]")){savePointCoordinates();return}
  if(t.matches("[data-mpb-choose-atak]")){state.root.querySelector("#mpbAtakFile")?.click();return}
  if(t.matches("[data-mpb-apply-atak]")){await applyAtakImport();return}
  if(t.matches("[data-mpb-controls-phase]")){changeControlsPhase(t.dataset.mpbControlsPhase);return}
  if(t.matches("[data-mpb-point]")){if(state.controlsPhase==="iof")browseIof(t.dataset.mpbPoint);else{state.selectedControlId=t.dataset.mpbPoint;refreshControlsUi()}return}if(t.matches("[data-mpb-clear-point]")){clearSelectedControl();return}if(t.matches("[data-mpb-fit-controls]")){fitControls();return}if(t.matches("[data-mpb-iof-save-next]")){saveIofAndNext(t.dataset.mpbIofSaveNext);return}if(t.matches("[data-mpb-iof-pending]")){const id=t.dataset.mpbIofPending,result=iofMutation(()=>r2()?.setIofComplete?.(id,false));if(result?.ok)browseIof(id,"Ficha pendiente de confirmar");else notify(result?.error||"No se pudo actualizar la ficha.");return}
  if(t.matches("[data-mpb-route]")){preservePendingEditor();loadRouteDraft(t.dataset.mpbRoute);renderKeepScroll();return}if(t.matches("[data-mpb-route-control]")){toggleRouteControl(t.dataset.mpbRouteControl);return}if(t.matches("[data-mpb-route-undo]")){undoRouteControl();return}if(t.matches("[data-mpb-route-restore]")){await restoreRouteDraft();return}if(t.matches("[data-mpb-route-clear]")){await clearRouteDraft();return}if(t.matches("[data-mpb-save-route]")){await saveCurrentRoute();return}if(t.matches("[data-mpb-itinerary-route]")){preservePendingEditor();loadItineraryDraft(t.dataset.mpbItineraryRoute);renderKeepScroll();return}if(t.matches("[data-mpb-itinerary-undo]")){undoItineraryVertex();return}if(t.matches("[data-mpb-itinerary-reset]")){await resetItineraryDraft();return}if(t.matches("[data-mpb-itinerary-save]")){saveItinerary();return}if(t.matches("[data-mpb-download-package]")){await downloadOrganizerPackage();return}if(t.matches("[data-mpb-publish]")){await publishRace();return}if(t.matches("[data-mpb-open-live]")){globalThis.MILITOPO_PACKAGE?.openLive();return}if(t.matches("[data-mpb-open-participants]")){close();setTimeout(()=>premium.get("organizer-home")?.showOperations?.(),80);return}if(t.matches("[data-mpb-finish]")){await finishBase();return}
}
let creating86=false,checkpointTimer=0;
async function createNow(){
  if(creating86||state.opened||!canManage()||!currentDraftOwner())return false;
  creating86=true;
  const uid=currentDraftOwner(),previous=bridge()?.shell?.current?.().eventId;
  const controls=[...document.querySelectorAll('[data-mpp-action="create"]:enabled')];
  for(const b of controls)b.disabled=true;
  try{
    if(!navigator.onLine){notify("Conecta internet para abrir una carrera nueva en Mis carreras.");return false}
    const ok=await globalThis.MILITOPO_CREATE_WIZARD?.();
    const id=bridge()?.shell?.current?.().eventId;
    if(!ok||!id||id===previous||!canManage()||uid!==currentDraftOwner())return false;
    if(!open({resumeCurrent:true,eventId:id,newDraft:true,step:0}))return false;
    applyLegacyBasics();
    bridge().event.saveRules();
    rememberDesign60();
    state.headerRetries86=2;checkpoint86(650);
    return true;
  }catch(error){console.warn("Crear borrador",error);notify("No se pudo preparar la carrera. Comprueba el espacio y la conexión.");return false}
  finally{creating86=false;for(const b of controls)b.disabled=false}
}
let idle89=0;
function queueEdits89(delay=1100){
  if(!state.opened||!state.eventId||state.busy||state.hydrating||state.publishing||!printEditable())return;
  const draft=state.draft;
  clearTimeout(idle89);
  idle89=setTimeout(()=>{
    idle89=0;
    if(state.opened&&state.draft===draft&&!state.busy&&!state.publishing)checkpoint86(0);
  },delay);
}
function resumeSync89(){
  if(!state.opened){wakeExit60();return}
  if(navigator.onLine&&(seenCopy60||idle89)&&!state.metadataSyncBusy)queueEdits89(350);
}
function syncFailure89(reason){
  if(/conflicto|cambiaron en la nube/i.test(reason))return ["Las versiones no coinciden. Tu borrador sigue en este dispositivo.","conflict"];
  if(/permiso|permission|propietario|denied|no editable|no está editable/i.test(reason))return ["Guardado local · comprueba el propietario, los permisos y el estado de la carrera.","blocked"];
  if(/sesión|cuenta|unauthenticated/i.test(reason))return ["Guardado local · comprueba la sesión de organizador.","failed"];
  if(!navigator.onLine||/sin conexión/i.test(reason))return ["Sin conexión · guardado aquí. Se reintentará al conectar.","pending"];
  if(/falta confirmar/i.test(reason))return ["Guardado local · Firebase aún no ha confirmado la creación.","failed"];
  if(/sin confirmación|deadline/i.test(reason))return ["Guardado local · Firebase ha tardado demasiado en responder.","failed"];
  if(/resource-exhausted/i.test(reason))return ["Guardado local · límite de Firebase. Inténtalo más tarde.","blocked"];
  if(/invalid-argument/i.test(reason))return ["Guardado local · Firebase no ha aceptado los datos de la carrera.","blocked"];
  return ["Guardado local · sin confirmación de Firebase.","failed"];
}
function checkpoint86(delay=80){
  clearTimeout(idle89);idle89=0;
  clearTimeout(checkpointTimer);
  if(!state.opened||!state.draft||state.hydrating)return;
  if(!saveDraft()){notify("No se pudo guardar en el móvil. No cierres el asistente.");return}
  if(!state.eventId||!printEditable()||state.busy||state.publishing)return;
  const draft=state.draft,id=state.eventId;
  if(bridge()?.shell?.current?.().eventId!==id||currentDraftOwner()!==state.draftOwnerUid)return;
  if(!retainDesign54()){
    draftSaveStatus("Revisa el almacenamiento o la copia de otra ventana antes de salir",true);return;
  }
  clearTimeout(idle89);idle89=0;
  state.headerRetries86=2;
  if(!navigator.onLine)return;
  draftSaveStatus("Guardado en este dispositivo · sincronizando…",false,"working");
  const valid=()=>state.opened&&state.draft===draft&&state.eventId===id&&!state.busy&&!state.publishing&&currentDraftOwner()===state.draftOwnerUid&&printEditable();
  checkpointTimer=setTimeout(async()=>{
    if(!valid())return;
    if(draft.name.trim().length>=3){
      applyLegacyBasics();
      globalThis.MILITOPO_BUILDER_SAVE_BASICS?.();
    }
    if(!valid())return;
    await syncCurrentDraftMetadata();
  },delay);
}
function open(opts={}){clearTimeout(idle89);idle89=0;clearTimeout(checkpointTimer);state.headerRetries86=0;if(!canManage())return false;stopExit60();acceptedCoverage="";pendingCoverage=null;state.locationResults=[];state.importState=null;state.publicationEpoch++;state.printAdjust=false;state.printFocusPending=false;state.draftOwnerUid=String((state.auth||globalThis.MILITOPO_V2_AUTH)?.uid||"");ensure();const ctx=bridge()?.shell?.current?.()||{};if(opts.resumeCurrent&&opts.eventId&&String(opts.eventId)!==String(ctx.eventId||"")){notify("Abre primero la carrera en Mis carreras.");return false}state.mode=opts.resumeCurrent?"resume":"create";state.eventId=state.mode==="resume"?String(opts.eventId||ctx.eventId||"").trim():"";if(state.mode==="resume"&&!state.eventId){notify("Carga una carrera antes de continuar la preparación.");return false}state.freshPristine=Boolean(opts.fresh&&state.mode==="create");state.hydrating=true;state.draft=opts.newDraft?freshDraft():state.mode==="resume"?hydrateExisting(state.eventId):(opts.fresh?freshDraft():readDraft());
  const recovered=restoreDesign54();
  if(recovered===null){state.hydrating=false;notify("No se pudo recuperar el diseño local. Conserva los datos de este dispositivo y revisa la sesión.");return false}
  if(validCoords()&&!String(state.draft.locationName||"").trim()){state.draft.locationName="Punto seleccionado en el mapa";saveDraft()}restorePosition(opts.step);if(recovered)draftSaveStatus("Copia local recuperada · pendiente de sincronizar",false,"pending");state.root.classList.add("is-open");state.root.setAttribute("aria-hidden","false");document.body.classList.add("militopo-premium-builder-open");state.opened=true;try{render();if(state.step===5&&state.controlsPhase==="iof")iofGuide()}finally{state.hydrating=false}rememberDesign60();if(recovered)resumeSync89();return true}
function resumeCurrent(){return open({resumeCurrent:true})}
function close({returnHome=true}={}){clearTimeout(idle89);idle89=0;clearTimeout(checkpointTimer);if(state.opened&&document.getElementById("mtGuide")?.open)document.getElementById("mtGuide").close();pendingCoverage=null;acceptedCoverage="";if(maskDialog?.open)maskDialog.close();maskDialog=null;state.publicationEpoch++;const wasOpen=state.opened;destroyMaps();if(!state.root)return;state.root.classList.remove("is-open");state.root.setAttribute("aria-hidden","true");document.body.classList.remove("militopo-premium-builder-open");state.opened=false;if(returnHome&&wasOpen&&document.body.classList.contains("mor-organizer-shell")){queueMicrotask(()=>premium.get("organizer-home")?.open?.())}}

premium.register("event-builder",Object.freeze({open,createNow,hasRecoverableDraft,resumeCurrent,close,getExportMapLayer,createIgnPreview,
  isOpen:()=>state.opened,getDraft:()=>Object.freeze({...state.draft})}),{version:"r5b-control-placement-utm-atak-20261019",purpose:"guided-controls-placement-map-utm-latlon-atak-then-iof"});
globalThis.addEventListener("militopo:v2-auth-ready",e=>{
  const auth=e.detail||globalThis.MILITOPO_V2_AUTH||null;
  if(auth?.uid!==state.draftOwnerUid||!auth?.emailVerified||auth?.role!==role())stopExit60();
  state.publicationEpoch++;state.auth=auth;
  if(!auth?.emailVerified||!canManage()||currentDraftOwner()!==state.draftOwnerUid)close();
});
globalThis.addEventListener("militopo:v2-orientation-import",e=>{if(!state.opened||!state.draft||state.draftOwnerUid!==currentDraftOwner()||state.step!==2)return;const d=e.detail||{};state.importState={message:d.message||d.stage||"Procesando plano…",state:d.state||"progress"};updateImportStatus();if(d.state==="success"){const c=d.map||runtimeCustomMap();state.draft.mapLayer="custom";state.draft.customMapId=c?.id||"";state.draft.customMapName=c?.name||d.fileName||"Plano propio";state.draft.customMapFormat=c?.format||"";if(c?.bounds&&globalThis.L){delete viewports.plan;const b=L.latLngBounds(c.bounds),m=b.getCenter();setWorkCenter(m.lat,m.lng,14,true)}saveDraft();if(state.opened&&state.step===2)laterInView(render,40)}});
for(const kind of ["militopo:premium-controls-updated","militopo:premium-iof-updated","militopo:r2-route-updated"]){
  globalThis.addEventListener(kind,()=>{
    if(state.opened&&state.step>=5&&designSignature60()!==initialDesign60)queueEdits89();
  });
}
globalThis.addEventListener("militopo:premium-controls-updated",()=>{queueViewRefresh(5,refreshControlsUi)});
globalThis.addEventListener("militopo:premium-iof-updated",()=>{if(!iofWriting)queueViewRefresh(5,refreshControlsUi)});
globalThis.addEventListener("militopo:r2-route-updated",()=>{queueViewRefresh(6,renderKeepScroll)});
let activeMetadataSave=null;
function syncCurrentDraftMetadata(){
  if(activeMetadataSave){state.metadataSyncAgain=true;return activeMetadataSave}
  activeMetadataSave=saveCurrentDraftMetadata().finally(()=>{activeMetadataSave=null});
  return activeMetadataSave;
}
async function saveCurrentDraftMetadata(){
  if(state.busy||state.publishing||!state.opened)return false;
  const copy=seenCopy60;
  try{if(state.eventId&&localStorage.getItem(recoveryKey54())!==copy)return false}catch{return false}
  if(state.metadataSyncBusy){state.metadataSyncAgain=true;return false}
  const eventId=String(state.eventId||""),draft=state.draft,uid=state.draftOwnerUid,epoch=state.publicationEpoch;
  const current=()=>{
    const auth=state.auth||globalThis.MILITOPO_V2_AUTH,ctx=bridge()?.shell?.current?.()||{};
    return Boolean(eventId&&draft&&uid&&auth?.emailVerified&&canManage())&&!state.publishing&&navigator.onLine&&
      state.publicationEpoch===epoch&&state.draft===draft&&String(auth?.uid||"")===uid&&
      String(state.eventId||"")===eventId&&String(ctx.eventId||"")===eventId&&["draft","prepared"].includes(String(ctx.status||"").toLowerCase());
  };
  if(!current()||!state.opened){
    if(state.opened&&!state.busy)draftSaveStatus(navigator.onLine?"Guardado local · comprueba la sesión y la carrera seleccionada.":"Sin conexión · guardado aquí.",false,navigator.onLine?"failed":"pending");
    return false;
  }
  if(!saveDraft())return false;
  state.metadataSyncBusy=true;
  const revision=JSON.stringify(draft),design=designSignature60();
  draftSaveStatus("Sincronizando configuración…",false,"working");
  try{
    // Al reconectar, verificar también la versión antes de reenviar una ficha.
    const valid=()=>current()&&state.opened&&!state.busy&&JSON.stringify(draft)===revision&&designSignature60()===design&&localStorage.getItem(recoveryKey54())===copy;
    let write;
    const ready=await syncMetadata(eventId,0,valid,fields=>{write={...fields,current:valid}});
    if(!validMetadataDates(draft))return false;
    const result=ready&&write&&valid()?await confirmCloudStructure(eventId,valid,write):{ok:false};
    if(!valid())return false;
    const ok=result.ok;
    if(ok){
      if(copy){localStorage.removeItem(recoveryKey54());seenCopy60=null}
      initialDesign60=design;
      draftSaveStatus(partialEdits(draft)?"Guardado en Firebase · edición sin terminar en este dispositivo":"Guardado en Firebase · paso guardado aquí",false,"ok");
      premium.get("organizer-home")?.onDraftSaved?.({eventId,eventName:draft.name,courseFormat:draft.courseFormat,punchMethod:draft.punchMethod});
    }else{
      const [message,tone]=syncFailure89(result.error||"");
      if(tone==="failed"&&state.headerRetries86>0&&copy){
        const wait=state.headerRetries86--===2?1800:5500;
        draftSaveStatus("Guardado local · reintentando sincronización…",false,"pending");
        clearTimeout(checkpointTimer);
        checkpointTimer=setTimeout(()=>{if(valid())void syncCurrentDraftMetadata()},wait);
      }else draftSaveStatus(message,false,tone);
    }
    return ok;
  }catch(error){if(current())draftSaveStatus("Borrador local conservado · no se confirmó la sincronización");console.warn("[MILITOPO Premium Builder] reconexión",error);return false}
  finally{
    state.metadataSyncBusy=false;
    const again=state.metadataSyncAgain||(current()&&(JSON.stringify(draft)!==revision||(seenCopy60&&seenCopy60!==copy)||designSignature60()!==design));
    state.metadataSyncAgain=false;
    if(again&&state.opened&&!state.busy&&!idle89)queueEdits89(400);
  }
}
globalThis.addEventListener("offline",()=>{if(state.opened&&!state.busy&&!state.publishing)preserveBeforeSuspend()});
globalThis.addEventListener("online",resumeSync89);
globalThis.addEventListener("pagehide",preserveBeforeSuspend);
globalThis.addEventListener("pageshow",resumeSync89);
globalThis.addEventListener("storage",e=>{
  if(retryExit55&&(!e.key||e.key===recoveryKey54())&&e.newValue!==seenCopy60)stopExit60();
});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")preserveBeforeSuspend();else resumeSync89()});

["online","offline"].forEach(type=>globalThis.addEventListener(type,refreshPublicationAvailability));

globalThis.addEventListener("militopo:v2-auth-signed-out",()=>{stopExit60();state.auth=null;close()});
globalThis.addEventListener("militopo:v2-cloud-event-applied",e=>{if(e.detail?.ok){stopExit60();state.publicationEpoch++}});
