import {punchIssue} from "./punch-catalog.js?v=2.1.10";

// Las dos hojas comparten medidas en mm para poder superponer tarjeta y plantilla.
const perSheet=20, cellWidth=28, cellHeight=19;
function cardControls(member){
  const codes=member.points.filter(id=>id!=="START"&&id!=="FINISH");
  if(new Set(codes).size!==codes.length)throw new Error("Baliza repetida en "+member.routeId);
  return ["score","free"].includes(member.courseFormat)?codes.sort():codes;
}
function layoutCard(member){
  const codes=cardControls(member);
  if(member.courseFormat!=="mixed")return codes;
  const blocks=globalThis.MilitopoMixed.blocksFor({mixedCourses:[{id:member.routeId,blocks:member.mixedBlocks}]},member.routeId,codes);
  if(!blocks)throw new Error("Bloques de tarjeta incoherentes en "+member.routeId);
  const cells=[];
  blocks.forEach((b,k)=>{
    if(cells.length%2)cells.push(null);
    const space=perSheet-cells.length%perSheet;
    if(b.controls.length<=perSheet&&b.controls.length>space)
      while(cells.length%perSheet)cells.push(null);
    b.controls.forEach((id,j)=>cells.push({id,label:"B"+(k+1)+(b.type==="linear"?" LINEAL "+(j+1):" LIBRE")+" · "+id}));
  });
  return cells;
}
function slotText(m){
  if(!m.plannedAt)return "Manual";
  return new Intl.DateTimeFormat("es-ES",{timeZone:m.scheduleZone||"Europe/Madrid",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(m.plannedAt);
}

function startSheet(JsPDF,title,roster){
  const pdf=new JsPDF(),perPage=19,first=roster[0];
  const cols=[10,42,61,126,147,174,200];
  const tidy=v=>String(v||"").replace(/[\r\n\t]/g," ");
  const fit=(value,w)=>{
    let v=tidy(value);
    if(pdf.getTextWidth(v)<=w)return v;
    while(v.length && pdf.getTextWidth(v+"...")>w)v=v.slice(0,-1);
    return v+"...";
  };
  roster.forEach((m,i)=>{
    const row=i%perPage,y=51+row*11.7;
    if(!row){
      if(i)pdf.addPage();
      pdf.setFillColor(20,37,26).rect(10,10,190,28,"F");
      pdf.setTextColor(243,215,135).setFont("helvetica","bold").setFontSize(15);
      pdf.text("MILITOPO   /   Lista de salidas",14,19);
      pdf.setFontSize(9).text("Hoja "+(1+i/perPage)+" / "+Math.ceil(roster.length/perPage),196,19,{align:"right"});
      pdf.setTextColor(255,255,255).setFontSize(11).text(fit(title,181),14,27);
      pdf.setFontSize(8).setFont("helvetica","normal").text((first.scheduleZone||"Europe/Madrid")+"   /   "+roster.length+" participantes   /   "+(first.scheduleVersion?"Turnos v"+first.scheduleVersion:"Sin horarios asignados"),14,34);
      pdf.setFillColor(227,206,151).rect(10,41,190,10,"F").setTextColor(18,33,23).setFont("helvetica","bold");
      ["Prevista","Dorsal","Corredor","Recorrido","Asistencia","Salida real"].forEach((v,j)=>pdf.text(v,cols[j]+1.5,47));
    }
    if(row%2===0)pdf.setFillColor(240,244,238).rect(10,y,190,11.7,"F");
    pdf.setDrawColor(169,182,169).setLineWidth(.16);
    for(const x of cols)pdf.line(x,y,x,y+11.7);
    pdf.line(10,y+11.7,200,y+11.7);
    pdf.setFont("helvetica","bold").setFontSize(8);
    pdf.text(slotText(m),11.5,y+7);
    pdf.text(fit(m.participantId,16),43.5,y+7);
    pdf.text(fit(m.displayName||m.username,61),62.5,y+5);
    pdf.text(fit(m.routeId,18),127.5,y+7);
    pdf.setFont("helvetica","normal").setFontSize(8);
    pdf.text(m.username?fit("@"+m.username,61):"",62.5,y+9);
    pdf.text(({absent:"Ausente",present:"Presente",waiting:"Pendiente"})[m.attendance]||"Pendiente",148.5,y+7);
    pdf.text("___ : ___ : ___",176,y+7);
    if(row===perPage-1||i===roster.length-1)
      pdf.text("Anota la salida real. Si cambian los turnos, descarga de nuevo la lista y las tarjetas antes de imprimir.",10,283);
  });
  return pdf.output("arraybuffer");
}

function printCard(doc, title, member, points, pins, answerKey, page, pages, sample){
  const left=18, top=61;
  doc.setFontSize(15);
  doc.text(answerKey?"Plantilla de meta":"Tarjeta de control",left,18);
  doc.setFontSize(10);
  doc.text(doc.splitTextToSize(title,170).slice(0,2),left,26);
  doc.text("Imprimir al 100 %. Recorta por el borde de la tarjeta.",left,40);
  if(sample)doc.text("Ensayo con marcas de muestra.",left,46);
  doc.rect(left,top,cellWidth*2,31);
  doc.setFontSize(9);
  doc.text(doc.splitTextToSize(member.displayName||member.participantId,52).slice(0,2),left+2,top+5);
  if(member.username){
    const handle="@"+member.username;
    doc.setFontSize(Math.min(9,9*52/doc.getTextWidth(handle)));
    doc.text(handle,left+2,top+16);
    doc.setFontSize(9);
  }
  doc.setFontSize(8);
  doc.text(member.participantId+" / "+member.routeId,left+2,top+20);
  doc.setFont("helvetica","bold");
  doc.text("Salida prevista: "+slotText(member),left+2,top+24.5);
  doc.setFont("helvetica","normal");
  if(member.scheduleVersion)doc.text("Turnos v"+member.scheduleVersion,left+60,top+4);
  const score=member.courseFormat==="score"?member.scoreRules:null;
  if(score)doc.text("SCORE · "+score.minutes+" min · -"+score.penalty+" pts/min iniciado · Solo cuentan los aciertos.",left,53);
  else if(member.courseFormat==="free")doc.text("ORDEN LIBRE · Marca todas las casillas por código.",left,53);
  const mixed=member.courseFormat==="mixed";
  if(mixed){
    doc.text("MIXTA · Completa cada bloque antes del siguiente. En LINEAL empieza por 1. En LIBRE empieza por cualquier baliza.",left,52);
    doc.text("Las marcas no demuestran el orden. Para verificarlo se necesita un control de paso adicional.",left,57);
  }
  doc.text((mixed?"MIXTA   |   Hoja ":score?"SCORE   |   ":member.courseFormat==="free"?"ORDEN LIBRE   |   ":"Arriba   |   Hoja ")+page+" de "+pages,left+2,top+29);
  doc.setFontSize(9);
  points.forEach((cell,index)=>{
    const id=mixed?cell?.id:cell;
    const x=left+(index%2)*cellWidth,y=top+31+Math.floor(index/2)*cellHeight;
    doc.rect(x,y,cellWidth,cellHeight);
    if(!id){doc.line(x,y,x+cellWidth,y+cellHeight);return;}
    if(mixed){
      doc.setFontSize(8);
      doc.setFontSize(Math.min(8,8*(cellWidth-3)/doc.getTextWidth(cell.label)));
      doc.text(cell.label,x+1.5,y+4);
    }else doc.text(score?id+"   "+Number(score.points[id])+" pts":member.courseFormat==="free"?id:String((page-1)*perSheet+index+1)+"  "+id,x+1.5,y+4);
    if(answerKey)drawMark(doc,pins[id],x+cellWidth/2,y+cellHeight*.61);
  });
}
function drawMark(doc,pin,x,y){
  for(const dot of pin.holes)doc.circle(x+dot.x,y+dot.y,.52,"F");
}
export function addClassicCards(zip,JsPDF,title,roster,assignments,privateZip){
  if(!privateZip||privateZip===zip)throw new Error("Falta el archivo privado de la organización.");
  const pins=Object.fromEntries(assignments.map(a=>[a.control,a.pin]));
  const controls=Object.keys(pins).sort((a,b)=>a.localeCompare(b,"es",{numeric:true}));
  const issue=punchIssue(controls,pins);
  if(issue)throw new Error(issue);
  const blank=new JsPDF(),key=new JsPDF(),mount=new JsPDF();
  roster=roster.slice().sort((a,b)=>(a.plannedAt||0)-(b.plannedAt||0)||a.participantId.localeCompare(b.participantId,"es",{numeric:true}));
  zip.file("Pinzas/Salidas.pdf",startSheet(JsPDF,title,roster));
  let sheets=0;
  for(const member of roster){
    const points=layoutCard(member);
    if(!points.length||points.some(cell=>cell&&!pins[cell.id||cell]))throw new Error("Faltan asignaciones de pinza en "+member.routeId+".");
    const pages=Math.ceil(points.length/perSheet),sample=points.some(cell=>cell&&pins[cell.id||cell].sample);
    for(let page=0;page<pages;page++){
      if(sheets++){blank.addPage();key.addPage();}
      const part=points.slice(page*perSheet,(page+1)*perSheet);
      printCard(blank,title,member,part,pins,false,page+1,pages,sample);
      printCard(key,title,member,part,pins,true,page+1,pages,sample);
    }
  }
  for(const [index,id] of controls.entries()){
    if(index%10===0){
      if(index)mount.addPage();
      mount.setFontSize(15);mount.text("Montaje de pinzas",15,19);mount.setFontSize(10);
      mount.text(mount.splitTextToSize(title,175).slice(0,2),15,27);
      mount.text("Orienta la marca como en la hoja. Imprime al 100 %.",15,41);
    }
    const y=53+22*(index%10),p=pins[id];
    mount.text(id+"   "+p.id+(p.sample?"   (muestra)":""),18,y+4);
    drawMark(mount,p,116,y+2);
  }
  zip.file("Pinzas/Tarjetas.pdf",blank.output("arraybuffer"));
  privateZip.file("Pinzas/Plantillas_meta.pdf",key.output("arraybuffer"));
  privateZip.file("Pinzas/Montaje.pdf",mount.output("arraybuffer"));
  // The runner receives a map, its legend and their blank punch card in one PDF.
  return function appendCard(doc,member){
    const points=layoutCard(member);
    const pages=Math.ceil(points.length/perSheet), sample=points.some(cell=>cell&&pins[cell.id||cell].sample);
    for(let i=0;i<pages;i++){
      doc.addPage("a4","portrait");
      printCard(doc,title,member,points.slice(i*perSheet,(i+1)*perSheet),pins,false,i+1,pages,sample);
    }
  };
}
