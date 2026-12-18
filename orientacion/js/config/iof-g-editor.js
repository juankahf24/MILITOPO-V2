/* Catálogo de solo lectura. Conserva los símbolos y borradores locales anteriores. */
window.MilitopoIofCatalog = (() => {
  const readers = {};
  const groups = ["c","d","e","f","g","h"];
  let renderSerial=0;
  function createReader(group) {
  const storageKey = "militopo.iof."+group+".catalogue.v1";
  const directions = ["norte","noreste","este","sureste","sur","suroeste","oeste","noroeste"];
  const templates = {
    lado:["Lado",'<circle cx="50" cy="50" r="22"/><circle class="fill" cx="50" cy="20" r="4"/>'],
    borde:["Borde",'<circle cx="50" cy="50" r="22"/><path d="M50 20v16"/>'],
    parte:["Parte",'<circle cx="50" cy="50" r="22"/><circle class="fill" cx="50" cy="38" r="4"/>'],
    dentro:["Esquina interior",'<path d="M19 66l31-31 31 31"/><circle class="fill" cx="50" cy="51" r="4"/>'],
    fuera:["Esquina exterior",'<path d="M19 66l31-31 31 31"/><circle class="fill" cx="50" cy="24" r="4"/>'],
    punta:["Punta",'<path d="M32 79l18-48 18 48"/><circle class="fill" cx="50" cy="20" r="4"/>'],
    fin:["Extremo",'<path d="M50 79V27m-12 0h24"/>'],
    pie:["Al pie",'<circle cx="50" cy="55" r="21"/><path d="M50 13v13h14"/>'],
    curva:["Curva",'<path d="M68 20L34 47q-4 3 0 6l34 27"/>']
  };
  const published = new Map();
  let options, originals, drafts = new Map();
  function curvePath(points,closed) {
    if(!points.length)return "";
    if(points.length===1)return "M"+points[0].join(" ");
    let path="M"+points[0].join(" ");
    const count=points.length;
    const at=i=>closed?points[(i+count)%count]:points[Math.max(0,Math.min(count-1,i))];
    for(let i=0;i<(closed?count:count-1);i++){
      const a=at(i-1),b=at(i),c=at(i+1),d=at(i+2);
      const first=b.map((v,k)=>v+(c[k]-a[k])/6);
      const second=c.map((v,k)=>v-(d[k]-b[k])/6);
      path+=" C"+first.join(" ")+" "+second.join(" ")+" "+c.join(" ");
    }
    return path+(closed?" Z":"");
  }
  function geometry(entry) {
    const original = originals[entry.base];
    const shape = templates[entry.base]?.[1] || "";
    const angle = entry.direction * 45;
    const strokes = entry.lines.map((points,i) => {
      const width = entry.lineWidths?.[i] ?? 4;
      return points.length === 1
        ? '<circle class="fill" cx="'+points[0][0]+'" cy="'+points[0][1]+'" r="'+width/2+'"/>'
        : '<polyline style="fill:none;stroke:#111;stroke-width:'+width+'" points="'+points.map(p=>p.join(",")).join(" ")+'"/>';
    });
    const figures = (entry.shapes || []).map(shape => {
      const style = ' style="fill:none;stroke:#111;stroke-width:'+(shape.width ?? 4)+'"';
      if (["curve_open","curve_closed"].includes(shape.type))return '<path'+style+' d="'+curvePath(shape.points,shape.type==="curve_closed")+'"/>';
      const [x,y] = shape.from, [ex,ey] = shape.to;
      if (shape.type === "line") return '<line'+style+' x1="'+x+'" y1="'+y+'" x2="'+ex+'" y2="'+ey+'"/>';
      if (shape.type === "circle") {
        const radius = Math.min(Math.hypot(ex-x,ey-y),x,y,100-x,100-y);
        return '<circle'+style+' cx="'+x+'" cy="'+y+'" r="'+radius+'"/>';
      }
      return '<rect'+style+' x="'+Math.min(x,ex)+'" y="'+Math.min(y,ey)+'" width="'+Math.abs(ex-x)+'" height="'+Math.abs(ey-y)+'"/>';
    });
    const base = original ? original.replace(/^<svg\b/,'<svg style="width:100px;height:100px" width="100" height="100"') : shape;
    const erasures=entry.erasures||[];
    if (original && !angle && !strokes.length && !figures.length && !erasures.length) return original;
    let content='<g transform="rotate('+angle+' 50 50)">'+base+'</g>';
    let definitions="",lineIndex=0,shapeIndex=0;
    const serial=++renderSerial;
    erasures.forEach((stroke,index)=>{
      const lineEnd=Math.min(strokes.length,stroke.lineCount ?? strokes.length);
      const shapeEnd=Math.min(figures.length,stroke.shapeCount ?? figures.length);
      content+=strokes.slice(lineIndex,lineEnd).join("")+figures.slice(shapeIndex,shapeEnd).join("");
      lineIndex=lineEnd;shapeIndex=shapeEnd;
      const erased=stroke.points.length===1
        ? '<circle cx="'+stroke.points[0][0]+'" cy="'+stroke.points[0][1]+'" r="'+stroke.width/2+'" style="fill:#000;stroke:none"/>'
        : '<polyline points="'+stroke.points.map(p=>p.join(",")).join(" ")+'" style="fill:none;stroke:#000;stroke-width:'+stroke.width+';stroke-linecap:round;stroke-linejoin:round"/>';
      const maskId="iof-erase-"+group+"-"+serial+"-"+index;
      definitions+='<mask id="'+maskId+'" x="0" y="0" width="100" height="100" maskUnits="userSpaceOnUse" style="mask-type:luminance"><rect width="100" height="100" style="fill:#fff;stroke:none"/>'+erased+'</mask>';
      content='<g mask="url(#'+maskId+')">'+content+'</g>';
    });
    content+=strokes.slice(lineIndex).join("")+figures.slice(shapeIndex).join("");
    // Las referencias de la guía cambian al ordenar. Conservar los ID y los trazos originales.
    if(group==="g"){
      const dot=entry.id==="g_db8c2881c7694acd89343370ba0dc662"?[61.1,38.8]:
        entry.id==="g_4d628c93d3ce4f45a8a6f2caf31e81a9"?[42.2,37.6]:null;
      if(dot)content+='<circle cx="'+dot[0]+'" cy="'+dot[1]+'" r="4.85" style="fill:#111;stroke:none"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" class="iof-g-svg" viewBox="0 0 100 100"><defs>'+definitions+'</defs><g fill="none" stroke="#111" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">'+content+'</g></svg>';
  }

  function validPoint(p) {
    return Array.isArray(p) && p.length === 2 && p.every(n => Number.isFinite(n) && n >= 0 && n <= 100);
  }
  function validWidth(value) {
    return Number.isFinite(value) && value >= 1 && value <= 10;
  }
  function valid(e) {
    return e && /^[a-z0-9_]+$/.test(e.id) && typeof e.name==="string" && e.name.trim().length &&
      (Object.hasOwn(originals,e.base)||(group==="g" && Object.hasOwn(templates,e.base))||e.base==="blank") &&
      (e.erasures === undefined || (Array.isArray(e.erasures) && e.erasures.every(stroke=>(stroke.lineCount===undefined||(Number.isInteger(stroke.lineCount)&&stroke.lineCount>=0))&&(stroke.shapeCount===undefined||(Number.isInteger(stroke.shapeCount)&&stroke.shapeCount>=0))&&validWidth(stroke.width)&&Array.isArray(stroke.points)&&stroke.points.length&&stroke.points.every(validPoint)))) &&
      (e.shapes === undefined || (Array.isArray(e.shapes) && e.shapes.every(shape =>
        (shape.width === undefined || validWidth(shape.width)) &&
        (["curve_open","curve_closed"].includes(shape.type)
          ? Array.isArray(shape.points) && shape.points.length >= (shape.type==="curve_closed"?3:2) && shape.points.every(validPoint)
          : ["line","circle","rect"].includes(shape.type) && validPoint(shape.from) && validPoint(shape.to))))) &&
      (e.lineWidths === undefined || (Array.isArray(e.lineWidths) && e.lineWidths.length === e.lines.length && e.lineWidths.every(validWidth))) &&
      Number.isInteger(e.direction)&&e.direction>=0&&e.direction<8&&Array.isArray(e.lines)&&
      e.lines.every(line=>Array.isArray(line)&&line.length&&line.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=100))) &&
      (e.order===undefined || (Array.isArray(e.order) &&
        e.order.every(operation=>["free","shape","erase"].includes(operation) ||
          (operation && operation.type==="move" && Number.isInteger(operation.shapeIndex) &&
           operation.shapeIndex>=0 && operation.shapeIndex<(e.shapes||[]).length &&
           Number.isInteger(operation.pointIndex) && operation.pointIndex>=0 &&
           operation.pointIndex<(e.shapes[operation.shapeIndex].points||[]).length &&
           validPoint(operation.from) && validPoint(operation.to))) &&
        e.order.filter(x=>x==="free").length===e.lines.length &&
        e.order.filter(x=>x==="shape").length===(e.shapes||[]).length &&
        e.order.filter(x=>x==="erase").length===(e.erasures||[]).length));
  }
  const byName=new Intl.Collator("es",{sensitivity:"base",numeric:true});
  function sortG(){
    if(group==="f"){
      // Mantener la lectura de diseños antiguos sin ofrecer la curva de F en la lista.
      const retired=options.findIndex(([key])=>key==="combo_curva");
      if(retired>=0)options.splice(retired,1);
    }
    if(group==="g")for(const item of options){
      const end=/^(norte|noreste|este|sureste|sur|suroeste|sudoeste|oeste|noroeste)_fin$/.exec(item[0]);
      if(end){
        item[1]="Fin "+(end[1]==="sudoeste"?"suroeste":end[1]);
        const entry=savedEntry(item[0]);
        if(entry)entry.name=item[1];
      }
    }
    if(group==="g")options.sort(([k,a],[l,b])=>!k?-1:!l?1:byName.compare(cleanIofLabel(a),cleanIofLabel(b))||k.localeCompare(l));
  }
  function apply(e) {
    const row=options.find(([id])=>id===e.id);
    if(row)row[1]=e.name;else options.push([e.id,e.name]);
  }
  function init(list,symbols) {
    options=list; originals={...symbols};
    for(const [id] of list) {
      if(!id || (group==="f" && readIofDimension(id)))continue;
      originals[id]=iofSymbol(group,id)||symbols[id]||"";
    }
    for (const entry of window.MILITOPO_IOF_PUBLISHED?.[group] || []) {
      published.set(entry.id, {...entry, svg:undefined});
      apply(entry);
    }
    try {
      const entries=JSON.parse(localStorage.getItem(storageKey)||"[]");
      if(!Array.isArray(entries)||!entries.every(valid))throw Error();
      for(const entry of entries){
        // Un borrador anterior puede conservar el nombre publicado y tener trazos propios.
        if(group==="d" && entry.id==="monticulo" && entry.name==="Montículo" && !entry.labelRevision)entry.name="Cota";
        delete entry.svg;drafts.set(entry.id,entry);apply(entry);
      }
    } catch { /* Mantener el catálogo publicado ante un borrador local ilegible. */ }
    sortG();
  }
  function savedEntry(id){return drafts.get(id) || published.get(id);}
  function symbol(id){
    // Generar el dibujo al primer uso. Al guardar se sustituye la entrada completa.
    const entry=savedEntry(id);
    if(!entry)return;
    return entry.svg??=geometry(entry);
  }
  return {init,symbol};
  }
  function init(options,symbols) {
    for(const group of groups)readers[group]=createReader(group);
    for(const group of groups)readers[group].init(options[group],symbols[group]||{});
  }
  function symbol(group,id){return readers[group]?.symbol(id);}
  return {init,symbol};
})();
