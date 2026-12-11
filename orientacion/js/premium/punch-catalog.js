// Cada marca usa milímetros desde el centro de la casilla, con el norte arriba.
// Mantener la referencia estable al sustituir las muestras por material medido.
export const catalog = [
  {id:"P01", sample:true, holes:[{x:-3,y:2},{x:0,y:-3},{x:3,y:2}]},
  {id:"P02", sample:true, holes:[{x:-3,y:-3},{x:-3,y:0},{x:-3,y:3},{x:1,y:3}]},
  {id:"P03", sample:true, holes:[{x:-3,y:-2},{x:0,y:-2},{x:3,y:-2},{x:0,y:2}]}
];

// Patrones de ensayo adicionales para probar carreras de hasta 80 balizas.
// Tres marcas fijas establecen la orientación y siete posiciones codifican la referencia.
for(let n=4;n<=80;n++){
  const holes=[{x:-5,y:-5},{x:5,y:-5},{x:-5,y:5}];
  for(let bit=0;bit<7;bit++)if(n & (1<<bit))holes.push({x:-3+2*(bit%4),y:-1+3*Math.floor(bit/4)});
  catalog.push({id:"P"+String(n).padStart(2,"0"),sample:true,holes});
}
export function punchIssue(controls,pins){
  const marks=new Set();
  for(const id of controls){
    const pin=pins?.[id];
    if(!Array.isArray(pin?.holes)||!pin.holes.length||pin.holes.some(h=>!Number.isFinite(h?.x)||!Number.isFinite(h?.y)))return "Asigna una pinza a "+id+".";
    const xs=pin.holes.map(h=>h.x),ys=pin.holes.map(h=>h.y);
    const xMin=Math.min(...xs),yMin=Math.min(...ys);
    const key=pin.holes.map(h=>[h.x-xMin,h.y-yMin].join(",")).sort().join(";");
    if(marks.has(key))return "Hay dos balizas con la misma marca. Revisa "+id+".";
    marks.add(key);
  }
  return "";
}
