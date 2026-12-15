// Compartido con orientacion/js/mixed-course.js. La lista plana nunca fija el orden libre.
(function(scope){
  "use strict";
  function blocksFor(event,id,ids){
    const rows=event?.publishedMixedCourses??event?.mixedCourses;
    const matches=Array.isArray(rows)?rows.filter(row=>row?.id===id):[];
    const blocks=matches.length===1?matches[0].blocks:null;
    if(!Array.isArray(blocks)||blocks.length<2||blocks.length>80||
      !blocks.every(b=>["linear","free"].includes(b?.type)&&Array.isArray(b.controls)&&b.controls.length>0)||
      new Set(blocks.map(b=>b.type)).size!==2)return null;
    const all=blocks.flatMap(b=>b.controls);
    if(!Array.isArray(ids)||all.length!==ids.length||new Set(all).size!==all.length||
      all.some((code,i)=>typeof code!=="string"||!code||["START","FINISH"].includes(code)||code!==ids[i]))return null;
    return blocks.map(b=>({type:b.type,controls:[...b.controls]}));
  }
  // No unir extremos de un bloque libre, ni siquiera si solo tiene un control.
  function edges(blocks,complete=true){
    const lines=[];
    let prev="START";
    for(const b of blocks||[]){
      if(b.type!=="linear"||!b.controls.length){prev=null;continue}
      for(const id of b.controls){
        if(prev)lines.push([prev,id]);
        prev=id;
      }
    }
    if(complete&&prev&&prev!=="START")lines.push([prev,"FINISH"]);
    return lines;
  }
  function stage(blocks,visited){
    if(!blocks?.length)return null;
    const seen=new Set(visited);
    for(const [index,b] of blocks.entries()){
      const pending=b.controls.filter(id=>!seen.has(id));
      if(pending.length)return {index:index+1,total:blocks.length,type:b.type,
        available:b.type==="free"?pending:pending.slice(0,1),pending:pending.length};
    }
    return {index:blocks.length,total:blocks.length,type:"finish",available:["FINISH"],pending:0};
  }
  function summary(blocks,visited,finished=false){
    const s=stage(blocks,visited);
    return {mixedBlock:s.index,mixedBlockCount:s.total,mixedType:finished?"done":s.type,
      nextControlId:finished||s.type==="free"?null:s.available[0]};
  }
  // El diario móvil usa el orden de paso. En papel cada casilla conserva su índice.
  function resultBlocks(header,result,ids){
    const id=result.routeId||result.courseId;
    const courses=header.publishedMixedCourses??header.mixedCourses??[{id,blocks:result.mixedBlocks}];
    const raw=Array.isArray(courses)&&courses.find(c=>c?.id===id)?.blocks;
    if(!Array.isArray(raw))return null;
    const flat=raw.flatMap(b=>b?.controls);
    const blocks=blocksFor({mixedCourses:courses},id,flat);
    if(!blocks||!Array.isArray(ids)||ids.length!==flat.length||new Set(ids).size!==ids.length||
      !ids.every((key,i)=>result.punchMethod==="classic"?flat[i]===key:flat.includes(key)))return null;
    return blocks;
  }
  const api=Object.freeze({blocksFor,edges,stage,summary,resultBlocks});
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  else scope.MilitopoMixed=api;
})(globalThis);
