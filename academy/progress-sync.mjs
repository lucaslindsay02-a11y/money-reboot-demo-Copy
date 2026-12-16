// Academy account-sync boundary: offline contract only, not connected to production.
// The injected transport must verify the current authenticated adult, consent,
// ownership and revision on every request. This module is NOT an authorization boundary.
import {validateSequentialProgress,validateProgressStep} from "./progress.mjs";

const clone=x=>JSON.parse(JSON.stringify(x));
const validRevision=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const validSlot=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const failure=code=>Object.assign(new Error(code),{code});
export function createProgressSync({catalog,transport}){
 if(!transport||!["read","save","remove"].every(k=>typeof transport[k]==="function"))throw failure("invalid_transport");
 let epoch=0,active=null,busy=false;
 function clear(){epoch++;active=null;busy=false;}
 function assertActive(e){if(e!==epoch)throw failure("session_changed");}
 function normalized(row,slot){
  if(!row||row.slot!==slot||!validRevision(row.revision))throw failure("invalid_response");
  return {slot,revision:row.revision,progress:validateSequentialProgress(row.progress,catalog)};
 }
 function snapshot(){return active?clone(active):null;}
 async function open(slot){
  if(!validSlot(slot))throw failure("invalid_slot");
  clear();const e=epoch;busy=true;
  try{
   const result=await transport.read({slot});
   assertActive(e);
   active=normalized(result,slot);
   return snapshot();
  }finally{if(e===epoch)busy=false;}
 }
 async function save(progress){
  if(!active)throw failure("not_open");
  if(busy)throw failure("busy");
  const e=epoch,{slot,revision}=active;
  const validated=validateProgressStep(active.progress,progress,catalog);busy=true;
  try{
   // No caller-supplied account ID, email or consent assertion. No blind upserts/retries.
   const row=await transport.save({slot,expectedRevision:revision,progress:clone(validated)});
   assertActive(e);
   const next=normalized(row,slot);
   if(next.revision===revision)throw failure("revision_not_advanced");
   active=next;return snapshot();
  }catch(error){
   if(e===epoch)clear(); // require fresh verified read after conflict or uncertain write
   throw error;
  }finally{if(e===epoch)busy=false;}
 }
 async function remove(){
  if(!active)throw failure("not_open");
  if(busy)throw failure("busy");
  const e=epoch,{slot,revision}=active;busy=true;
  try{
   const result=await transport.remove({slot,expectedRevision:revision});
   assertActive(e);
   if(result?.deleted!==true)throw failure("deletion_unconfirmed");
   return true;
  }finally{if(e===epoch)clear();}
 }
 return Object.freeze({open,save,remove,clear,snapshot});
}
