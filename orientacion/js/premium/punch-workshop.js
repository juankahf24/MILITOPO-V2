import {catalog} from "./punch-catalog.js?v=2.1.9";

const escape = text => String(text ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function mark(pin){
  return '<svg aria-label="Patrón de perforación" viewBox="-10 -10 20 20" width="20mm" height="20mm">'+
    pin.holes.map(({x,y})=>Number.isFinite(x)&&Number.isFinite(y)?`<circle cx="${x}" cy="${y}" r=".5"/>`:"").join("")+'</svg>';
}
function signature(pin){
  const xs=pin.holes.map(h=>h.x),ys=pin.holes.map(h=>h.y);
  return pin.holes.map(h=>[h.x-Math.min(...xs),h.y-Math.min(...ys)].join(",")).sort().join(";");
}
export function openPunchWorkshop({title,controls,routes,assigned,save,editable}){
  if(document.querySelector("dialog.mp-punch"))return;
  const pins=structuredClone(assigned || {});
  const d=document.createElement("dialog");
  d.className="mp-punch";
  d.setAttribute("aria-label","Pinzas y tarjetas de ensayo");
  d.innerHTML=`<header><h2>Pinzas y tarjetas</h2><button data-close aria-label="Cerrar">×</button></header>
    <p>Asigna una pinza a cada baliza. Las marcas de muestra sirven para probar las tarjetas antes de comprar el material.</p>
    <div data-controls></div><button data-save>Guardar asignaciones en el borrador</button>
    <h3>Imprimir ensayo</h3><label>Recorrido<select data-route></select></label>
    <label>Nombre o dorsal<input maxlength="80" data-runner></label>
    <button data-print>Preparar tarjeta y plantilla</button><p role="status"></p>`;
  const el=k=>d.querySelector(k), status=s=>el('[role=status]').textContent=s;
  for(const id of controls){
    const row=document.createElement("label"),select=document.createElement("select");
    row.append(id,select);select.add(new Option("Sin asignar",""));
    if(pins[id])select.add(new Option(pins[id].id+" · guardada","saved",true,true));
    for(const pin of catalog)select.add(new Option(pin.id+(pin.sample?" · muestra":""),pin.id));
    select.disabled=!editable;
    const original=pins[id];
    select.onchange=()=>{
      if(select.value==="saved")pins[id]=original;
      else if(select.value)pins[id]=structuredClone(catalog.find(p=>p.id===select.value));
      else delete pins[id];
      status("Cambios pendientes de guardar.");
    };
    el("[data-controls]").append(row);
  }
  for(const route of routes)el("[data-route]").add(new Option(route.id,route.id));
  el("[data-save]").disabled=!editable;
  el("[data-save]").onclick=()=>status(save(structuredClone(pins))?"Asignaciones guardadas en este dispositivo.":"No se pudo guardar. Comprueba la sesión y el borrador.");
  el("[data-print]").disabled=!routes.length;
  if(!routes.length)status("Guarda un recorrido con balizas en el paso 7 para preparar su tarjeta.");
  el("[data-print]").onclick=()=>{
    const route=routes.find(r=>r.id===el("[data-route]").value),runner=el("[data-runner]").value.trim();
    if(!runner){status("Introduce el nombre o dorsal.");el("[data-runner]").focus();return;}
    const missing=route.controls.find(id=>!pins[id]?.holes?.length);
    if(missing){status("Falta asignar la pinza de "+missing+".");return;}
    const signatures=new Set();
    for(const id of route.controls){
      const key=signature(pins[id]);
      if(signatures.has(key)){status("El patrón de "+id+" se repite en este recorrido.");return;}
      signatures.add(key);
    }
    const w=window.open("","_blank");
    if(!w){status("Permite abrir la vista de impresión.");return;}
    w.opener=null;
    const sample=route.controls.some(id=>pins[id].sample);
    const heading=`<p>${escape(title)} · ${escape(route.id)} · ${escape(runner)}</p>`+(sample?"<strong>ENSAYO · contiene patrones de muestra</strong>":"");
    const cells=key=>route.controls.map((id,i)=>`<div class="cell"><b>${i+1} · ${escape(id)}</b><div class="stamp">${key?mark(pins[id]):""}</div></div>`).join("");
    w.document.write(`<!doctype html><html lang="es"><meta charset="utf-8"><title>Tarjetas de pinza</title><style>@page{size:A4;margin:12mm}body{font:12pt system-ui;color:#111}.grid{display:grid;grid-template-columns:repeat(6,27mm);align-content:start;margin-top:5mm}.cell{border:1px solid;break-inside:avoid;text-align:center;padding:1mm}.stamp{height:20mm}.sheet+.sheet{break-before:page}td,th{padding:2mm;text-align:left}svg{vertical-align:middle}@media print{button{display:none}}</style><button onclick="window.print()">Imprimir o guardar PDF</button><section class="sheet"><h1>Tarjeta del corredor</h1>${heading}<p>Ficha con la parte superior de la pinza hacia el número.</p><div class="grid">${cells(false)}</div></section><section class="sheet"><h1>Plantilla de meta</h1>${heading}<p>Imprime ambas hojas a tamaño real (100 %).</p><div class="grid">${cells(true)}</div></section><section class="sheet"><h1>Montaje · ${escape(route.id)}</h1>${heading}<table><tr><th>Baliza</th><th>Pinza</th><th>Marca</th></tr>${route.controls.map(id=>`<tr><td>${escape(id)}</td><td>${escape(pins[id].id)}</td><td>${mark(pins[id])}</td></tr>`).join("")}</table></section></html>`);
    w.document.close();
  };
  document.body.append(d);el("[data-close]").onclick=()=>d.close();
  d.addEventListener("close",()=>d.remove(),{once:true});d.showModal();
}
