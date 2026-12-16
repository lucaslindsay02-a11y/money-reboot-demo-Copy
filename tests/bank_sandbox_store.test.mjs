import test from "node:test";
import assert from "node:assert/strict";
import {createBankSandboxStore} from "../supabase/functions/_shared/bank_sandbox_store.mjs";
const owner="00000000-0000-4000-8000-000000000001",session="30000000-0000-4000-8000-000000000001",connectionId="40000000-0000-4000-8000-000000000001";
const bind={owner,session,connectionId};
test("bank store is idle and passes exact owner session and connection to service RPC",async()=>{
 const calls=[];const data={owner,connectionId,mode:"sandbox",state:"active",revision:1,cursor:"old",transactions:[],sealed:{fictional:true}};
 const store=createBankSandboxStore({rpc:async(name,args)=>{calls.push({name,args});return {data}}});
 assert.equal(calls.length,0);assert.deepEqual(await store.readActive(bind),data);
 assert.deepEqual(calls,[{name:"money_reboot_bank_sandbox_read",args:{p_owner:owner,p_session:session,p_connection:connectionId}}]);
});
test("wrong owner and live records fail closed, missing row is null",async()=>{
 for(const data of [{owner:"other",connectionId},{owner,connectionId,mode:"live"}]){
  const store=createBankSandboxStore({rpc:async()=>({data})});await assert.rejects(store.readActive(bind),{code:"invalid_storage_response"});
 }
 assert.equal(await createBankSandboxStore({rpc:async()=>({data:null})}).readActive(bind),null);
});
test("commit passes revision and cursor comparison values, never retries conflict",async()=>{
 let count=0;
 const store=createBankSandboxStore({rpc:async(name,args)=>{count++;assert.equal(name,"money_reboot_bank_sandbox_commit");assert.deepEqual(args,{p_owner:owner,p_session:session,p_connection:connectionId,p_expected_revision:2,p_expected_cursor:"old",p_next_cursor:"new",p_rows:[]});return {data:false}}});
 assert.deepEqual(await store.commitSync({...bind,expectedRevision:2,expectedCursor:"old",nextCursor:"new",transactions:[]}),{committed:false});assert.equal(count,1);
});
test("malformed request and RPC failure do not expose provider or database data",async()=>{
 let count=0;const store=createBankSandboxStore({rpc:async()=>{count++;return {error:{message:"private-token-or-row"}}}});
 await assert.rejects(store.readActive({...bind,owner:"bad"}),{code:"invalid_storage_binding"});assert.equal(count,0);
 await assert.rejects(store.readActive(bind),{message:"bank_storage_unavailable"});assert.equal(count,1);
});
