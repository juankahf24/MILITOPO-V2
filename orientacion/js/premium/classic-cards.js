import {punchIssue} from "./punch-catalog.js?v=2.1.10";

// Las dos hojas comparten medidas en mm para poder superponer tarjeta y plantilla.
const perSheet=20, cellWidth=28, cellHeight=19;
function cardControls(member){
  const codes=member.points.filter(id=>id!=="START"&&id!=="FINISH");
  if(new Set(codes).size!==codes.length)throw new Error("Baliza repetida en "+member.routeId);
  return ["score","free"].includes(member.courseFormat)?codes.sort():codes;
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
  doc.text(member.participantId+" / "+member.routeId,left+2,top+22);
  const score=member.courseFormat==="score"?member.scoreRules:null;
  if(score)doc.text("SCORE · "+score.minutes+" min · -"+score.penalty+" pts/min iniciado · Solo cuentan los aciertos.",left,53);
  else if(member.courseFormat==="free")doc.text("ORDEN LIBRE · Marca todas las casillas por código.",left,53);
  doc.text((score?"SCORE   |   ":member.courseFormat==="free"?"ORDEN LIBRE   |   ":"Arriba   |   Hoja ")+page+" de "+pages,left+2,top+28);
  points.forEach((id,index)=>{
    const x=left+(index%2)*cellWidth,y=top+31+Math.floor(index/2)*cellHeight;
    doc.rect(x,y,cellWidth,cellHeight);
    doc.text(score?id+"   "+Number(score.points[id])+" pts":member.courseFormat==="free"?id:String((page-1)*perSheet+index+1)+"  "+id,x+1.5,y+4);
    if(answerKey)drawMark(doc,pins[id],x+cellWidth/2,y+cellHeight*.61);
  });
}
function drawMark(doc,pin,x,y){
  for(const dot of pin.holes)doc.circle(x+dot.x,y+dot.y,.52,"F");
}
export function addClassicCards(zip,JsPDF,title,roster,assignments){
  const pins=Object.fromEntries(assignments.map(a=>[a.control,a.pin]));
  const controls=Object.keys(pins).sort((a,b)=>a.localeCompare(b,"es",{numeric:true}));
  const issue=punchIssue(controls,pins);
  if(issue)throw new Error(issue);
  const blank=new JsPDF(),key=new JsPDF(),mount=new JsPDF();
  let sheets=0;
  for(const member of roster){
    const points=cardControls(member);
    if(!points.length||points.some(id=>!pins[id]))throw new Error("Faltan asignaciones de pinza en "+member.routeId+".");
    const pages=Math.ceil(points.length/perSheet),sample=points.some(id=>pins[id].sample);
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
  zip.file("Pinzas/Plantillas_meta.pdf",key.output("arraybuffer"));
  zip.file("Pinzas/Montaje.pdf",mount.output("arraybuffer"));
  // The runner receives a map, its legend and their blank punch card in one PDF.
  return function appendCard(doc,member){
    const points=cardControls(member);
    const pages=Math.ceil(points.length/perSheet), sample=points.some(id=>pins[id].sample);
    for(let i=0;i<pages;i++){
      doc.addPage("a4","portrait");
      printCard(doc,title,member,points.slice(i*perSheet,(i+1)*perSheet),pins,false,i+1,pages,sample);
    }
  };
}
