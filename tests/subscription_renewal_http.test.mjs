import test from "node:test";
import assert from "node:assert/strict";
import {scenario,readback,scheduleId} from "./subscription_renewal_scheduler_fixture.mjs";
import {fixture,preview,uid,customerId,subscriptionId,nowSeconds,end,quoteId} from "./subscription_renewal_fixture.mjs";
import {verifyPaidRenewalEvidence,loadVerifiedRenewalContext} from "../billing/subscription_renewal_evidence.mjs";
import {createSandboxRenewalHandler} from "../billing/subscription_renewal_http.mjs";
import {createRenewalStore} from "../billing/subscription_renewal_store.mjs";
import {createRenewalSupabaseAdapters} from "../billing/subscription_renewal_auth.mjs";
const origin="https://money-reboot-demo.onrender.com",sessionId="22222222-2222-4222-8222-222222222222";
const auth={userId:uid,sessionId,emailConfirmed:true,currentSession:true,anonymous:false};
const target={plan:"basic",family:true};
const list=data=>({object:"list",has_more:false,data});
const request=(payload,opts={})=>new Request(origin+"/renewal",{method:"POST",headers:{origin,"content-type":"application/json",authorization:"Bearer fixture",...opts.headers},body:typeof payload==="string"?payload:JSON.stringify(payload)});
function serviceFixture(){
 const f=scenario(),c=structuredClone(f.context),invoice=c.invoice;
 invoice.status_transitions={paid_at:nowSeconds-100};invoice.paid_out_of_band=false;
 const membership={user_id:uid,plan:"plus",status:"active",billing_mode:"test",current_period_end:new Date(end*1000).toISOString(),verified_at:new Date((nowSeconds-100)*1000).toISOString(),stripe_customer_id:customerId,stripe_subscription_id:subscriptionId,pending_closure:false};
 const payment={id:"inpay_fixture",invoice:invoice.id,livemode:false,currency:"usd",status:"paid",amount_paid:invoice.amount_paid,payment:{type:"payment_intent",payment_intent:"pi_fixture"}};
 const charge={id:"ch_fixture",livemode:false,currency:"usd",customer:customerId,payment_intent:"pi_fixture",paid:true,captured:true,status:"succeeded",amount_captured:invoice.amount_paid,amount_refunded:0,refunded:false,disputed:false,payment_method_details:{type:"card"}};
 let remote=null,record=null,intent=null,status="idle",calls=[];
 const provider={
  listSubscriptions:async()=>list([structuredClone(c.subscription)]),retrieveSubscription:async()=>structuredClone(c.subscription),
  retrieveInvoice:async()=>structuredClone(invoice),retrievePrice:async p=>p===c.familyPrice.id?c.familyPrice:c.targetBasePrice,
  listInvoicePayments:async()=>list([structuredClone(payment)]),listCharges:async()=>list([structuredClone(charge)]),listDisputes:async()=>list([]),listWarnings:async()=>list([]),
  preview:async()=>{calls.push("preview");return preview(c);},
  createFromSubscription:async()=>{calls.push("create");c.subscription.schedule=scheduleId;remote=structuredClone(f.schedule);return remote;},
  retrieveSchedule:async()=>structuredClone(remote),
  updateSchedule:async(id,params)=>{calls.push("update");remote=readback(f.schedule,params,record);return remote;}
 };
 const store={
  saveQuote:async r=>{if(record)return false;record=structuredClone(r);return true;},loadQuote:async k=>record?.quoteId===k.quoteId&&record?.ownerId===k.userId&&record?.sessionId===k.sessionId?structuredClone(record):null,
  readReceipt:async k=>k.userId===uid&&k.subscriptionId===subscriptionId&&k.effectiveAt===end?{eligible:true,claim:status==="idle"?null:{status,scheduleId:remote?.id??null,effectiveAt:end,record:structuredClone(record),intent:structuredClone(intent)}}:{eligible:false},
  reserve:async input=>{if(status!=="idle")return false;intent=structuredClone(input.intent);status="reserved";return true;},beginCreate:async()=>{if(status!=="reserved")return false;status="creating";return true;},
  recordCreated:async()=>{status="created";return true;},beginUpdate:async()=>{if(status!=="created")return false;status="updating";return true;},finish:async()=>{status="scheduled";return true;},hold:async()=>{status="review";return true;}
 };
 const membershipStore={getCurrent:async()=>structuredClone(membership)},args={enabled:true,origin,qaUserId:uid,authenticate:async()=>auth,provider,membershipStore,store,clock:()=>nowSeconds,randomId:()=>quoteId};
 return {args,provider,membershipStore,c,payment,charge,membership,calls,status:()=>status,remote:()=>remote};
}
test("trusted evidence requires exact active membership, single current subscription and fully captured risk-clear test-card payment",async()=>{
 const f=serviceFixture(),ctx=await loadVerifiedRenewalContext({auth,target,provider:f.provider,membershipStore:f.membershipStore,clock:()=>nowSeconds});
 assert.equal(ctx.verifiedPayment.remainingCents,1498);assert.equal(ctx.verifiedPayment.riskClear,true);assert.equal(ctx.verifiedMembership.subscriptionId,subscriptionId);
 const cases=[
  f=>{f.membership.billing_mode="live";},f=>{f.membership.pending_closure=true;},f=>{f.membership.user_id="44444444-4444-4444-8444-444444444444";},
  f=>{f.c.subscription.metadata.money_reboot_plan="basic";},f=>{f.c.invoice.status="open";},f=>{f.c.invoice.amount_remaining=1;},
  f=>{f.payment.invoice="in_other";},f=>{f.payment.payment.type="charge";},f=>{f.charge.customer="cus_other";},f=>{f.charge.amount_refunded=1;},f=>{f.charge.disputed=true;},f=>{f.charge.amount_captured--;},
  f=>{f.charge.payment_method_details.type="other";},f=>{f.provider.listSubscriptions=async()=>list([f.c.subscription,{...f.c.subscription,id:"sub_other"}]);},
  f=>{f.provider.listInvoicePayments=async()=>({...list([f.payment]),has_more:true});},
  f=>{f.provider.listDisputes=async()=>list([{livemode:false,charge:f.charge.id,status:"needs_response"}]);},
  f=>{f.provider.listWarnings=async()=>list([{livemode:false,charge:f.charge.id,actionable:true}]);},
  f=>{f.provider.listWarnings=async()=>list([{livemode:true,charge:f.charge.id,actionable:false}]);}
 ];
 for(const mutate of cases){const a=serviceFixture();mutate(a);await assert.rejects(loadVerifiedRenewalContext({auth,target,provider:a.provider,membershipStore:a.membershipStore,clock:()=>nowSeconds}));}
});
test("authenticated HTTP quote to scheduled readback: no provider ID, current entitlement or immediate charge exposed",async()=>{
 const f=serviceFixture(),handle=createSandboxRenewalHandler(f.args);
 const res=await handle(request({action:"quote",targetPlan:"basic",targetFamily:true}));assert.equal(res.status,200);
 const {quote}=await res.json();assert.equal(quote.totalCents,998);assert.equal(quote.immediateChargeCents,0);
 const {quoteId,targetPlan,targetFamily,effectiveAt,subtotalCents,taxCents,totalCents,immediateChargeCents}=quote;
 assert.equal(quote.subscriptionId,undefined);
 const consent={accepted:true,quoteId,targetPlan,targetFamily,effectiveAt,subtotalCents,taxCents,totalCents,immediateChargeCents};
 const bad=await handle(request({action:"confirm",consent:{...consent,totalCents:0}}));assert.equal(bad.status,409);assert.equal(f.calls.includes("create"),false);
 const good=await handle(request({action:"confirm",consent}));assert.equal(good.status,200);const result=await good.json();
 assert.equal(result.status,"scheduled");assert.equal(result.accessAfterPaidRenewal,true);assert.equal(result.immediateChargeCents,0);assert.equal(result.scheduleId,undefined);assert.equal(f.status(),"scheduled");
 assert.deepEqual(f.calls.filter(x=>["create","update"].includes(x)),["create","update"]);
 const again=await handle(request({action:"confirm",consent}));assert.equal(again.status,409);assert.deepEqual(f.calls.filter(x=>["create","update"].includes(x)),["create","update"]);
});

