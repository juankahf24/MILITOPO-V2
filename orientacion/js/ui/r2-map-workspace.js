/* Soporte de cartografía de Orientación. El asistente gestiona la edición.
   El motor de impresión y la restauración de planos necesitan #map con medidas
   reales y una ranura estable. No se monta el antiguo editor de pantalla completa. */
(() => {
  function mountMap() {
    const map = document.getElementById("map");
    if (!map || document.getElementById("r2MapStage")) return;
    const stage = document.createElement("div");
    stage.id = "r2MapStage";
    stage.className = "r2-map-stage";
    stage.setAttribute("aria-hidden", "true");
    stage.inert = true;
    const slot = document.createElement("div");
    slot.className = "r2-map-slot";
    stage.append(slot);
    document.body.prepend(stage);
    slot.append(map);
    window.dispatchEvent(new Event("resize"));
    // Conservar la recuperación de las cotas de los recorridos existentes.
    setTimeout(async () => {
      try { await window.MILITOPO_R2_BRIDGE?.ensureRouteElevations?.(); }
      catch (error) { console.warn("[MILITOPO] Cotas pendientes", error); }
    }, 450);
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", mountMap, {once:true});
  else mountMap();
})();
