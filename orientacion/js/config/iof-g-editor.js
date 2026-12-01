/* Edición local del catálogo G. Los identificadores existentes se conservan. */
window.MilitopoIofEditor = (() => {
  const editors = {};
  const groups = ["c","d","e","f","g","h"];
  let catalogues;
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
  let options, originals, drafts = new Map(), readError = false;
  function geometry(entry) {
    const original = originals[entry.base];
    const shape = templates[entry.base]?.[1] || "";
    const angle = entry.direction * 45;
    const strokes = entry.lines.map((points,i) => {
      const width = entry.lineWidths?.[i] ?? 4;
      return points.length === 1
        ? '<circle class="fill" cx="'+points[0][0]+'" cy="'+points[0][1]+'" r="'+width/2+'"/>'
        : '<polyline style="fill:none;stroke:#111;stroke-width:'+width+'" points="'+points.map(p=>p.join(",")).join(" ")+'"/>';
    }).join("");
    const figures = (entry.shapes || []).map(shape => {
      const [x,y] = shape.from, [ex,ey] = shape.to;
      const style = ' style="fill:none;stroke:#111;stroke-width:'+(shape.width ?? 4)+'"';
      if (shape.type === "line") return '<line'+style+' x1="'+x+'" y1="'+y+'" x2="'+ex+'" y2="'+ey+'"/>';
      if (shape.type === "circle") {
        const radius = Math.min(Math.hypot(ex-x,ey-y),x,y,100-x,100-y);
        return '<circle'+style+' cx="'+x+'" cy="'+y+'" r="'+radius+'"/>';
      }
      return '<rect'+style+' x="'+Math.min(x,ex)+'" y="'+Math.min(y,ey)+'" width="'+Math.abs(ex-x)+'" height="'+Math.abs(ey-y)+'"/>';
    }).join("");
    if (original && !angle && !strokes && !figures) return original;
    const base = original ? original.replace(/^<svg\b/,'<svg width="100" height="100"') : shape;
    return '<svg xmlns="http://www.w3.org/2000/svg" class="iof-g-svg" viewBox="0 0 100 100"><g fill="none" stroke="#111" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate('+angle+' 50 50)">'+base+'</g>'+strokes+figures+'</g></svg>';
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
      (e.shapes === undefined || (Array.isArray(e.shapes) && e.shapes.every(shape => ["line","circle","rect"].includes(shape.type) && validPoint(shape.from) && validPoint(shape.to) && (shape.width === undefined || validWidth(shape.width))))) &&
      (e.lineWidths === undefined || (Array.isArray(e.lineWidths) && e.lineWidths.length === e.lines.length && e.lineWidths.every(validWidth))) &&
      Number.isInteger(e.direction)&&e.direction>=0&&e.direction<8&&Array.isArray(e.lines)&&
      e.lines.every(line=>Array.isArray(line)&&line.length&&line.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=100)));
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
    try {
      const entries=JSON.parse(localStorage.getItem(storageKey)||"[]");
      if(!Array.isArray(entries)||!entries.every(valid))throw Error();
      for(const entry of entries){entry.svg=geometry(entry);drafts.set(entry.id,entry);apply(entry);}
    } catch {readError=true;}
  }
  function symbol(id){return drafts.get(id)?.svg;}
  function entries(){return [...drafts.values()].map(({svg,...rest})=>structuredClone(rest));}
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
        <label>Nombre en la tabla G<input data-name maxlength="90" autocomplete="off"></label>
        <button data-export>Exportar todos los símbolos · C–H</button>
      </div></details>
      <div class="g-tools">
        <label>Herramienta<select data-tool><option value="free">Trazo libre</option><option value="line">Línea recta</option><option value="circle">Círculo</option><option value="rect">Rectángulo</option></select></label>
        <label>Grosor nuevo trazo <output data-width-label>4</output><input data-width type="range" min="1" max="10" step=".5" value="4"></label>
        <button data-undo>Deshacer</button>
        <small data-help></small>
      </div>
      <div class="g-stage"><div data-pad aria-label="Vista previa y zona de dibujo"></div></div>
      <div class="g-bottom"><p data-status role="status"></p><footer><button data-save>Guardar cambios</button><button data-new>Añadir como nuevo</button></footer></div>`;
    document.body.append(d);
    const q=s=>d.querySelector(s), id=q("[data-id]"),base=q("[data-base]"),dir=q("[data-dir]"),name=q("[data-name]"),pad=q("[data-pad]"),status=q("[data-status]");
    const tool=q("[data-tool]");
    const width=q("[data-width]");
    width.oninput=()=>{q("[data-width-label]").value=width.value;};
    let lineWidths=[],lines=[],shapes=[],history=[],drawing=null,dirty=false;
    const help = {free:"Dibuja con el dedo.",line:"Arrastra desde el inicio hasta el final de la línea.",circle:"Toca el centro y arrastra para ajustar el radio del círculo.",rect:"Arrastra entre dos esquinas opuestas del rectángulo."};
    tool.onchange=()=>{q("[data-help]").textContent=help[tool.value];};
    tool.onchange();
    function populate(key){
      const available=options.filter(([v])=>v && !(group==="f" && readIofDimension(v)));
      id.replaceChildren(...available.map(([v,n])=>new Option(cleanIofLabel(n),v)));
      id.value=available.some(([v])=>v===key)?key:(available[0]?.[0]||"");
    }
    base.add(new Option("Gráfico original","original"));base.add(new Option("Dibujo libre","blank"));
    if(group==="g")for(const [k,[label]] of Object.entries(templates))base.add(new Option(label,k));
    directions.forEach((v,i)=>dir.add(new Option(v,String(i))));
    let originalKey="",editing="";
    function entry(){return {id:editing,name:name.value.trim(),base:base.value==="original"?originalKey:base.value,direction:Number(dir.value),lines,lineWidths,shapes};}
    function paint(){
      const compass=Object.hasOwn(templates,base.value) && base.value!=="curva";
      for(let i=0;i<8;i++)dir.options[i].text=compass?directions[i]:i*45+"°";
      dir.previousSibling.textContent=compass?"Orientación":"Giro respecto al dibujo original";
      dir.disabled=base.value==="blank";
      pad.innerHTML=geometry(entry());q("[data-undo]").disabled=!lines.length&&!shapes.length;}
    function load(){editing=id.value;const e=drafts.get(editing);originalKey=e?.base||editing;
      base.options[0].disabled=!Object.hasOwn(originals,originalKey);
      base.value=base.options[0].disabled?(e?.base||"blank"):"original";dir.value=String(e?.direction||0);
      name.value=id.selectedOptions[0]?.text||"Nuevo símbolo";lines=structuredClone(e?.lines||[]);lineWidths=e?.lineWidths?.slice()||lines.map(()=>4);shapes=structuredClone(e?.shapes||[]);history=[...lines.map(()=>"free"),...shapes.map(()=>"shape")];drawing=null;dirty=false;paint();}
    populate(selected);load();
    id.onchange=()=>{if(dirty&&!confirm("¿Descartar los cambios sin guardar?")){id.value=editing;return;}status.textContent="";load();};
    function changeTemplate(){dirty=true;
      if(templates[base.value])name.value=templates[base.value][0]+(base.value==="curva"?"":" "+directions[Number(dir.value)]);
      paint();}
    base.onchange=dir.onchange=changeTemplate;name.oninput=()=>{dirty=true;};
    function point(e){const rect=pad.getBoundingClientRect();return [e.clientX-rect.left,e.clientY-rect.top].map(v=>Math.max(0,Math.min(100,Math.round(v*1000/rect.width)/10)));}
    pad.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      const start=point(e);
      if(tool.value==="free"){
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
      if(!drawing||!e.isPrimary)return;
      const p=point(e);
      if(drawing.points){
        const last=drawing.points.at(-1);
        if(p[0]!==last[0]||p[1]!==last[1])drawing.points.push(p);
      }else drawing.to=p;
      paint();
    };
    pad.onpointerup=e=>{if(drawing){pad.onpointermove(e);drawing=null;}};
    pad.onlostpointercapture=()=>{drawing=null;};
    q("[data-undo]").onclick=()=>{
      if(history.pop()==="shape")shapes.pop();else {lines.pop();lineWidths.pop();}
      drawing=null;dirty=true;paint();
    };
    function save(asNew){
      const e=entry();if(/[<>&"']/.test(e.name)){status.textContent="Utiliza un nombre sin signos de marcado.";return;}
      if(!e.name||(e.base==="blank"&&!lines.length&&!shapes.length)){status.textContent="Escribe un nombre y añade un dibujo.";return;}
      if(options.some(([k,n])=>(asNew||k!==editing)&&n.localeCompare(e.name,"es",{sensitivity:"base"})===0)){status.textContent="Ese nombre ya existe. Elige otro para distinguir el símbolo.";return;}
      if(asNew || !e.id)e.id=group+"_"+crypto.randomUUID().replaceAll("-","");
      const next=new Map(drafts);e.svg=geometry(e);next.set(e.id,e);
      try{localStorage.setItem(storageKey,JSON.stringify([...next.values()].map(({svg,...rest})=>rest)));}
      catch{status.textContent="No se pudo guardar en este dispositivo.";return;}
      drafts=next;apply(e);populate(e.id);load();status.textContent="Símbolo guardado en este dispositivo.";
    }
    q("[data-new]").onclick=()=>save(true);q("[data-save]").onclick=()=>save(false);
    q("[data-export]").onclick=()=>{
      if(dirty){status.textContent="Guarda el símbolo antes de exportar.";return;}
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
