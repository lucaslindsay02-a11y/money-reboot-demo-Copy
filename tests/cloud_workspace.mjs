/* Mock-only integration tests. No Supabase accounts or real data. */
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {test} from "node:test";
import {strict as assert} from "node:assert";
import {needsManualTransactionIds,prepareManualTransactionIds} from "../cloud/supabase_document_store.mjs";

const clone = value => JSON.parse(JSON.stringify(value));
function empty() {return {tx:[],budget:{},goal:[],debt:[],sub:[],assets:[],bills:[],billPaid:{},review:{},paycheckPlans:[]};}
function harness(initialFiles=[]) {
  const files = new Map(initialFiles), nodes = new Map(), events = {}, downloads=[], blobs=new Map();
  let failRender=false, userId = "accountA", consent = true, fail = false, pendingSave=null, pendingSession=null, pendingLoad=null, appData = {...empty(),tx:[{name:"Fictional Local",amount:10,date:"2026-12-13",type:"Expense",category:"Food"}]};
  function element(tag="div"){
    const handlers = {}; let id="",html="";
    const e = {
      tagName:tag.toUpperCase(),hidden:false,disabled:false,checked:false,textContent:"",open:false,
      classList:{toggle(){}},addEventListener(name,fn){(handlers[name]??=[]).push(fn)},
      async click(){if(e.tagName==="A"&&e.download)downloads.push({name:e.download,body:blobs.get(e.href)});for(const fn of (handlers.click||[]))await fn({target:e,preventDefault(){}});},
      async change(){for(const fn of (handlers.change||[]))await fn({target:e});},
      after(){},showModal(){this.open=true},close(){this.open=false},setAttribute(){},
    };
    Object.defineProperty(e,"id",{get(){return id},set(value){id=value;nodes.set("#"+value,e)}});
    Object.defineProperty(e,"innerHTML",{get(){return html},set(value){
      html=value;
      for(const match of value.matchAll(/id="([^"]+)"/g)){
        if(!nodes.has("#"+match[1])){const child=element();child.id=match[1];}
      }
    }});
    return e;
  }
  for(const id of ["mr-account-menu","mr-demo-banner","mr-data-warning"])element().id=id;
  nodes.set(".mr-demo-banner",nodes.get("#mr-demo-banner"));
  const document = {querySelector:selector=>nodes.get(selector)||null,createElement:element,body:{append(){}}};
  const app = {snapshot:()=>clone(appData),replaceDocument:payload=>{appData=clone(payload);if(failRender){failRender=false;throw Error("Synthetic renderer failure");}}};
  const client = {auth:{async getSession(){const snapshot={data:{session:userId?{user:{id:userId},access_token:"token:"+userId}:null},error:null};if(pendingSession){const wait=pendingSession;pendingSession=null;await wait;}return snapshot;}}};
  const validatorSource=readFileSync(new URL("../enhancements.js",import.meta.url),"utf8").split("  function validateBackup(raw) {")[1].split("  window.moneyRebootValidateBackup=validateBackup;")[0];
  const validator=runInNewContext("(function validateBackup(raw) {"+validatorSource.trim()+")");
  const window = {moneyRebootApp:app,moneyRebootAuthClient:client,moneyRebootValidateBackup:validator,
    confirm(){return consent},alert(){},addEventListener(name,fn){events[name]=fn}};
  function createStore(_client,pinned) {
    let revision=null,disposed=false;
    return {
      async load(){
        if(disposed||userId!==pinned)throw Error("Account changed");
        const saved=files.get(pinned);revision=saved?.revision??null;
        const result={document:saved?clone(saved.payload):null,revision};
        if(pendingLoad){const wait=pendingLoad;pendingLoad=null;await wait;}
        return result;
      },
      async save(payload){
        if(fail)throw Error("Network failed");
        if(disposed||userId!==pinned)throw Error("Account changed");
        const saved=files.get(pinned);
        if((saved?.revision??null)!==revision)throw Error("Revision conflict");
        revision=(revision||0)+1;files.set(pinned,{revision,payload:clone(payload)});
        if(pendingSave){const wait=pendingSave;pendingSave=null;await wait;}
        if(disposed||userId!==pinned)throw Error("Account changed");
        return {revision};
      },
      dispose(){disposed=true;},
      async removeDocument(){
        if(disposed||userId!==pinned)throw Error("Account changed");
        files.delete(pinned);revision=null;return {removed:true};
      }
    };
  }
  const script=readFileSync(new URL("../cloud/cloud_workspace.mjs",import.meta.url),"utf8")
    .replace(/^import\s+\{[^}]+\}\s+from\s+"[^"]+";\n/m,"");
  runInNewContext(script,{window,document,createCloudDocumentStore:createStore,emptyCloudDocument:empty,needsManualTransactionIds,prepareManualTransactionIds,console,
    Blob:class{constructor(parts){this.body=parts.join("");}},
    URL:{createObjectURL(blob){const id="blob:"+blobs.size;blobs.set(id,blob.body);return id;},revokeObjectURL:id=>blobs.delete(id)},
    setTimeout:fn=>fn()});
  const tick=async()=>{for(let i=0;i<15;i++)await Promise.resolve();};
  const $=id=>nodes.get("#"+id);
  return {
    tick,$,files,window,app,downloads,
    get data(){return appData},
    unload(){
      const event={prevented:false,preventDefault(){this.prevented=true},returnValue:null};
      events["beforeunload"]?.(event);
      return {prevented:event.prevented,returnValue:event.returnValue};
    },
    set user(value){userId=value;events["moneyreboot:auth"]({detail:{userId:value}})},
    delaySave(){let release;pendingSave=new Promise(r=>release=r);return release;},
    delayLoad(){let release;pendingLoad=new Promise(r=>release=r);return release;},
    delaySession(){let release;pendingSession=new Promise(r=>release=r);return release;},
    pagehide(){events.pagehide?.({persisted:true});},
    pageshow(){events.pageshow?.({persisted:true});},
    async restore(payload,{size=100,read}={}){
      await $("mr-cloud-restore").click();
      $("mr-cloud-restore-file").files=[{size,text:read|| (async()=>JSON.stringify(payload))}];
      await $("mr-cloud-restore-file").change();await tick();
    },
    failNextRender(){failRender=true},
    set consent(value){consent=value},
    set fail(value){fail=value},
    edit(value){
      appData.tx.push({name:value,amount:15,date:"2026-12-13",type:"Expense",category:"Food"});
      window.moneyRebootCloud.markDirty();
    }
  };
}

