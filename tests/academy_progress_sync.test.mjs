import test from "node:test";
import assert from "node:assert/strict";
import {createProgressSync} from "../academy/progress-sync.mjs";

const catalog=[{id:"money",units:[{},{}]}];
const empty={version:1,courses:{}};
const progress={version:1,courses:{money:{lessons:1,exam:false,project:false}}};
const row=(revision,p=empty,slot="slot1")=>({slot,revision,progress:p});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
test("sends only slot, revision and validated progress; returns isolated snapshots",async()=>{
 const sync=createProgressSync({catalog,transport:{
  read:async request=>{assert.deepEqual(request,{slot:"slot1"});return row("r1");},
  save:async request=>{assert.deepEqual(request,{slot:"slot1",expectedRevision:"r1",progress});return row("r2",progress);},
  remove:async request=>{assert.deepEqual(request,{slot:"slot1",expectedRevision:"r2"});return {deleted:true};}
 }});
 await sync.open("slot1");await sync.save(progress);
 const snap=sync.snapshot();snap.progress.courses.money.lessons=2;
 assert.equal(sync.snapshot().progress.courses.money.lessons,1);
 assert.equal(await sync.remove(),true);assert.equal(sync.snapshot(),null);
 await assert.rejects(sync.save(progress),{code:"not_open"});
});
test("rejects malformed records and stale revision; requires fresh read",async()=>{
 let writes=0;
 const sync=createProgressSync({catalog,transport:{
  read:async()=>row("r1"),save:async()=>{writes++;return row("r1",progress);},remove:async()=>({deleted:true})
 }});
 await sync.open("slot1");
 await assert.rejects(sync.save({version:1,courses:{},owner:"someone"}));
 assert.equal(writes,0);
 await assert.rejects(sync.save(progress),{code:"revision_not_advanced"});
 assert.equal(sync.snapshot(),null);
});
test("late response from old account cannot restore prior progress",async()=>{
 const slow=deferred();
 const sync=createProgressSync({catalog,transport:{
  read:async({slot})=>slot==="slot1"?slow.promise:row("r2",empty,"slot2"),
  save:async()=>row("r3"),remove:async()=>({deleted:true})
 }});
 const pending=sync.open("slot1");
 await sync.open("slot2");slow.resolve(row("r1",progress));
 await assert.rejects(pending,{code:"session_changed"});
 assert.equal(sync.snapshot().slot,"slot2");
});
test("logout invalidates an in-flight save; rejects parallel writes",async()=>{
 const slow=deferred();
 const sync=createProgressSync({catalog,transport:{read:async()=>row("r1"),save:()=>slow.promise,remove:async()=>({deleted:true})}});
 await sync.open("slot1");const pending=sync.save(progress);
 await assert.rejects(sync.save(progress),{code:"busy"});
 sync.clear();slow.resolve(row("r2",progress));
 await assert.rejects(pending,{code:"session_changed"});
 assert.equal(sync.snapshot(),null);
});
test("failed deletion clears local view without reporting success",async()=>{
 const sync=createProgressSync({catalog,transport:{read:async()=>row("r1"),save:async()=>row("r2"),remove:async()=>({deleted:false})}});
 await sync.open("slot1");await assert.rejects(sync.remove(),{code:"deletion_unconfirmed"});assert.equal(sync.snapshot(),null);
});

test("cannot skip, regress or repeat a checkpoint; rejected writes preserve local state",async()=>{
 let writes=0;
 const sync=createProgressSync({catalog,transport:{
  read:async()=>row("r1"),save:async()=>{writes++;return row("r2",progress);},remove:async()=>({deleted:true})
 }});
 await sync.open("slot1");
 await assert.rejects(sync.save({version:1,courses:{money:{lessons:2,exam:true,project:true}}}),{code:"checkpoint_required"});
 await assert.rejects(sync.save(empty),{code:"checkpoint_required"});
 assert.equal(writes,0);
 await sync.save(progress);
 await assert.rejects(sync.save(empty),{code:"progress_regression"});
 await assert.rejects(sync.save(progress),{code:"checkpoint_required"});
 assert.equal(writes,1);
 assert.equal(sync.snapshot().revision,"r2");
});