test("read-only status survives reload and a new session, revalidates the current paid term and full scheduled phases",async()=>{
 const f=serviceFixture(),handle=createSandboxRenewalHandler(f.args);
 let res=await handle(request({action:"status"}));assert.equal(res.status,200);
 assert.deepEqual(await res.json(),{renewalReady:true,renewalState:"available",renewalBaseMonthlyCents:1199,currentPlan:"plus",currentFamily:true,currentEffectiveAt:end});
 const {quote}=await (await handle(request({action:"quote",targetPlan:"basic",targetFamily:true}))).json();
 const {quoteId,targetPlan,targetFamily,effectiveAt,subtotalCents,taxCents,totalCents,immediateChargeCents}=quote;
 assert.equal((await handle(request({action:"confirm",consent:{accepted:true,quoteId,targetPlan,targetFamily,effectiveAt,subtotalCents,taxCents,totalCents,immediateChargeCents}}))).status,200);
 const nextSession="44444444-4444-4444-8444-444444444444";
 const reloaded=createSandboxRenewalHandler({...f.args,authenticate:async()=>({...auth,sessionId:nextSession})});
 res=await reloaded(request({action:"status"}));assert.equal(res.status,200);
 assert.deepEqual(await res.json(),{renewalReady:true,renewalState:"scheduled",renewalBaseMonthlyCents:1199,currentPlan:"plus",currentFamily:true,currentEffectiveAt:end,pendingRenewal:{verified:true,targetPlan:"basic",targetFamily:true,effectiveAt:end,accessAfterPaidRenewal:true}});
 // No provider identifiers leaked, no renewal writes from status reads.
 assert.deepEqual(f.calls.filter(x=>["create","update"].includes(x)),["create","update"]);
 const schedule=f.remote(),original=structuredClone(schedule);
 for(const change of [
  s=>s.phases[1].items[0].quantity=2,
  s=>s.phases[1].metadata.money_reboot_user_id="other",
  s=>s.phases[1].proration_behavior="always_invoice",
  s=>s.phases[1].automatic_tax={enabled:false},
  s=>s.phases[1].start_date++,
  s=>s.phases[1].end_date++,
  s=>s.customer="cus_foreign",
  s=>s.livemode=true,
  s=>s.status="canceled"
 ]){
  Object.assign(schedule,structuredClone(original));change(schedule);
  assert.deepEqual(await (await reloaded(request({action:"status"}))).json(),{renewalReady:false,renewalState:"review_required"});
 }
 Object.assign(schedule,structuredClone(original));
 f.c.invoice.status="open";assert.equal((await (await reloaded(request({action:"status"}))).json()).renewalReady,false);f.c.invoice.status="paid";
 f.membership.pending_closure=true;assert.deepEqual(await (await reloaded(request({action:"status"}))).json(),{renewalReady:false});
});
test("status denies foreign account, revoked session, ineligible receipt, injected identifiers and ambiguous provider state",async()=>{
 const f=serviceFixture(),payload={action:"status"};
 assert.equal((await createSandboxRenewalHandler({...f.args,authenticate:async()=>({...auth,userId:"55555555-5555-4555-8555-555555555555"})})(request(payload))).status,403);
 assert.equal((await createSandboxRenewalHandler(f.args)(request({...payload,subscriptionId:"sub_foreign"}))).status,400);
 let authReads=0;
 const revoked=createSandboxRenewalHandler({...f.args,authenticate:async()=>++authReads===1?auth:null});
 assert.deepEqual(await (await revoked(request(payload))).json(),{renewalReady:false});
 const denied=createSandboxRenewalHandler({...f.args,store:{...f.args.store,readReceipt:async()=>({eligible:false})}});
 assert.deepEqual(await (await denied(request(payload))).json(),{renewalReady:false});
 let receiptReads=0;
 const race=createSandboxRenewalHandler({...f.args,store:{...f.args.store,readReceipt:async()=>++receiptReads===1?{eligible:true,claim:null}:{eligible:true,claim:{status:"reserved"}}}});
 assert.deepEqual(await (await race(request(payload))).json(),{renewalReady:false,renewalState:"review_required"});
 f.c.subscription.schedule="sub_sched_unclaimed";
 assert.deepEqual(await (await createSandboxRenewalHandler(f.args)(request(payload))).json(),{renewalReady:false,renewalState:"review_required"});
 assert.deepEqual(f.calls,[]);
});

