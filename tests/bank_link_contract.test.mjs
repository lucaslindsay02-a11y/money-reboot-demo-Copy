import test from "node:test";
import assert from "node:assert/strict";
import {createPlaidSandbox,isHostedSandboxUrl} from "../supabase/functions/_shared/plaid_sandbox.mjs";
import {createSandboxTokenVault} from "../supabase/functions/_shared/bank_token_vault.mjs";
import {createSandboxLinkService} from "../supabase/functions/_shared/bank_link_service.mjs";
import {createBankLinkStore} from "../supabase/functions/_shared/bank_link_store.mjs";
const owner="00000000-0000-4000-8000-000000000001",session="30000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",intent="40000000-0000-4000-8000-000000000001";
const hostedUrl="https://secure.plaid.com/hl/fictional-url",linkToken="link-sandbox-fixture",publicToken="public-sandbox-fixture",accessToken="access-sandbox-fixture";
const expiresAt=()=>new Date(Date.now()+300000).toISOString();
const answered=()=>({link_token:linkToken,link_sessions:[{link_session_id:"fictional-session",started_at:"2026-12-16T01:00:00Z",finished_at:"2026-12-16T01:01:00Z",results:{item_add_results:[{public_token:publicToken}]}}],request_id:"fixture"});
function plaid(response,calls=[]){return createPlaidSandbox({enabled:true,clientId:"fixture",clientSecret:"fixture",fetcher:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return {ok:true,json:async()=>response}}});}
test("Hosted Link requests Transactions only, limited lifetime and fixed sandbox API",async()=>{
 const calls=[],result=await plaid({link_token:linkToken,hosted_link_url:hostedUrl,expiration:expiresAt(),request_id:"fixture"},calls).createHostedLink(owner);
 assert.deepEqual(result.hostedUrl,hostedUrl);assert.equal(result.linkToken,linkToken);
 assert.deepEqual(calls,[{url:"https://sandbox.plaid.com/link/token/create",body:{user:{client_user_id:owner},client_name:"Money Reboot Sandbox",language:"en",country_codes:["US"],products:["transactions"],transactions:{days_requested:90},hosted_link:{url_lifetime_seconds:600}}}]);
});
test("Hosted URL rejects spoofed host, credentials, query, fragments and non-HTTPS",async()=>{
 for(const u of ["https://secure.plaid.com.attacker.test/hl/abcdefgh","https://secure.plaid.com@attacker.test/hl/abcdefgh","https://a:b@secure.plaid.com/hl/abcdefgh","http://secure.plaid.com/hl/abcdefgh",hostedUrl+"?x=1",hostedUrl+"#token","https://secure.plaid.com/elsewhere"])assert.equal(isHostedSandboxUrl(u),false);
 assert.equal(isHostedSandboxUrl(hostedUrl),true);
 await assert.rejects(plaid({link_token:linkToken,hosted_link_url:"https://invalid.test",expiration:expiresAt(),request_id:"fixture"}).createHostedLink(owner),{code:"provider_invalid_response"});
});
test("completion public token comes only from the exact provider Link token",async()=>{
 const calls=[];assert.deepEqual(await plaid(answered(),calls).getHostedResult(linkToken),{status:"completed",publicToken});
 assert.deepEqual(calls,[{url:"https://sandbox.plaid.com/link/token/get",body:{link_token:linkToken}}]);
 await assert.rejects(plaid({...answered(),link_token:"link-sandbox-other"}).getHostedResult(linkToken),{code:"provider_invalid_response"});
});
test("incomplete, multiple-session, multiple-result and non-sandbox completions fail closed",async()=>{
 const r=answered();assert.deepEqual(await plaid({...r,link_sessions:[]}).getHostedResult(linkToken),{status:"pending"});
 await assert.rejects(plaid({...r,link_sessions:[...r.link_sessions,...r.link_sessions]}).getHostedResult(linkToken),{code:"ambiguous_link_result"});
 for(const list of [[{public_token:"public-production-live"}],[{public_token:publicToken},{public_token:"public-sandbox-second"}]]){
  const v=answered();v.link_sessions[0].results.item_add_results=list;await assert.rejects(plaid(v).getHostedResult(linkToken),{code:"ambiguous_link_result"});
 }
});
test("Link and access envelopes use distinct encryption purposes and owner binding",async()=>{
 const vault=await createSandboxTokenVault(crypto.getRandomValues(new Uint8Array(32))),sealed=await vault.sealLink({owner,connection:intent,linkToken});
 assert.equal(await vault.openLink({owner,connection:intent,sealed}),linkToken);
 await assert.rejects(vault.open({owner,connection:intent,sealed}),{code:"token_unavailable"});
 await assert.rejects(vault.openLink({owner:other,connection:intent,sealed}),{code:"token_unavailable"});
 const a=await vault.seal({owner,connection:intent,accessToken});await assert.rejects(vault.openLink({owner,connection:intent,sealed:a}),{code:"token_unavailable"});
});
test("Deno-compatible server guard accepts window alias but rejects DOM",async()=>{
 globalThis.window=globalThis;try{await createSandboxTokenVault(new Uint8Array(32));createBankLinkStore({rpc:async()=>({data:true})});}finally{delete globalThis.window;}
 globalThis.document={};try{await assert.rejects(createSandboxTokenVault(new Uint8Array(32)),{code:"vault_not_configured"});assert.throws(()=>createBankLinkStore({rpc(){}}),{code:"link_storage_not_configured"});}finally{delete globalThis.document;}
});
function fixture(opt={}){
 let state="ready",n=0,finishCalls=0,firstFinishArgs;const calls=[],a={owner,session,sandboxAllowed:true,closing:false};
 const store={resume:async()=>{calls.push("resume");return {state,intentId:intent}},reserve:async x=>{calls.push("reserve");return opt.reserve!==false},ready:async x=>{calls.push("ready");assert.equal(x.sealed.link,true);return true},
 inspect:async()=>{calls.push("inspect");return opt.inspect===null?null:{state,sealed:{link:true}}},claim:async()=>{calls.push("claim");if(state!=="ready")return false;state="exchanging";return true},
 finish:async x=>{calls.push("finish");assert.equal(x.itemId,"fictional-item");assert.deepEqual(x.sealed,{access:true});finishCalls++;if(!firstFinishArgs)firstFinishArgs=x;else assert.equal(x,firstFinishArgs);
 if(opt.finishError||opt.transientFinish&&finishCalls===1)throw Error("DB unavailable");
 if(opt.lostCommit&&finishCalls===1){state="connected";throw Error("lost response");}
 if(state==="connected")return "conflict";state=opt.finishStatus||"connected";return state},
 review:async()=>{calls.push("review");if(state!=="connected")state="review";return true}};
 const service=createSandboxLinkService({enabled:true,verifyRequest:async()=>opt.verify?opt.verify(++n):a,store,
 vault:{sealLink:async x=>{assert.equal(x.linkToken,linkToken);return {link:true}},openLink:async()=>linkToken,seal:async x=>{assert.equal(x.accessToken,accessToken);return {access:true}}},
 provider:{createHostedLink:async()=>{calls.push("create");return {linkToken,hostedUrl,expiresAt:expiresAt()}},getHostedResult:async t=>{calls.push("lookup");assert.equal(t,linkToken);return opt.lookup?opt.lookup():{status:"completed",publicToken}},exchange:async t=>{calls.push("exchange");assert.equal(t,publicToken);if(opt.exchangeError)throw Error("timeout");return {accessToken,itemId:"fictional-item"}}}});
 return {service,calls};
}
test("start reserves before provider, seals Link token and exposes URL only",async()=>{
 const {service,calls}=fixture();const r=await service.start({});assert.deepEqual(calls,["reserve","create","ready"]);assert.equal(r.hostedUrl,hostedUrl);assert.deepEqual(Object.keys(r).sort(),["expiresAt","hostedUrl","intentId"]);
});
test("unapproved account and duplicate reservation never reach provider",async()=>{
 const a=fixture({verify:()=>({owner,session,sandboxAllowed:false,closing:false})});await assert.rejects(a.service.start({}),{code:"sandbox_access_denied"});assert.deepEqual(a.calls,[]);
 const b=fixture({reserve:false});await assert.rejects(b.service.start({}),{code:"link_unavailable"});assert.deepEqual(b.calls,["reserve"]);
});
test("unknown or pending completion does not exchange; ambiguous result reviewed",async()=>{
 const a=fixture({inspect:null});await assert.rejects(a.service.complete({},intent),{code:"unknown_intent"});assert.deepEqual(a.calls,["inspect"]);
 const b=fixture({lookup:()=>({status:"pending"})});assert.deepEqual(await b.service.complete({},intent),{status:"pending"});assert.deepEqual(b.calls,["inspect","lookup"]);
 const c=fixture({lookup:()=>{throw Object.assign(Error("private"),{code:"ambiguous_link_result"})}});assert.deepEqual(await c.service.complete({},intent),{status:"review"});assert.deepEqual(c.calls,["inspect","lookup","review"]);
});
test("one durable claim precedes exchange; replay returns same connection without provider",async()=>{
 const {service,calls}=fixture();const r=await service.complete({},intent);assert.deepEqual(r,{status:"connected",connectionId:intent});assert.deepEqual(calls,["inspect","lookup","claim","exchange","finish"]);
 assert.deepEqual(await service.complete({},intent),r);assert.deepEqual(calls,["inspect","lookup","claim","exchange","finish","inspect"]);
});
test("two racing completions exchange at most once",async()=>{
 const {service,calls}=fixture();await Promise.all([service.complete({},intent),service.complete({},intent)]);assert.equal(calls.filter(c=>c==="exchange").length,1);
});
test("session switch before claim cannot exchange",async()=>{
 const {service,calls}=fixture({verify:n=>({owner:n===1?owner:other,session,sandboxAllowed:true,closing:false})});await assert.rejects(service.complete({},intent),{code:"session_changed"});assert.deepEqual(calls,["inspect","lookup"]);
});
test("ambiguous exchange or failed persistence holds intent and never retries provider",async()=>{
 for(const opt of [{exchangeError:true},{finishError:true},{finishStatus:"review"}]){
  const {service,calls}=fixture(opt);assert.deepEqual(await service.complete({},intent),{status:"review"});assert.deepEqual(await service.complete({},intent),{status:"review"});assert.equal(calls.filter(c=>c==="exchange").length,1);
 }
});
test("persist exact encrypted exchange outcome again after transport failure; never exchange twice",async()=>{
 for(const opt of [{transientFinish:true},{lostCommit:true}]){
  const {service,calls}=fixture(opt);assert.deepEqual(await service.complete({},intent),{status:"connected",connectionId:intent});
  assert.equal(calls.filter(c=>c==="finish").length,2);assert.equal(calls.filter(c=>c==="exchange").length,1);
  assert.deepEqual(await service.complete({},intent),{status:"connected",connectionId:intent});
  assert.equal(calls.filter(c=>c==="exchange").length,1);
 }
});
test("link storage RPCs use only owner session intent and stage-specific arguments",async()=>{
 const calls=[],store=createBankLinkStore({rpc:async(name,args)=>{calls.push({name,args});return {data:true}}});
 assert.equal(await store.reserve({owner,session,intentId:intent}),true);
 assert.deepEqual(calls,[{name:"money_reboot_bank_link_reserve",args:{p_owner:owner,p_session:session,p_intent:intent}}]);
 await assert.rejects(store.claim({owner:"invalid",session,intentId:intent}),{code:"invalid_link_binding"});
 assert.equal(calls.length,1);
});

