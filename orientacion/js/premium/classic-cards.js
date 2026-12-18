import {punchIssue} from "./punch-catalog.js?v=2.1.10";

import {prepare, cardPage} from "../pdf/runner-print.js?v=2.1.52";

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

function drawMark(doc,pin,x,y){
  for(const dot of pin.holes)doc.circle(x+dot.x,y+dot.y,.52,"F");
}
export async function addClassicCards(zip,JsPDF,title,roster,assignments,privateZip,description,plan){
  if(!privateZip||privateZip===zip)throw new Error("Falta el archivo privado de la organización.");
  const pins=Object.fromEntries(assignments.map(a=>[a.control,a.pin]));
  const controls=Object.keys(pins).sort((a,b)=>a.localeCompare(b,"es",{numeric:true}));
  const issue=punchIssue(controls,pins);
  if(issue)throw new Error(issue);
  const opts={orientation:"landscape",unit:"mm",format:"a4",precision:5,compress:true};
  const blank=new JsPDF(opts),key=new JsPDF(opts),mount=new JsPDF(),materials=new Map();
  for(const doc of [blank,key])doc.viewerPreferences?.({PrintScaling:"None"});
  roster=roster.slice().sort((a,b)=>(a.plannedAt||0)-(b.plannedAt||0)||a.participantId.localeCompare(b.participantId,"es",{numeric:true}));
  zip.file("Pinzas/Salidas.pdf",startSheet(JsPDF,title,roster));
  let sheets=0;
  for(const member of roster){
    const a=await prepare(title,member,description,true,plan);
    if(a.cells.some(cell=>!pins[cell.id]))throw Error("Faltan asignaciones de pinza en "+member.routeId+".");
    if(materials.has(member.participantId))throw Error("Dorsal duplicado "+member.participantId);
    materials.set(member.participantId,a);
    for(let page=0;page<a.parts.length;page++){
      if(sheets++){blank.addPage("a4","landscape");key.addPage("a4","landscape");}
      cardPage(blank,a,page);
      cardPage(key,a,page,pins);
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
  // Sin patrones de perforación en los datos que pasan al PDF del corredor.
  return materials;
}