test("cloud workspace does not auto-upload demo data and preserves signed-out isolation", async()=>{
  const h=harness();
  await h.tick();
  assert.equal(h.files.size,0);
  assert.equal(h.window.moneyRebootCloud.isActive(),false);
  assert.equal(h.data.tx[0].name,"Fictional Local");
  await h.$("mr-cloud-start").click();
  await h.tick();
  assert.equal(h.files.get("accountA").payload.tx.length,0);
  assert.equal(h.window.moneyRebootCloud.isActive(),true);
  h.edit("Private A");
  assert.equal(h.files.get("accountA").payload.tx.length,0);
  assert.match(h.$("mr-cloud-pill").textContent,/Not saved/);
  await h.$("mr-cloud-save").click();
  await h.tick();
  assert.equal(h.files.get("accountA").payload.tx[0].name,"Private A");
  h.user=null;
  assert.equal(h.data.tx[0].name,"Fictional Local");
  assert.equal(h.window.moneyRebootCloud.isActive(),false);
  h.user="accountB";
  await h.tick();
  assert.equal(h.files.has("accountB"),false);
  assert.equal(h.data.tx[0].name,"Fictional Local");
  await h.$("mr-cloud-start").click();
  await h.tick();
  assert.equal(h.files.get("accountB").payload.tx.length,0);
  h.edit("Private B");
  h.consent=false;
  assert.equal(h.window.moneyRebootCloud.beforeSignOut(),false);
  h.consent=true;
  assert.equal(h.window.moneyRebootCloud.beforeSignOut(),true);
  h.user=null;
  assert.equal(h.data.tx[0].name,"Fictional Local");
  h.user="accountA";
  await h.tick();
  assert.equal(h.data.tx[0].name,"Private A");
  assert.equal(h.files.get("accountB").payload.tx.length,0);
});

