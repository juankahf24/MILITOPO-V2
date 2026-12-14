"use strict";

// Mismos límites que gps-viewer. Trabajar ANTES de reducir el mapa.
// Nunca sumar el salto que cierra un hueco, ni convertirlo en un fichaje.
function valid(p) {
  return p && Number.isFinite(p.lat) && Math.abs(p.lat)<=90 &&
    Number.isFinite(p.lng) && Math.abs(p.lng)<=180 && Number.isSafeInteger(p.at) && p.at>0;
}
function edge(a,b) {
  if(!valid(a)||!valid(b)||b.breakBefore||b.at<=a.at||b.at-a.at>30000)return null;
  const r=Math.PI/180;
  const h=Math.sin((b.lat-a.lat)*r/2)**2+
    Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((b.lng-a.lng)*r/2)**2;
  const d=12742000*Math.asin(Math.sqrt(Math.min(1,h)));
  return Number.isFinite(d)&&d<500?d:null;
}

function trackEvidence(points,start,end) {
  const timed=Number.isSafeInteger(start)&&start>0&&Number.isSafeInteger(end)&&end>=start;
  let previous=null,total=0,coveredMs=0,breaks=0,segments=0,lastAt=0;
  for(const p of points){
    if(!valid(p)||(timed&&(p.at<start||p.at>end))||p.at<=lastAt){
      previous=null;
      continue;
    }
    const distance=edge(previous,p);
    if(distance!==null){
      total+=distance;
      coveredMs+=p.at-previous.at;
      segments++;
    }else if(lastAt)breaks++;
    lastAt=p.at;
    previous=p;
  }
  return {version:1,distanceM:segments?Math.round(total):null,coveredMs,
    missingMs:timed?Math.max(0,end-start-coveredMs):null,breaks,segments};
}

function sampleForMap(points,limit=6000) {
  const out=[],last=points.length-1,count=Math.min(limit,points.length);
  let pending=false,next=0;
  for(let i=0;i<points.length;i++){
    if(i&&edge(points[i-1],points[i])===null)pending=true;
    if(i!==next)continue;
    out.push(pending?{...points[i],breakBefore:true}:points[i]);
    pending=false;
    next=Math.round(out.length*last/Math.max(1,count-1));
  }
  return out;
}
module.exports={trackEvidence,sampleForMap};
