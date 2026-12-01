/* Edición local del catálogo G. Los identificadores existentes se conservan. */
window.MilitopoGEditor = (() => {
  const storageKey = "militopo.iof.g.catalogue.v1";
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
    const strokes = entry.lines.map(points => points.length === 1
      ? '<circle class="fill" cx="'+points[0][0]+'" cy="'+points[0][1]+'" r="2.5"/>'
      : '<polyline points="'+points.map(p=>p.join(",")).join(" ")+'"/>').join("");
    if (original && !angle && !strokes) return original;
    const base = original ? original.replace(/^<svg\b/,'<svg width="100" height="100"') : shape;
    return '<svg xmlns="http://www.w3.org/2000/svg" class="iof-g-svg" viewBox="0 0 100 100"><g fill="none" stroke="#111" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate('+angle+' 50 50)">'+base+'</g>'+strokes+'</g></svg>';
  }
  function valid(e) {
    return e && /^[a-z0-9_]+$/.test(e.id) && typeof e.name==="string" && e.name.trim().length &&
      (Object.hasOwn(originals,e.base)||Object.hasOwn(templates,e.base)||e.base==="blank") &&
      Number.isInteger(e.direction)&&e.direction>=0&&e.direction<8&&Array.isArray(e.lines)&&
      e.lines.every(line=>Array.isArray(line)&&line.length&&line.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isInteger(n)&&n>=0&&n<=100)));
  }
  function apply(e) {
    const row=options.find(([id])=>id===e.id);
    if(row)row[1]=e.name;else options.push([e.id,e.name]);
  }
  function init(list,symbols) {
    options=list; originals={...symbols};
    try {
      const entries=JSON.parse(localStorage.getItem(storageKey)||"[]");
      if(!Array.isArray(entries)||!entries.every(valid))throw Error();
      for(const entry of entries){entry.svg=geometry(entry);drafts.set(entry.id,entry);apply(entry);}
    } catch {readError=true;}
  }
  function symbol(id){return drafts.get(id)?.svg;}
  function open(selected,onClose) {
    if(!options||document.querySelector("#iofGWorkshop"))return;
    if(readError){alert("No se pudo leer el catálogo local. Conserva los datos de este navegador.");return;}
    const d=document.createElement("dialog");d.id="iofGWorkshop";d.className="iof-measure-dialog";
    d.setAttribute("aria-label","Editor de símbolos G");
    d.innerHTML=`<h3>Catálogo de símbolos G</h3>
      <p>Los cambios se prueban en este dispositivo. Exporta el catálogo cuando esté listo para publicarlo.</p>
      <label>Símbolo que vas a editar<select data-id></select></label>
      <label>Plantilla<select data-base></select></label><label data-dir-label>Orientación<select data-dir></select></label>
      <label>Nombre en la tabla G<input data-name maxlength="90" autocomplete="off"></label>
      <div data-pad aria-label="Vista previa y zona de dibujo"></div>
      <small>Dibuja con el dedo sobre el símbolo. Para crear uno desde cero, elige «Dibujo libre».</small>
      <button data-undo>Deshacer trazo</button><div class="g-actions"><button data-save>Guardar cambios</button><button data-new>Añadir como nuevo</button></div>
      <p data-status role="status"></p><footer><button data-export>Exportar catálogo</button><button data-close>Cerrar</button></footer>`;
    document.body.append(d);
    const q=s=>d.querySelector(s), id=q("[data-id]"),base=q("[data-base]"),dir=q("[data-dir]"),name=q("[data-name]"),pad=q("[data-pad]"),status=q("[data-status]");
    let lines=[],drawing=null,dirty=false;
    function populate(key){id.replaceChildren(...options.filter(([v])=>v).map(([v,n])=>new Option(n,v)));id.value=key||id.options[0].value;}
    base.add(new Option("Gráfico original","original"));base.add(new Option("Dibujo libre","blank"));
    for(const [k,[label]] of Object.entries(templates))base.add(new Option(label,k));
    directions.forEach((v,i)=>dir.add(new Option(v,String(i))));
    let originalKey="",editing="";
    function entry(){return {id:editing,name:name.value.trim(),base:base.value==="original"?originalKey:base.value,direction:Number(dir.value),lines};}
    function paint(){
      const compass=Object.hasOwn(templates,base.value) && base.value!=="curva";
      for(let i=0;i<8;i++)dir.options[i].text=compass?directions[i]:i*45+"°";
      dir.previousSibling.textContent=compass?"Orientación":"Giro respecto al dibujo original";
      dir.disabled=base.value==="blank";
      pad.innerHTML=geometry(entry());q("[data-undo]").disabled=!lines.length;}
    function load(){editing=id.value;const e=drafts.get(editing);originalKey=e?.base||editing;
      base.options[0].disabled=!Object.hasOwn(originals,originalKey);
      base.value=base.options[0].disabled?e.base:"original";dir.value=String(e?.direction||0);
      name.value=id.selectedOptions[0].text;lines=structuredClone(e?.lines||[]);drawing=null;dirty=false;paint();}
    populate(selected);load();
    id.onchange=()=>{if(dirty&&!confirm("¿Descartar los cambios sin guardar?")){id.value=editing;return;}status.textContent="";load();};
    function changeTemplate(){dirty=true;
      if(templates[base.value])name.value=templates[base.value][0]+(base.value==="curva"?"":" "+directions[Number(dir.value)]);
      paint();}
    base.onchange=dir.onchange=changeTemplate;name.oninput=()=>{dirty=true;};
    function point(e){const rect=pad.getBoundingClientRect();return [e.clientX-rect.left,e.clientY-rect.top].map(v=>Math.max(0,Math.min(100,Math.round(v*100/rect.width))));}
    pad.onpointerdown=e=>{if(!e.isPrimary||e.button!==0)return;drawing=[point(e)];lines.push(drawing);dirty=true;pad.setPointerCapture(e.pointerId);paint();};
    pad.onpointermove=e=>{if(!drawing||!e.isPrimary)return;const p=point(e),last=drawing.at(-1);if(p[0]!==last[0]||p[1]!==last[1]){drawing.push(p);paint();}};
    pad.onlostpointercapture=()=>{drawing=null;};
    q("[data-undo]").onclick=()=>{lines.pop();dirty=true;paint();};
    function save(asNew){
      const e=entry();if(/[<>&"']/.test(e.name)){status.textContent="Utiliza un nombre sin signos de marcado.";return;}
      if(!e.name||(e.base==="blank"&&!lines.length)){status.textContent="Escribe un nombre y añade un dibujo.";return;}
      if(options.some(([k,n])=>(asNew||k!==editing)&&n.localeCompare(e.name,"es",{sensitivity:"base"})===0)){status.textContent="Ese nombre ya existe. Elige otro para distinguir el símbolo.";return;}
      if(asNew)e.id="g_"+crypto.randomUUID().replaceAll("-","");
      const next=new Map(drafts);e.svg=geometry(e);next.set(e.id,e);
      try{localStorage.setItem(storageKey,JSON.stringify([...next.values()].map(({svg,...rest})=>rest)));}
      catch{status.textContent="No se pudo guardar en este dispositivo.";return;}
      drafts=next;apply(e);populate(e.id);load();status.textContent="Símbolo guardado en este dispositivo.";
    }
    q("[data-new]").onclick=()=>save(true);q("[data-save]").onclick=()=>save(false);
    q("[data-export]").onclick=()=>{
      if(dirty){status.textContent="Guarda el símbolo antes de exportar.";return;}
      const symbols=options.filter(([k])=>k).map(([id,name])=>({id,name,svg:iofSymbol("g",id)}));
      const url=URL.createObjectURL(new Blob([JSON.stringify({format:"militopo-iof-g-v1",symbols},null,2)],{type:"application/json"}));
      const a=document.createElement("a");a.href=url;a.download="MILITOPO_catalogo_G.json";d.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      status.textContent="Catálogo preparado para guardar o compartir.";
    };
    function close(){if(!dirty||confirm("¿Cerrar y descartar los cambios sin guardar?"))d.close();}
    d.oncancel=e=>{e.preventDefault();close();};q("[data-close]").onclick=close;
    d.onclose=()=>{d.remove();onClose();};d.showModal();
  }
  return {init,open,symbol};
})();