import {createSandboxLinkHandler,createVerifiedSandboxActor} from "../supabase/functions/_shared/bank_link_http.mjs";
const origin="https://money-reboot-demo.onrender.com";
const req=(body,extra={})=>new Request(origin+"/bank-link",{method:"POST",headers:{origin,"content-type":"application/json",...extra},body:JSON.stringify(body)});
test("HTTP route defaults disabled; denies wrong origin and browser-supplied tokens/identity",async()=>{
 let calls=0;const service={start:async()=>{calls++;return {intentId:intent,hostedUrl}},complete:async()=>{calls++;return {status:"pending"}}};
 assert.equal((await createSandboxLinkHandler({origin,service})(req({action:"start"}))).status,403);
 const handler=createSandboxLinkHandler({origin,service,enabled:true});
 assert.equal((await handler(req({action:"start"},{origin:"https://wrong.test"}))).status,403);
 for(const body of [{action:"start",owner},{action:"complete",intentId:intent,publicToken},{action:"start",other:"x".repeat(700)}])assert.equal((await handler(req(body))).status,400);
 assert.equal(calls,0);const result=await handler(req({action:"complete",intentId:intent}));assert.equal(result.status,200);assert.equal(result.headers.get("cache-control"),"no-store");assert.deepEqual(await result.json(),{status:"pending"});
});
test("auth verifies provider token first, then bound current session and closure; rejects spoofed owner",async()=>{
 const jwt="a."+btoa(JSON.stringify({sub:owner,session_id:session,role:"authenticated",exp:Math.floor(Date.now()/1000)+300})).replace(/=+$/,"")+".b";
 const paths=[];const fetcher=async(url)=>{paths.push(url.split(".co")[1]);return {ok:true,json:async()=>url.includes("/auth/v1/user")?{id:owner,role:"authenticated",is_anonymous:false,email_confirmed_at:"2026-01-01"}:url.includes("/rpc/")?true:[]}};
 const verify=createVerifiedSandboxActor({supabaseUrl:"https://fixture.supabase.co",publicKey:"public-fixture",allowedOwner:owner,fetcher});
 assert.deepEqual(await verify(req({action:"start"},{authorization:"Bearer "+jwt})),{owner,session,sandboxAllowed:true,closing:false});
 assert.equal(paths.length,3);assert.equal(paths[0],"/auth/v1/user");assert.match(paths[1],/current_session/);
 await assert.rejects(verify(req({action:"start"},{authorization:"Bearer forged"})),{code:"sandbox_access_denied"});
 const reject=createVerifiedSandboxActor({supabaseUrl:"https://fixture.supabase.co",publicKey:"public-fixture",allowedOwner:owner,fetcher:async()=>({ok:false})});
 await assert.rejects(reject(req({action:"start"},{authorization:"Bearer "+jwt})),{code:"sandbox_access_denied"});
});