test("HTTP route is disabled by default, exact-origin, QA owner bound and rejects oversized or extra fields",async()=>{
 const f=serviceFixture(),payload={action:"quote",targetPlan:"basic",targetFamily:true};
 for(const [args,req,code] of [
  [{...f.args,enabled:false},request(payload),403],
  [f.args,request(payload,{headers:{origin:"https://other.example"}}),403],
  [{...f.args,authenticate:async()=>({...auth,userId:"44444444-4444-4444-8444-444444444444"})},request(payload),403],
  [f.args,request({...payload,customerId:"cus_injected"}),400],
  [f.args,request("x".repeat(4097)),400],
  [f.args,request(payload,{headers:{"content-type":"text/plain"}}),400],
  [f.args,request({action:"confirm",consent:{quoteId,accepted:true,providerId:"sub_injected"}}),400]
 ])assert.equal((await createSandboxRenewalHandler(args)(req)).status,code);
 assert.deepEqual(f.calls,[]);
});
test("store adapter uses bound parameters only, verifies owner/session on read and stays disabled by default",async()=>{
 const f=scenario(),key={quoteId,userId:uid,sessionId};let calls=[],value=true;
 const query=async(sql,values)=>{calls.push({sql,values});return {rows:[{value}]};};
 assert.throws(()=>createRenewalStore({query}));
 const store=createRenewalStore({query,enabled:true});
 assert.equal(await store.saveQuote(f.record),true);assert.equal(calls[0].values[0],quoteId);assert.equal(calls[0].sql.includes(quoteId),false);
 value=f.record;assert.deepEqual(await store.loadQuote(key),f.record);
 value={...f.record,ownerId:"44444444-4444-4444-8444-444444444444"};await assert.rejects(store.loadQuote(key));
 value=true;assert.equal(await store.reserve({key,intent:f.intent,expiresAt:f.record.quote.expiresAt}),true);
 for(const [method,args] of [["beginCreate",[key]],["recordCreated",[key,scheduleId]],["beginUpdate",[key,scheduleId]],["finish",[key,scheduleId,true]],["hold",[key,scheduleId]]])assert.equal(await store[method](...args),true);
 assert.equal(calls.at(-1).values.at(-1),false);
 const readKey={userId:uid,sessionId,subscriptionId,effectiveAt:end};
 value={eligible:true,claim:{status:"scheduled",record:f.record,intent:f.intent,scheduleId}};assert.deepEqual(await store.readReceipt(readKey),value);
 assert.deepEqual(calls.at(-1).values,[uid,sessionId,subscriptionId,new Date(end*1000).toISOString()]);
 value={eligible:true,claim:{record:{...f.record,ownerId:"44444444-4444-4444-8444-444444444444"}}};await assert.rejects(store.readReceipt(readKey));
 value={eligible:false};assert.deepEqual(await store.readReceipt(readKey),value);

 assert.ok(calls.every(c=>c.sql.includes("$1::uuid")&&!c.sql.includes(uid)&&!c.sql.includes(subscriptionId)));
});
test("Supabase request adapter verifies provider identity and live session, denies stale/anonymous and checks closure",async()=>{
 const pub="fixture-public",admin="fixture-admin",url="https://fixture.supabase.co",calls=[];
 const token=(claims)=>["e30",Buffer.from(JSON.stringify(claims)).toString("base64url"),"signature"].join(".");
 const goodClaims={sub:uid,session_id:sessionId,role:"authenticated",exp:nowSeconds+60,is_anonymous:false};
 let gate=true,close=false;
 const fetchImpl=async(path,init)=>{
  calls.push({path,headers:init.headers});let v;
  if(path.endsWith("/auth/v1/user"))v={id:uid,role:"authenticated",is_anonymous:false,email_confirmed_at:new Date().toISOString()};
  else if(path.includes("has_current_session"))v=gate;
  else if(path.includes("money_reboot_memberships"))v=[{user_id:uid,plan:"plus"}];
  else v=close?[{user_id:uid,status:"pending"}]:[];
  return {ok:true,json:async()=>v};
 };
 const a=createRenewalSupabaseAdapters({enabled:true,url,publicKey:pub,adminKey:admin,fetchImpl,clock:()=>nowSeconds});
 const req=claims=>request({}, {headers:{authorization:"Bearer "+token(claims)}});
 assert.deepEqual(await a.authenticate(req(goodClaims)),auth);
 assert.equal(calls[0].headers.apikey,pub);assert.equal(calls[1].headers.apikey,pub);
 assert.equal((await a.membershipStore.getCurrent(uid,sessionId)).pending_closure,false);assert.equal(calls[2].headers.apikey,admin);
 close=true;assert.equal((await a.membershipStore.getCurrent(uid,sessionId)).pending_closure,true);
 gate=false;assert.equal(await a.authenticate(req(goodClaims)),null);
 for(const patch of [{exp:nowSeconds},{is_anonymous:true},{role:"anon"},{sub:"bad"},{session_id:"bad"}])assert.equal(await a.authenticate(req({...goodClaims,...patch})),null);
});
test("modern renewal credentials preserve user JWT and never authorize admin calls with a secret bearer",async()=>{
 const calls=[];
 const publicKey="sb_publishable_fixture",adminKey="sb_secret_fixture";
 const jwt=["e30",Buffer.from(JSON.stringify({sub:uid,session_id:sessionId,role:"authenticated",exp:nowSeconds+60,is_anonymous:false})).toString("base64url"),"signature"].join(".");
 const a=createRenewalSupabaseAdapters({enabled:true,url:"https://fixture.supabase.co",publicKey,adminKey,clock:()=>nowSeconds,fetchImpl:async(path,init)=>{
  calls.push({path,headers:init.headers});
  const value=path.endsWith("/auth/v1/user")?{id:uid,role:"authenticated",is_anonymous:false,email_confirmed_at:new Date().toISOString()}:path.includes("has_current_session")?true:path.includes("memberships")?[{user_id:uid,plan:"plus"}]:[];
  return {ok:true,json:async()=>value};
 }});
 assert.deepEqual(await a.authenticate(request({}, {headers:{authorization:"Bearer "+jwt}})),auth);
 assert.equal((await a.membershipStore.getCurrent(uid,sessionId)).pending_closure,false);
 for(const c of calls.slice(0,2)){assert.equal(c.headers.apikey,publicKey);assert.equal(c.headers.Authorization,"Bearer "+jwt);}
 for(const c of calls.slice(2)){assert.equal(c.headers.apikey,adminKey);assert.equal(c.headers.Authorization,undefined);}
});
