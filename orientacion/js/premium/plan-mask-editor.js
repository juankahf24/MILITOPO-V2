export function openMaskEditor({layer, center, zoom, value, bounds, controls, save}) {
  const api = globalThis.MilitopoPlanMask;
  const empty = {version:1, hidden:false, shapes:[]};
  const history = [api.normalize(value) || empty];
  let index = 0, pending = null, pointer = null, frame = 0, preview = false, hint = "";
  const dialog = document.createElement("dialog");
  dialog.className = "mpm";
  dialog.setAttribute("aria-label", "Visibilidad del plano PDF");
  dialog.innerHTML = `<header><h2>Plano del corredor</h2><button data-close>Cancelar</button></header>
    <div class="mpm-tools"><label><span>Herramienta</span><select data-tool>
      <option value="brush">Trazo libre</option>
      <option value="circle">Círculo</option><option value="polygon">Polígono</option></select></label>
      <label data-action><span>Acción</span><select aria-label="Acción de dibujo"><option value="hide">Ocultar terreno</option>
      <option value="erase">Mostrar terreno</option></select></label>
      <label data-size>Ancho <input type="range" min="5" max="500" step="5" value="60"><output>60 m</output></label>
      <div class="mpm-history"><button data-undo><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v3"/></svg>Deshacer</button><button data-redo><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4 6 6-6 6m6-6H10a6 6 0 0 0-6 6v3"/></svg>Rehacer</button></div>
      <button data-finish hidden>Terminar polígono</button></div>
    <details><summary>Fondo y encuadre</summary><div class="mpm-tools"><button data-clear>Mostrar todo</button>
      <button data-hide>Ocultar todo</button><button data-fit>Encuadrar PDF</button></div></details>
    <p role="status"></p><div class="mpm-view"><div class="mpm-map"></div><canvas aria-label="Zona de dibujo del plano"></canvas></div>
    <footer><button data-preview aria-pressed="false">Vista del corredor</button><button class="mpm-save">Guardar plano</button></footer>`;
  document.body.append(dialog);
  dialog.showModal();
  const el = s => dialog.querySelector(s);
  const surface = el("canvas"), tool = el("[data-tool]"), action = el("[data-action] select"), slider = el("input");
  let map;
  try {
    map = L.map(el(".mpm-map"), {zoomAnimation:false, doubleClickZoom:false, dragging:false, touchZoom:true, zoomSnap:0, worldCopyJump:false, maxZoom:22}).setView(center, zoom);
    if (layer instanceof L.GridLayer) L.setOptions(layer,{updateWhenZooming:false,updateWhenIdle:true});
    map.getContainer().append(surface);
    layer.addTo(map);
  } catch (error) {
    map?.remove();
    dialog.remove();
    throw error;
  }
  const polygon = () => tool.value === "polygon";
  const current = () => history[index];
  const project = p => map.latLngToContainerPoint([p.lat,p.lng]);
  const pxPerMetre = p => map.options.crs.scale(map.getZoom()) /
      (40075016.686 * Math.cos(p.lat * Math.PI / 180));
  function redraw() {
    frame = 0;
    const w = surface.clientWidth, h = surface.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (surface.width !== Math.round(w * ratio) || surface.height !== Math.round(h * ratio)) {
      surface.width = Math.round(w * ratio); surface.height = Math.round(h * ratio);
    }
    const ctx = surface.getContext("2d");
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const mask = current();
    const display = moving?.source ? {...mask,shapes:mask.shapes.map(s=>s===moving.source?pending:s)} : pending ?
        {...mask,shapes:[...mask.shapes,pending]} : mask;
    api.paint(ctx,w,h,display,project,pxPerMetre);

    // En edición se ve el terreno bajo la pintura. La vista del corredor es opaca.
    if (!preview) {
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = "rgba(255,255,255,.62)"; ctx.fillRect(0,0,w,h);
      ctx.globalCompositeOperation = "source-over";
    }
    if (!preview && polygon()) {
      for (const shape of mask.shapes) if(shape.type==="polygon" && shape!==moving?.source)
        for(const v of shape.points) dot(ctx,project(v));
    }
    if (pending && polygon()) {
      ctx.strokeStyle = ctx.fillStyle = "#175aad"; ctx.lineWidth = 2;
      ctx.beginPath();
      pending.points.forEach((p,i) => {const a=project(p); if(i) ctx.lineTo(a.x,a.y); else ctx.moveTo(a.x,a.y);});
      ctx.stroke();
      for (const p of pending.points) dot(ctx,project(p));
    }
    if (bounds) {
      const nw = project({lat:bounds.north,lng:bounds.west});
      const se = project({lat:bounds.south,lng:bounds.east});
      ctx.save();
      ctx.strokeStyle = "#063927";ctx.lineWidth = 5;ctx.setLineDash([9,5]);
      ctx.strokeRect(nw.x,nw.y,se.x-nw.x,se.y-nw.y);
      ctx.strokeStyle = "#44ff99";ctx.lineWidth = 3;
      ctx.strokeRect(nw.x,nw.y,se.x-nw.x,se.y-nw.y);ctx.restore();
    }
    ctx.lineWidth=2;ctx.strokeStyle=ctx.fillStyle="#a11183";ctx.font="bold 12px sans-serif";
    for (const p of controls) {
      const a = project(p);
      ctx.beginPath();ctx.arc(a.x,a.y,6,0,2*Math.PI);ctx.stroke();ctx.fillText(p.id,a.x+9,a.y-4);
    }
  }
  function queue() { if (!frame) frame = requestAnimationFrame(redraw); }
  function update() {
    el("[data-action]").hidden = preview;
    action.disabled = !!pending;
    tool.disabled = preview || !!pending;
    el("[data-size]").hidden = preview || polygon();
    el("[data-finish]").hidden = !polygon() || preview;
    el("[data-finish]").disabled = !pending || pending.points.length < 3;
    el("[data-undo]").disabled = preview || (!index && !pending);
    el("[data-redo]").disabled = preview || (!undone.length && (!!pending || index === history.length - 1));
    el("[data-clear]").disabled = el("[data-hide]").disabled = preview || !!pending;
    el("[data-preview]").setAttribute("aria-pressed", String(preview));
    el("[data-preview]").disabled = !!pending;
    el(".mpm-save").disabled = !!pending;
    el("[role=status]").textContent = hint || (preview ? "Vista del corredor en el móvil y en el PDF." :
        polygon() ? "Toca para añadir puntos. Arrastra los azules para moverlos, incluso al terminar." : tool.value === "circle" ?
        "Toca el centro del círculo. El ancho determina su diámetro." : "Dibuja con un dedo. Ajusta el ancho para trabajar con precisión.");
    if (!preview) el("[role=status]").textContent += " Usa dos dedos para mover o ampliar.";
    queue();
  }
  function commit(next) {
    edits=[];undone=[];history.splice(index + 1);
    history.push(next);
    if (history.length > 100) history.shift();
    index = history.length - 1;
    update();
  }
  function finish() {
    if (!pending) return;
    const next = {...current(),shapes:[...current().shapes,pending]};
    pending = null;
    commit(next);
  }
  function point(e) {
    const rect = surface.getBoundingClientRect();
    const p = map.containerPointToLatLng([e.clientX-rect.left,e.clientY-rect.top]).wrap();
    return {lat:+Math.max(-85.05113,Math.min(85.05113,p.lat)).toFixed(6),lng:+p.lng.toFixed(6)};
  }
  let remaining = 0;
  function addPoint(e, minimumDistance) {
    if (!remaining) { hint = "Límite de puntos alcanzado. Guarda el dibujo o deshaz un trazo."; return; }
    const p = point(e), last = pending.points.at(-1);
    if (last && project(last).distanceTo(project(p)) < minimumDistance) return;
    pending.points.push(p);
    remaining--;
  }
  const contacts = new Set();
  let navigating = false, previousCount = 0, moving = null;
  let edits=[],undone=[];
  const copy = shape => shape && ({...shape,points:shape.points.slice()});
  function dot(ctx,a){
    ctx.save();ctx.beginPath();ctx.arc(a.x,a.y,5.5,0,2*Math.PI);
    ctx.fillStyle="#086aea";ctx.fill();ctx.strokeStyle="white";ctx.lineWidth=2;ctx.stroke();ctx.restore();
  }
  function nearest(e){
    const p=project(point(e));
    let best=null, dist=e.pointerType==="mouse"?10:17;
    const candidates=pending?[pending]:[...current().shapes].reverse();
    for(const shape of candidates)if(shape.type==="polygon")
      shape.points.forEach((v,i)=>{
        const d=project(v).distanceTo(p);
        if(d<dist){dist=d;best={source:pending?null:shape,i,before:copy(pending),x:e.clientX,y:e.clientY}}
      });
    return best;
  }
  function recalc(){
    remaining=api.maxPoints-current().shapes.reduce((n,s)=>n+s.points.length,0)-(pending?.points.length||0);
  }
  function cancelStroke() {
    if(moving){pending=moving.before;moving=null;pointer=null;recalc();return;}
    if (pending) {
      if(polygon() && pending.points.length>previousCount)edits.pop();
      remaining += pending.points.length - previousCount;
      pending.points.length = previousCount;
      if (!previousCount) pending = null;
    }
    pointer = null;
  }
  surface.onpointerdown = e => {
    if (e.button !== 0) return;
    surface.setPointerCapture(e.pointerId);
    contacts.add(e.pointerId);
    if (contacts.size > 1 || navigating) {
      if (!navigating && pointer !== null) cancelStroke();
      navigating = true;
      update();
      return;
    }
    if (preview) return;
    if(polygon() && (moving=nearest(e))){
      if(moving.source)pending=copy(moving.source);
      pointer=e.pointerId;hint="";return;
    }
    previousCount = pending?.points.length || 0;
    hint = "";
    if (!pending) {
      remaining = api.maxPoints - current().shapes.reduce((sum,s)=>sum+s.points.length,0);
      if (current().shapes.length >= api.maxShapes || remaining < (polygon()?3:1)) {
        hint = "Dibujo completo. Deshaz un trazo para seguir editando."; update(); return;
      }
      pending = {type:polygon()?"polygon":"brush",reveal:action.value === "erase",
        width:Number(slider.value),points:[]};
    }
    pointer = e.pointerId;
    const before=previousCount?copy(pending):null;
    addPoint(e,1);
    if(polygon() && pending.points.length>previousCount){edits.push(before);if(edits.length>60)edits.shift();}
    update();
  };
  surface.onpointermove = e => {
    if (!contacts.has(e.pointerId)) return;
    if (navigating) return;
    if(pointer===e.pointerId && moving){
      if(Math.hypot(e.clientX-moving.x,e.clientY-moving.y)>3 || moving.changed){
        pending.points[moving.i]=point(e);moving.changed=true;queue();
      }
      return;
    }
    if (pointer !== e.pointerId || !pending || polygon() || tool.value === "circle") return;
    addPoint(e,2);queue();
  };
  surface.onpointerup = e => {
    contacts.delete(e.pointerId);
    if (!contacts.size) navigating = false;
    if (pointer !== e.pointerId) return;
    pointer = null;
    if(moving){
      const move=moving;moving=null;
      if(!move.changed){pending=move.before;update();return}
      if(move.source){
        const next={...current(),shapes:current().shapes.map(s=>s===move.source?pending:s)};
        pending=null;commit(next);return;
      }
      edits.push(move.before);if(edits.length>60)edits.shift();undone=[];update();return;
    }
    if(polygon() && pending?.points.length>previousCount)undone=[];
    if (!polygon()) {
      if (tool.value !== "circle") addPoint(e,1);
      finish();
    } else update();
  };
  surface.onpointercancel = e => {
    contacts.delete(e.pointerId);
    if (!contacts.size) navigating = false;
    if (pointer === e.pointerId) cancelStroke();
    update();
  };
  tool.onchange = () => {edits=[];undone=[];pending=null;hint="";update();};
  slider.oninput = () => {el("output").value = slider.value+" m";};
  el("[data-fit]").hidden = !bounds;
  el("[data-fit]").onclick = () => {
    map.fitBounds([[bounds.south,bounds.west],[bounds.north,bounds.east]],{padding:[8,8],animate:false});
  };
  if (bounds) el("[data-fit]").onclick();
  el("[data-finish]").onclick = finish;
  el("[data-clear]").onclick = () => {hint="";commit(empty);};
  el("[data-hide]").onclick = () => {hint="";commit({...empty,hidden:true});};
  el("[data-undo]").onclick = () => {
    hint="";
    if(pointer!==null)return;
    if (pending && edits.length) {undone.push(copy(pending));pending=edits.pop();recalc();}
    else if (index) {undone=[];index--;}
    update();
  };
  el("[data-redo]").onclick = () => {hint="";if(pointer!==null)return;
    if(undone.length){edits.push(copy(pending));pending=undone.pop();recalc();}
    else if (index < history.length-1) index++; update();};
  el("[data-preview]").onclick = () => {preview=!preview;hint="";update();};
  el(".mpm-save").onclick = () => {
    if (save(api.normalize(current()))) dialog.close();
    else {hint="No se ha podido guardar el plano. Revisa la sesión y el almacenamiento.";update();}
  };
  el("[data-close]").onclick = () => dialog.close();
  const observer = new ResizeObserver(() => {map.invalidateSize({pan:false});queue();});
  observer.observe(el(".mpm-view"));
  map.on("move zoom resize",queue);
  dialog.addEventListener("close",() => {
    observer.disconnect();map.off("move zoom resize",queue);
    cancelAnimationFrame(frame);map.remove();dialog.remove();
  },{once:true});
  update();
  return dialog;
}
