import test from "node:test";
import assert from "node:assert/strict";
import {createAcademyParentWorkspace} from "../academy/parent-workspace.mjs";

const catalog=[{id:"money",units:[{},{}]},{id:"saving",units:[{},{}]}];
const empty={version:1,courses:{}},lesson={version:1,courses:{money:{lessons:1,exam:false,project:false}}};
const done={version:1,courses:{money:{lessons:2,exam:true,project:true}}};
const invalid={version:1,courses:{saving:{lessons:1,exam:false,project:false}}};
const copy=x=>JSON.parse(JSON.stringify(x));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {resolve,reject,promise};};
function setup(){
 const records=new Map(),calls=[];let rev=0,serial=0;
 const fail=()=>Object.assign(new Error("request failed"),{code:"request_failed"});
 const transport={
  clear:()=>{calls.push("clear");},
  list:async()=>{calls.push("list");return [...records.values()].map(({slot,number,revision})=>({slot,number,revision}));},
  create:async number=>{calls.push("create");const row={slot:"slot"+(++serial),number,revision:"r"+(++rev),progress:copy(empty)};records.set(row.slot,row);return copy(row);},
  read:async({slot})=>{calls.push("read");if(!records.has(slot))throw fail();return copy(records.get(slot));},
  save:async({slot,expectedRevision,progress})=>{calls.push("save");const row=records.get(slot);if(row?.revision!==expectedRevision)throw fail();row.revision="r"+(++rev);row.progress=copy(progress);return copy(row);},
  remove:async({slot,expectedRevision})=>{calls.push("remove");if(records.get(slot)?.revision!==expectedRevision)throw fail();records.delete(slot);return {deleted:true};}
 };
 const workspace=createAcademyParentWorkspace({catalog,transport});
 return {workspace,transport,records,calls};
}

test("no network or saved data exists until explicit parent connect",async()=>{
 const {workspace:w,calls}=setup();
 assert.deepEqual(calls,[]);
 assert.deepEqual(w.snapshot(),{connected:false,busy:false,code:null,slots:[],active:null});
 await assert.rejects(w.createSlot(1),{code:"not_connected"});
 await w.connect();assert.deepEqual(calls,["clear","list"]);
 assert.equal(w.snapshot().connected,true);
 assert.equal(w.snapshot().busy,false);
});

test("two learners have isolated progress, manual saves, next course and immutable snapshots",async()=>{
 const {workspace:w,records,calls}=setup();
 await w.connect();let s=await w.createSlot(1);const slot1=s.active.slot;
 assert.deepEqual(s.active.next,{courseId:"money",kind:"lesson",index:0});
 w.setDraft(lesson);
 assert.equal(w.snapshot().active.dirty,true);
 assert.equal(records.get(slot1).progress.courses.money,undefined);
 await assert.rejects(w.createSlot(2),{code:"unsaved_progress"});
 assert.equal(calls.filter(c=>c==="create").length,1);
 s=await w.save();assert.equal(s.active.dirty,false);
 assert.deepEqual(s.active.next,{courseId:"money",kind:"lesson",index:1});
 await w.createSlot(2);assert.deepEqual(w.snapshot().active.progress,empty);
 const slot2=w.snapshot().active.slot;
 await w.selectSlot(slot1);assert.deepEqual(w.snapshot().active.progress,lesson);
 for(const [lessons,exam,project] of [[2,false,false],[2,true,false],[2,true,true]]){
  w.setDraft({version:1,courses:{money:{lessons,exam,project}}});s=await w.save();
 }
 assert.deepEqual(s.active.next,{courseId:"saving",kind:"lesson",index:0});
 assert.equal(s.active.summary.projects,1);
 s.active.progress.courses.money.lessons=0;
 assert.deepEqual(w.snapshot().active.progress,done);
 await w.selectSlot(slot2);assert.deepEqual(w.snapshot().active.progress,empty);
});

