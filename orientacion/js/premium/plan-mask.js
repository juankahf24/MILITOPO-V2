/* Coordenadas WGS84 y anchuras en metros, independientes de la capa y del zoom. */
(() => {
  const maxPoints = 3000, maxShapes = 160;
  function normalize(value) {
    if (!value) return null;
    if (value.version !== 1 || typeof value.hidden !== "boolean" ||
        !Array.isArray(value.shapes) || value.shapes.length > maxShapes)
      throw new Error("Formato de plano parcial no compatible");
    let count = 0;
    for (const shape of value.shapes) {
      if (!shape || !["brush", "polygon"].includes(shape.type) ||
          typeof shape.reveal !== "boolean" || !Number.isFinite(shape.width) ||
          shape.width < 5 || shape.width > 500 || !Array.isArray(shape.points) ||
          shape.points.length < (shape.type === "polygon" ? 3 : 1))
        throw new Error("Trazo de plano parcial no válido");
      count += shape.points.length;
      if (count > maxPoints || shape.points.some(p => !p || !Number.isFinite(p.lat) ||
          !Number.isFinite(p.lng) || Math.abs(p.lat) > 85.05113 || Math.abs(p.lng) > 180))
        throw new Error("Coordenadas del plano parcial no válidas");
    }
    return value.hidden || value.shapes.length ? value : null;
  }

  function paint(ctx, width, height, mask, project, pixelsPerMetre) {
    ctx.clearRect(0, 0, width, height);
    if (!mask) return;
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = "#fff";
    ctx.lineJoin = ctx.lineCap = "round";
    if (mask.hidden) ctx.fillRect(0, 0, width, height);
    for (const shape of mask.shapes) {
      const first = shape.points[0];
      if (!first) continue;
      ctx.globalCompositeOperation = shape.reveal ? "destination-out" : "source-over";
      ctx.lineWidth = shape.width * pixelsPerMetre(first);
      const start = project(first);
      ctx.beginPath();
      if (shape.points.length === 1) {
        ctx.arc(start.x, start.y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.moveTo(start.x, start.y);
      for (let i = 1; i < shape.points.length; i++) {
        const pt = project(shape.points[i]);
        ctx.lineTo(pt.x, pt.y);
      }
      if (shape.type === "polygon") { ctx.closePath(); ctx.fill(); }
      else ctx.stroke();
    }
    ctx.restore();
  }

  function pdfImage(value, bounds) {
    const mask = normalize(value);
    if (!mask) return "";
    const canvas = document.createElement("canvas");
    canvas.width = 2048;
    canvas.height = Math.round(canvas.width * bounds.heightM / bounds.widthM);
    const project = p => ({
      x:(p.lng-bounds.west)/(bounds.east-bounds.west)*canvas.width,
      y:(bounds.north-p.lat)/(bounds.north-bounds.south)*canvas.height
    });
    paint(canvas.getContext("2d"), canvas.width, canvas.height, mask, project, () => canvas.width / bounds.widthM);
    return canvas.toDataURL("image/png");
  }
  globalThis.MilitopoPlanMask = Object.freeze({normalize, paint, pdfImage, maxPoints, maxShapes});
})();
