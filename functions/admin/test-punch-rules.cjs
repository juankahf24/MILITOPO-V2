"use strict";
// Solo se ejecuta en el emulador de Firestore del proyecto ficticio.
const {readFileSync}=require("node:fs");
const {initializeTestEnvironment,assertFails,assertSucceeds}=require("@firebase/rules-unit-testing");
const {doc,setDoc,getDoc,getDocs,collection,query,where,updateDoc,deleteDoc,deleteField,writeBatch}=require("firebase/firestore");
async function run(){
 const addr=process.env.FIRESTORE_EMULATOR_HOST||"";
 if(!/^(127\.0\.0\.1|localhost):[0-9]+$/.test(addr))throw Error("Falta el emulador local.");
 const env=await initializeTestEnvironment({projectId:"demo-militopo",firestore:{host:addr.split(":")[0],port:Number(addr.split(":")[1]),rules:readFileSync("firestore.rules","utf8")}});
 const event="events/TEST",key=event+"/private/classicPunches";
 const mock={version:1,assignments:[{control:"B01",pin:{id:"A",holes:[{x:0,y:0}]}}]};
 const identity=(uid,role,verified=true)=>env.authenticatedContext(uid,{role,email_verified:verified}).firestore();
 try{
  await env.withSecurityRulesDisabled(async context=>{
   const server=context.firestore();
   await setDoc(doc(server,event),{ownerUid:"owner",status:"draft",createdAt:1,kind:"orientation",classicPunchAssignments:mock.assignments});
   await setDoc(doc(server,event+"/members/member"),{status:"active"});
  });
  const owner=identity("owner","organizer"),admin=identity("super","super_admin"),member=identity("member","runner");
  const other=identity("other","organizer"),outsider=identity("outside","runner");
  await assertFails(getDoc(doc(member,event)));
  const batch=writeBatch(owner);
  batch.set(doc(owner,key),mock);
  batch.update(doc(owner,event),{classicPunchAssignments:deleteField(),punchMethod:"classic"});
  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(doc(member,event)));
  await assertSucceeds(getDocs(query(collection(owner,"events"),where("ownerUid","==","owner"))));
  for(const db of [owner,admin]){
   await assertSucceeds(getDoc(doc(db,key)));
   await assertSucceeds(setDoc(doc(db,key),mock));
   await assertFails(getDocs(collection(db,event+"/private")));
   await assertFails(deleteDoc(doc(db,key)));
   await assertFails(updateDoc(doc(db,event),{classicPunchAssignments:mock.assignments}));
   await assertFails(updateDoc(doc(db,event),{classicPunches:{B01:mock.assignments[0].pin}}));
  }
  for(const db of [member,other,outsider,env.unauthenticatedContext().firestore(),identity("owner","organizer",false)]){
   await assertFails(getDoc(doc(db,key)));
   await assertFails(setDoc(doc(db,key),mock));
  }
  await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),event),{status:"published"}));
  await assertFails(setDoc(doc(owner,key),mock));
  await assertFails(setDoc(doc(admin,key),mock));
  await assertSucceeds(getDoc(doc(owner,key)));
  await assertSucceeds(getDoc(doc(member,event)));
  console.log("OK · Reglas de pinzas. Lectura, escritura, publicación y pruebas por perfil.");
 }finally{await env.cleanup()}
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