test("cloud save errors preserve unsaved drafts without changing remote data",async()=>{
  const h=harness();
  await h.tick();
  await h.$("mr-cloud-start").click();
  await h.tick();
  h.edit("Waiting");
  h.fail=true;
  await h.$("mr-cloud-save").click();
  await h.tick();
  assert.match(h.$("mr-cloud-pill").textContent,/Not saved/);
  assert.equal(h.files.get("accountA").payload.tx.length,0);
  assert.equal(h.data.tx[0].name,"Waiting");
  h.fail=false;
  await h.$("mr-cloud-save").click();
  await h.tick();
  assert.equal(h.files.get("accountA").payload.tx[0].name,"Waiting");
  assert.doesNotMatch(h.$("mr-cloud-pill").textContent,/Not saved/);
});

test("warn before unloading an unsaved Future Planner draft, not a clean plan",async()=>{
  const h=harness();
  await h.tick();
  assert.equal(h.unload().prevented,false);
  await h.$("mr-cloud-start").click();
  await h.tick();
  assert.equal(h.unload().prevented,false);
  h.edit("Draft only");
  assert.equal(h.unload().prevented,true);
  assert.equal(h.unload().returnValue,"");
  await h.$("mr-cloud-save").click();
  await h.tick();
  assert.equal(h.unload().prevented,false);
  h.edit("Unsaved again");
  assert.equal(h.unload().prevented,true);
  h.user=null;
  assert.equal(h.unload().prevented,false);
});

test("a delayed save from account A cannot keep account B's controls busy or replace its draft",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  h.edit("Only A");
  const release=h.delaySave();
  await h.$("mr-cloud-save").click();await h.tick();
  assert.equal(h.$("mr-cloud-manage").disabled,true);
  h.user="accountB";await h.tick();
  assert.equal(h.$("mr-cloud-manage").disabled,false);
  assert.equal(h.data.tx[0].name,"Fictional Local");
  await h.$("mr-cloud-start").click();await h.tick();
  h.edit("Only B");release();await h.tick();
  assert.equal(h.data.tx[0].name,"Only B");
  assert.match(h.$("mr-cloud-pill").textContent,/Not saved/);
  await h.$("mr-cloud-save").click();await h.tick();
  assert.equal(h.files.get("accountA").payload.tx[0].name,"Only A");
  assert.equal(h.files.get("accountB").payload.tx[0].name,"Only B");
});

test("history cache clears private workspace and re-verifies the active account before loading",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  h.edit("Private A");await h.$("mr-cloud-save").click();await h.tick();
  h.pagehide();
  assert.equal(h.window.moneyRebootCloud.isActive(),false);
  assert.equal(h.data.tx[0].name,"Fictional Local");
  assert.equal(h.$("mr-cloud-toolbar").hidden,true);
  h.pageshow();await h.tick();
  assert.equal(h.data.tx[0].name,"Private A");
  assert.equal(h.window.moneyRebootCloud.isActive(),true);
});

test("late browser-history identity lookup cannot resurrect a signed-out account",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  h.edit("Private A");await h.$("mr-cloud-save").click();await h.tick();
  h.pagehide();
  const release=h.delaySession();
  h.pageshow();await h.tick();
  h.user=null;release();await h.tick();
  assert.equal(h.$("mr-cloud-toolbar").hidden,true);
  assert.equal(h.window.moneyRebootCloud.isActive(),false);
  assert.equal(h.data.tx[0].name,"Fictional Local");
});


test("saved-plan export excludes unsaved draft and local demo, and preserves optimistic revision",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  h.edit("Saved entry");await h.$("mr-cloud-save").click();await h.tick();
  h.edit("Unsaved draft");
  // Another device saves after our draft was opened.
  const row=h.files.get("accountA");
  row.revision++;
  row.payload.tx=[{name:"Other device saved",amount:20}];
  row.payload.unexpected="NOT PART OF BACKUP";
  await h.$("mr-cloud-export").click();await h.tick();
  assert.equal(h.downloads.length,1);
  const backup=JSON.parse(h.downloads[0].body);
  assert.equal(h.downloads[0].name,"money-reboot-saved-plan.json");
  assert.equal(backup.tx[0].name,"Other device saved");
  assert.equal("unexpected" in backup,false);
  assert.deepEqual(h.data.tx.map(x=>x.name),["Saved entry","Unsaved draft"]);
  assert.match(h.$("mr-cloud-pill").textContent,/Not saved/);
  // Downloading a newer saved copy must NOT update the old draft's revision.
  await h.$("mr-cloud-save").click();await h.tick();
  assert.match(h.$("mr-cloud-state").textContent,/failed or conflicted/);
  assert.equal(h.files.get("accountA").payload.tx[0].name,"Other device saved");
});

