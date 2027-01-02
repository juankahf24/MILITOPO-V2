// Métricas derivadas en memoria. Nunca se consultan fichajes ni plantillas privadas aquí.
const formats={linear:"Lineal",free:"Orden libre",score:"Score",mixed:"Mixta"};
const methods={mobile:"Móvil · GPS o QR",classic:"Pinzas · Tarjeta"};
const number=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const sum=(rows,key)=>rows.reduce((n,r)=>n+(number(r[key])?r[key]:0),0);
const started=r=>r.status==="finished"||r.status==="incomplete";
const resolved=r=>r.status==="finished";
const percent=(n,d)=>d?Math.round(n*100/d)+" %":"—";
const decimal=n=>n.toLocaleString("es-ES",{maximumFractionDigits:2});
const fmt=r=>Object.hasOwn(formats,r.courseFormat)?r.courseFormat:r.score?"score":"unknown";
// getRunnerHistory devuelve classicOutcome para todas las tarjetas, incluso ausentes.
function method(r){
 if(Object.hasOwn(methods,r.punchMethod))return r.punchMethod;
 if(r.classicOutcome)return "classic";
 return r.classicOutcome===null||number(r.controlGpsLiveCount)||number(r.controlQrCount)||r.trackPointCount>1?"mobile":"unknown";
}
const name=r=>formats[fmt(r)]||"Sin modalidad";
const label=r=>methods[method(r)]||"Fichaje sin indicar";
export const modeText=r=>name(r)+" · "+label(r);
export function modeBadges(r){
 if(!r)return "";
 return `<span class="mt-mode-pair"><span data-format="${fmt(r)}">${name(r)}</span><span data-method="${method(r)}">${label(r)}</span></span>`;
}
const normalize=t=>String(t||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
export function matchesRace(r,query){
 const key=normalize([r.eventId,r.eventName,modeText(r),fmt(r)==="score"?"puntos":"",fmt(r)==="mixed"?"bloques":""].join(" "));
 return normalize(query).split(/\s+/).every(t=>key.includes(t));
}
export function measures(input){
 const rows=input.filter(started),completed=rows.filter(resolved);
 const gps=rows.filter(r=>method(r)!=="classic"&&number(r.trackDistanceM)&&r.trackDistanceM>0);
 const controls=rows.filter(r=>number(r.controlDetectedCount)&&number(r.controlExpectedCount)&&r.controlExpectedCount>0&&r.controlDetectedCount<=r.controlExpectedCount);
 const scores=completed.filter(r=>fmt(r)==="score").map(r=>r.score).filter(s=>s&&number(s.net)&&number(s.maximum)&&s.maximum>0&&s.net<=s.maximum);
 const deductions=scores.filter(s=>number(s.deduction));
 const cards=rows.filter(r=>method(r)==="classic").length;
 const mobile=rows.filter(r=>method(r)==="mobile").length;
 const timed=rows.filter(r=>method(r)==="mobile"&&fmt(r)!=="score"&&number(r.penaltyMs));
 const discards=rows.filter(r=>method(r)==="mobile"&&fmt(r)!=="score"&&number(r.discardedControlCount));
 return {starts:rows.length,finished:completed.length,rate:percent(completed.length,rows.length),cards,mobile,
   gps:gps.length,km:sum(gps,"trackDistanceM")/1000,detected:sum(controls,"controlDetectedCount"),expected:sum(controls,"controlExpectedCount"),
   scores:scores.length,net:sum(scores,"net"),max:sum(scores,"maximum"),deductions:deductions.length,loss:sum(deductions,"deduction"),
   penalty:sum(timed,"penaltyMs"),timed:timed.length,discarded:sum(discards,"discardedControlCount"),discards:discards.length};
}
function rowsByMode(rows){
 const groups=new Map([...Object.keys(formats),"unknown"].map(key=>[key,[]]));
 for(const r of rows)groups.get(fmt(r)).push(r);
 return [...groups].filter(([key,group])=>group.length||key!=="unknown");
}
function statsRow(key,count,right,detail){
 const title=formats[key]||"Sin modalidad";
 return `<div class="mt-mode-stat" data-format="${key}"><div><b>${title}</b><span>${count}</span><strong>${right}</strong></div>${detail?`<small>${detail}</small>`:""}</div>`;
}
function punchCounts(mobile,cards,n){
 return [mobile+" móvil",cards+" con pinzas",n>mobile+cards?(n-mobile-cards)+" sin dato":""].filter(Boolean).join(" · ");
}
export function organizerModes(rows){
 if(!rows.length)return "";
 const count=k=>rows.filter(r=>method(r)===k).length;
 return `<section class="mt-modes"><h3>Carreras por modalidad</h3><p>${punchCounts(count("mobile"),count("classic"),rows.length)}</p>`+
 rowsByMode(rows).map(([k,g])=>{
   const done=g.filter(r=>["finished","archived"].includes(r.status)).length;
   const pending=g.filter(r=>["draft","prepared"].includes(r.status)).length;
   const live=g.filter(r=>r.status==="live").length;
   const published=g.filter(r=>r.status==="published").length;
   const pins=g.filter(r=>method(r)==="classic").length;
   const phones=g.filter(r=>method(r)==="mobile").length;
   return statsRow(k,g.length,g.length?done+(done===1?" finalizada":" finalizadas"):"—",g.length?[pending+" en preparación",published?published+(published===1?" publicada":" publicadas"):"",live?live+" en directo":"",punchCounts(phones,pins,g.length)].filter(Boolean).join(" · "):"")+byPunch(g,k,true);
 }).join("")+`<p>Incluye borradores. Las archivadas cuentan como finalizadas.</p></section>`;
}
function scoreText(m){
 if(!m.scores)return "Sin puntuación final registrada";
 const points=decimal(m.net)+" pts netos de "+decimal(m.max)+" posibles";
 return points+" ("+percent(m.net,m.max)+")"+(m.deductions===m.scores?" · "+decimal(m.loss)+" pts descontados":"");
}
function controlText(m){
 return m.expected?m.detected+" / "+m.expected+" controles válidos":"";
}
// Cada línea usa únicamente las salidas con datos comparables del mismo grupo.
function timeLabel(ms){
 if(ms>0&&ms<1000)return "menos de 1 s";
 const seconds=Math.round(ms/1000);
 return seconds<60?seconds+" s":Math.floor(seconds/60)+" min "+String(seconds%60).padStart(2,"0")+" s";
}
function performanceDetails(rows,key,m){
 const lines=[];
 if(key==="score"){
   lines.push(scoreText(m));
   if(m.scores&&m.scores!==m.finished)lines.push(m.scores+" de "+m.finished+" finales con puntuación comparable");
   if(m.deductions&&m.deductions<m.scores)lines.push(decimal(m.loss)+" pts descontados en "+m.deductions+" resultados con desglose");
 }else{
   if(m.expected)lines.push(controlText(m));
   if(m.timed)lines.push("Penalización acumulada · "+timeLabel(m.penalty)+" en "+m.timed+(m.timed===1?" registro":" registros"));
   if(m.discarded)lines.push(m.discarded+(m.discarded===1?" descarte":" descartes"));
 }
 if(key==="mixed"){
   const split=rows.map(r=>mixedHits(r)).filter(Boolean);
   if(split.length)lines.push("Bloques · "+split.length+"/"+rows.length+" con desglose · Lineal "+sum(split,"linear")+"/"+sum(split,"linearTotal")+" · Libre "+sum(split,"free")+"/"+sum(split,"freeTotal"));
   if(m.cards)lines.push("Las pinzas acreditan marcas, sin verificar el orden");
 }
 const coverage=rows.filter(r=>method(r)==="mobile"&&number(r.gpsEvidence?.missingMs));
 if(coverage.length){
   const gaps=coverage.filter(r=>r.gpsEvidence.missingMs>0);
   lines.push("Huecos GPS · "+gaps.length+" de "+coverage.length+" con cobertura analizada"+(gaps.length?" · "+timeLabel(gaps.reduce((n,r)=>n+r.gpsEvidence.missingMs,0))+" sin trazado":""));
 }
 if(m.gps)lines.push(decimal(m.km)+" km GPS");
 return lines;
}
function byPunch(rows,key,organization=false){
 if(!rows.length)return "";
 const groups=["mobile","classic","unknown"].map(k=>[k,rows.filter(r=>method(r)===k)]).filter(([,g])=>g.length);
 const lines=groups.map(([k,g])=>{
   const title=methods[k]||"Fichaje sin indicar";
   if(organization){
     const count=states=>g.filter(r=>states.includes(r.status)).length;
     return `<p><b>${title}</b> · ${g.length} en total<br>${count(["draft","prepared"])} en preparación · ${count(["published"])} publicadas · ${count(["live"])} en directo · ${count(["finished","archived"])} finalizadas</p>`;
   }
   const m=measures(g);
   return `<p><b>${title}</b> · ${m.finished}/${m.starts} finalizadas · ${m.rate}<br>${performanceDetails(g,key,m).join("<br>")}</p>`;
 });
 return '<details class="mt53-method"><summary>Desglose por fichaje</summary>'+lines.join("")+'</details>';
}

export function runnerModes(rows){
 const all=measures(rows);
 if(!all.starts)return "";
 return `<section class="mt-modes"><h3>Rendimiento por modalidad</h3><p>Finalizadas / salidas · ${punchCounts(all.mobile,all.cards,all.starts)}</p>`+
 rowsByMode(rows.filter(started)).map(([k,g])=>{
   const m=measures(g);
   const detail=[k==="score"?scoreText(m):controlText(m),m.gps?decimal(m.km)+" km GPS":"",m.discarded?m.discarded+(m.discarded===1?" descarte":" descartes"):"",m.starts?punchCounts(m.mobile,m.cards,m.starts):""].filter(Boolean);
   return statsRow(k,m.finished+" / "+m.starts,m.rate,m.starts?detail.join(" · "):"")+byPunch(g,k);
 }).join("")+`<p>Se excluyen las ausencias. Solo se suman distancias GPS registradas.${all.scores?" Score compara los puntos netos con el máximo de los recorridos finalizados.":""}${rows.length>=200?" Se muestran hasta 200 resultados.":""}</p></section>`;
}
// Aciertos por tipo de tramo, sin inferir un orden de visita a partir de una tarjeta.
export function mixedHits(row,passes=row?.controlPasses){
 const blocks=row.mixedBlocks;
 if(!row||fmt(row)!=="mixed"||!Array.isArray(blocks)||blocks.length<2)return null;
 if(!Array.isArray(passes)&&Array.isArray(row.classicMarks)&&Array.isArray(row.routePoints)){
   passes=row.routePoints.map((checkpointId,i)=>({checkpointId,mark:row.classicMarks[i]}));
 }
 if(!Array.isArray(passes))return null;
 const byId=new Map(passes.map(p=>[p?.checkpointId,p])),seen=new Set();
 const result={linear:0,free:0,linearTotal:0,freeTotal:0};
 if(byId.size!==passes.length||passes.some(p=>!p?.checkpointId))return null;
 for(const b of blocks){
   if(!["linear","free"].includes(b?.type)||!Array.isArray(b.controls)||!b.controls.length)return null;
   for(const id of b.controls){
     const pass=byId.get(id);
     if(!pass||!id||seen.has(id))return null;
     seen.add(id);
     if(method(row)==="classic"?!["ok","wrong","missing"].includes(pass.mark):typeof pass.detected!=="boolean")return null;
     result[b.type+"Total"]++;
     if(method(row)==="classic"?pass.mark==="ok":pass.detected)result[b.type]++;
   }
 }
 return result.linearTotal&&result.freeTotal&&seen.size===row.controlExpectedCount&&
   result.linear+result.free===row.controlDetectedCount?result:null;
}
export function raceInsights(rows){
 const m=measures(rows);
 if(!m.starts)return "";
 const events=rows.filter(started),format=fmt(events[0]);
 const lines=["Finalizadas / salidas · "+m.finished+" / "+m.starts+" ("+m.rate+")"];
 const uniform=events.every(r=>fmt(r)===format&&method(r)===method(events[0]));
 if(uniform)lines.push(...performanceDetails(events,format,m));
 else lines.push("Resultados agrupados por modalidad y fichaje en el desglose.");
 const data=[];
 const add=(label,value)=>data.push(`<div><dt>${label}</dt>${value==null?"":`<dd>${value}</dd>`}</div>`);
 for(const line of lines.filter(Boolean)){
   const [label,value,...more]=line.split(" · ");
   if(label==="Huecos GPS"){
     add("Rutas con huecos",value.split(" con cobertura")[0]);
     if(more.length)add("Tiempo sin trazado",more[0].replace(" sin trazado",""));
   }else if(label.endsWith(" controles válidos"))add("Controles válidos",label.replace(" controles válidos",""));
   else if(label==="Penalización acumulada")add("Penalización total",value);
   else{
     add(label,value);
     for(const detail of more)add(detail);
   }
 }
 const mobile=events.filter(r=>method(r)!=="classic"&&[r.controlGpsLiveCount,r.controlQrCount,r.controlTrackRecoveryCount].every(number));
 if(mobile.length){
   add("Fichajes GPS",sum(mobile,"controlGpsLiveCount"));
   add("Fichajes QR",sum(mobile,"controlQrCount"));
   add("GPS recuperados",sum(mobile,"controlTrackRecoveryCount"));
 }
 if(m.cards)for(const [id,title] of [["valid","Tarjetas válidas"],["invalid","Incorrectas"],["withdrawn","Abandonos"]])add(title,events.filter(r=>r.classicOutcome===id).length);
 return `<section class="mt-modes"><h3>Resumen de resultados</h3>${uniform?modeBadges(events[0]):""}<dl class="mt94-data">${data.join("")}</dl>${uniform?"":rowsByMode(events).map(([k,g])=>g.length?`<h4>${formats[k]||"Sin modalidad"}</h4>`+byPunch(g,k):"").join("")}</section>`;
}

