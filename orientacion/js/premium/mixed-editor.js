// Mixta · el recorrido plano es compatible con el editor de puntos.
// La secuencia de visita se define únicamente en los bloques.
const kinds = ["linear","free"];
const label = type => type === "linear" ? "Lineal" : "Libre";
const block = (type, controls=[]) => ({type,controls:[...controls]});
export const flatten = blocks => blocks.flatMap(b=>b.controls);
export const copy = blocks => blocks.map(b=>block(b.type,b.controls));
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const validShape = blocks => Array.isArray(blocks) && blocks.length>0 && blocks.length<=80 &&
  blocks.every(b=>kinds.includes(b?.type) && Array.isArray(b.controls) &&
    b.controls.every(id=>typeof id==="string" && id.trim() && !["START","FINISH"].includes(id)));

export function problem(blocks,count) {
  if(count<2)return "Elige al menos dos balizas por recorrido.";
  if(!validShape(blocks))return "Define los bloques del recorrido.";
  const empty=blocks.findIndex(b=>!b.controls.length);
  if(empty>=0)return `Añade una baliza al bloque ${empty+1} o quítalo.`;
  if(!kinds.every(type=>blocks.some(b=>b.type===type)))return "Combina al menos un bloque lineal y uno libre.";
  const ids=flatten(blocks);
  if(new Set(ids).size!==ids.length)return "Hay balizas repetidas en este recorrido.";
  return ids.length===count?"":`Selecciona exactamente ${count} balizas.`;
}
export function savedProblem(draft,id,ids) {
  const saved=draft.mixedCourses?.[id], pending=draft.mixedEdits?.[id];
  if(pending&&!same(pending.blocks,saved))return "Guarda los cambios de los bloques.";
  return problem(saved,ids.length)||(!same(flatten(saved),ids)?"Los bloques y el recorrido no coinciden. Revisa y guarda de nuevo.":"");
}
// Firestore combina mapas al actualizar. Sustituimos el conjunto como una lista
// de objetos para que al reducir recorridos no se recuperen bloques eliminados.
export function pack(draft,count){
  return Object.entries(draft.mixedCourses||{}).filter(([id,b])=>/^R\d{2}$/.test(id)&&Number(id.slice(1))<=count&&validShape(b))
    .map(([id,blocks])=>({id,blocks:copy(blocks)}));
}
export function unpack(rows){
  return Object.fromEntries((Array.isArray(rows)?rows:[]).filter(r=>/^R\d{2}$/.test(r?.id)&&validShape(r.blocks))
    .map(r=>[r.id,copy(r.blocks)]));
}
export function edit(draft,id,ids) {
  const edits=draft.mixedEdits??={}, saved=draft.mixedCourses?.[id];
  if(!validShape(edits[id]?.blocks)){
    const blocks=validShape(saved)?copy(saved):[block("linear",ids),block("free")];
    edits[id]={active:0,blocks};
  }
  const e=edits[id];
  if(!e.blocks[e.active])e.active=0;
  return e;
}
export function forget(draft,id) {
  delete draft.mixedEdits?.[id];
  delete draft.mixedCourses?.[id];
}
export function toggle(e,id,count){
  const found=e.blocks.find(b=>b.controls.includes(id));
  if(found)found.controls.splice(found.controls.indexOf(id),1);
  else if(flatten(e.blocks).length>=count)return `Este recorrido admite ${count} balizas.`;
  else e.blocks[e.active].controls.push(id);
}
export function move(e,i,j,to,pos){
  const a=e.blocks, from=a[i], target=a[to];
  if(!from||!target)return;
  if(j===-1){
    a.splice(to,0,...a.splice(i,1));
  }else{
    if(!from.controls[j])return;
    const [id]=from.controls.splice(j,1);
    target.controls.splice(pos<0?target.controls.length:pos,0,id);
  }
  e.active=to;
}
export function change(e,action,i,j,count){
  const a=e.blocks,b=a[i];
  if(kinds.includes(action)){
    if(a.length>=count)return "Necesitas una baliza por bloque. Aumenta el número de balizas o elimina un bloque vacío.";
    e.active=a.push(block(action))-1;
  }else if(!b)return;
  else if(action==="select")e.active=i;
  else if(action==="type"){
    b.type=b.type==="free"?"linear":"free";
    e.active=i;
  }else if(action==="remove"&&a.length>1&&!b.controls.length){
    a.splice(i,1);
    e.active=Math.min(i,a.length-1);
  }else if(action==="up"||action==="down"){
    const d=action==="up"?-1:1;
    if(j===-1)move(e,i,j,i+d,-1);
    else if(j+d<0||j+d>=b.controls.length)move(e,i,j,i+d,d<0?-1:0);
    else move(e,i,j,i,j+d);
  }
}
export const styles=`<style>
.mpb-step .mx {display:grid;gap:8px;min-width:0;color:#f5f1e6;font-size:13px}
.mx .mx-block {background:#0b1912;border:1px solid #ffffff29;border-radius:13px;padding:8px;min-width:0}
.mx .mx-block.active {border-color:#d8b45f;background:#22291a}
.mx .mx-row {display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.mx .mx-row+.mx-row {margin-top:5px;border-top:1px solid #ffffff19;padding-top:5px}
.mx .mx-row .wide {flex:1;min-width:60px;overflow-wrap:anywhere}
.mx .mx-row button,.mx .grip {display:grid;place-items:center;min-height:36px;min-width:34px;padding:4px;background:#ffffff0b;border:1px solid #ffffff25;border-radius:9px;color:inherit;font:inherit;font-weight:700}
.mx .mx-row button:disabled {opacity:.32}
.mx .mx-row button[aria-pressed=true] {color:#10190e;background:#e3c16d}
.mx .grip {touch-action:none;user-select:none;cursor:grab;color:#d8b45f;font-size:20px}
.mx .target {outline:2px solid #f3d787}
.mx .mx-note {color:#f3d787;line-height:1.45}
.mpb-step .mx.mpb-card {background:#0b1912;border:1px solid #d8b45f55;border-radius:14px;padding:14px;margin:12px 0}
.mx .mx-preview {padding:8px 0;overflow-wrap:anywhere;border-bottom:1px solid #ffffff1f}
.mx .mx-preview strong {display:block;color:#f3d787;margin-bottom:5px}
</style>`;
export function html(e,count,esc){
  const a=e.blocks;
  const btn=(act,text,title,disabled=false,extra="")=>`<button type="button" data-mx="${act}" aria-label="${title}" ${disabled?"disabled":""} ${extra}>${text}</button>`;
  const handle='<span class="grip" aria-hidden="true" data-grip>⠿</span>';
  const arrows=(name,up,down)=>btn("up","↑","Subir "+name,up)+btn("down","↓","Bajar "+name,down);
  return `${styles}<div class="mx" data-mx-editor>
    <div>Salida</div>${a.map((b,i)=>{
      const active=i===e.active,name="bloque "+(i+1),last=i===a.length-1;
      return `<div class="mx-block ${active?"active":""}" data-block="${i}">
        <div class="mx-row">${handle}${btn("select",`${i+1} · ${label(b.type)}`,`Seleccionar ${name} ${label(b.type)}`,false,`class="wide" aria-pressed="${active}"`)}
        ${arrows(name,!i,last)}</div>
        ${b.controls.map((id,j)=>`<div class="mx-row" data-slot="${j}">${handle}<b class="wide">${b.type==="linear"?j+1+". ":""}${esc(id)}</b>${arrows(esc(id),!i&&!j,last&&j===b.controls.length-1)}${btn("delete","×","Quitar "+esc(id))}</div>`).join("")}
        <div class="mx-row">${btn("type","Cambiar a "+label(b.type==="free"?"linear":"free"),"Cambiar tipo del "+name,false,'class="wide"')}
        ${!b.controls.length&&a.length>1?btn("remove","Quitar","Eliminar "+name+" vacío"):""}</div></div>`;
    }).join("")}
    <div>Meta</div>
    <div class="mx-row">${kinds.map(t=>btn(t,"+ "+label(t),"Añadir bloque "+label(t),false,'class="wide"')).join("")}</div>
    <div class="mx-note" role="status">${esc(problem(a,count)||"Bloques completos. Guarda el recorrido.")}</div>
  </div>`;
}
export function preview(id,blocks,esc){
  if(!validShape(blocks))return "";
  return `<article class="mpb-card mx"><strong>${esc(id)} · Salida</strong>
    ${blocks.map((b,i)=>`<div class="mx-preview"><strong>${i+1} · ${label(b.type)} ${b.type==="free"?"· en cualquier orden":""}</strong>${b.controls.map(esc).join(b.type==="free"?" · ":" → ")}</div>`).join("")}
    <strong>Meta</strong></article>`;
}
export function bind(body,onAction,onDrop){
  const root=body.querySelector("[data-mx-editor]");
  if(!root)return;
  const coords=node=>[Number(node.closest("[data-block]")?.dataset.block??-1),Number(node.closest("[data-slot]")?.dataset.slot??-1)];
  root.addEventListener("click",ev=>{
    const button=ev.target.closest("[data-mx]");
    if(button&&!button.disabled)onAction(button.dataset.mx,...coords(button));
  });
  let drag,over;
  function reset(){over?.classList.remove("target");over=drag=null}
  root.addEventListener("pointerdown",ev=>{
    if(!ev.isPrimary||ev.button!==0||!ev.target.closest("[data-grip]"))return;
    ev.preventDefault();
    root.setPointerCapture(ev.pointerId);
    drag={pointer:ev.pointerId,from:coords(ev.target),x:ev.clientX,y:ev.clientY};
  });
  root.addEventListener("pointermove",ev=>{
    if(drag?.pointer!==ev.pointerId)return;
    const hit=document.elementFromPoint(ev.clientX,ev.clientY);
    over?.classList.remove("target");
    over=root.contains(hit)?hit.closest(drag.from[1]===-1?"[data-block]":"[data-slot],[data-block]"):null;
    over?.classList.add("target");
  });
  root.addEventListener("lostpointercapture",reset);
  root.addEventListener("pointercancel",reset);
  root.addEventListener("pointerup",ev=>{
    if(drag?.pointer!==ev.pointerId)return;
    const {from,x,y}=drag,hit=document.elementFromPoint(ev.clientX,ev.clientY);
    reset();
    if(root.contains(hit)&&Math.hypot(ev.clientX-x,ev.clientY-y)>6)onDrop(...from,...coords(hit));
  });
}