test("prevents skipped courses, regressions, unconfirmed removals and implicit draft loss",async()=>{
 const {workspace:w,records}=setup();
 await w.connect();await w.createSlot(1);const {slot,revision}=w.snapshot().active;
 assert.throws(()=>w.setDraft(invalid));
 assert.throws(()=>w.setDraft(done),{code:"checkpoint_required"});
 w.setDraft(lesson);assert.throws(()=>w.setDraft(empty),{code:"progress_regression"});
 await assert.rejects(w.refresh(),{code:"unsaved_progress"});
 await assert.rejects(w.exportAll(),{code:"unsaved_progress"});
 await assert.rejects(w.removeSlot({slot,revision}),{code:"unsaved_progress"});
 w.discardDraft();assert.deepEqual(w.snapshot().active.progress,empty);
 await assert.rejects(w.removeSlot({slot,revision:"old"}),{code:"confirmation_required"});
 await w.removeSlot({slot,revision});assert.equal(records.size,0);assert.equal(w.snapshot().active,null);
});

test("a stale save never overwrites newer progress or automatically retries",async()=>{
 const {workspace:w,records,calls}=setup();
 await w.connect();await w.createSlot(1);const slot=w.snapshot().active.slot;
 w.setDraft(lesson);records.get(slot).revision="other-device";records.get(slot).progress=done;
 await assert.rejects(w.save(),{code:"request_failed"});
 assert.equal(calls.filter(c=>c==="save").length,1);
 assert.deepEqual(records.get(slot).progress,done);
 assert.deepEqual(w.snapshot(),{connected:false,busy:false,code:"refresh_required",slots:[],active:null});
 await w.connect();await w.selectSlot(slot);assert.deepEqual(w.snapshot().active.progress,done);
});

test("logout while listing or saving never reveals stale information after a new connection",async()=>{
 const {workspace:w,transport}=setup();
 const list=transport.list,slowList=deferred();
 transport.list=()=>slowList.promise;
 const old=w.connect();w.disconnect();transport.list=list;
 await w.connect();await w.createSlot(1);const first=w.snapshot().active.slot;
 slowList.resolve([{slot:"old",number:1,revision:"r-old"}]);await assert.rejects(old,{code:"session_changed"});
 assert.equal(w.snapshot().active.slot,first);
 const slowSave=deferred();transport.save=()=>slowSave.promise;w.setDraft(lesson);
 const pending=w.save();
 await assert.rejects(w.selectSlot(first),{code:"busy"});
 w.disconnect();assert.equal(w.snapshot().active,null);await w.connect();
 slowSave.resolve({slot:first,revision:"r-late",progress:lesson});
 await assert.rejects(pending,{code:"session_changed"});
 assert.equal(w.snapshot().active,null);assert.equal(w.snapshot().connected,true);
});

test("export returns only numbered saved progress, and refuses torn snapshots",async()=>{
 const {workspace:w,transport,records}=setup();
 await w.connect();await w.createSlot(1);w.setDraft(lesson);await w.save();await w.createSlot(2);
 const value=await w.exportAll();
 assert.deepEqual(value,{version:1,learners:[{number:1,progress:lesson},{number:2,progress:empty}]});
 assert.equal(JSON.stringify(value).includes("slot"),false);assert.equal(JSON.stringify(value).includes("revision"),false);
 const read=transport.read;transport.read=async args=>{const row=await read(args);records.get(args.slot).revision="changed";return row;};
 await assert.rejects(w.exportAll(),{code:"export_conflict"});
 assert.equal(w.snapshot().connected,false);
});

test("lost delete response is never reported as confirmed and old records are cleared",async()=>{
 const {workspace:w,transport,records}=setup();
 await w.connect();await w.createSlot(1);const {slot,revision}=w.snapshot().active;
 transport.remove=async()=>{records.delete(slot);return {deleted:false};};
 await assert.rejects(w.removeSlot({slot,revision}),{code:"deletion_unconfirmed"});
 assert.equal(w.snapshot().active,null);assert.equal(w.snapshot().connected,false);
 await w.connect();assert.equal(w.snapshot().slots.length,0);
});

test("export stays available when membership lapses but saving fails closed",async()=>{
 const {workspace:w,transport}=setup();
 await w.connect();await w.createSlot(1);const row=w.snapshot().active;
 transport.save=async()=>{throw Object.assign(new Error("denied"),{code:"request_failed"});};
 assert.deepEqual(await w.exportAll(),{version:1,learners:[{number:1,progress:empty}]});
 w.setDraft(lesson);await assert.rejects(w.save(),{code:"request_failed"});
 await w.connect();await w.selectSlot(row.slot);await w.removeSlot({slot:row.slot,revision:row.revision});
 assert.equal(w.snapshot().slots.length,0);
});