test("late saved-plan response cannot download data after account switch",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  h.edit("Account A");await h.$("mr-cloud-save").click();await h.tick();
  const release=h.delayLoad();
  await h.$("mr-cloud-export").click();await h.tick();
  h.user="accountB";await h.tick();
  release();await h.tick();
  assert.equal(h.downloads.length,0);
  assert.equal(h.data.tx[0].name,"Fictional Local");
  assert.equal(h.$("mr-cloud-export").hidden,false); // parent is hidden without a saved plan
  assert.equal(h.$("mr-cloud-delete-wrap").hidden,true);
});

test("valid backup replaces the active draft only; explicit save persists it",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  h.edit("Previous");await h.$("mr-cloud-save").click();await h.tick();
  const backup={...empty(),tx:[{date:"2026-12-13",name:"Restored fictional",amount:33.44,type:"Expense",category:"Food"}],bills:[{id:"test",name:"Test bill",amount:5,recurrence:"monthly",day:14,date:null}],billPaid:{"test@2026-12":true}};
  await h.restore(backup);
  assert.equal(h.data.tx[0].name,"Restored fictional");
  assert.equal(h.data.billPaid["test@2026-12"],true);
  assert.equal(h.files.get("accountA").payload.tx[0].name,"Previous");
  assert.match(h.$("mr-cloud-pill").textContent,/Not saved/);
  await h.$("mr-cloud-save").click();await h.tick();
  assert.equal(h.files.get("accountA").payload.tx[0].amount,33.44);
  h.user=null;assert.equal(h.data.tx[0].name,"Fictional Local");
});
test("invalid, oversized and declined backups do not replace drafts or remote rows",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();h.edit("Keep draft");
  await h.restore({});assert.match(h.$("mr-cloud-state").textContent,/failed/);
  await h.restore(empty(),{size:2*1024*1024+1});assert.match(h.$("mr-cloud-state").textContent,/failed/);
  await h.restore({...empty(),tx:[{name:"bad",date:"2026-12-13",type:"Expense",amount:true}]});assert.match(h.$("mr-cloud-state").textContent,/failed/);
  await h.restore({...empty(),bills:Array(501).fill({})});assert.match(h.$("mr-cloud-state").textContent,/failed/);
  h.consent=false;await h.restore(empty());assert.match(h.$("mr-cloud-state").textContent,/canceled/);
  assert.equal(h.data.tx[0].name,"Keep draft");assert.equal(h.files.get("accountA").payload.tx.length,0);
});
test("late backup read cannot import into a different account",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  let release;const wait=new Promise(r=>release=r);
  await h.restore(empty(),{read:()=>wait});
  h.user="accountB";await h.tick();await h.$("mr-cloud-start").click();await h.tick();h.edit("Only B");
  release(JSON.stringify(empty()));await h.tick();
  assert.equal(h.data.tx[0].name,"Only B");assert.equal(h.$("mr-cloud-manage").disabled,false);
  assert.equal(h.files.get("accountB").payload.tx.length,0);
});
test("late backup read cannot replace an edit made while reading",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  let release;const wait=new Promise(r=>release=r);
  await h.restore(empty(),{read:()=>wait});h.edit("New draft edit");
  release(JSON.stringify(empty()));await h.tick();
  assert.equal(h.data.tx[0].name,"New draft edit");assert.equal(h.$("mr-cloud-manage").disabled,false);
});

