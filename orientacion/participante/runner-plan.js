/* Vista del plano parcial durante la carrera y capa compartida con el histórico. */
(() => {
  function coverMap(map, value) {
    if (!value) return;
    const mask = MilitopoPlanMask.normalize(value);
    if (!mask) return;
    const L = globalThis.L;
    const pane = map.createPane("participantMask");
    pane.style.zIndex = "350";
    pane.style.pointerEvents = "none";
    const canvas = L.DomUtil.create("canvas", "", pane);
    const background = map.getPane("tilePane");
    let lastSize, origin, lastZoom;
    const padding = 96;
    function draw() {
      const size = map.getSize(), corner = map.containerPointToLayerPoint([0,0]);
      const zoom = map.getZoom();
      if (origin && zoom === lastZoom && lastSize.equals(size) &&
          Math.abs(corner.x-origin.x) < padding && Math.abs(corner.y-origin.y) < padding) return;
      origin = corner; lastZoom = zoom; lastSize = size;
      const offset = origin.subtract([padding,padding]);
      const width = size.x+2*padding, height = size.y+2*padding;
      const ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.style.width = width+"px";canvas.style.height = height+"px";
      const w = Math.round(width*ratio), h = Math.round(height*ratio);
      if (canvas.width !== w || canvas.height !== h) {canvas.width=w;canvas.height=h;}
      L.DomUtil.setPosition(canvas, offset);
      const ctx = canvas.getContext("2d");
      ctx.setTransform(ratio,0,0,ratio,0,0);
      MilitopoPlanMask.paint(ctx,width,height,mask,
        p => map.latLngToLayerPoint(p).subtract(offset),
        p => map.options.crs.scale(zoom)/(40075016.686*Math.cos(p.lat*Math.PI/180)));
    }
    function startZoom() {background.style.visibility="hidden";}
    function endZoom() {origin=null;draw();background.style.visibility="";}
    map.getContainer().style.backgroundColor = "#fff";
    map.on("move resize viewreset",draw).on("zoomstart",startZoom).on("zoomend",endZoom);
    map.once("unload",()=>{map.off("move resize viewreset",draw).off("zoomstart",startZoom).off("zoomend",endZoom);});
    draw();
  }

  let opened = null;
  function close() {if (opened?.open) opened.close();}
  function open({plan, eventId, isCurrent, ensureLeaflet, createBase}) {
    if (opened?.open || !isCurrent()) return;
    const dialog = document.createElement("dialog");
    dialog.className = "mpm";
    dialog.setAttribute("aria-label","Plano del recorrido");
    dialog.innerHTML = '<header><h2>Plano del recorrido</h2><button type="button">Cerrar</button></header><p role="status">Cargando plano…</p><div class="mpm-view"><div class="mpm-map"></div></div>';
    const status = dialog.querySelector("[role=status]");
    let map, ownedUrl, observer;
    dialog.querySelector("button").onclick = () => dialog.close();
    const authChanged = () => {if (!isCurrent() && dialog.open) dialog.close();};
    window.addEventListener("militopo:v2-auth-ready",authChanged);
    dialog.addEventListener("close",()=>{
      window.removeEventListener("militopo:v2-auth-ready",authChanged);
      observer?.disconnect();map?.remove();if (ownedUrl) URL.revokeObjectURL(ownedUrl);
      if (opened === dialog) opened=null;
      dialog.remove();
    },{once:true});
    document.body.append(dialog);dialog.showModal();opened=dialog;
    const active = () => dialog.open && isCurrent();
    (async()=>{
      await ensureLeaflet();
      if (!active()) return;
      const L = globalThis.L;
      const points = [plan.start,...plan.controls,plan.finish].filter(
        p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng));
      if (!points.length) throw Error("Faltan coordenadas en este recorrido.");
      const coords = points.map(p=>[p.lat,p.lng]);
      map = L.map(dialog.querySelector(".mpm-map"), {
        maxZoom:22,zoomAnimation:false,fadeAnimation:false,maxBounds:[[-85,-180],[85,180]],maxBoundsViscosity:1
      }).fitBounds(coords,{padding:[22,22],maxZoom:17});
      coverMap(map,plan.planMask);
      const base = await createBase(plan,eventId);
      if (!active()) {if (base.url) URL.revokeObjectURL(base.url);return;}
      ownedUrl = base.url;
      base.layer.addTo(map);
      if(plan.courseFormat==="mixed"){
        const byId=new Map(points.map(p=>[p.checkpointId,[p.lat,p.lng]]));
        for(const [a,b] of globalThis.MilitopoMixed.edges(plan.mixedBlocks)){
          if(byId.has(a)&&byId.has(b))L.polyline([byId.get(a),byId.get(b)],{color:"#941079",dashArray:"10 6",weight:3,interactive:false}).addTo(map);
        }
      }else if (!["score","free"].includes(plan.courseFormat) && coords.length>1) L.polyline(coords,{color:"#941079",weight:2,interactive:false}).addTo(map);
      for (const point of points) {
        const label=document.createElement("span");label.textContent=point.checkpointId+(plan.scoreRules?.points?.[point.checkpointId]?" · "+Number(plan.scoreRules.points[point.checkpointId]):"");
        L.circleMarker([point.lat,point.lng],{radius:6,color:"#941079",weight:2,fill:false})
          .bindTooltip(label,{permanent:true,direction:"right"}).addTo(map);
      }
      status.textContent = "Plano parcial · "+(plan.routeId || "Mi recorrido");
      observer = new ResizeObserver(()=>map.invalidateSize({pan:false}));
      observer.observe(dialog.querySelector(".mpm-view"));
    })().catch(error=>{
      if (active()) status.textContent = error?.message || "No se pudo cargar el plano.";
    });
  }
  globalThis.MilitopoRunnerPlan = Object.freeze({coverMap,open,close});
})();
