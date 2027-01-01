// MILITOPO · documentos de carrera. Todas las coordenadas del PDF están en mm.
const pine="#102F29", gold="#F4CA74", muted="#445C55", white="#FFFFFF", ink="#111414", violet="#702481", teal="#006A61";
const names={linear:"LINEAL",free:"LIBRE",mixed:"MIXTA",score:"SCORE"};
const pt=72/25.4;
function text(d,x,y,value,height=3.1,color=ink,width=Infinity,align="left",weight="bold"){
  const s=String(value??"").replace(/[\r\n\t]/g," ").replace(/[–—]/g,"-").replace(/[→]/g,">").replace(/[•]/g,"·");
  if(!s)return;
  d.setFont("helvetica",weight).setFontSize(height*pt).setTextColor(color);
  const size=Math.min(height,height*width/Math.max(.01,d.getTextWidth(s)));
  d.setFontSize(size*pt).text(s,x,y,{align});
}
function line(d,x,y,u,v,col=ink,w=.23){d.setLineWidth(w).setDrawColor(col).line(x,y,u,v)}
function box(d,x,y,w,h,fill,border,stroke=.24){
  if(fill)d.setFillColor(fill);
  if(border)d.setDrawColor(border).setLineWidth(stroke);
  d.rect(x,y,w,h,fill?(border?"FD":"F"):"S");
}
function cuts(d,x,y,w,h){
  // Una sola pieza por contorno. Los bordes internos nunca son guías de corte.
  const left=x-1.1,top=y-1.1;
  d.setLineDashPattern([1.7,1],0);
  box(d,left,top,w+2.2,h+2.2,null,muted,.25);
  d.setLineDashPattern([],0);
  const a=left-3.6;
  for(const side of [-1,1]){
    d.setDrawColor(pine).setLineWidth(.31).circle(a,top+side*.93,.67);
    line(d,a+.55,top+side*.59,a+3.45,top-side*.82,pine,.34);
  }
  d.setFillColor(pine).circle(a+1.85,top,.26,"F");
}
function triangle(d,x,y,r,t,color,w){
  const vertices=[0,1,2].flatMap(k=>[x+r*Math.sin(t+2*k*Math.PI/3),y-r*Math.cos(t+2*k*Math.PI/3)]);
  d.setDrawColor(color).setLineWidth(w).triangle(...vertices,"S");
}
function img(src){
  return new Promise((ok,fail)=>{
    const im=new Image();
    im.onload=()=>ok(im);im.onerror=()=>fail(Error("No se pudo leer un recurso gráfico del plano."));im.src=src;
  });
}
function surface(size){
  const cv=document.createElement("canvas");cv.width=cv.height=size;return cv;
}
let logoPromise;
async function logo(){
  if(!logoPromise)logoPromise=img(new URL("../../assets/militopo-logo.png",import.meta.url).href).then(im=>{
    const cv=surface(224);cv.getContext("2d").drawImage(im,0,0,224,224);
    return cv.toDataURL();
  }).catch(e=>{logoPromise=null;throw e});
  return logoPromise;
}
// El editor guarda SVG con vistas de 100 o 500 unidades, imágenes embebidas
// y símbolos compuestos. Ajustar la tinta visible, no el marco del fichero.
const iconCache=new Map();
export async function symbolImage(svg,elementD=""){
  // Redimensionar después de recortar la tinta para que el ajuste no se normalice.
  const scale=elementD==="foso_hoyo"?0.49:1;
  const cacheKey=scale+"|"+svg;
  if(iconCache.has(cacheKey))return iconCache.get(cacheKey);
  // Los dibujos antiguos se guardaron como fragmentos HTML. En WebKit, añadir
  // xmlns después de parsear deja sus trazos sin el espacio de nombres SVG.
  const ns="http://www.w3.org/2000/svg";
  const source=/^\s*<svg\b[^>]*\sxmlns\s*=/.test(svg)
    ?svg:svg.replace(/^(\s*<svg)(?=[\s>])/, `$1 xmlns="${ns}"`);
  const xml=new DOMParser().parseFromString(source,"image/svg+xml"),root=xml.documentElement;
  if(root.localName!=="svg"||root.namespaceURI!==ns||xml.querySelector("parsererror"))throw Error("SVG IOF incorrecto");
  root.setAttribute("width","256");root.setAttribute("height","256");
  root.setAttribute("style","color:black;width:256px;height:256px");
  const style=xml.createElementNS(ns,"style");
  style.textContent=`
    :is(.iof-c-svg,.iof-d-svg,.iof-g-svg,.iof-h-svg,.iof-e-svg,.iof-f-svg) > :is(path,line,polyline,polygon,ellipse,circle,rect):not([stroke]):not([fill]),
    .iof-d-svg > ellipse[fill="none"]:not([stroke]){
      stroke:black;fill:none;stroke-width:7;stroke-linecap:round;stroke-linejoin:round
    }
    .iof-c-svg > circle,.filled > :is(rect,path,circle),.iof-e-svg.filled > polygon,svg .fill {fill:black!important;stroke:none!important}
  `;
  root.prepend(style);
  const im=await img("data:image/svg+xml;charset=utf-8,"+encodeURIComponent(new XMLSerializer().serializeToString(xml)));
  const cv=surface(256),ctx=cv.getContext("2d",{willReadFrequently:true});
  ctx.fillStyle="white";ctx.fillRect(0,0,256,256);ctx.drawImage(im,0,0,256,256);
  const pix=ctx.getImageData(0,0,256,256);let l=256,t=256,r=-1,b=-1;
  for(let i=0;i<pix.data.length;i+=4){
    const a=pix.data,v=Math.min(a[i],a[i+1],a[i+2]);
    a[i]=a[i+1]=a[i+2]=v>238?255:v;
    if(v>205)continue;
    const x=(i/4)%256,y=Math.floor(i/1024);
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
  }
  if(r<l)throw Error("Símbolo IOF vacío");
  ctx.putImageData(pix,0,0);
  const w=r-l+1,h=b-t+1,k=scale*Math.min(110/Math.max(w,h),.79),out=surface(128),p=out.getContext("2d");
  p.fillStyle="white";p.fillRect(0,0,128,128);p.drawImage(cv,l,t,w,h,64-w*k/2,64-h*k/2,w*k,h*k);
  const url=out.toDataURL();
  if(iconCache.size>=320)iconCache.clear();
  iconCache.set(cacheKey,url);return url;
}
export function course(m){
  const fmt=m.courseFormat||"linear",rules=m.scoreRules||{},ids=m.points.filter(id=>!["START","FINISH"].includes(id));
  if(!Object.hasOwn(names,fmt)||!ids.length||new Set(ids).size!==ids.length)throw Error("Revisa las balizas de "+m.routeId);
  if(fmt==="free"||fmt==="score")ids.sort();
  const blocks=fmt==="mixed"?globalThis.MilitopoMixed.blocksFor({mixedCourses:[{id:m.routeId,blocks:m.mixedBlocks}]},m.routeId,ids):
    [{type:fmt,controls:ids}];
  if(!blocks)throw Error("Bloques mixtos incoherentes en "+m.routeId);
  const cells=blocks.flatMap((b,i)=>b.controls.map(id=>({id,block:i+1,type:b.type})));
  cells.forEach((v,i)=>{
    const n=rules.points?.[v.id];
    if(fmt==="score"&&(n==null||!Number.isFinite(Number(n))))throw Error("Falta puntuación para "+v.id);
    v.order=fmt==="score"?String(n):v.type==="linear"?String(i+1):"";
    v.label=v.type==="linear"?v.order:v.id;
  });
  const edges=globalThis.MilitopoMixed.edges(blocks);
  return {m,fmt,rules,blocks,cells,edges};
}
function header(d,a,subtitle,x=10){
  const m=a.m;
  box(d,x,x,297-2*x,17.7,pine);box(d,x,x+17.7,297-2*x,.6,gold);
  d.addImage(a.logo,"PNG",x+1,x+.7,16,16,"brand","FAST");
  text(d,x+19,x+8.3,"MILITOPO",5.9,white);text(d,x+19,x+13.9,"O R I E N T A C I Ó N",2.5,gold);
  line(d,x+54,x+3,x+54,x+14.8,"#54716A");
  text(d,x+59,x+8.1,a.title,5.8,white,145-x-60);
  text(d,x+59,x+13.85,subtitle,3.35,white,145-x-60,"left","normal");
  text(d,149,x+5.9,"DORSAL  "+m.participantId,2.95,gold,61);
  text(d,149,x+13,m.displayName||m.username||m.participantId,4.55,white,61);
  line(d,214,x+3,214,x+14.8,"#54716A");
  text(d,218,x+13,m.routeId,10.8,gold,23);
  text(d,245,x+7.5,names[a.fmt],3.9,white,48-x);
  text(d,245,x+13,a.cells.length+" balizas · "+(a.paper?"Pinzas":"Móvil"),3.25,white,48-x);
}
export async function prepare(title,m,description,paper=true,plan){
  const a=course(m);a.logo=await logo();a.title=title;a.paper=paper;
  const rows=[{id:"START",order:""},...a.cells,{id:"FINISH",order:""}];
  for(const v of rows){
    const info=description(v.id);v.symbols=[];
    for(const field of "cdefgh"){
      const value=String(info[field+"Symbol"]||info[field]||"").trim();
      try{
        v.symbols.push(/^<svg[\s>]/i.test(value)?await symbolImage(value,field==="d"?info.d:""):value);
      }catch(e){throw Error("Revisa IOF "+v.id+", columna "+field.toUpperCase()+". "+e.message)}
    }
  }
  a.first=rows[0];a.last=rows.at(-1);
  // Solo hay una distancia final determinada si la llegada cierra un tramo lineal.
  if(a.edges.at(-1)?.[1]==="FINISH"&&plan){
    const b=plan.bounds;
    const prev=plan.points[a.cells.at(-1).id],end=plan.points.FINISH;
    if(b&&prev&&end){
      const dx=(end.lon-prev.lon)*b.widthM/(b.east-b.west);
      const dy=(end.lat-prev.lat)*b.heightM/(b.north-b.south);
      a.finish=Math.round(Math.hypot(dx,dy));
    }
  }
  a.parts=[];
  const capacity=paper?15:10;
  for(let i=0;i<a.cells.length;i+=capacity)a.parts.push(a.cells.slice(i,i+capacity));
  return a;
}
function table(d,a,num,x,y,width,maxH,cut=false){
  const part=a.parts[num],rows=[{letters:true}];
  if(!num)rows.push(a.first);
  let group;
  for(const v of part){
    if(a.fmt==="mixed"&&v.block!==group){
      group=v.block;
      rows.push({title:group+"    "+names[v.type]+"   /   "+(v.type==="linear"?"En orden":"Cualquier orden")});
    }
    rows.push(v);
  }
  if(num===a.parts.length-1)rows.push(a.last);
  const u=width/8,h=Math.min(u,(maxH-7)/rows.length),height=7+h*rows.length;
  if(cut)cuts(d,x,y,width,height);
  box(d,x,y,width,7,pine);text(d,x+1.6,y+4.9,"DESCRIPCIÓN IOF",3.1,white,width-21);
  const ref=a.m.routeId+(a.parts.length>1?"  "+(num+1)+"/"+a.parts.length:"");
  text(d,x+width-1.6,y+4.95,ref,3.3,gold,18,"right");
  y+=7;box(d,x,y,width,height-7,white,ink,.38);
  for(const v of rows){
    const cy=y+h/2;
    if(v.id==="FINISH"&&Number.isFinite(a.finish)&&!v.symbols.some(Boolean)){
      const radius=.27*h;
      d.setLineWidth(.31).setDrawColor(ink).circle(x+u/2,cy,radius);
      line(d,x+u/2+radius,cy,x+width*.31,cy,ink,.31);
      text(d,x+width/2,cy+1.25,a.finish+" m",3.9,ink,width*.33,"center");
      line(d,x+width*.69,cy,x+width-u/2-h*.33,cy,ink,.31);
      for(const k of [.19,.33])d.setDrawColor(ink).setLineWidth(.31).circle(x+width-u/2,cy,h*k);
    }else if(v.title){
      box(d,x+.19,y,width-.38,h,"#E8EDEC");
      text(d,x+1.8,cy+1.1,v.title,3.08,ink,width-3.5);
    }else{
      for(let j=1;j<8;j++)line(d,x+j*u,y,x+j*u,y+h,ink,[3,6].includes(j)?.39:.19);
      const label=(j,s,z)=>text(d,x+u*(j+.5),cy+z*.35,s,z,ink,u-1,"center");
      if(v.letters)[..."ABCDEFGH"].forEach((s,j)=>label(j,a.fmt==="score"&&!j?"Pts":s,3.5));
      else{
        const cx=x+.5*u;
        if(v.id==="START")triangle(d,cx,cy+.34,h*.34,0,ink,.35);
        else if(v.id==="FINISH"){
          for(const k of [.19,.33])d.setDrawColor(ink).setLineWidth(.31).circle(cx,cy,h*k);
        }else label(0,v.order,3.92);
        label(1,v.id==="START"?"":v.id==="FINISH"?"META":v.id,3.14);
        v.symbols.forEach((s,j)=>{
          if(!s)return;
          if(s.startsWith("data:image/png")){
            const size=Math.min(h,u)*.86;
            d.addImage(s,"PNG",cx+(j+2)*u-size/2,cy-size/2,size,size,undefined,"FAST");
          }else label(j+2,s,3.16);
        });
      }
    }
    y+=h;line(d,x,y,x+width,y,ink,v.letters||v.title||v.id==="START"||v.id==="FINISH"?.39:.18);
  }
  return y;
}
function advice(a){
  return a.fmt==="score"?a.rules.minutes+" min · -"+a.rules.penalty+" pts por minuto iniciado. Solo cuentan los aciertos.":
    a.fmt==="free"?"Visita todas las balizas en el orden que prefieras.":
    a.fmt==="mixed"?"Completa cada bloque antes de pasar al siguiente.":"Sigue el orden de las balizas hasta la meta.";
}
function groupList(part){
  const groups=[];
  for(const v of part){
    if(groups.at(-1)?.block!==v.block)groups.push({type:v.type,block:v.block,ids:[]});
    groups.at(-1).ids.push(v.id);
  }
  return groups;
}
function blockBand(d,a,num){
  const groups=groupList(a.parts[num]);
  if(groups.length>4){
    text(d,17,98.5,"BLOQUES "+groups[0].block+" A "+groups.at(-1).block,2.8,teal);
    text(d,17,103,"Consulta los bloques de la tabla IOF. Completa cada uno antes de iniciar el siguiente.",3.1,pine,162);
    return;
  }
  const span=207/groups.length;
  groups.forEach((g,i)=>{
    const x=17+i*span;
    text(d,x,98.4,(a.fmt==="mixed"?g.block+"   ":"")+names[g.type],2.7,teal);
    text(d,x,103,g.type==="score"?advice(a):g.ids.join(g.type==="linear"?"  >  ":"  ·  "),3.27,ink,span-5);
  });
}
function clock(m){
  if(!m.plannedAt)return "Manual";
  return new Intl.DateTimeFormat("es-ES",{timeZone:m.scheduleZone||"Europe/Madrid",hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(m.plannedAt);
}
export function cardPage(d,a,num,privatePins=null){
  const key=!!privatePins,m=a.m,part=a.parts[num],count=a.parts.length,folio=(num+1)+"/"+count;
  header(d,a,key?"Organización · Plantilla privada de meta":"Tarjeta de pinzas");
  text(d,14,36.3,key?"PLANTILLA PRIVADA   /   NO ENTREGAR":"01     TARJETA DE CONTROL",3,pine);
  text(d,221,36.3,"TARJETA  "+folio,3,pine,34,"right");
  cuts(d,14,41,207,90);
  box(d,14,41,207,90,white,ink,.35);
  for(let i=0;i<18;i++){
    const v=part[i],x=14+i%9*23,b=i<9?41:105,y=i<9?60:105;
    const reserve=i>=part.length&&i<part.length+3;
    box(d,x,y,23,7,reserve?"#F8EBD1":v?.type==="free"?"#DCEFEA":"#E9EEED");
    box(d,x,b,23,26,null,ink,.27);
    if(reserve){
      text(d,x+1.6,y+4.85,"R"+(i-part.length+1),3.7);
      text(d,x+9,y+4.8,"B",2.9);line(d,x+12,y+5,x+21,y+5);
    }else if(v){
      text(d,x+1.48,y+5.23,v.id,4.1,ink,9);
      text(d,x+21.9,y+4.74,v.type==="score"?v.order+" pts":v.type==="free"?"LIBRE":"PASO "+v.order,2.62,v.type==="free"?teal:ink,10.9,"right");
      if(key){
        d.setFillColor(ink);
        for(const dot of privatePins[v.id].holes){
          if(Math.abs(dot.x)>10.8||Math.abs(dot.y)>8.8)throw Error("La pinza de "+v.id+" no cabe en la casilla de 23 × 19 mm.");
          d.circle(x+11.5+dot.x,(i<9?50.5:121.5)+dot.y,.52,"F");
        }
      }
    }else{
      line(d,x+.3,b+.4,x+22.7,b+25.6,"#B9C9C4");
      line(d,x+.3,b+25.6,x+22.7,b+.4,"#B9C9C4");
    }
  }
  box(d,14,67,207,9,pine);
  text(d,16.5,73.1,key?"PRIVADA   /   "+a.title:"MILITOPO   /   "+a.title,3.8,white,92);
  text(d,218.6,73.1,m.routeId+"    "+names[a.fmt]+"    /    "+a.cells.length+" BALIZAS     "+folio,3.6,gold,67,"right");
  for(const [x,s] of [[17,"DORSAL"],[42,"PARTICIPANTE"],[115,"PREVISTA"],[150,"SALIDA"],[186,"LLEGADA"]])text(d,x,81.2,s,2.62,muted);
  text(d,17,90.5,m.participantId,9.3,pine,22);
  text(d,42,89.3,m.displayName||m.username||m.participantId,4.48,ink,70);
  text(d,115,89.3,clock(m),4.4,pine,22);
  for(const x of [150,186])line(d,x,90,x+25,90);
  line(d,14,94,221,94);blockBand(d,a,num);
  text(d,230,36.3,"02     DESCRIPCIÓN DE BOLSILLO",3,pine);
  table(d,a,num,230,41,56,146,true);
  text(d,167,145,"CLAVES IOF",3.25,pine);
  const keys=[["A",a.fmt==="score"?"Puntos":"Orden"],["B","Código"],["C","Cuál"],["D","Elemento"],["E","Aspecto"],["F","Medidas"],["G","Posición"],["H","Otros"]];
  keys.forEach(([k,v],i)=>{
    text(d,167+26*Math.floor(i/4),152+(i%4)*5.5,a.fmt==="score"&&k==="A"?"Pts":k,2.98,teal);
    text(d,172+26*Math.floor(i/4),152+(i%4)*5.5,v,3,ink,22,"left","normal");
  });
  text(d,167,177,"RESERVAS",2.82,pine);
  ["En R1, R2 o R3, anota el código","y ficha de nuevo."].forEach((s,i)=>text(d,167,182+i*4.5,s,3.05,muted,54,"left","normal"));
  text(d,14,144,key?"Comprobación de meta":"Cómo fichar",5.5,pine);
  const tips=key?[
    ["Compara por código.","Superpón la tarjeta y la plantilla con las cabeceras alineadas."],
    ["Comprueba las reservas.","Revisa las marcas corregidas y su código antes de puntuar."],
    ["Valida los pasos obligatorios.","Las marcas de pinza por sí solas no acreditan el orden."]]:
    [["Busca el código de la baliza.","Perfora el espacio blanco junto a su código."],
    [a.fmt==="score"?"Controla el tiempo.":"Sigue tu recorrido.",advice(a)],
    ["Si te equivocas, usa R1, R2 o R3.","Escribe el código y vuelve a fichar en esa reserva."]];
  tips.forEach(([h,s],i)=>{
    const y=153+i*14;
    d.setFillColor(pine).circle(17.6,y-1,3.45,"F");text(d,17.6,y+.2,i+1,3.34,white,5,"center");
    text(d,24,y,h,3.42,pine,80);text(d,24,y+5,s,3.1,ink,80,"left","normal");
  });
  box(d,107,140,54,47,"#EDF4F1");
  text(d,111,148,key?"CONTROL INTERNO":"ANTES DE SALIR",3.3,pine);
  const lines=key?["Uso exclusivo de meta.","Guarda las plantillas","separadas del material","de los participantes."]:
    ["Comprueba que el dorsal y","el recorrido coinciden con","los del plano. Entrega la","tarjeta al llegar a meta."];
  lines.forEach((v,i)=>text(d,111,155+i*5,v,3.16,ink,49,"left","normal"));
  text(d,111,182,m.participantId+"    /    "+m.routeId+"    /    "+folio,3.9,pine,49);
  line(d,10,193.5,287,193.5,pine,.3);
  text(d,10,199,m.username?"@"+m.username:"MILITOPO   /   ORIENTACIÓN",2.98,muted,97);
  text(d,287,199,[m.scheduleVersion?"Turnos v"+m.scheduleVersion:"",m.routeId,m.participantId,"Tarjeta "+folio].filter(Boolean).join("     /     "),3,muted,145,"right");
}
export function layout(a,geo,points){
  const b=geo.bounds,x=b.marginMm,y=x+20,w=b.paperWidthMm,h=b.paperHeightMm,k=10000/b.scale;
  if(![7500,10000].includes(b.scale)||![w,h,x,y].every(Number.isFinite)||
     Math.abs(w*b.scale/1000-b.widthM)>.001||Math.abs(h*b.scale/1000-b.heightM)>.001||
     Math.abs(x*2+w-240)>.001||Math.abs(x*2+h-168)>.001)throw Error("Revisa la escala y los márgenes del plano.");
  const nodes=[a.first,...a.cells,a.last].map(v=>{
    const p=points[v.id];
    const px=x+w*(p?.lon-b.west)/(b.east-b.west),py=y+h*(b.north-p?.lat)/(b.north-b.south);
    const start=v.id==="START",end=v.id==="FINISH",r=.75*k*(start?10.5/Math.sqrt(3):end?5.25:3.75);
    if(!(px>x+r+.4&&px<x+w-r-.4&&py>y+r+.4&&py<y+h-r-.4))
      throw Error("El símbolo de "+v.id+" queda fuera del plano. Ajusta el encuadre del paso 3.");
    return {x:px,y:py,r,start,end,label:start?"SALIDA":end?"META":v.label,id:v.id};
  });
  const index=new Map(nodes.map(n=>[n.id,n]));
  const legs=a.edges.map(([j,l])=>[index.get(j),index.get(l)]);
  // Preferir el extremo superior derecho. Evitar símbolos y trazos sin cambiar la escala.
  let north=null;
  for(const size of [1,.82,.67]){
    for(const dy of [3,8,14,21]){
      for(const dx of [3,9,16,24]){
        const a={w:13*size,h:20*size,x:x+w-dx-13*size,y:y+dy};
        const cx=a.x+a.w/2,cy=a.y+a.h/2;
        if(nodes.some(p=>Math.hypot(Math.max(0,Math.abs(p.x-cx)-a.w/2),Math.max(0,Math.abs(p.y-cy)-a.h/2))<p.r+.9))continue;
        if(legs.some(leg=>distanceToLine(cx,cy,leg)<Math.hypot(a.w,a.h)/2+.6))continue;
        north=a;break;
      }
      if(north)break;
    }
    if(north)break;
  }
  return {x,y,w,h,k,nodes,legs,north};
}
function distanceToLine(x,y,[p,q]){
  const u=q.x-p.x,v=q.y-p.y;
  const t=Math.max(0,Math.min(1,((x-p.x)*u+(y-p.y)*v)/(u*u+v*v||1)));
  return Math.hypot(x-p.x-t*u,y-p.y-t*v);
}
function labels(d,{x,y,w,h,k,nodes,legs,north}){
  const used=north?[{cx:north.x+north.w/2,cy:north.y+north.h/2,dx:north.w/2+.5,dy:north.h/2+.5}]:[];
  for(const n of nodes){
    const z=(n.start||n.end?3.9:n.label.length>2?5:6.25)*k;
    d.setFont("helvetica","bold").setFontSize(z*pt);
    const dx=d.getTextWidth(n.label)/2+.8,dy=.42*z+.7;
    let best;
    for(const angle of [-45,45,-135,135,0,180,-90,90,-22,22,158,-158]){
      const u=Math.cos(angle*Math.PI/180),v=Math.sin(angle*Math.PI/180);
      for(const pad of [1,3.8,7]){
        const cx=n.x+u*(n.r+dx+pad),cy=n.y+v*(n.r+dy+pad);
        if(cx-dx<x+.35||cy-dy<y+.35||cx+dx>x+w-.35||cy+dy>y+h-.35)continue;
        let cost=pad;
        for(const m of nodes)if(Math.hypot(Math.max(0,Math.abs(m.x-cx)-dx),Math.max(0,Math.abs(m.y-cy)-dy))<m.r+.45)cost+=1000;
        for(const t of used)if(Math.abs(t.cx-cx)<dx+t.dx&&Math.abs(t.cy-cy)<dy+t.dy)cost+=1000;
        for(const leg of legs)if(distanceToLine(cx,cy,leg)<Math.max(dx,dy))cost+=12;
        if(!best||cost<best.cost)best={cx,cy,dx,dy,cost};
      }
    }
    if(!best||best.cost>=1000)throw Error("No hay sitio para la etiqueta "+n.id+" de este recorrido. Revisa las balizas próximas o usa 1:7.500.");
    used.push(best);
    d.setLineWidth(.9).setDrawColor(white).setTextColor(violet);
    const base=best.cy+z*.35;
    d.text(n.label,best.cx,base,{align:"center",renderingMode:"fillThenStroke"});
    d.text(n.label,best.cx,base,{align:"center",renderingMode:"fill"});
  }
}
function drawMap(d,g,bg){
  const {x,y,w,h,k,nodes,legs}=g;
  d.addImage(bg,"JPEG",x,y,w,h);
  box(d,x,y,w,h,null,pine,.34);
  d.setLineDashPattern([2.75*k,1.35*k],0);
  for(const [p,q] of legs){
    const dist=Math.hypot(q.x-p.x,q.y-p.y);
    if(dist<p.r+q.r+.6*k)continue;
    const dx=(q.x-p.x)/dist,dy=(q.y-p.y)/dist;
    line(d,p.x+dx*(p.r+.28*k),p.y+dy*(p.r+.28*k),q.x-dx*(q.r+.28*k),q.y-dy*(q.r+.28*k),violet,.63*k);
  }
  d.setLineDashPattern([],0);
  for(const n of nodes){
    if(n.start){
      const q=legs.find(([p])=>p===n)?.[1];
      triangle(d,n.x,n.y,n.r,q?Math.atan2(q.x-n.x,n.y-q.y):0,violet,.59*k);
    }else{
      d.setLineWidth(.57*k).setDrawColor(violet).circle(n.x,n.y,3.75*.75*k);
      if(n.end)d.circle(n.x,n.y,n.r);
    }
  }
  if(g.north){
    const n=g.north,s=n.w/13,cx=n.x+n.w/2,top=n.y;
    box(d,n.x,n.y,n.w,n.h,white,pine,.27);
    text(d,cx,top+5.25*s,"N",4.4*s,pine,n.w,"center");
    const apex=top+6.5*s,base=top+17.9*s,notch=top+15.2*s;
    d.setFillColor(pine).triangle(cx,apex,cx-3.15*s,base,cx,notch,"F");
    d.setLineWidth(.34).setDrawColor(pine).triangle(cx,apex,cx+3.15*s,base,cx,notch,"S");
  }
  labels(d,g);
}
function mapFooter(d,a,geo,g,source,contour){
  const x=g.x,y=g.y+g.h,scale=geo.bounds.scale;
  text(d,x,y+9.5,scale===7500?"1 : 7 500":"1 : 10 000",6.4,pine,32);
  text(d,x+36,y+6,"1 cm = "+scale/100+" m",3.42,pine);
  text(d,x+36,y+10.6,/^\d/.test(contour)?"Curvas cada "+contour:contour,2.95,muted,34,"left","normal");
  for(let i=0;i<5;i++)box(d,x+74+10*i,y+4,10,1.7,i%2?white:pine,pine,.18);
  for(let i=0;i<=5;i++)text(d,x+74+10*i,y+9.9,i*scale/100+(i===5?" m":""),2.86,pine,11,"center");
  if(g.legs.length){
    d.setLineDashPattern([2.75,1.35],0);
    line(d,x+136,y+7,x+149,y+7,violet,.63);
    d.setLineDashPattern([],0);
    text(d,x+152,y+8.2,"Tramo en orden",3.3,pine);
  }else text(d,x+136,y+8.2,a.fmt==="score"?"Pts = puntos por baliza":"Orden libre",3.35,pine);
  if(!g.north){
  const nx=x+g.w-8;
  d.setFillColor(pine).triangle(nx,y+2,nx-2,y+9,nx+2,y+9,"F");
  text(d,nx-4,y+8.7,"N",4.45,pine,8,"right");
  }
  line(d,x,y+13,297-x,y+13,pine,.29);
  text(d,x,y+18.7,source,3,muted,65);
  text(d,x+70,y+18.7,advice(a),3.22,pine,132);
  text(d,297-x,y+18.7,a.m.routeId+"     /     "+a.m.participantId,3.3,pine,48,"right");
}
function tableNotes(d,a,x,y,maxY){
  if(maxY-y<11)return;
  text(d,x,y+5.9,a.parts.length>1?"CONTINÚA EN LA HOJA SIGUIENTE":"CÓMO LEER EL RECORRIDO",2.84,pine,54);
  const groups=groupList(a.parts[0]);
  if(7+groups.length*6>maxY-y||a.parts.length>1)return;
  groups.forEach((g,i)=>{
    const row=y+12+i*6;
    text(d,x,row,String(g.block).padStart(2,"0"),3.12,teal);
    const values=g.type==="linear"?a.parts[0].filter(v=>v.block===g.block).map(v=>v.order):g.ids;
    if(g.type==="linear"&&i===0)values.unshift("Salida");
    if(g.type==="linear"&&i===groups.length-1)values.push("Meta");
    const summary=values.length>6?values[0]+"  ...  "+values.at(-1):values.join(g.type==="linear"?" > ":" · ");
    text(d,x+7,row,summary,3.19,pine,46);
  });
}
// Se aplana la máscara ANTES de incrustar el fondo. No se puede recuperar
// terreno oculto eliminando un objeto superpuesto en el PDF del participante.
export async function flatten(src,mask,w,h){
  const image=await img(src);
  const cv=document.createElement("canvas");cv.width=w;cv.height=h;
  const ctx=cv.getContext("2d",{alpha:false});
  ctx.fillStyle="white";ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
  if(mask)ctx.drawImage(await img(mask),0,0,w,h);
  const data=cv.toDataURL("image/jpeg",.97);cv.width=cv.height=1;
  if(!data.startsWith("data:image/jpeg"))throw Error("Memoria insuficiente para el plano.");
  return data;
}
export function render(d,a,geo,g,bg,source,contour,legend){
  if(Math.abs(d.internal.pageSize.getWidth()-297)>.01||Math.abs(d.internal.pageSize.getHeight()-210)>.01)throw Error("Formato de página incorrecto.");
  d.viewerPreferences?.({PrintScaling:"None"});
  d.setProperties({title:a.title+" / "+a.m.routeId+" / "+a.m.participantId,author:"MILITOPO"});
  header(d,a,"Plano del participante",g.x);
  drawMap(d,g,bg);
  const x=g.x+g.w+2.25;
  const bottom=table(d,a,0,x,g.y,54.5,g.h);
  tableNotes(d,a,x,bottom,g.y+g.h);
  mapFooter(d,a,geo,g,source,contour);
  if(a.paper){
    for(let i=0;i<a.parts.length;i++){
      d.addPage("a4","landscape");cardPage(d,a,i);
    }
  }else{
    for(let i=1;i<a.parts.length;i++){
      if((i-1)%4===0){
        d.addPage("a4","landscape");header(d,a,"Descripción de controles");
      }
      table(d,a,i,16+((i-1)%4)*70,37,56,159,true);
    }
  }
  if(legend){
    d.addPage("a4","landscape");
    const {width,height}=d.getImageProperties(legend),k=Math.min((297-2*g.x)/width,(210-2*g.x)/height);
    d.addImage(legend,"JPEG",(297-width*k)/2,(210-height*k)/2,width*k,height*k);
  }
}
