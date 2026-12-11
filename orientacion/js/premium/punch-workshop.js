import {catalog,punchIssue} from "./punch-catalog.js?v=2.1.10";

export function openPunchWorkshop({controls,assigned,save,editable}){
  if(document.querySelector("dialog.mp-punch"))return;
  const pins=structuredClone(assigned || {});
  const d=document.createElement("dialog");
  d.className="mp-punch";
  d.setAttribute("aria-label","Asignar pinzas");
  d.innerHTML=`<header><h2>Asignar pinzas</h2><button data-close aria-label="Cerrar">×</button></header>
    <p>Asigna una pinza a cada baliza. Las marcas de muestra sirven para probar las tarjetas antes de comprar el material.</p>
    <button data-fill>Completar balizas libres con muestras</button><div data-controls></div><button data-save>Guardar asignaciones en el borrador</button>
<p role="status"></p>`;
  const el=k=>d.querySelector(k), status=s=>el('[role=status]').textContent=s;
  const inputs=new Map();
  for(const id of controls){
    const row=document.createElement("label"),select=document.createElement("select");
    row.append(id,select);select.add(new Option("Sin asignar",""));
    if(pins[id])select.add(new Option(pins[id].id+" · guardada","saved",true,true));
    for(const pin of catalog)select.add(new Option(pin.id+(pin.sample?" · muestra":""),pin.id));
    inputs.set(id,select);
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
  el("[data-fill]").disabled=!editable;
  el("[data-fill]").onclick=()=>{
    const used=new Set(Object.values(pins).map(p=>p.id));
    const free=catalog.filter(p=>p.sample&&!used.has(p.id));
    for(const id of controls){
      if(pins[id])continue;
      const mark=free.shift();
      if(!mark)break;
      pins[id]=structuredClone(mark);inputs.get(id).value=mark.id;
    }
    status("Muestras asignadas. Guarda para conservarlas.");
  };
  el("[data-save]").disabled=!editable;
  el("[data-save]").onclick=()=>{
    const selected=controls.filter(id=>pins[id]);
    const issue=punchIssue(selected,pins);
    if(issue){status(issue);return;}
    status(save(Object.fromEntries(selected.map(id=>[id,pins[id]])))?"Pinzas guardadas. Continúa con el diseño.":"No se pudo guardar el borrador.");
  };
  document.body.append(d);el("[data-close]").onclick=()=>d.close();
  d.addEventListener("close",()=>d.remove(),{once:true});d.showModal();
}
