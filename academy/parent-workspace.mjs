// Staging-only parent account controller. No network/API calls on construction,
// localStorage, analytics, or automatic adoption of the public practice preview.
// The transport remains the verified account/authorization boundary. The host
// MUST call disconnect on sign-out/account/session changes before rendering.
import {createProgressSync} from "./progress-sync.mjs";
import {validateProgressStep,validateSequentialProgress,summarizeProgress,nextStep,mergeProgress} from "./progress.mjs";

const copy=value=>JSON.parse(JSON.stringify(value));
const fail=code=>Object.assign(new Error(code),{code});
const id=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
function checkedList(rows){
 if(!Array.isArray(rows)||rows.length>6||rows.some(r=>!r||!id(r.slot)||!id(r.revision)||!Number.isInteger(r.number)||r.number<1||r.number>6)
 ||new Set(rows.map(r=>r.slot)).size!==rows.length||new Set(rows.map(r=>r.number)).size!==rows.length)throw fail("invalid_response");
 return rows.map(({slot,number,revision})=>({slot,number,revision})).sort((a,b)=>a.number-b.number);
}

export function createAcademyParentWorkspace({catalog,transport}){
 if(!transport||!["list","create","read","save","remove","clear"].every(k=>typeof transport[k]==="function"))throw fail("invalid_transport");
 // Take an immutable snapshot of the curriculum order/lesson counts.
 const path=catalog.map(c=>({id:c.id,units:c.units.map(()=>({}))}));
 const empty={version:1,courses:{}};
 validateSequentialProgress(empty,path);
 const normalize=p=>copy(validateSequentialProgress(p,path));
 const equal=(a,b)=>path.every(({id})=>JSON.stringify(a.courses[id]??null)===JSON.stringify(b.courses[id]??null));
 const sync=createProgressSync({catalog:path,transport});
 let generation=0,connected=false,busy=false,slots=[],draft=null,code=null;
 function disconnect(){
  generation++;connected=false;busy=false;slots=[];draft=null;code=null;sync.clear();transport.clear();
 }
 function assertCurrent(e){if(e!==generation)throw fail("session_changed");}
 function requireReady(){if(!connected)throw fail("not_connected");if(busy)throw fail("busy");}
 function selected(){return sync.snapshot();}
 function snapshot(){
  const current=selected(),number=current?slots.find(r=>r.slot===current.slot)?.number:null;
  const course=draft?path.find(c=>!draft.courses[c.id]?.project):null;
  return copy({connected,busy,code,slots,active:current&&draft?{
   slot:current.slot,number,revision:current.revision,progress:draft,
   dirty:!equal(current.progress,draft),summary:summarizeProgress(draft,path),
   next:course?{courseId:course.id,...nextStep(draft,path,course.id)}:{kind:"complete"}
  }:null});
 }
 function requireClean(){const current=selected();if(current&&draft&&!equal(current.progress,draft))throw fail("unsaved_progress");}
 function invalidate(error,e){
  if(e!==generation)return;
  // A denied/uncertain request could mean a changed session or a lost response.
  // Clear all account data and NEVER retry a write or silently rebind the session.
  disconnect();code=error?.code==="session_changed"||error?.code==="account_changed"?"session_changed":"refresh_required";
 }
 async function perform(fn,{connecting=false}={}){
  if(!connecting)requireReady();else if(busy)throw fail("busy");
  const e=generation;busy=true;code=null;
  try{
   await fn(()=>assertCurrent(e));
   assertCurrent(e);
  }catch(error){invalidate(error,e);throw error;}
  finally{if(e===generation)busy=false;}
 }
 // Return snapshots only after busy has been reset. No stale-data callback.
 async function run(fn,options){const e=generation;await perform(fn,options);assertCurrent(e);return snapshot();}
 async function refreshList(check){
  const rows=checkedList(await transport.list());check();slots=rows;
 }
 async function connect(){
  if(busy)throw fail("busy");
  if(connected){requireClean();throw fail("already_connected");}
  disconnect();
  return run(async check=>{await refreshList(check);connected=true;},{connecting:true});
 }
 async function refresh(){
  requireReady();requireClean();
  return run(async check=>{sync.clear();draft=null;await refreshList(check);});
 }
 async function selectSlot(slot){
  requireReady();requireClean();
  if(!slots.some(r=>r.slot===slot))throw fail("unknown_slot");
  return run(async check=>{
   draft=null;
   const row=await sync.open(slot);check();
   slots=slots.map(r=>r.slot===slot?{...r,revision:row.revision}:r);
   draft=normalize(row.progress);
  });
 }
 async function createSlot(number){
  requireReady();requireClean();
  if(!Number.isInteger(number)||number<1||number>6||slots.some(r=>r.number===number))throw fail("invalid_slot_number");
  return run(async check=>{
   // Explicit parent operation only, with no imported or automatically synced data.
   const row=await transport.create(number);check();
   if(!row||!id(row.slot)||!id(row.revision)||!equal(normalize(row.progress),empty))throw fail("invalid_response");
   await refreshList(check);
   if(!slots.some(s=>s.slot===row.slot&&s.number===number&&s.revision===row.revision))throw fail("invalid_response");
   const opened=await sync.open(row.slot);check();
   draft=normalize(opened.progress);
   slots=slots.map(s=>s.slot===row.slot?{...s,revision:opened.revision}:s);
  });
 }
 function setDraft(progress){
  requireReady();
  const current=selected();if(!current||!draft)throw fail("not_open");
  const next=normalize(progress);
  // Only monotonic progression; deletion/reset is a separate deliberate action.
  const merged=normalize(mergeProgress(draft,next,path));
  if(!equal(merged,next))throw fail("progress_regression");
  if(!equal(current.progress,next))validateProgressStep(current.progress,next,path);
  draft=next;return snapshot();
 }
 function discardDraft(){
  requireReady();const current=selected();if(!current)throw fail("not_open");
  draft=normalize(current.progress);return snapshot();
 }
 async function save(){
  requireReady();
  const current=selected();if(!current||!draft)throw fail("not_open");
  if(equal(current.progress,draft))return snapshot();
  const payload=normalize(draft);
  return run(async check=>{
   const saved=await sync.save(payload);check();
   if(!equal(normalize(saved.progress),payload))throw fail("unexpected_saved_progress");
   slots=slots.map(s=>s.slot===saved.slot?{...s,revision:saved.revision}:s);
   draft=normalize(saved.progress);
  });
 }
 async function removeSlot({slot,revision}={}){
  requireReady();requireClean();
  const row=selected();
  if(!row||row.slot!==slot||row.revision!==revision)throw fail("confirmation_required");
  return run(async check=>{
   await sync.remove();check();draft=null;await refreshList(check);
   if(slots.some(s=>s.slot===slot))throw fail("deletion_unconfirmed");
  });
 }
 // Export reads the latest confirmed server data (never drafts). No account IDs,
 // server slot IDs, revisions, or contact information leave the controller.
 async function exportAll(){
  requireReady();requireClean();
  const e=generation;let exported=null;
  await perform(async check=>{
   const initial=checkedList(await transport.list());check();const learners=[];
   for(const item of initial){
    const row=await transport.read({slot:item.slot});check();
    if(!row||row.slot!==item.slot||row.revision!==item.revision)throw fail("export_conflict");
    learners.push({number:item.number,progress:normalize(row.progress)});
   }
   const final=checkedList(await transport.list());check();
   if(JSON.stringify(initial)!==JSON.stringify(final))throw fail("export_conflict");
   exported={version:1,learners};
  });
  assertCurrent(e);return copy(exported);
 }
 return Object.freeze({connect,disconnect,refresh,selectSlot,createSlot,setDraft,discardDraft,save,removeSlot,exportAll,snapshot});
}
