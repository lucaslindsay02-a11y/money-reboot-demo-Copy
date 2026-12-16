import test from "node:test";
import assert from "node:assert/strict";
import {createAcademySupabaseTransport} from "../academy/supabase-progress-transport.mjs";
const account="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",slot="10000000-0000-4000-8000-000000000001",r1="20000000-0000-4000-8000-000000000001",r2="20000000-0000-4000-8000-000000000002";
const catalog=[{id:"money",units:[{},{}]}],empty={version:1,courses:{}},progress={version:1,courses:{money:{lessons:1,exam:false,project:false}}};
const row=(revision=r1,p=empty)=>({slot_id:slot,slot_number:1,revision,progress:p});
const setup=handler=>{
 let user={id:account,is_anonymous:false};const calls=[];
 const client={auth:{getUser:async()=>({data:{user}})},rpc:async(name,args)=>{calls.push({name,args});return handler(name,args);}};
 return {adapter:createAcademySupabaseTransport({client,catalog}),calls,setUser:u=>{user=u;}};
};
test("parent list, create, read, save and delete use only allowlisted RPC arguments",async()=>{
 const {adapter,calls}=setup(async(name)=>({data:name==="academy_remove_slot"?true:name==="academy_save_slot"?[row(r2,progress)]:[row()]}));
 assert.deepEqual(await adapter.list(),[{slot,number:1,revision:r1}]);
 assert.equal((await adapter.create(1)).slot,slot);
 assert.equal((await adapter.read({slot})).revision,r1);
 assert.equal((await adapter.save({slot,expectedRevision:r1,progress})).revision,r2);
 assert.deepEqual(await adapter.remove({slot,expectedRevision:r2}),{deleted:true});
 assert.ok(calls.every(c=>c.args.p_expected_owner===account));
 assert.deepEqual(calls.map(c=>c.name),["academy_list_slots","academy_create_slot","academy_read_slot","academy_save_slot","academy_remove_slot"]);
 assert.deepEqual(calls[4].args,{p_slot:slot,p_expected_revision:r2,p_expected_owner:account});
 assert.deepEqual(JSON.parse(JSON.stringify(calls[3].args)),{p_slot:slot,p_expected_revision:r1,p_progress:progress,p_expected_owner:account});
});
test("anonymous and missing identity fail before any RPC",async()=>{
 const {adapter,calls,setUser}=setup(async()=>({data:[]}));
 setUser({id:account,is_anonymous:true});await assert.rejects(adapter.list(),{code:"verified_account_required"});
 setUser(null);await assert.rejects(adapter.list(),{code:"verified_account_required"});
 assert.equal(calls.length,0);
});
test("stale or malformed writes fail closed",async()=>{
 const {adapter,calls}=setup(async(name)=>({data:name==="academy_remove_slot"?false:[row()]}));
 await assert.rejects(adapter.save({slot,progress}),{code:"invalid_slot_or_revision"});
 await assert.rejects(adapter.save({slot,expectedRevision:r1,progress:{version:1,courses:{},name:"fictional"}}));
 assert.equal(calls.length,0);
 await assert.rejects(adapter.save({slot,expectedRevision:r1,progress}),{code:"revision_not_advanced"});
 await assert.rejects(adapter.remove({slot,expectedRevision:r1}),{code:"deletion_unconfirmed"});
});
test("an account switch during a request cannot return old records",async()=>{
 let release;const pending=new Promise(resolve=>{release=resolve;});
 const {adapter,setUser}=setup(()=>pending);
 const request=adapter.read({slot});
 await Promise.resolve();await Promise.resolve();
 setUser({id:other,is_anonymous:false});release({data:[row()]});
 await assert.rejects(request);
 adapter.clear();
});
test("missing or wrong slot and duplicate list records are rejected",async()=>{
 const {adapter}=setup(async name=>({data:name==="academy_list_slots"?[row(),row()]:[]}));
 await assert.rejects(adapter.list(),{code:"invalid_response"});
 await assert.rejects(adapter.read({slot}),{code:"missing_or_conflicting_record"});
});

test("transient SDK token switch cannot write a slot in the wrong account",async()=>{
 let actualAccount=account,writes=0;
 const {adapter}=setup(async(name,args)=>{
  // Simulate the API receiving a different authenticated user's JWT while
  // the SDK appears to be signed in as the original account before/after.
  actualAccount=other;
  const response=args.p_expected_owner===actualAccount?(writes++,{data:[row()]}):{error:{code:"42501"}};
  actualAccount=account;
  return response;
 });
 await assert.rejects(adapter.create(1),{code:"request_failed"});
 assert.equal(writes,0);
 assert.equal(actualAccount,account);
});
