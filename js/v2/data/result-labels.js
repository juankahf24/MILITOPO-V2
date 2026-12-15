// Textos compartidos. El servidor es el único que adjudica puestos.
export function resultLabel(row){
  const card={valid:"Tarjeta válida",invalid:"Tarjeta incorrecta",withdrawn:"Abandono",absent:"Sin salida"};
  if(Object.hasOwn(card,row.classicOutcome))return card[row.classicOutcome];
  if(row.status==="incomplete"){
    if(row.resultReason==="withdrawn"||row.finishReason==="runner_manual_incomplete"||row.manualFinishIncomplete===true)return "Abandono";
    return row.syncWarning?"Revisar sincronización":"Incompleto";
  }
  if(row.status==="not_started")return "Sin salida";
  if(row.status!=="finished")return "Sin confirmar";
  if(row.officialDurationMs==null&&row.durationMs==null)return "Sin tiempo";
  return Number(row.penaltyMs)>0?"Con penalización":"Finalizado";
}
export function rankExplanation(event={},general=true){
  if(event.legacyRanking)return "Regla anterior de Lineal · Se conservan los puestos originales de finalizados e incompletos con tiempo.";
  const scope=general&&event.byRouteOnly?"General sin puesto común. Elige un recorrido para ver sus puestos. ":"";
  if(event.courseFormat==="score")return scope+"Score · Puntos netos tras el descuento por demora. Se requiere llegada y tiempo.";
  if(event.courseFormat==="mixed")return scope+"Mixta · Completa los bloques en orden. "+(event.punchMethod==="classic"?"La tarjeta acredita marcas, sin verificar el orden.":"En cada bloque libre eliges el orden de visita.");
  if(event.courseFormat==="free")return scope+"Orden libre · Todas las balizas y llegada. Los empates comparten puesto.";
  return scope+"Lineal · Solo finalizados válidos con tiempo. Las penalizaciones se incluyen en el tiempo oficial.";
}
export function gpsNote(evidence){
  if(!evidence)return "";
  const missing=evidence.missingMs;
  if(!evidence.segments)return "Sin tramos GPS verificables"+(missing>0?" · "+(missing<1000?"<1":Math.round(missing/1000))+" s sin trazado":"");
  const length=Number(evidence.distanceM).toLocaleString("es-ES")+" m con cobertura";
  const time=missing>0?(missing<1000?"<1":Math.round(missing/1000))+" s sin trazado":missing===0?"Sin huecos de tiempo":"Cobertura temporal desconocida";
  return length+" · "+time;
}
export function optionalCount(row){
  return row.controlExpectedCount==null||row.controlDetectedCount==null?"—":
    Math.max(0,Number(row.controlExpectedCount)-Number(row.controlDetectedCount));
}