test("malformed nested cloud data does not replace the local demo on login",async()=>{
  const invalid={...empty(),tx:[null]};
  const h=harness([["accountA",{revision:3,payload:invalid}]]);
  await h.tick();
  assert.equal(h.window.moneyRebootCloud.isActive(),false);
  assert.equal(h.data.tx[0].name,"Fictional Local");
  assert.match(h.$("mr-cloud-state").textContent,/Unable to check/);
  assert.deepEqual(h.files.get("accountA").payload,invalid);
  h.user=null;assert.equal(h.data.tx[0].name,"Fictional Local");
});
test("failed reload of corrupt remote revision does not unguard an old draft",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  h.edit("Unsaved draft");
  const row=h.files.get("accountA");row.revision++;row.payload.tx=[null];
  await h.$("mr-cloud-reload").click();await h.tick();
  assert.match(h.$("mr-cloud-state").textContent,/reload failed/);
  assert.equal(h.data.tx[0].name,"Unsaved draft");
  await h.$("mr-cloud-save").click();await h.tick();
  assert.match(h.$("mr-cloud-state").textContent,/conflicted/);
  assert.equal(row.revision,2);assert.deepEqual(row.payload.tx,[null]);
});
test("edits during async reload survive and remain revision guarded",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
  const row=h.files.get("accountA");row.revision++;row.payload.tx=[{name:"Remote",amount:20,date:"2026-12-13",type:"Expense",category:"Food"}];
  const release=h.delayLoad();await h.$("mr-cloud-reload").click();await h.tick();
  h.edit("New draft");release();await h.tick();
  assert.match(h.$("mr-cloud-state").textContent,/edited the draft while loading/);
  assert.equal(h.data.tx[0].name,"New draft");assert.match(h.$("mr-cloud-pill").textContent,/Not saved/);
  await h.$("mr-cloud-save").click();await h.tick();assert.match(h.$("mr-cloud-state").textContent,/conflicted/);
  await h.$("mr-cloud-reload").click();await h.tick();assert.equal(h.data.tx[0].name,"Remote");
  h.edit("After reload");await h.$("mr-cloud-save").click();await h.tick();
  assert.equal(h.files.get("accountA").revision,3);assert.equal(h.files.get("accountA").payload.tx[1].name,"After reload");
});
test("invalid nested demo records are refused before creating a cloud copy",async()=>{
  const h=harness();await h.tick();h.app.replaceDocument({...empty(),tx:[null]});
  h.$("mr-cloud-consent").checked=true;await h.$("mr-cloud-copy").click();await h.tick();
  assert.equal(h.files.size,0);assert.match(h.$("mr-cloud-state").textContent,/invalid entries/);
});

test("render failure during reload restores the existing draft and revision guard",async()=>{
  const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();h.edit("Keep draft");
  const row=h.files.get("accountA");row.revision++;row.payload.tx=[{name:"Remote",amount:20,date:"2026-12-13",type:"Expense",category:"Food"}];
  h.failNextRender();await h.$("mr-cloud-reload").click();await h.tick();
  assert.equal(h.data.tx[0].name,"Keep draft");assert.equal(h.window.moneyRebootCloud.isActive(),true);
  assert.match(h.$("mr-cloud-pill").textContent,/Not saved/);
  await h.$("mr-cloud-save").click();await h.tick();assert.match(h.$("mr-cloud-state").textContent,/conflicted/);
  assert.equal(h.files.get("accountA").payload.tx[0].name,"Remote");
});

const manualIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const tx=(name="Legacy row",amount=12.34,manualId)=>({name,amount,date:"2026-12-13",type:"Expense",category:"Food",...(manualId?{manualId}:{})});
const knownId="00000000-0000-4000-8000-000000000111";
test("legacy saved transaction identities upgrade only after explicit Save to Cloud, with unchanged amounts and unique IDs",async()=>{
 const plan={...empty(),tx:[tx(),tx()]},h=harness([["accountA",{revision:7,payload:clone(plan)}]]);
 await h.tick();
 assert.equal(h.window.moneyRebootCloud.isActive(),true);
 assert.deepEqual(h.files.get("accountA"),{revision:7,payload:plan});
 assert.equal(h.data.tx.every(r=>!Object.hasOwn(r,"manualId")),true);
 assert.equal(h.$("mr-cloud-save").disabled,false);
 assert.equal(h.unload().prevented,false);
 await h.$("mr-cloud-save").click();await h.tick();
 const stored=h.files.get("accountA"),ids=stored.payload.tx.map(r=>r.manualId);
 assert.equal(stored.revision,8);assert.ok(ids.every(id=>manualIdPattern.test(id)));assert.notEqual(ids[0],ids[1]);
 assert.deepEqual(stored.payload.tx.map(({manualId,...row})=>row),plan.tx);
 assert.deepEqual(h.data.tx.map(r=>r.manualId),ids);
 assert.equal(h.$("mr-cloud-save").disabled,true);
 h.user=null;assert.equal(h.data.tx[0].name,"Fictional Local");assert.equal(Object.hasOwn(h.data.tx[0],"manualId"),false);
 h.user="accountA";await h.tick();assert.deepEqual(h.data.tx.map(r=>r.manualId),ids);
});
test("an existing stable identity survives edits, row reorder, deletion, reload and new identical manual entries",async()=>{
 const h=harness([["accountA",{revision:3,payload:{...empty(),tx:[tx("Original",10,knownId),tx("Other",20,"00000000-0000-4000-8000-000000000112")]}}]]);
 await h.tick();assert.equal(h.$("mr-cloud-save").disabled,true);
 h.data.tx[0]={...h.data.tx[0],name:"Edited",amount:11};h.data.tx.reverse();h.window.moneyRebootCloud.markDirty();
 await h.$("mr-cloud-save").click();await h.tick();assert.equal(h.files.get("accountA").payload.tx[1].manualId,knownId);
 h.data.tx.shift();h.data.tx.push(tx("Edited",11));h.window.moneyRebootCloud.markDirty();
 await h.$("mr-cloud-save").click();await h.tick();
 const ids=h.files.get("accountA").payload.tx.map(r=>r.manualId);
 assert.equal(ids[0],knownId);assert.match(ids[1],manualIdPattern);assert.notEqual(ids[0],ids[1]);
 await h.$("mr-cloud-reload").click();await h.tick();assert.deepEqual(h.data.tx.map(r=>r.manualId),ids);
});
test("failed save retains newly minted draft IDs; an edit during saving is not overwritten",async()=>{
 const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
 h.edit("Draft first");h.fail=true;await h.$("mr-cloud-save").click();await h.tick();
 const originalId=h.data.tx[0].manualId;assert.match(originalId,manualIdPattern);
 assert.equal(h.files.get("accountA").payload.tx.length,0);assert.equal(h.unload().prevented,true);
 h.fail=false;const release=h.delaySave();await h.$("mr-cloud-save").click();await h.tick();
 h.edit("Draft later");release();await h.tick();
 assert.equal(h.data.tx[0].manualId,originalId);assert.equal(h.data.tx.length,2);assert.equal(h.files.get("accountA").payload.tx.length,1);
 assert.equal(h.files.get("accountA").payload.tx[0].manualId,originalId);assert.match(h.$("mr-cloud-pill").textContent,/Not saved/);
 await h.$("mr-cloud-save").click();await h.tick();assert.equal(h.files.get("accountA").payload.tx.length,2);
 assert.notEqual(h.files.get("accountA").payload.tx[1].manualId,originalId);
});
test("copy or restore never adopts transaction IDs from another document or backup, and never changes prior saved data before save",async()=>{
 const h=harness();await h.tick();h.data.tx[0].manualId=knownId;
 h.$("mr-cloud-consent").checked=true;await h.$("mr-cloud-copy").click();await h.tick();
 const initial=h.files.get("accountA").payload.tx[0].manualId;
 assert.match(initial,manualIdPattern);assert.notEqual(initial,knownId);
 const backup={...empty(),tx:[tx("Restored",40,initial),tx("Other import",50,knownId)]};
 await h.restore(backup);
 const ids=h.data.tx.map(r=>r.manualId);assert.ok(ids.every(id=>id!==initial&&id!==knownId&&manualIdPattern.test(id)));
 assert.equal(new Set(ids).size,2);assert.equal(h.files.get("accountA").payload.tx[0].manualId,initial);
 await h.$("mr-cloud-save").click();await h.tick();
 assert.deepEqual(h.files.get("accountA").payload.tx.map(r=>r.manualId),ids);
 h.user=null;assert.equal(h.data.tx[0].manualId,knownId);assert.equal(h.data.tx[0].name,"Fictional Local");
});
test("duplicate or malformed transaction identities fail cloud load and backup validation without altering saved records",async()=>{
 for(const rows of [[tx("Invalid",12,"not-an-id")],[tx("One",12,knownId),tx("Two",13,knownId)]]){
  const payload={...empty(),tx:rows};
  const h=harness([["accountA",{revision:7,payload:clone(payload)}]]);await h.tick();
  assert.equal(h.window.moneyRebootCloud.isActive(),false);
  assert.deepEqual(h.files.get("accountA"),{revision:7,payload});
  assert.equal(h.data.tx[0].name,"Fictional Local");
 }
 const h=harness();await h.tick();await h.$("mr-cloud-start").click();await h.tick();
 h.edit("Keep this");const before=clone(h.data);
 await h.restore({...empty(),tx:[tx("Bad",20,knownId),tx("Duplicate",30,knownId)]});
 assert.deepEqual(h.data,before);assert.equal(h.files.get("accountA").payload.tx.length,0);
});
