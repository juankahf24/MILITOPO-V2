"use strict";

// Solo tras comprobar al gestor. Devolver una copia para no reinsertar las
// soluciones al escribir una cabecera o el resultado de una reclamación.
const privateRef=ref=>ref.collection("private").doc("classicPunches");
async function managerDesign(tx,ref,header){
  if(header.punchMethod!=="classic")return header;
  const data=(await tx.get(privateRef(ref))).data();
  // Compatibilidad de lectura durante el traslado de carreras antiguas.
  const entries=data===undefined?header.classicPunchAssignments:data?.assignments;
  return {...header,classicPunchAssignments:Array.isArray(entries)?entries:[]};
}
module.exports={privateRef,managerDesign};
