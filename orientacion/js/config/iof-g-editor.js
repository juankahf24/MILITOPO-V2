/* Edición local de catálogos C–H. Los identificadores existentes se conservan. */
window.MilitopoIofEditor = (() => {
  const editors = {};
  const groups = ["c","d","e","f","g","h"];
  let catalogues;
  let renderSerial=0;
  function createEditor(group) {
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
  let options, originals, drafts = new Map(), readError = false;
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
    } catch {readError=true;}
    sortG();
  }
  function savedEntry(id){return drafts.get(id) || published.get(id);}
  function symbol(id){
    // Generar el dibujo al primer uso. Al guardar se sustituye la entrada completa.
    const entry=savedEntry(id);
    if(!entry)return;
    return entry.svg??=geometry(entry);
  }
  function entries(){return [...new Map([...published, ...drafts]).values()].map(({svg,...rest})=>structuredClone(rest));}
  function open(selected,onClose) {
    if(!options||document.querySelector("#iofGWorkshop"))return;
    if(readError){alert("No se pudo leer el catálogo local. Conserva los datos de este navegador.");return;}
    const d=document.createElement("dialog");d.id="iofGWorkshop";d.className="iof-measure-dialog";
    d.setAttribute("aria-label","Editor de símbolos "+group.toUpperCase());
    d.innerHTML=`<header class="g-header"><h3>Editor de símbolos ${group.toUpperCase()}</h3><button data-close>Cerrar</button></header>
      <details class="g-settings"><summary>Catálogo, nombre y plantilla</summary><div>
        <p>Guarda y exporta el catálogo para conservar tus cambios.${group==="f"?" Las cuatro medidas se introducen con «Editar medida · F» en la baliza. Aquí editas los símbolos gráficos.":""}</p>
        <label>Símbolo que vas a editar<select data-id></select></label>
        <label>Plantilla<select data-base></select></label>
        <label data-dir-label>Orientación<select data-dir></select></label>
        <label>Nombre en la tabla ${group.toUpperCase()}<input data-name maxlength="90" autocomplete="off"></label>
        <button data-export>Exportar todos los símbolos · C–H</button>
      </div></details>
      <div class="g-tools">
        <label>Herramienta<select data-tool><option value="free">Trazo libre</option><option value="line">Línea recta</option><option value="circle">Círculo</option><option value="rect">Rectángulo</option><option value="curve_open">Curva abierta</option><option value="curve_closed">Curva cerrada</option><option value="erase">Goma</option><option value="edit">Ajustar puntos</option></select></label>
        <label>Grosor nuevo trazo <output data-width-label>4</output><input data-width type="range" min="1" max="10" step=".5" value="4"></label>
        <button data-undo>Deshacer</button><button data-curve-finish hidden>Terminar curva</button>
        <small data-help></small>
      </div>
      <div class="g-stage"><div data-pad aria-label="Vista previa y zona de dibujo"></div></div>
      <div class="g-bottom"><p data-status role="status"></p><footer><button data-save>Guardar cambios</button><button data-new>Añadir como nuevo</button></footer></div>`;
    document.body.append(d);
    const q=s=>d.querySelector(s), id=q("[data-id]"),base=q("[data-base]"),dir=q("[data-dir]"),name=q("[data-name]"),pad=q("[data-pad]"),status=q("[data-status]");
    const tool=q("[data-tool]");
    const width=q("[data-width]");
    width.oninput=()=>{q("[data-width-label]").value=width.value;};
    let lineWidths=[],lines=[],shapes=[],erasures=[],history=[],drawing=null,dirty=false,pendingCurve=null,pointDrag=null,curveUndo=[];
    const help = {free:"Dibuja con el dedo.",line:"Arrastra desde el inicio hasta el final de la línea.",circle:"Toca el centro y arrastra para ajustar el radio del círculo.",rect:"Arrastra entre dos esquinas opuestas del rectángulo.",curve_open:"Toca para añadir puntos. Arrastra los puntos azules para ajustar la curva y pulsa Terminar curva.",curve_closed:"Toca al menos tres puntos. Arrástralos para ajustar el contorno y pulsa Terminar curva.",erase:"Arrastra la goma sobre la parte que quieres borrar. Ajusta su tamaño con Grosor.",edit:"Arrastra los puntos azules de las curvas terminadas para ajustar su forma."};
    tool.onchange=()=>{
      if(pendingCurve && !finishCurve()){tool.value=pendingCurve.type;return;}
      q("[data-help]").textContent=help[tool.value];
      q("[data-curve-finish]").hidden=!tool.value.startsWith("curve_");
      paint();
    };
    function populate(key){
      const available=options.filter(([v])=>v && !(group==="f" && readIofDimension(v)));
      id.replaceChildren(...available.map(([v,n])=>new Option(cleanIofLabel(n),v)));
      id.value=available.some(([v])=>v===key)?key:(available[0]?.[0]||"");
    }
    base.add(new Option("Gráfico original","original"));base.add(new Option("Dibujo libre","blank"));
    if(group==="g")for(const [k,[label]] of Object.entries(templates))base.add(new Option(label,k));
    directions.forEach((v,i)=>dir.add(new Option(v,String(i))));
    let originalKey="",editing="";
    function entry(){return {id:editing,name:name.value.trim(),base:base.value==="original"?originalKey:base.value,direction:Number(dir.value),lines,lineWidths,shapes,erasures,order:history.slice()};}
    function editableCurves(){
      if(pendingCurve)return [{curve:pendingCurve,index:-1}];
      if(!tool.value.startsWith("curve_") && tool.value!=="edit")return [];
      return shapes.map((curve,index)=>({curve,index})).filter(({curve})=>curve.type.startsWith("curve_"));
    }
    function nearestPoint(location){
      const radius=18*100/pad.getBoundingClientRect().width;
      let closest=null,distance=radius;
      for(const {curve,index} of editableCurves())curve.points.forEach((value,pointIndex)=>{
        const delta=Math.hypot(value[0]-location[0],value[1]-location[1]);
        if(delta<distance){distance=delta;closest={curve,index,pointIndex};}
      });
      return closest;
    }
    function paint(){
      const compass=Object.hasOwn(templates,base.value) && base.value!=="curva";
      for(let i=0;i<8;i++)dir.options[i].text=compass?directions[i]:i*45+"°";
      dir.previousSibling.textContent=compass?"Orientación":"Giro respecto al dibujo original";
      dir.disabled=base.value==="blank";
      const preview=entry();
      if(pendingCurve)preview.shapes=[...shapes,pendingCurve];
      pad.innerHTML=geometry(preview);
      const svg=pad.querySelector("svg");
      for(const {curve} of editableCurves()){
        for(const [x,y] of curve.points){
          const dot=document.createElementNS("http://www.w3.org/2000/svg","circle");
          dot.setAttribute("cx",x);dot.setAttribute("cy",y);dot.setAttribute("r","1.4");
          dot.setAttribute("style","fill:#1e76bf;stroke:#fff;stroke-width:.4");
          svg.append(dot);
        }
      }
      q("[data-undo]").disabled=!history.length&&!pendingCurve;
    }
    function load(){editing=id.value;const e=savedEntry(editing);originalKey=e?.base||editing;
      base.options[0].disabled=!Object.hasOwn(originals,originalKey);
      base.value=base.options[0].disabled?(e?.base||"blank"):"original";dir.value=String(e?.direction||0);
      name.value=id.selectedOptions[0]?.text||"Nuevo símbolo";lines=structuredClone(e?.lines||[]);lineWidths=e?.lineWidths?.slice()||lines.map(()=>4);shapes=structuredClone(e?.shapes||[]);erasures=structuredClone(e?.erasures||[]);pendingCurve=null;pointDrag=null;curveUndo=[];history=structuredClone(e?.order)||[...lines.map(()=>"free"),...shapes.map(()=>"shape"),...erasures.map(()=>"erase")];drawing=null;dirty=false;paint();}
    populate(selected);load();tool.onchange();
    function finishCurve(){
      if(!pendingCurve)return true;
      const minimum=pendingCurve.type==="curve_closed"?3:2;
      if(pendingCurve.points.length<minimum){
        status.textContent="Añade al menos "+minimum+" puntos para terminar la curva.";
        return false;
      }
      shapes.push(pendingCurve);history.push("shape");pendingCurve=null;curveUndo=[];dirty=true;paint();
      status.textContent="Curva terminada.";return true;
    }
    q("[data-curve-finish]").onclick=finishCurve;
    id.onchange=()=>{if(dirty&&!confirm("¿Descartar los cambios sin guardar?")){id.value=editing;return;}status.textContent="";load();};
    function changeTemplate(){
      pendingCurve=null;curveUndo=[];
      dirty=true;
      if(templates[base.value])name.value=templates[base.value][0]+(base.value==="curva"?"":" "+directions[Number(dir.value)]);
      paint();}
    base.onchange=dir.onchange=changeTemplate;name.oninput=()=>{dirty=true;};
    function point(e){const rect=pad.getBoundingClientRect();return [e.clientX-rect.left,e.clientY-rect.top].map(v=>Math.max(0,Math.min(100,Math.round(v*1000/rect.width)/10)));}
    pad.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      const start=point(e);
      const handle=nearestPoint(start);
      if(handle){
        pointDrag={...handle,from:handle.curve.points[handle.pointIndex].slice(),
          previous:handle.index<0?structuredClone(handle.curve.points):null,pointerId:e.pointerId};
        pad.setPointerCapture(e.pointerId);
        return;
      }
      if(tool.value==="edit")return;
      if(tool.value.startsWith("curve_")){
        if(!pendingCurve)pendingCurve={type:tool.value,points:[],width:Number(width.value)};
        curveUndo.push(structuredClone(pendingCurve.points));
        pendingCurve.points.push(start);dirty=true;paint();return;
      }
      if(tool.value==="erase"){
        drawing={points:[start],width:Number(width.value),lineCount:lines.length,shapeCount:shapes.length};
        erasures.push(drawing);history.push("erase");
      }else if(tool.value==="free"){
        drawing={points:[start]};
        lines.push(drawing.points);
        lineWidths.push(Number(width.value));
        history.push("free");
      }else{
        drawing={type:tool.value,from:start,to:start,width:Number(width.value)};
        shapes.push(drawing);
        history.push("shape");
      }
      dirty=true;
      pad.setPointerCapture(e.pointerId);
      paint();
    };
    pad.onpointermove=e=>{
      if(!e.isPrimary)return;
      const p=point(e);
      if(pointDrag){
        if(pointDrag.pointerId!==e.pointerId)return;
        pointDrag.curve.points[pointDrag.pointIndex]=p;
        paint();return;
      }
      if(!drawing)return;
      if(drawing.points){
        const last=drawing.points.at(-1);
        if(p[0]!==last[0]||p[1]!==last[1])drawing.points.push(p);
      }else drawing.to=p;
      paint();
    };
    function endPointDrag(cancelled=false){
      if(!pointDrag)return;
      const drag=pointDrag,to=drag.curve.points[drag.pointIndex].slice();
      pointDrag=null;
      if(cancelled){drag.curve.points[drag.pointIndex]=drag.from;paint();return;}
      if(to[0]===drag.from[0] && to[1]===drag.from[1])return;
      if(drag.index<0)curveUndo.push(drag.previous);
      else history.push({type:"move",shapeIndex:drag.index,pointIndex:drag.pointIndex,from:drag.from,to});
      dirty=true;paint();
    }
    pad.onpointerup=e=>{
      if(pointDrag?.pointerId===e.pointerId){pad.onpointermove(e);endPointDrag();}
      if(drawing){pad.onpointermove(e);drawing=null;}
    };
    pad.onpointercancel=()=>{endPointDrag(true);drawing=null;};
    pad.onlostpointercapture=()=>{endPointDrag();drawing=null;};
    q("[data-undo]").onclick=()=>{
      if(pendingCurve){
        pendingCurve.points=curveUndo.pop()||pendingCurve.points.slice(0,-1);
        if(!pendingCurve.points.length){pendingCurve=null;curveUndo=[];}
      }else{
        const operation=history.pop();
        if(operation?.type==="move"){
          shapes[operation.shapeIndex].points[operation.pointIndex]=operation.from.slice();
        }else if(operation==="erase")erasures.pop();
        else if(operation==="shape")shapes.pop();
        else {lines.pop();lineWidths.pop();}
      }
      drawing=null;dirty=true;paint();
    };
    function save(asNew){
      if(!finishCurve())return;
      const e=entry();if(/[<>&"']/.test(e.name)){status.textContent="Utiliza un nombre sin signos de marcado.";return;}
      if(!e.name||(e.base==="blank"&&!lines.length&&!shapes.length)){status.textContent="Escribe un nombre y añade un dibujo.";return;}
      if(options.some(([k,n])=>(asNew||k!==editing)&&n.localeCompare(e.name,"es",{sensitivity:"base"})===0)){status.textContent="Ese nombre ya existe. Elige otro para distinguir el símbolo.";return;}
      if(asNew || !e.id)e.id=group+"_"+crypto.randomUUID().replaceAll("-","");
      if(group==="d" && e.id==="monticulo")e.labelRevision=1;
      const next=new Map(drafts);e.svg=geometry(e);next.set(e.id,e);
      try{localStorage.setItem(storageKey,JSON.stringify([...next.values()].map(({svg,...rest})=>rest)));}
      catch{status.textContent="No se pudo guardar en este dispositivo.";return;}
      drafts=next;apply(e);sortG();populate(e.id);load();status.textContent="Símbolo guardado en este dispositivo.";
    }
    q("[data-new]").onclick=()=>save(true);q("[data-save]").onclick=()=>save(false);
    q("[data-export]").onclick=()=>{
      if(dirty || pendingCurve){status.textContent="Guarda el símbolo antes de exportar.";return;}
      exportAll(d);
      status.textContent="Catálogo preparado para guardar o compartir.";
    };
    function close(){if(!dirty||confirm("¿Cerrar y descartar los cambios sin guardar?"))d.close();}
    d.oncancel=e=>{e.preventDefault();close();};q("[data-close]").onclick=close;
    const stage=q(".g-stage");
    const resize=new ResizeObserver(()=>{
      const size=Math.max(0,Math.floor(Math.min(stage.clientWidth,stage.clientHeight)));
      pad.style.width=size+"px";
    });
    d.onclose=()=>{resize.disconnect();d.remove();onClose();};
    d.showModal();
    resize.observe(stage);
  }
  return {init,open,symbol,entries,ready:()=>!readError};
  }
  function init(options,symbols) {
    catalogues=options;
    for(const group of groups)editors[group]=createEditor(group);
    for(const group of groups)editors[group].init(options[group],symbols[group]||{});
  }
  function open(group,selected,onClose) {
    editors[group]?.open(selected,onClose);
  }
  function symbol(group,id){return editors[group]?.symbol(id);}
  function exportAll(parent=document.body) {
    if(!catalogues)return;
    if(groups.some(group=>!editors[group].ready())){
      alert("No se pudo leer uno de los catálogos locales. Conserva los datos de este navegador antes de exportar.");
      return;
    }
    const columns={};
    for(const group of groups) {
      columns[group]={
        symbols:catalogues[group].filter(([id])=>id).map(([id,name])=>{
          const manual=group==="f"?readIofDimension(id):null;
          return {id,name:cleanIofLabel(name),svg:iofSymbol(group,id),...(manual?{manual:true,dimension:manual.kind,help:manual.spec.help}: {})};
        }),
        edits:editors[group].entries()
      };
    }
    const payload={format:"militopo-iof-ch-v1",createdAt:new Date().toISOString(),columns};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
    const a=document.createElement("a");
    a.href=url;a.download="MILITOPO_catalogo_C_H.json";parent.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  return {init,open,symbol,exportAll};
})();
