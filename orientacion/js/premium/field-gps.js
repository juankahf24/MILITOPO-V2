// Ubicación efímera del organizador. Solo recibe coordenadas para dibujar en la vista abierta.
export const located=p=>!!p&&Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180;
const rad=Math.PI/180;
export function metres(a,b){
  if(!located(a)||!located(b))return null;
  const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
}
export function distance(a,b){
  const m=metres(a,b);
  if(m==null)return "";
  return m>=1000?(m/1000).toFixed(2).replace(".",",")+" km":Math.round(m)+" m";
}
// Rumbo geográfico desde la posición al punto. No depende de una brújula ni de la orientación del móvil.
export function direction(a,b){
  const m=metres(a,b);
  if(m==null||m<=Math.max(1,a.accuracy||0))return null;
  const d=(b.lon-a.lon)*rad,x=a.lat*rad,y=b.lat*rad;
  const angle=Math.atan2(Math.sin(d)*Math.cos(y),Math.cos(x)*Math.sin(y)-Math.sin(x)*Math.cos(y)*Math.cos(d));
  const degrees=(Math.round(angle/rad)+360)%360;
  return {degrees,cardinal:["N","NE","E","SE","S","SO","O","NO"][Math.round(degrees/45)%8]};
}

export function fieldGPS({geo,update,now=Date.now,delay=setTimeout,cancel=clearTimeout}){
  let enabled=false,paused=false,watch=null,epoch=0,timer=null,last=null;
  const lifetime=20000;
  function reset(){
    epoch++;
    if(timer!=null)cancel(timer);
    timer=null;
    if(watch!=null)geo.clearWatch(watch);
    watch=null;
    last=null;
  }
  function stop(message=""){
    enabled=false;reset();update(null,message,false);
  }
  function start(){
    if(!geo?.watchPosition){stop("GPS no disponible. Revisa los permisos de ubicación.");return;}
    enabled=true;
    if(paused||watch!=null)return;
    const run=++epoch;
    update(null,"Buscando tu posición…",true);
    function receive({coords,timestamp}){
      if(epoch!==run)return;
      const t=Number.isFinite(timestamp)?timestamp:now();
      const p={lat:coords.latitude,lon:coords.longitude,accuracy:coords.accuracy,at:t};
      const age=Math.max(0,now()-t);
      if(!located(p)||!Number.isFinite(p.accuracy)||p.accuracy<0||age>=lifetime||last&&t<last.at)return;
      last=p;
      if(timer!=null)cancel(timer);
      timer=delay(()=>{
        if(epoch!==run||last!==p)return;
        last=null;timer=null;
        update(null,"Posición caducada. Buscando señal…",true);
      },lifetime-age);
      update(p,"GPS ±"+Math.ceil(p.accuracy)+" m · Distancias en línea recta",true);
    }
    function error(e){
      if(epoch!==run)return;
      if(e.code===1){stop("Ubicación denegada. Permite el GPS en los ajustes de la app o del navegador y vuelve a activarlo.");return;}
      if(!last)update(null,"Sin señal GPS. Buscando posición…",true);
    }
    try{
      const handle=geo.watchPosition(receive,error,{enableHighAccuracy:true,maximumAge:3000,timeout:14000});
      if(epoch===run)watch=handle;
      else geo.clearWatch(handle);
    }catch{stop("No se pudo iniciar el GPS. Revisa los permisos de ubicación.");}
  }
  function pause(hidden){
    paused=hidden;
    if(!enabled)return;
    if(hidden){reset();update(null,"GPS en pausa",true);}
    else start();
  }
  return {start,stop,pause,get active(){return enabled;}};
}