test("same-session resume returns minimal status and intent ID without provider call",async()=>{const {service,calls}=fixture();assert.deepEqual(await service.resume({}),{intentId:intent,status:"ready"});assert.deepEqual(calls,["resume"]);});

import {createBankLinkClient} from "../docs/staging/bank-link-client.mjs";
test("browser Link client sends only intent and bearer, does not call when disabled",async()=>{
 let calls=[];let current={owner,session,accessToken:"fictional-jwt"};
 const fetcher=async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return {ok:true,json:async()=>({intentId:intent,hostedUrl,expiresAt:expiresAt()})}};
 const disabled=createBankLinkClient({getSession:()=>current,fetcher});await disabled.start();assert.equal(calls.length,0);assert.equal(disabled.snapshot().status,"disabled");
 const client=createBankLinkClient({getSession:()=>current,fetcher,enabled:true});const r=await client.start();assert.equal(r.hostedUrl,hostedUrl);
 assert.deepEqual(calls[0].body,{action:"start"});
 client.reset();assert.equal(client.snapshot().hostedUrl,null);
});
test("browser client clears link capability on account switch during response",async()=>{
 let current={owner,session,accessToken:"fictional-jwt"};
 const client=createBankLinkClient({enabled:true,getSession:()=>current,fetcher:async()=>{current={owner:other,session,accessToken:"new-jwt"};return {ok:true,json:async()=>({intentId:intent,hostedUrl,expiresAt:expiresAt()})}}});
 const r=await client.start();assert.equal(r.status,"sign_in_required");assert.equal(r.hostedUrl,null);assert.equal(r.intentId,null);
});
test("browser client resumes by status only; no provider credentials or URL persisted",async()=>{
 const current={owner,session,accessToken:"fictional-jwt"},calls=[];
 const client=createBankLinkClient({enabled:true,getSession:()=>current,fetcher:async(url,req)=>{calls.push(JSON.parse(req.body));return {ok:true,json:async()=>({intentId:intent,status:"ready"})}}});
 const r=await client.resume();assert.equal(r.intentId,intent);assert.equal(r.hostedUrl,null);assert.deepEqual(calls,[{action:"resume"}]);
});

