import test from "node:test";
import assert from "node:assert/strict";
import {createBankLifecycleService} from "../supabase/functions/_shared/bank_lifecycle_service.mjs";
import {createBankLifecycleStore,validReviewRow} from "../supabase/functions/_shared/bank_lifecycle_store.mjs";
import {createSandboxSyncService} from "../supabase/functions/_shared/bank_sync_service.mjs";
import {createSandboxLinkHandler} from "../supabase/functions/_shared/bank_link_http.mjs";
const owner="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",session="30000000-0000-4000-8000-000000000001",connectionId="60000000-0000-4000-8000-000000000001",reviewId="60000000-0000-4000-8000-000000000003",version="60000000-0000-4000-8000-000000000004";
const actor={owner,session,sandboxAllowed:true,closing:false};
const row={reviewId,version,date:"2026-12-15",label:"Test purchase",cents:1234,currency:"USD",direction:"outflow",pending:false,type:"Expense",category:"Shopping",reason:null,decision:"unreviewed"};
function fixture(opt={}){
 let status="active",n=0,claims=[],finished=0;const calls=[];
 const store={permitSync:async()=>{calls.push("permit");return opt.permit!==false},current:async()=>({status,connectionId}),status:async()=>status,list:async()=>({status:"ready",revision:1,rows:[row],nextOffset:null}),
 decide:async x=>{calls.push("decision");assert.equal(x.reviewId,reviewId);return opt.decide!==false},
 begin:async x=>{calls.push("begin");if(status!=="active")return {status};status="disconnecting";claims.push(x.claimId);return {status:"claimed",sealed:{test:true}}},
 finish:async x=>{calls.push("finish");assert.equal(x.claimId,claims[0]);if(opt.finishFails||opt.finishOnce&&++finished===1)throw Error("lost local response");status="disconnected";return true},
 review:async x=>{calls.push("review");assert.equal(x.claimId,claims[0]);if(status!=="disconnected")status="review";return true}};
 const svc=createBankLifecycleService({enabled:true,verifyRequest:async()=>opt.verify?opt.verify(++n):actor,store,
 vault:{open:async x=>{assert.equal(x.owner,owner);assert.equal(x.connection,connectionId);if(opt.vaultFail)throw Error("private");return "access-sandbox-fixture"}},
 provider:{disconnect:async t=>{calls.push("revoke");assert.equal(t,"access-sandbox-fixture");if(opt.revokeError)throw Error("secret");return {revoked:opt.revoked!==false}}},
 syncService:{sync:async()=>{calls.push("sync");return {synced:true,review:{eligibleForReview:1}}}}});
 return {svc,calls};
}
test("lifecycle defaults disabled",()=>assert.throws(()=>createBankLifecycleService({}),{code:"lifecycle_disabled"}));
test("successful disconnect claims before remote revocation, then finalizes and never repeats",async()=>{
 const {svc,calls}=fixture();assert.deepEqual(await svc.disconnect({},connectionId),{status:"disconnected"});assert.deepEqual(calls,["begin","revoke","finish"]);
 assert.deepEqual(await svc.disconnect({},connectionId),{status:"disconnected"});assert.deepEqual(calls,["begin","revoke","finish","begin"]);
});
test("two simultaneous disconnect calls invoke provider once",async()=>{
 const {svc,calls}=fixture();await Promise.all([svc.disconnect({},connectionId),svc.disconnect({},connectionId)]);assert.equal(calls.filter(c=>c==="revoke").length,1);
});
test("unknown remote outcome or vault error holds, never deletes or retries provider",async()=>{
 for(const opt of [{revoked:false},{revokeError:true},{vaultFail:true}]){
  const {svc,calls}=fixture(opt);assert.deepEqual(await svc.disconnect({},connectionId),{status:"review"});assert.deepEqual(await svc.disconnect({},connectionId),{status:"review"});assert.equal(calls.filter(c=>c==="revoke").length,opt.vaultFail?0:1);assert.equal(calls.includes("finish"),false);
 }
});
test("lost local response repeats only the exact local claim, never revocation",async()=>{
 const {svc,calls}=fixture({finishOnce:true});assert.deepEqual(await svc.disconnect({},connectionId),{status:"disconnected"});assert.deepEqual(calls,["begin","revoke","finish","finish"]);
 const b=fixture({finishFails:true});assert.deepEqual(await b.svc.disconnect({},connectionId),{status:"review"});assert.deepEqual(b.calls,["begin","revoke","finish","finish","review"]);
});
test("confirmed removal finishes even if actor's session is revoked before response",async()=>{
 const {svc,calls}=fixture({verify:n=>n===1?actor:{...actor,owner:other}});await assert.rejects(svc.disconnect({},connectionId),{code:"session_changed"});assert.deepEqual(calls,["begin","revoke","finish"]);
});
test("unapproved actor blocked before any connection mutation",async()=>{
 const {svc,calls}=fixture({verify:()=>({...actor,closing:true})});await assert.rejects(svc.disconnect({},connectionId),{code:"sandbox_access_denied"});assert.deepEqual(calls,[]);
});
test("sync throttle, disconnect stops further sync",async()=>{
 const f=fixture({permit:false});assert.deepEqual(await f.svc.sync({},connectionId),{status:"throttled"});assert.deepEqual(f.calls,["permit"]);
 const {svc,calls}=fixture();assert.equal((await svc.sync({},connectionId)).synced,true);await svc.disconnect({},connectionId);await assert.rejects(svc.sync({},connectionId),{code:"unknown_connection"});assert.equal(calls.filter(x=>x==="sync").length,1);
});
test("review page validates pagination, decision conflict is not success",async()=>{
 const {svc,calls}=fixture({decide:false});await assert.rejects(svc.list({},connectionId,50,null),{code:"invalid_page"});assert.equal((await svc.list({},connectionId)).rows[0].reviewId,reviewId);
 assert.deepEqual(await svc.decide({},{connectionId,reviewId,version,decision:"approved"}),{status:"stale"});assert.deepEqual(calls,["decision"]);
});
test("review transport rejects provider identifiers and extra fields",async()=>{
 assert.equal(validReviewRow(row),true);
 assert.equal(validReviewRow({...row,sourceId:"provider-private"}),false);
 assert.equal(validReviewRow({...row,label:"Bad\ntext"}),false);
 const s=createBankLifecycleStore({rpc:async()=>({data:{status:"ready",revision:1,rows:[{...row,token:"private"}],nextOffset:null}})});
 await assert.rejects(s.list({owner,session,connectionId,offset:0,revision:null}),{code:"invalid_lifecycle_response"});
});
test("review transport sends exact scope and decision stamp; disconnect claim is internal",async()=>{
 const calls=[];const store=createBankLifecycleStore({rpc:async(name,args)=>{calls.push({name,args});return {data:true}}});
 assert.equal(await store.decide({owner,session,connectionId,reviewId,version,decision:"ignored"}),true);
 assert.deepEqual(calls[0],{name:"money_reboot_bank_review_decide",args:{p_owner:owner,p_session:session,p_connection:connectionId,p_review:reviewId,p_version:version,p_decision:"ignored"}});
 assert.throws(()=>store.finish({owner,session,connectionId,claimId:"bad"}),{code:"invalid_lifecycle_binding"});
});
test("in-flight sync checks active state before each provider page and aborts without commit",async()=>{
 let checks=0,pages=0,commits=0;
 const svc=createSandboxSyncService({verifyRequest:async()=>actor,store:{readActive:async()=>({owner,connectionId,mode:"sandbox",state:"active",revision:1,cursor:"",transactions:[],sealed:{}}),isActive:async()=>++checks===1,commitSync:async()=>{commits++;return {committed:true}}},vault:{open:async()=>"access-sandbox-fixture"},
 provider:{syncPage:async()=>{pages++;return {added:[],modified:[],removed:[],next_cursor:"cursor1",has_more:true}}}});
 await assert.rejects(svc.sync({},connectionId),{code:"connection_inactive"});assert.equal(pages,1);assert.equal(commits,0);
});
test("HTTP disconnect requires explicit confirmation and forbids provider credentials",async()=>{
 const origin="https://money-reboot-demo.onrender.com";let calls=0;
 const handler=createSandboxLinkHandler({enabled:true,origin,service:{},lifecycle:{disconnect:async()=>{calls++;return {status:"disconnected"}}}});
 const req=body=>new Request(origin+"/bank-link",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});
 for(const body of [{action:"disconnect",connectionId},{action:"disconnect",connectionId,confirm:false},{action:"disconnect",connectionId,confirm:true,accessToken:"private"}])assert.equal((await handler(req(body))).status,400);
 assert.equal(calls,0);assert.equal((await handler(req({action:"disconnect",connectionId,confirm:true}))).status,200);assert.equal(calls,1);
});

