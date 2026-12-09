export function openMaskEditor({layer, center, zoom, value, bounds, controls, save}) {
  const api = globalThis.MilitopoPlanMask;
  const empty = {version:1, hidden:false, shapes:[]};
  const history = [api.normalize(value) || empty];
  let index = 0, pending = null, pointer = null, frame = 0, preview = false, hint = "";
  const dialog = document.createElement("dialog");
  dialog.className = "mpm";
  dialog.setAttribute("aria-label", "Visibilidad del plano PDF");
  dialog.innerHTML = `<header><h2>Plano del corredor</h2><button data-close>Cancelar</button></header>
    <div class="mpm-tools"><label>Herramienta <select data-tool>
      <option value="brush">Trazo libre</option>
      <option value="circle">Círculo</option><option value="polygon">Polígono</option></select></label>
      <label data-action>Acción <select aria-label="Acción de dibujo"><option value="hide">Pintar · ocultar terreno</option>
      <option value="erase">Goma · recuperar terreno</option></select></label>
      <label data-size>Ancho <input type="range" min="5" max="500" step="5" value="60"><output>60 m</output></label>
      <button data-finish hidden>Terminar polígono</button></div>
    <details><summary>Fondo e historial</summary><div class="mpm-tools"><button data-clear>Mostrar todo</button>
      <button data-hide>Ocultar todo</button><button data-fit>Encuadrar PDF</button><button data-undo>Deshacer</button><button data-redo>Rehacer</button></div></details>
    <p role="status"></p><div class="mpm-view"><div class="mpm-map"></div><canvas aria-label="Zona de dibujo del plano"></canvas></div>
    <footer><button data-preview aria-pressed="false">Vista del corredor</button><button class="mpm-save">Guardar plano</button></footer>`;
  document.body.append(dialog);
  dialog.showModal();
  const el = s => dialog.querySelector(s);
  const surface = el("canvas"), tool = el("[data-tool]"), action = el("[data-action] select"), slider = el("input");
  let map;
  try {
    map = L.map(el(".mpm-map"), {zoomAnimation:false, zoomSnap:0, worldCopyJump:false, maxZoom:22}).setView(center, zoom);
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
    api.paint(ctx,w,h,pending ? {...mask,shapes:[...mask.shapes,pending]} : mask,project,pxPerMetre);
    // En edición se ve el terreno bajo la pintura. La vista del corredor es opaca.
    if (!preview) {
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = "rgba(255,255,255,.62)"; ctx.fillRect(0,0,w,h);
      ctx.globalCompositeOperation = "source-over";
    }
    if (pending && polygon()) {
      ctx.strokeStyle = ctx.fillStyle = "#175aad"; ctx.lineWidth = 2;
      ctx.beginPath();
      pending.points.forEach((p,i) => {const a=project(p); if(i) ctx.lineTo(a.x,a.y); else ctx.moveTo(a.x,a.y);});
      ctx.stroke();
      for (const p of pending.points) {const a=project(p);ctx.beginPath();ctx.arc(a.x,a.y,4,0,2*Math.PI);ctx.fill();}
    }
    if (bounds) {
      const nw = project({lat:bounds.north,lng:bounds.west});
      const se = project({lat:bounds.south,lng:bounds.east});
      ctx.save();
      ctx.strokeStyle = "#8c5806";ctx.lineWidth = 2;ctx.setLineDash([6,4]);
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
    el("[data-redo]").disabled = preview || !!pending || index === history.length - 1;
    el("[data-clear]").disabled = el("[data-hide]").disabled = preview || !!pending;
    el("[data-preview]").setAttribute("aria-pressed", String(preview));
    el("[data-preview]").disabled = !!pending;
    el(".mpm-save").disabled = !!pending;
    el("[role=status]").textContent = hint || (preview ? "Vista del corredor en el móvil y en el PDF." :
        polygon() ? "Toca los vértices y pulsa Terminar polígono." : tool.value === "circle" ?
        "Toca el centro del círculo. El ancho determina su diámetro." : "Dibuja con un dedo. Ajusta el ancho para trabajar con precisión.");
    if (!preview) el("[role=status]").textContent += " Desplaza con dos dedos o pellizca para cambiar el zoom.";
    queue();
  }
  function commit(next) {
    history.splice(index + 1);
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
  const contacts = new Map();
  let navigating = false, previousCount = 0;
  let pinch=null;
  function fingers(){
    const [a,b]=contacts.values(), rect=surface.getBoundingClientRect();
    return {mid:L.point((a.x+b.x)/2-rect.left,(a.y+b.y)/2-rect.top),
      span:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  function startPinch(){
    if(contacts.size!==2){pinch=null;return;}
    const {mid,span}=fingers();
    pinch={anchor:map.containerPointToLatLng(mid),zoom:map.getZoom(),span};
  }
  function movePinch(){
    if(!pinch)return;
    const {mid,span}=fingers();
    const zoom=Math.max(map.getMinZoom(),Math.min(map.getMaxZoom(),pinch.zoom+Math.log2(span/pinch.span)));
    const center=map.project(pinch.anchor,zoom).add(map.getSize().divideBy(2)).subtract(mid);
    map.setView(map.unproject(center,zoom),zoom,{animate:false});
  }
  function cancelStroke() {
    if (pending) {
      remaining += pending.points.length - previousCount;
      pending.points.length = previousCount;
      if (!previousCount) pending = null;
    }
    pointer = null;
  }
  surface.onpointerdown = e => {
    if (e.button !== 0) return;
    surface.setPointerCapture(e.pointerId);
    contacts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if (contacts.size > 1 || navigating) {
      if (!navigating && pointer !== null) cancelStroke();
      navigating = true;startPinch();
      update();
      return;
    }
    if (preview) return;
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
    addPoint(e,1);update();
  };
  surface.onpointermove = e => {
    if (!contacts.has(e.pointerId)) return;
    contacts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if (navigating) {
      movePinch();
      return;
    }
    if (pointer !== e.pointerId || !pending || polygon() || tool.value === "circle") return;
    addPoint(e,2);queue();
  };
  surface.onpointerup = e => {
    contacts.delete(e.pointerId);
    if(navigating)startPinch();
    if (!contacts.size) navigating = false;
    if (pointer !== e.pointerId) return;
    pointer = null;
    if (!polygon()) {
      if (tool.value !== "circle") addPoint(e,1);
      finish();
    } else update();
  };
  surface.onpointercancel = e => {
    contacts.delete(e.pointerId);
    if(navigating)startPinch();
    if (!contacts.size) navigating = false;
    if (pointer === e.pointerId) cancelStroke();
    update();
  };
  tool.onchange = () => {pending=null;hint="";update();};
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
    if (pending) {pending.points.pop();if (!pending.points.length) pending=null;else remaining++;}
    else if (index) index--;
    update();
  };
  el("[data-redo]").onclick = () => {hint="";if (index < history.length-1) index++; update();};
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