test("reset invalidates an in-flight Hosted Link response even for the same session",async()=>{
 const current={owner,session,accessToken:"fictional-jwt"};
 let release,entered;const started=new Promise(r=>{entered=r});
 const client=createBankLinkClient({enabled:true,getSession:()=>current,fetcher:async()=>{entered();await new Promise(r=>{release=r});return {ok:true,json:async()=>({intentId:intent,hostedUrl,expiresAt:expiresAt()})}}});
 const pending=client.start();await started;client.reset();release();await pending;
 assert.deepEqual(client.snapshot(),{status:"idle",busy:false,intentId:null,hostedUrl:null,expiresAt:null});
});

test("An unstarted, unexpired Hosted Link may omit link_sessions, never consent", async () => {
 const open = {link_token:linkToken,request_id:"fixture",created_at:new Date(Date.now()-1000).toISOString(),expiration:expiresAt()};
 assert.deepEqual(await plaid(open).getHostedResult(linkToken),{status:"pending"});
 for (const change of [{link_token:"link-sandbox-mismatch"},{link_sessions:null},{link_sessions:{}},
   {created_at:undefined},{expiration:"invalid"},{expiration:"2001-01-01T00:00:00Z"},{public_token:publicToken}]) {
  await assert.rejects(plaid({...open,...change}).getHostedResult(linkToken),{code:"provider_invalid_response"});
 }
});