import {createBankLifecycleClient} from "../docs/staging/bank-lifecycle-client.mjs";
test("browser review/confirmation uses only internal identifiers; disabled client sends nothing",async()=>{
 const calls=[];const fetcher=async(url,init)=>{const body=JSON.parse(init.body);calls.push(body);return {ok:true,json:async()=>body.action==="current"?{status:"active",connectionId}:body.action==="list"?{status:"ready",revision:1,rows:[row],nextOffset:null}:body.action==="decide"?{status:"saved"}:{status:"disconnected"}}};
 const getSession=()=>({owner,session,accessToken:"fictional-jwt"});
 const disabled=createBankLifecycleClient({getSession,fetcher});await disabled.current();assert.equal(calls.length,0);
 const client=createBankLifecycleClient({getSession,fetcher,enabled:true});await client.current();await client.list();
 assert.equal(client.snapshot().rows.length,1);await client.decide(reviewId,"approved");assert.deepEqual(calls[2],{action:"decide",connectionId,reviewId,version,decision:"approved"});
 await client.disconnect(false);assert.equal(calls.length,3);await client.disconnect(true);assert.equal(client.snapshot().status,"disconnected");assert.equal(client.snapshot().rows.length,0);
});
test("browser clears review rows and ignores late response after account switch/reset",async()=>{
 let current={owner,session,accessToken:"fictional-jwt"};const fetcher=async(url,init)=>{const b=JSON.parse(init.body);if(b.action==="current")return {ok:true,json:async()=>({status:"active",connectionId})};current={owner:other,session,accessToken:"new-jwt"};return {ok:true,json:async()=>({status:"ready",revision:1,rows:[row],nextOffset:null})}};
 const c=createBankLifecycleClient({getSession:()=>current,enabled:true,fetcher});await c.current();await c.list();assert.equal(c.snapshot().connectionId,null);assert.equal(c.snapshot().rows.length,0);
});
