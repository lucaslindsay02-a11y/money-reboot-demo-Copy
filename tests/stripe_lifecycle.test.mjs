import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {webcrypto,createHmac} from "node:crypto";
import {STRIPE_SANDBOX_CATALOG as catalog} from "../billing/stripe_sandbox_catalog.mjs";
const uid="11111111-1111-4111-8111-111111111111",customer="cus_synthetic",subID="sub_synthetic",invoiceID="in_synthetic",chargeID="ch_synthetic",piID="pi_synthetic";
const other="22222222-2222-4222-8222-222222222222";
const origin="https://money-reboot-demo.onrender.com";
const clock=()=>Math.floor(Date.now()/1000);
const env={SUPABASE_URL:"https://mock.example",SUPABASE_ANON_KEY:"mock",SUPABASE_SERVICE_ROLE_KEY:"mock",MONEY_REBOOT_TEST_CHECKOUT_ENABLED:"true",MONEY_REBOOT_TEST_WEBHOOK_ENABLED:"true",MONEY_REBOOT_STRIPE_TEST_KEY:"sk_test_synthetic",MONEY_REBOOT_STRIPE_TEST_WEBHOOK_SECRET:"whsec_synthetic"};
const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status});
const list=data=>({has_more:false,data});
const price={id:catalog.plans.basic.priceId,product:catalog.plans.basic.productId,active:true,livemode:false,currency:"usd",unit_amount:699,billing_scheme:"per_unit",tax_behavior:"exclusive",recurring:{interval:"month",interval_count:1,usage_type:"licensed"}};
function load(slug,fetch,overrides={}){
 let handler;
 runInNewContext(readFileSync(new URL("../supabase/functions/"+slug+"/index.js",import.meta.url),"utf8"),{Deno:{env:{get:k=>overrides[k]??env[k]},serve:fn=>{handler=fn;}},fetch,Response,Request,URL,URLSearchParams,TextEncoder,TextDecoder,AbortSignal,crypto:webcrypto,console:{error(){}}});
 return handler;
}
const member=(status="past_due")=>({billing_mode:"test",status,plan:"basic",stripe_customer_id:customer,stripe_subscription_id:subID,current_period_end:new Date(Date.now()+3600000).toISOString()});
const stripeSub=(status="past_due")=>({id:subID,customer,livemode:false,status,metadata:{money_reboot_user_id:uid}});
const order={action:"checkout",plan:"basic",pricingVersion:catalog.pricingVersion,expectedCents:699};
const familyOrder={...order,expectedCents:998,familyPack:true};
const familyPrice={...price,id:"price_1Un2kj3sMfEtaFyhiJTShlgf",product:"prod_Vog64tgiAwlrSA",unit_amount:299};
const familyEnv={MONEY_REBOOT_TEST_FAMILY_ENABLED:"true",MONEY_REBOOT_TEST_FAMILY_WEBHOOK_ENABLED:"true",MONEY_REBOOT_TEST_FAMILY_QA_USER_ID:uid};
function billingFixture({local=member(),subscriptions=list([stripeSub()]),previous=null,previousStripe=null,failList=false,changedReservation=false,holdAgeMinutes=0,failPrice=false,featureEnv={},familyRpcReady=true,familyEligible=false,sessionValid=true,sessionRpcReady=true,closurePending=false,closureLookupReady=true,familyPriceOverride=familyPrice,denyReserve=false,strictPriorHold=false,renewalReply=null,renewalStatus=200,renewalFetchError=false,sessionAfter=true,closureAfter=false,memberAfter=undefined,resumeSessionAfter=true,resumeClosureAfter=false,resumeHoldAfter=undefined,resumeMembershipAfter=undefined,familyAfter=undefined,sessionAfterPrice=true,sessionAfterCreate=true,sessionAfterPortal=true,closureAfterCreate=false,memberAfterPrice=undefined,memberAfterCreate=undefined,memberAfterPortal=undefined,holdAfterPrice=undefined,winnerAfterReserve=undefined,checkoutResponsePatch={},portalResponsePatch={},authUser={id:uid,email:"synthetic@example.invalid",email_confirmed_at:"2026-12-16T12:00:00Z",role:"authenticated",is_anonymous:false}}={}){
 const calls=[];
 const hold={plan:"basic",session_id:null,created_at:new Date().toISOString(),expires_at:new Date(Date.now()+(35-holdAgeMinutes)*60000).toISOString()};
 let reserved=false,released=false,renewalCalled=false,previousStripeRead=false,priceRead=false,checkoutCreated=false,portalCreated=false,reserveAttempted=false;
 const handler=load("money-reboot-billing",async(url,opts={})=>{
  const u=new URL(url),path=u.pathname;
  calls.push({path,body:opts.body,method:opts.method,query:u.search,key:opts.headers?.apikey,auth:opts.headers?.Authorization??opts.headers?.authorization,redirect:opts.redirect,cache:opts.cache,signal:opts.signal});
  if(path==="/auth/v1/user")return json(authUser);
  if(path==="/rest/v1/rpc/money_reboot_has_current_session"){assert.equal(opts.headers.Authorization,"Bearer mock");return sessionRpcReady?json(sessionValid&&(!renewalCalled||sessionAfter)&&(!previousStripeRead||resumeSessionAfter)&&(!priceRead||sessionAfterPrice)&&(!checkoutCreated||sessionAfterCreate)&&(!portalCreated||sessionAfterPortal)):json({},503);}
  if(path==="/rest/v1/money_reboot_deletion_requests")return closureLookupReady?json(closurePending||renewalCalled&&closureAfter||previousStripeRead&&resumeClosureAfter||checkoutCreated&&closureAfterCreate?[{status:"pending"}]:[]):json({},503);
  if(path==="/rest/v1/money_reboot_memberships"){const m=portalCreated&&memberAfterPortal!==undefined?memberAfterPortal:checkoutCreated&&memberAfterCreate!==undefined?memberAfterCreate:priceRead&&memberAfterPrice!==undefined?memberAfterPrice:previousStripeRead&&resumeMembershipAfter!==undefined?resumeMembershipAfter:renewalCalled&&memberAfter!==undefined?memberAfter:local;return json(m?[m]:[]);}
  if(path==="/v1/subscriptions"){if(failList)return json({},503);assert.equal(u.searchParams.get("customer"),customer);assert.equal(u.searchParams.get("status"),"all");return json(subscriptions);}
  if(path.includes("money_reboot_family_test_eligible"))return familyRpcReady?json(renewalCalled&&familyAfter!==undefined?familyAfter:familyEligible):json({},404);
  if(path==="/functions/v1/money-reboot-renewal"){
   assert.equal(u.origin,"https://abgkkvkcslezrmbqxbht.supabase.co");
   assert.equal(opts.headers.authorization,"Bearer mock");assert.equal(opts.headers.apikey,"mock");
   assert.equal(opts.headers.origin,origin);assert.equal(opts.redirect,"error");assert.equal(opts.method,"POST");assert.deepEqual(JSON.parse(opts.body),{action:"status"});
   renewalCalled=true;if(renewalFetchError)throw Error("mock error");return json(renewalReply,renewalStatus);
  }
  if(path.includes("money_reboot_checkout_reservations")){
   if(opts.method==="PATCH"&&u.searchParams.get("session_id")?.startsWith("eq.")){
    if(changedReservation)return json([]);
    released=true;
    return json([{...previous,...JSON.parse(opts.body)}]);
   }
   if(opts.method==="PATCH"){
    if(changedReservation)return json([]);
    Object.assign(hold,JSON.parse(opts.body));return json([hold]);
   }
   return json(reserved?(priceRead&&holdAfterPrice!==undefined&&!checkoutCreated?[holdAfterPrice]:[hold]):reserveAttempted&&winnerAfterReserve?[winnerAfterReserve]:previousStripeRead&&resumeHoldAfter!==undefined?(resumeHoldAfter?[resumeHoldAfter]:[]):previous?[previous]:[]);
  }
  if(path.includes("money_reboot_reserve_checkout")){reserveAttempted=true;if(denyReserve||strictPriorHold&&previous&&!released)return json(false);reserved=true;return json(true);}
  if(path.startsWith("/v1/checkout/sessions/")){previousStripeRead=true;return json(previousStripe);}
  if(path.startsWith("/v1/prices/")){priceRead=true;return failPrice?json({},503):json(path.endsWith(familyPrice.id)?familyPriceOverride:price);}
  if(path==="/v1/checkout/sessions"){checkoutCreated=true;const params=new URLSearchParams(opts.body);return json({id:"cs_test_synthetic",livemode:false,client_reference_id:uid,mode:"subscription",status:"open",payment_status:"unpaid",subscription:null,customer:params.get("customer"),expires_at:Number(params.get("expires_at")),url:"https://checkout.stripe.com/c/pay/cs_test_synthetic",...checkoutResponsePatch});}
  if(path==="/v1/billing_portal/sessions"){portalCreated=true;const params=new URLSearchParams(opts.body);return json({id:"bps_synthetic",livemode:false,customer:params.get("customer"),configuration:params.get("configuration"),return_url:params.get("return_url"),url:"https://billing.stripe.com/p/session/test_synthetic",...portalResponsePatch});}
  throw Error("Unexpected mock request "+path);
 },featureEnv);
 return {calls,request:body=>handler(new Request(origin,{method:"POST",headers:{origin,authorization:"Bearer mock"},body:JSON.stringify(body)}))};
}

test("billing status bridges only the entitled QA account to the fixed read-only renewal service, with sanitized results",async()=>{
 const end=clock()+3600,local={...member("active"),current_period_end:new Date(end*1000).toISOString()};
 const featureEnv={...familyEnv,SUPABASE_URL:"https://abgkkvkcslezrmbqxbht.supabase.co",MONEY_REBOOT_RENEWAL_SANDBOX_ENABLED:"true",MONEY_REBOOT_RENEWAL_SANDBOX_USER_ID:uid};
 const opts={local,subscriptions:list([stripeSub("active")]),featureEnv,familyEligible:true};
 const reply={renewalReady:true,renewalState:"available",renewalBaseMonthlyCents:699,currentPlan:"basic",currentFamily:true,currentEffectiveAt:end,privateField:"must not leak"};
 const f=billingFixture({...opts,renewalReply:reply});
 const info=await(await f.request({action:"status"})).json();
 assert.equal(info.renewalReady,true);assert.equal(info.renewalState,"available");assert.equal(info.renewalBaseMonthlyCents,699);
 assert.equal(info.membership,"basic");assert.equal(info.familyMembership,true);assert.equal(info.privateField,undefined);assert.equal(info.currentPlan,undefined);
 assert.equal(f.calls.filter(c=>c.path==="/functions/v1/money-reboot-renewal").length,1);
 assert.equal(f.calls.filter(c=>c.path==="/auth/v1/user").length,2);
 const pending={verified:true,targetPlan:"plus",targetFamily:false,effectiveAt:end,accessAfterPaidRenewal:true,scheduleId:"private"};
 const scheduled=billingFixture({...opts,renewalReply:{...reply,renewalState:"scheduled",pendingRenewal:pending}});
 const read=await(await scheduled.request({action:"status"})).json();
 assert.deepEqual(read.pendingRenewal,{verified:true,targetPlan:"plus",targetFamily:false,effectiveAt:end,accessAfterPaidRenewal:true});
 assert.equal(read.membership,"basic");assert.equal(read.familyMembership,true);
 for(const variant of [
  {...opts,featureEnv:{...featureEnv,MONEY_REBOOT_RENEWAL_SANDBOX_ENABLED:"false"}},
  {...opts,featureEnv:{...featureEnv,MONEY_REBOOT_RENEWAL_SANDBOX_USER_ID:other}},
  {...opts,featureEnv:{...featureEnv,MONEY_REBOOT_TEST_FAMILY_QA_USER_ID:other}},
  {...opts,featureEnv:{...featureEnv,SUPABASE_URL:"https://other.example"}},
  {...opts,featureEnv:{...featureEnv,MONEY_REBOOT_TEST_WEBHOOK_ENABLED:"false"}},
  {...opts,local:{...local,billing_mode:"live"}},
  {...opts,closurePending:true},
  {...opts,subscriptions:list([{...stripeSub("active"),cancel_at_period_end:true}])},
  {...opts,subscriptions:list([stripeSub("past_due")])},
  {...opts,familyRpcReady:false}
 ]){
  const g=billingFixture({...variant,renewalReply:reply});
  const r=await g.request({action:"status"});assert.equal(r.status,200);
  assert.equal((await r.json()).renewalReady,undefined);assert.equal(g.calls.some(c=>c.path==="/functions/v1/money-reboot-renewal"),false);
 }
});
test("billing bridge fails closed on missing, stale, malformed and raced renewals without disrupting payment portal",async()=>{
 const end=clock()+3600,local={...member("active"),current_period_end:new Date(end*1000).toISOString()};
 const opts={local,subscriptions:list([stripeSub("active")]),featureEnv:{...familyEnv,SUPABASE_URL:"https://abgkkvkcslezrmbqxbht.supabase.co",MONEY_REBOOT_RENEWAL_SANDBOX_ENABLED:"true",MONEY_REBOOT_RENEWAL_SANDBOX_USER_ID:uid},familyEligible:true};
 const reply={renewalReady:true,renewalState:"available",renewalBaseMonthlyCents:699,currentPlan:"basic",currentFamily:true,currentEffectiveAt:end};
 for(const variation of [
  {renewalStatus:503},{renewalFetchError:true},{renewalReply:{renewalReady:false,renewalState:"review_required"}},
  {renewalReply:{...reply,currentPlan:"plus"}},{renewalReply:{...reply,currentFamily:false}},{renewalReply:{...reply,currentEffectiveAt:end+1}},
  {renewalReply:{...reply,renewalBaseMonthlyCents:1}},{renewalReply:{...reply,renewalState:"scheduled",pendingRenewal:{verified:true,targetPlan:"plus",targetFamily:true,effectiveAt:end+1,accessAfterPaidRenewal:true}}},
  {renewalReply:{...reply,renewalState:"available",pendingRenewal:{}}},{memberAfter:{...local,plan:"plus"}},{familyAfter:false}
 ]){
  const f=billingFixture({...opts,renewalReply:reply,...variation});
  const info=await(await f.request({action:"status"})).json();
  assert.equal(info.renewalReady,false);assert.equal(info.renewalReviewRequired,true);assert.equal(info.canOpenPortal,true);assert.equal(info.canStartCheckout,false);
  assert.equal(f.calls.some(c=>c.path==="/v1/checkout/sessions"),false);
 }
 for(const variation of [{sessionAfter:false},{closureAfter:true},{renewalReply:{renewalReady:false}}]){
  const f=billingFixture({...opts,renewalReply:reply,...variation});const info=await(await f.request({action:"status"})).json();
  assert.equal(info.renewalReady,undefined);assert.equal(info.pendingRenewal,undefined);
 }
});

test("nonterminal subscriptions cannot create another checkout and can manage billing",async()=>{
 for(const status of ["active","past_due","unpaid","incomplete","paused","trialing","unknown"]){
  const local=member(status==="active"?"active":"past_due"),f=billingFixture({local,subscriptions:list([stripeSub(status)])});
  const info=await(await f.request({action:"status"})).json();
  assert.equal(info.canStartCheckout,false,status);assert.equal(info.canOpenPortal,true,status);
  if(["past_due","unpaid","incomplete"].includes(status))assert.equal(info.billingState,"payment_recovery");
  assert.equal((await f.request(order)).status,409,status);
  assert.equal(f.calls.some(c=>c.path.includes("reserve_checkout")||c.path==="/v1/checkout/sessions"),false);
  assert.equal((await f.request({action:"portal"})).status,200,status);
 }
});
test("only a verified terminal subscription may start a replacement checkout",async()=>{
 for(const status of ["canceled","incomplete_expired"]){
  const f=billingFixture({local:member("canceled"),subscriptions:list([stripeSub(status)])});
  const info=await(await f.request({action:"status"})).json();
  assert.equal(info.billingState,"ended");assert.equal(info.canStartCheckout,true);assert.equal(info.canOpenPortal,true);
  assert.equal((await f.request(order)).status,200);
  assert.equal(f.calls.some(c=>c.path==="/v1/checkout/sessions"),true);
 }
});
test("stale local state, future trial, duplicate Stripe subscription, and scope mismatch cannot authorize checkout",async()=>{
 for(const opts of [
  {local:member("active"),subscriptions:list([stripeSub("canceled")])},
  {local:member("inactive"),subscriptions:list([stripeSub("trialing")])},
  {local:member("canceled"),subscriptions:list([stripeSub("canceled"),{...stripeSub("active"),id:"sub_second"}])},
  {subscriptions:list([{...stripeSub("canceled"),metadata:{money_reboot_user_id:other}}])},
  {subscriptions:list([])},
  {subscriptions:list([{...stripeSub("canceled"),customer:"cus_other"}])},
  {subscriptions:{has_more:true,data:[stripeSub("canceled")]}},
  {failList:true},
  {local:{...member(),billing_mode:"live"}}
 ]){
  const f=billingFixture(opts);
  assert.notEqual((await f.request(order)).status,200);
  assert.equal(f.calls.some(c=>c.path.includes("reserve_checkout")||c.path==="/v1/checkout/sessions"),false);
 }
});
test("a verified completed checkout awaiting webhook synchronization cannot be overwritten",async()=>{
 const previous={plan:"basic",session_id:"cs_test_pending",expires_at:new Date(Date.now()-1000).toISOString()};
 for(const state of ["complete","open"]){
  const f=billingFixture({local:null,previous,previousStripe:{id:previous.session_id,livemode:false,mode:"subscription",status:state,client_reference_id:uid,subscription:subID}});
  assert.equal((await f.request(order)).status,409);
  assert.equal(f.calls.some(c=>c.path.includes("reserve_checkout")),false);
 }
 const f=billingFixture({local:null,previous,previousStripe:{id:previous.session_id,livemode:false,mode:"subscription",status:"expired",client_reference_id:uid}});
 assert.equal((await f.request(order)).status,200);
});
test("expired unknown checkout requires reconciliation; confirmed preflight release can retry",async()=>{
 const previous={plan:"basic",session_id:null,created_at:new Date(Date.now()-40*60000).toISOString(),expires_at:new Date(Date.now()-1000).toISOString()};
 const f=billingFixture({local:null,previous});
 const status=await(await f.request({action:"status"})).json();
 assert.equal(status.canStartCheckout,false);assert.equal(status.billingState,"review_required");
 assert.equal((await f.request(order)).status,409);
 assert.equal(f.calls.some(c=>c.path.includes("reserve_checkout")||c.path==="/v1/checkout/sessions"),false);
 const released=billingFixture({local:null,previous:{...previous,expires_at:new Date(0).toISOString()}});
 assert.equal((await released.request(order)).status,200);
});
test("checkout never redirects if its exact reservation write is not confirmed",async()=>{
 const f=billingFixture({local:null,changedReservation:true});
 assert.equal((await f.request(order)).status,503);
 const patch=f.calls.filter(c=>c.method==="PATCH");
 assert.equal(patch.length,1);
 const query=new URLSearchParams(patch[0].query);
 assert.match(query.get("created_at"),/^eq\./);assert.equal(query.get("session_id"),"is.null");
 assert.deepEqual(JSON.parse(patch[0].body),{session_id:"cs_test_synthetic"});
});
test("too old reservation or failed price check releases only the exact preflight hold",async()=>{
 for(const options of [{holdAgeMinutes:3},{failPrice:true}]){
  const f=billingFixture({local:null,...options});
  assert.equal((await f.request(order)).status,503);
  assert.equal(f.calls.some(c=>c.path==="/v1/checkout/sessions"),false);
  const patch=f.calls.find(c=>c.method==="PATCH");
  assert.equal(new URLSearchParams(patch.query).get("session_id"),"is.null");
  assert.equal(JSON.parse(patch.body).expires_at,new Date(0).toISOString());
 }
});
function webhookFixture(featureEnv={}){
 const t=clock(),start=t-100,end=t+3600;
 const item={id:"si_synthetic",price:{...price},quantity:1,current_period_start:start,current_period_end:end};
 const invoice={id:invoiceID,livemode:false,customer,subscription:subID,currency:"usd",status:"paid",amount_remaining:0,amount_paid:699,status_transitions:{paid_at:t},lines:list([{subscription_item:item.id,price:price.id,proration:false,quantity:1,amount:699,period:{start,end}}])};
 const sub={...stripeSub("active"),metadata:{money_reboot_user_id:uid,money_reboot_plan:"basic"},items:list([item]),latest_invoice:invoice};
 const payment={livemode:false,currency:"usd",amount_paid:699,invoice:invoiceID,status:"paid",payment:{type:"payment_intent",payment_intent:piID}};
 const charge={id:chargeID,livemode:false,customer,currency:"usd",payment_intent:piID,paid:true,status:"succeeded",captured:true,amount_captured:699,amount_refunded:0,disputed:false};
 const state={sub,invoice,item,payments:list([payment]),charges:list([charge]),disputes:list([]),warnings:list([]),failRisk:false,revision:"2026-12-16T12:00:00.123456+00:00",failRevision:false,conflict:false};
 const applied=[],calls=[],headers=[];
 const handler=load("money-reboot-stripe-webhook",async(url,opts={})=>{
  const path=new URL(url).pathname;calls.push(path);headers.push({path,key:opts.headers?.apikey,auth:opts.headers?.Authorization??opts.headers?.authorization});
  if(path.startsWith("/v1/subscriptions/"))return json(state.sub);
  if(path==="/rest/v1/money_reboot_memberships")return state.failRevision?json({},503):json([{updated_at:state.revision}]);
  if(path.startsWith("/v1/invoices/"))return json(state.invoice);
  if(path==="/v1/invoice_payments")return json(state.payments);
  if(path==="/v1/charges/"+chargeID)return json(state.charges.data[0]);
  if(path==="/v1/charges")return json(state.charges);
  if(path==="/v1/disputes")return state.failRisk?json({},503):json(state.disputes);
  if(path==="/v1/radar/early_fraud_warnings")return json(state.warnings);
  if(path.includes("money_reboot_apply_stripe_event")||path.includes("money_reboot_apply_family_test_event")){if(state.conflict)return json({},409);applied.push(JSON.parse(opts.body));return json(true);}
  throw Error("Unexpected mock request "+path);
 },featureEnv);
 let counter=0;
 async function deliver(type="customer.subscription.updated",object={id:subID}){
  const stamp=clock(),body=JSON.stringify({id:"evt_synthetic"+ ++counter,created:stamp,livemode:false,type,data:{object}});
  const signature="t="+stamp+",v1="+createHmac("sha256",env.MONEY_REBOOT_STRIPE_TEST_WEBHOOK_SECRET).update(stamp+"."+body).digest("hex");
  return handler(new Request(origin,{method:"POST",headers:{"stripe-signature":signature},body}));
 }
 return {state,calls,headers,applied,deliver};
}
test("webhook binds current Stripe evidence to exact database revision and retries conflicts",async()=>{
 const f=webhookFixture();
 assert.equal((await f.deliver()).status,200);
 assert.equal(f.applied[0].p_expected_updated_at,f.state.revision);
 const first=f.calls.indexOf("/v1/subscriptions/"+subID),db=f.calls.indexOf("/rest/v1/money_reboot_memberships");
 assert.ok(first<db&&db<f.calls.lastIndexOf("/v1/subscriptions/"+subID));
 f.state.conflict=true;assert.equal((await f.deliver()).status,500);assert.equal(f.applied.length,1);
 f.state.conflict=false;f.state.revision="2026-12-16T12:00:01.654321+00:00";f.state.sub.status="canceled";
 assert.equal((await f.deliver()).status,200);assert.equal(f.applied.at(-1).p_status,"canceled");
 assert.equal(f.applied.at(-1).p_expected_updated_at,f.state.revision);
 f.state.failRevision=true;assert.equal((await f.deliver()).status,500);assert.equal(f.applied.length,2);
});
test("paid renewal, cancellation at period end, payment decline, and recovery follow current Stripe state",async()=>{
 const f=webhookFixture(),{state,applied}=f;
 assert.equal((await f.deliver("invoice.paid",{subscription:subID})).status,200);
 assert.equal(applied.at(-1).p_status,"active");
 state.sub.cancel_at_period_end=true;state.sub.cancel_at=state.item.current_period_end;
 await f.deliver();assert.equal(applied.at(-1).p_status,"active");
 state.sub.status="past_due";state.invoice.status="open";
 await f.deliver("invoice.payment_failed",{subscription:subID});assert.equal(applied.at(-1).p_status,"past_due");
 state.sub.status="active";state.invoice.status="paid";state.sub.cancel_at_period_end=false;state.sub.cancel_at=null;
 await f.deliver("invoice.paid",{subscription:subID});assert.equal(applied.at(-1).p_status,"active");
 state.sub.status="canceled";await f.deliver("customer.subscription.deleted",{id:subID});assert.equal(applied.at(-1).p_status,"canceled");
});
test("expired, future, stale, or mismatched invoice lines cannot grant a new period",async()=>{
 for(const change of [
  s=>s.invoice.lines.data[0].period.end-=100,
  s=>s.invoice.lines.data[0].proration=true,
  s=>s.invoice.lines.data[0].price="price_other",
  s=>s.invoice.customer="cus_other",
  s=>s.invoice.subscription="sub_other",
  s=>s.invoice.paid_out_of_band=true,
  s=>s.item.current_period_start=clock()+200,
  s=>s.item.current_period_end=clock()-10,
  s=>s.sub.pause_collection={behavior:"void"},
  s=>s.sub.pending_update={}
 ]){
  const f=webhookFixture();change(f.state);assert.equal((await f.deliver()).status,200);
  assert.equal(f.applied.at(-1).p_status,"inactive");
 }
});
test("partial refunds preserve paid access; full refunds revoke and later updates cannot regrant",async()=>{
 const f=webhookFixture();
 f.state.charges.data[0].amount_refunded=100;
 assert.equal((await f.deliver("charge.refunded",{id:chargeID,payment_intent:piID,amount_refunded:100})).status,200);
 assert.equal(f.applied.at(-1).p_status,"active");
 f.state.charges.data[0].amount_refunded=699;
 await f.deliver("charge.refunded",{id:chargeID,payment_intent:piID,amount_refunded:699});
 assert.equal(f.applied.at(-1).p_status,"inactive");
 await f.deliver();assert.equal(f.applied.at(-1).p_status,"inactive");
});
test("disputes and actionable fraud warnings hold access; reviewed clean payment may recover",async()=>{
 const f=webhookFixture();const dispute={id:"dp_synthetic",livemode:false,charge:chargeID,status:"needs_response"};
 f.state.disputes=list([dispute]);f.state.charges.data[0].disputed=true;
 assert.equal((await f.deliver("charge.dispute.created",{charge:chargeID,payment_intent:piID})).status,200);
 assert.equal(f.applied.at(-1).p_status,"inactive");
 await f.deliver();assert.equal(f.applied.at(-1).p_status,"inactive");
 dispute.status="lost";await f.deliver("charge.dispute.closed",{charge:chargeID});assert.equal(f.applied.at(-1).p_status,"inactive");
 dispute.status="won";await f.deliver("charge.dispute.closed",{charge:chargeID});assert.equal(f.applied.at(-1).p_status,"active");
 f.state.warnings=list([{id:"issfr_synthetic",livemode:false,charge:chargeID,actionable:true}]);
 await f.deliver("radar.early_fraud_warning.created",{charge:chargeID});assert.equal(f.applied.at(-1).p_status,"inactive");
 f.state.warnings.data[0].actionable=false;await f.deliver();assert.equal(f.applied.at(-1).p_status,"active");
});
test("incomplete or unrelated payment evidence and transient risk API failures are retried without mutation",async()=>{
 for(const change of [
  s=>s.failRisk=true,s=>s.payments.has_more=true,s=>s.charges.has_more=true,
  s=>s.disputes.has_more=true,s=>s.payments.data[0].invoice="in_other",
  s=>s.charges.data[0].customer="cus_other",s=>s.warnings=list([{livemode:false,charge:"ch_other",actionable:true}])
 ]){
  const f=webhookFixture();change(f.state);assert.equal((await f.deliver()).status,500);assert.equal(f.applied.length,0);
 }
});
test("billing UI exposes recovery portal without offering a duplicate checkout; ended accounts can choose a new plan",async()=>{
 const renewalSource=readFileSync(new URL("../billing/subscription_renewal_ui.mjs",import.meta.url),"utf8").replace(/^export /gm,"");
 const source=renewalSource+"\n"+readFileSync(new URL("../billing/stripe_beta_ui.js",import.meta.url),"utf8").replace(/^import .*?;\n/,"");
 for(const status of [
  {billingState:"payment_recovery",canStartCheckout:false,canOpenPortal:true,expected:[true,true,false]},
  {billingState:"ended",canStartCheckout:true,canOpenPortal:true,expected:[false,false,false]},
  {billingState:"live_account",canStartCheckout:false,canOpenPortal:false,expected:[true,true,true]},
  {billingState:"ended",canStartCheckout:true,canOpenPortal:true,pricingVersion:"old",expected:[true,true,false]},
  {billingState:"new",expected:[true,true,true]}
 ]){
  const buttons=[];
  const make=tag=>({tag,hidden:false,children:[],setAttribute(){},append(...items){this.children.push(...items);},addEventListener(){}});
  const target=make("target"),unavailable=make("status");target.querySelector=()=>unavailable;
  const context={
   document:{createTextNode(text){return {textContent:text}},querySelector(q){return q==="#pro-command-center .mr-plus-price"?target:null;},createElement(tag){const el=make(tag);if(tag==="button")buttons.push(el);return el;}},
   window:{moneyRebootAuthClient:{auth:{getSession:async()=>({data:{session:{access_token:"mock",user:{id:uid}}}}),getUser:async()=>({data:{user:{id:uid,email_confirmed_at:"2026-12-16T12:00:00Z"}}})}},addEventListener(){},location:{search:""}},
   fetch:async()=>json({environment:"test",checkoutReady:true,pricingVersion:catalog.pricingVersion,monthlyCents:{basic:699,plus:1199},...status}),
   URL,URLSearchParams,AbortSignal
  };
  runInNewContext(source,context);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(buttons.slice(0,3).map(b=>b.hidden),status.expected,status.billingState);
  if(status.billingState==="payment_recovery")assert.match(target.children[0].children[3].textContent,/payment attention/);
 }
});

test("all billing actions require a verified email, non-anonymous authenticated user before database access",async()=>{
 const base={id:uid,email:"synthetic@example.invalid",email_confirmed_at:"2026-12-16T12:00:00Z",role:"authenticated",is_anonymous:false};
 for(const authUser of [{...base,is_anonymous:true},{...base,email_confirmed_at:null},{...base,email_confirmed_at:"not-date"},{...base,role:"anon"},{...base,id:"11111111-111111111111111111111111111"},{...base,email:""}]){
  const f=billingFixture({authUser});
  for(const action of [{action:"status"},order,{action:"portal"}])assert.equal((await f.request(action)).status,401);
  assert.ok(f.calls.every(c=>c.path==="/auth/v1/user"));
 }
});

test("Family checkout requires two server flags and an installed sandbox state RPC",async()=>{
 for(const opts of [{featureEnv:{}},{featureEnv:{MONEY_REBOOT_TEST_FAMILY_ENABLED:"true"}},{featureEnv:familyEnv,familyRpcReady:false}]){
  const f=billingFixture({local:null,...opts});
  assert.equal((await f.request(familyOrder)).status,503);
  assert.ok(!f.calls.some(c=>c.path.includes("reserve_checkout")||c.path==="/v1/checkout/sessions"));
 }
 const f=billingFixture({local:null,featureEnv:familyEnv});
 const status=await(await f.request({action:"status"})).json();assert.equal(status.familyCheckoutReady,true);assert.equal(status.familyMonthlyCents,299);
 assert.equal((await f.request({...familyOrder,expectedCents:699})).status,409);
 assert.equal((await f.request(familyOrder)).status,200);
 const params=new URLSearchParams(f.calls.find(c=>c.path==="/v1/checkout/sessions").body);
 assert.equal(params.get("line_items[0][price]"),price.id);assert.equal(params.get("line_items[1][price]"),familyPrice.id);assert.equal(params.get("line_items[1][quantity]"),"1");
 assert.equal(params.get("subscription_data[metadata][money_reboot_family_pack]"),"true");
});
test("Family checkout refuses altered price and never creates a second subscription for existing users",async()=>{
 const f=billingFixture({local:null,featureEnv:familyEnv,familyPriceOverride:{...familyPrice,unit_amount:399}});
 assert.equal((await f.request(familyOrder)).status,503);assert.ok(!f.calls.some(c=>c.path==="/v1/checkout/sessions"));
 const active=billingFixture({local:member("active"),subscriptions:list([stripeSub("active")]),featureEnv:familyEnv});
 assert.equal((await active.request(familyOrder)).status,409);assert.ok(!active.calls.some(c=>c.path==="/v1/checkout/sessions"));
});
function addFamily(f){
 const {state:s}=f,fi={id:"si_family",price:{...familyPrice},quantity:1,current_period_start:s.item.current_period_start,current_period_end:s.item.current_period_end};
 s.sub.metadata.money_reboot_family_pack="true";s.sub.items.data.push(fi);s.invoice.lines.data.push({subscription_item:fi.id,price:fi.price.id,proration:false,quantity:1,amount:299,period:{start:fi.current_period_start,end:fi.current_period_end}});
 s.invoice.amount_paid=998;s.payments.data[0].amount_paid=998;s.charges.data[0].amount_captured=998;
}
test("two-item webhook uses atomic Family CAS only with explicit sandbox flag",async()=>{
 const off=webhookFixture();addFamily(off);assert.equal((await off.deliver()).status,200);assert.equal(off.applied.length,0);
 const f=webhookFixture(familyEnv);addFamily(f);assert.equal((await f.deliver()).status,200);assert.equal(f.applied.at(-1).p_status,"active");assert.equal(f.applied.at(-1).p_family_eligible,true);assert.ok(f.calls.some(c=>c.includes("money_reboot_apply_family_test_event")));
 f.state.charges.data[0].amount_refunded=299;await f.deliver();assert.equal(f.applied.at(-1).p_status,"active");assert.equal(f.applied.at(-1).p_family_eligible,false);
 f.state.charges.data[0].amount_refunded=998;await f.deliver();assert.equal(f.applied.at(-1).p_status,"inactive");assert.equal(f.applied.at(-1).p_family_eligible,false);
});
test("modern scheduled Plus-to-Basic Family renewal declines, recovers the same invoice, and ignores stale event order",async()=>{
 const f=webhookFixture(familyEnv);addFamily(f);
 const {state:s,applied}=f,plus={...price,id:catalog.plans.plus.priceId,product:catalog.plans.plus.productId,unit_amount:1199};
 const firstInvoice="in_paid_plus_prior",renewedInvoice="in_failed_then_recovered";
 // Actual Endive object graph: nested invoice subscription/line pricing fields.
 const invoiceEvent=id=>({id,parent:{type:"subscription_details",subscription_details:{subscription:subID}}});
 function modernLines(){
  s.invoice.lines=list(s.sub.items.data.map(item=>({
   parent:{type:"subscription_item_details",subscription_item_details:{subscription:subID,subscription_item:item.id,proration:false}},
   pricing:{type:"price_details",price_details:{price:item.price.id}},quantity:1,amount:item.price.unit_amount,
   period:{start:item.current_period_start,end:item.current_period_end}
  })));
 }
 s.item.price=plus;s.sub.metadata.money_reboot_plan="plus";s.invoice.id=firstInvoice;delete s.invoice.subscription;
 s.invoice.parent=invoiceEvent(firstInvoice).parent;s.invoice.amount_paid=1498;s.payments.data[0].invoice=firstInvoice;s.payments.data[0].amount_paid=1498;s.charges.data[0].amount_captured=1498;modernLines();
 assert.equal((await f.deliver("invoice.paid",invoiceEvent(firstInvoice))).status,200);
 assert.equal(applied.at(-1).p_plan,"plus");assert.equal(applied.at(-1).p_status,"active");assert.equal(applied.at(-1).p_family_eligible,true);
 // Plan metadata and items move immediately, but failed payment cannot grant a new term.
 s.item.price=price;s.sub.metadata.money_reboot_plan="basic";s.sub.status="past_due";
 s.invoice.id=renewedInvoice;s.invoice.status="open";s.invoice.amount_paid=0;s.invoice.amount_remaining=998;s.invoice.billing_reason="subscription_cycle";
 s.payments.data[0].invoice=renewedInvoice;s.payments.data[0].amount_paid=0;s.payments.data[0].status="open";
 s.charges.data[0].paid=false;s.charges.data[0].captured=false;s.charges.data[0].status="failed";s.charges.data[0].amount_captured=0;modernLines();
 assert.equal((await f.deliver("invoice.payment_failed",invoiceEvent(renewedInvoice))).status,200);
 assert.equal(applied.at(-1).p_plan,"basic");assert.equal(applied.at(-1).p_status,"past_due");assert.equal(applied.at(-1).p_family_eligible,false);
 // A delayed prior paid event re-fetches current Stripe state instead of granting Plus.
 assert.equal((await f.deliver("invoice.paid",invoiceEvent(firstInvoice))).status,200);
 assert.equal(applied.at(-1).p_status,"past_due");assert.equal(applied.at(-1).p_family_eligible,false);
 s.sub.status="active";s.invoice.status="paid";s.invoice.amount_paid=998;s.invoice.amount_remaining=0;
 s.payments.data[0].amount_paid=998;s.payments.data[0].status="paid";
 const originalFailed={...s.charges.data[0]},successful={...originalFailed,id:"ch_recovered",paid:true,captured:true,status:"succeeded",amount_captured:998};
 s.charges=list([originalFailed,successful]);
 assert.equal((await f.deliver("invoice.paid",invoiceEvent(renewedInvoice))).status,200);
 assert.equal(applied.at(-1).p_plan,"basic");assert.equal(applied.at(-1).p_status,"active");assert.equal(applied.at(-1).p_family_eligible,true);
 // Delayed failure event after recovery cannot revoke a now-paid current invoice.
 assert.equal((await f.deliver("invoice.payment_failed",invoiceEvent(renewedInvoice))).status,200);
 assert.equal(applied.at(-1).p_status,"active");assert.equal(applied.at(-1).p_family_eligible,true);
});
test("removing Family or receiving a base-only invoice never grants Family access",async()=>{
 const f=webhookFixture(familyEnv);addFamily(f);f.state.invoice.lines.data.pop();f.state.invoice.amount_paid=699;f.state.payments.data[0].amount_paid=699;f.state.charges.data[0].amount_captured=699;
 await f.deliver();assert.equal(f.applied.at(-1).p_status,"active");assert.equal(f.applied.at(-1).p_family_eligible,false);
 f.state.sub.items.data.pop();await f.deliver();assert.equal(f.applied.at(-1).p_status,"active");assert.equal(f.applied.at(-1).p_family_eligible,false);
});

test("reserved sessions resume only if exact Basic/Family cart matches; no second checkout",async()=>{
 const previous=recoveryHold(),stripeSession=recoverySession(previous);
 for(const [lineItems,request,expected] of [[[price],familyOrder,409],[[price,familyPrice],order,409],[[price,familyPrice],familyOrder,200]]){
  const f=billingFixture({local:null,featureEnv:familyEnv,denyReserve:true,previous,previousStripe:{...stripeSession,line_items:list(lineItems.map(p=>({price:p,quantity:1})))}});
  assert.equal((await f.request(request)).status,expected);assert.ok(!f.calls.some(c=>c.path==="/v1/checkout/sessions"));
 }
});

test("unknown or malformed optional item clears Family while a verified base remains paid",async()=>{
 const f=webhookFixture(familyEnv);addFamily(f);await f.deliver();assert.equal(f.applied.at(-1).p_family_eligible,true);
 f.state.sub.items.data[1].price={...familyPrice,id:"price_other"};await f.deliver();assert.equal(f.applied.at(-1).p_status,"active");assert.equal(f.applied.at(-1).p_family_eligible,false);
});
test("duplicate Stripe charge entries cannot double-count captured money",async()=>{
 const f=webhookFixture();f.state.charges.data.push(f.state.charges.data[0]);assert.equal((await f.deliver()).status,500);assert.equal(f.applied.length,0);
});

test("Family Pack checkout is limited to one configured QA identity; absent or wrong ID fails closed",async()=>{
 for(const qa of ["",other,"not-a-uuid"]){
  const f=billingFixture({local:null,featureEnv:{...familyEnv,MONEY_REBOOT_TEST_FAMILY_QA_USER_ID:qa}});
  const state=await(await f.request({action:"status"})).json();assert.equal(state.familyCheckoutReady,false);
  assert.equal((await f.request(familyOrder)).status,503);
  assert.equal(f.calls.some(c=>c.path.includes("reserve_checkout")||c.path==="/v1/checkout/sessions"),false);
 }
});
test("Family webhook rejects non-allowlisted mixed subscription and still processes base-only events",async()=>{
 const f=webhookFixture({...familyEnv,MONEY_REBOOT_TEST_FAMILY_QA_USER_ID:other});
 assert.equal((await f.deliver()).status,200);assert.equal(f.applied.at(-1).p_family_eligible,undefined);
 const before=f.applied.length;addFamily(f);
 assert.equal((await f.deliver()).status,200);assert.equal(f.applied.length,before);
});
test("Family webhook continues processing an allowlisted account when new Family purchases are switched off",async()=>{
 const f=webhookFixture({...familyEnv,MONEY_REBOOT_TEST_FAMILY_ENABLED:"false"});addFamily(f);
 assert.equal((await f.deliver()).status,200);assert.equal(f.applied.at(-1).p_family_eligible,true);
});

const freshCompletedHold=()=>({plan:"basic",session_id:"cs_test_completed",created_at:new Date(Date.now()-60000).toISOString(),expires_at:new Date(Date.now()+1800000).toISOString()});
const completedSession={id:"cs_test_completed",mode:"subscription",status:"complete",livemode:false,client_reference_id:uid,customer,subscription:subID};
test("matching completed hold for a canceled subscription can be safely released for a new checkout",async()=>{
 const previous=freshCompletedHold(),f=billingFixture({local:member("canceled"),subscriptions:list([stripeSub("canceled")]),previous,previousStripe:completedSession,strictPriorHold:true});
 assert.equal((await f.request(order)).status,200);
 const patch=f.calls.find(c=>c.method==="PATCH"),query=new URLSearchParams(patch.query);
 assert.equal(query.get("session_id"),"eq."+previous.session_id);
 assert.equal(query.get("created_at"),"eq."+previous.created_at);
 assert.equal(query.get("expires_at"),"eq."+previous.expires_at);
 assert.deepEqual(JSON.parse(patch.body),{expires_at:new Date(0).toISOString()});
 assert.ok(f.calls.findIndex(c=>c.method==="PATCH")<f.calls.findIndex(c=>c.path.includes("reserve_checkout")));
 assert.equal(f.calls.filter(c=>c.path==="/v1/checkout/sessions").length,1);
});
test("open or cross-account, customer, subscription, or mode mismatches do not release a completed hold",async()=>{
 for(const change of [{status:"open"},{status:"expired"},{client_reference_id:other},{customer:"cus_other"},{subscription:"sub_other"},{id:"cs_test_other"},{mode:"payment"},{livemode:true}]){
  const previous=freshCompletedHold(),f=billingFixture({local:member("canceled"),subscriptions:list([stripeSub("canceled")]),previous,previousStripe:{...completedSession,...change},strictPriorHold:true});
  assert.notEqual((await f.request(order)).status,200);
  assert.equal(f.calls.filter(c=>c.method==="PATCH").length,0);
  assert.equal(f.calls.filter(c=>c.path==="/v1/checkout/sessions").length,0);
 }
});
test("uncertain current state and reservation CAS failure never create a replacement checkout",async()=>{
 for(const opts of [{local:member("inactive")},{local:member("active")},{subscriptions:list([stripeSub("canceled"),{...stripeSub("active"),id:"sub_other"}])},{changedReservation:true}]){
  const f=billingFixture({local:member("canceled"),subscriptions:list([stripeSub("canceled")]),previous:freshCompletedHold(),previousStripe:completedSession,strictPriorHold:true,...opts});
  assert.notEqual((await f.request(order)).status,200);
  assert.equal(f.calls.filter(c=>c.path==="/v1/checkout/sessions").length,0);
  if(opts.changedReservation)assert.equal(f.calls.filter(c=>c.path.includes("reserve_checkout")).length,0);
 }
});

test("membership summary is read-only and shows existing Family even with new checkout disabled",async()=>{
 const base={local:member("active"),subscriptions:list([{...stripeSub("active"),cancel_at_period_end:true}]),featureEnv:{...familyEnv,MONEY_REBOOT_TEST_FAMILY_ENABLED:"false"},familyEligible:true};
 const f=billingFixture(base);
 const response=await(await f.request({action:"status",userId:other})).json();
 assert.equal(response.familyMembership,true);
 assert.equal(response.cancellationScheduled,true);
 assert.equal(response.familyCheckoutReady,false);
 assert.equal(response.canStartCheckout,false);
 assert.equal(response.expiresAt,base.local.current_period_end);
 assert.equal(response.checkoutSetupIssue,undefined);
 const lookup=f.calls.find(c=>c.path.includes("money_reboot_family_test_eligible"));
 assert.deepEqual(JSON.parse(lookup.body),{p_user_id:uid});
 assert.ok(!f.calls.some(c=>c.path.includes("reserve_checkout")||c.path==="/v1/checkout/sessions"));
 for(const overrides of [{featureEnv:{}},{familyRpcReady:false},{local:member("past_due")},{featureEnv:{...familyEnv,MONEY_REBOOT_TEST_FAMILY_QA_USER_ID:other}},{subscriptions:list([{...stripeSub("active"),metadata:{money_reboot_user_id:other}}])}]){
  const g=billingFixture({...base,...overrides});
  const status=await(await g.request({action:"status"})).json();
  assert.equal(status.familyMembership,null);
  assert.notEqual(status.familyMembership,true);
 }
});

test("revoked or unverifiable sessions cannot access billing or create hosted sessions",async()=>{
 for(const [options,code] of [[{sessionValid:false},401],[{sessionRpcReady:false},503]]){
  const f=billingFixture(options);
  for(const action of [{action:"status"},order,{action:"portal"}])assert.equal((await f.request(action)).status,code);
  assert.ok(f.calls.every(c=>c.path==="/auth/v1/user"||c.path==="/rest/v1/rpc/money_reboot_has_current_session"));
 }
});

test("closure request disables new checkout but preserves existing membership and portal",async()=>{
 const newAccount=billingFixture({local:null,closurePending:true});
 const status=await(await newAccount.request({action:"status"})).json();assert.equal(status.closurePending,true);assert.equal(status.canStartCheckout,false);
 assert.equal((await newAccount.request(order)).status,409);
 assert.ok(!newAccount.calls.some(c=>c.path.includes("reserve_checkout")||c.path==="/v1/checkout/sessions"));
 const active=billingFixture({local:member("active"),subscriptions:list([stripeSub("active")]),closurePending:true});
 const activeStatus=await(await active.request({action:"status"})).json();assert.equal(activeStatus.membership,"basic");assert.equal(activeStatus.canOpenPortal,true);assert.equal((await active.request({action:"portal"})).status,200);
 const unknown=billingFixture({local:null,closureLookupReady:false});
 assert.equal((await unknown.request(order)).status,503);assert.ok(!unknown.calls.some(c=>c.path.startsWith("/v1/")));
});


const recoveryHold=()=>({plan:"basic",session_id:"cs_test_resume",created_at:new Date(Date.now()-60000).toISOString(),expires_at:new Date(Date.now()+30*60000).toISOString()});
const recoverySession=(hold,items=[price])=>({id:hold.session_id,livemode:false,client_reference_id:uid,mode:"subscription",
 status:"open",payment_status:"unpaid",subscription:null,customer:null,expires_at:Math.floor(Date.parse(hold.expires_at)/1000)-180,
 url:"https://checkout.stripe.com/c/pay/cs_test_resume",line_items:list(items.map(p=>({price:p,quantity:1})))});
const resumeBody=(s,family=false)=>({action:"resume",plan:"basic",familyPack:family,pricingVersion:catalog.pricingVersion,expectedCents:family?998:699,expiresAt:s.expires_at});
const noPurchase=f=>assert.ok(f.calls.every(c=>!c.path.includes("reserve_checkout")&&c.path!=="/v1/checkout/sessions"&&c.method!=="PATCH"));
test("read-only status permits only the exact existing open checkout; resume never creates or updates a session",async()=>{
 for(const family of [false,true]){
  const hold=recoveryHold(),remote=recoverySession(hold,family?[price,familyPrice]:[price]);
  const f=billingFixture({local:null,previous:hold,previousStripe:remote,featureEnv:family? familyEnv:{}});
  const status=await(await f.request({action:"status"})).json();
  assert.equal(status.billingState,"checkout_open");assert.equal(status.canStartCheckout,false);assert.equal(status.canResumeCheckout,true);
  assert.deepEqual(status.pendingCheckout,{plan:"basic",familyPack:family,monthlyCents:family?998:699,expiresAt:remote.expires_at});
  assert.equal(status.membership,"none");assert.doesNotMatch(JSON.stringify(status),/cs_test_|checkout.stripe.com/);
  const resume=await f.request(resumeBody(remote,family));assert.equal(resume.status,200);
  assert.deepEqual(await resume.json(),{environment:"test",url:remote.url});
  assert.ok(f.calls.filter(c=>c.path==="/auth/v1/user").length>=4);noPurchase(f);
 }
});
test("pending, completed and expired reservations prevent misleading new checkout offers",async()=>{
 const hold=recoveryHold(),remote=recoverySession(hold);
 const past={...hold,expires_at:new Date(Date.now()-1000).toISOString()};
 for(const [previous,previousStripe,expected,canStart] of [
  [{...hold,session_id:null},null,"checkout_pending",false],
  [{...past,session_id:null},null,"review_required",false],
  [{...hold,session_id:null,expires_at:new Date(0).toISOString()},null,"new",true],
  [hold,{...remote,status:"complete",subscription:subID,payment_status:"paid"},"sync_pending",false],
  [past,{...remote,status:"complete",subscription:subID,payment_status:"paid"},"sync_pending",false],
  [hold,{...remote,status:"expired"},"checkout_pending",false],
  [past,{...remote,status:"expired"},"new",true],
  [past,remote,"review_required",false]
 ]){
  const f=billingFixture({local:null,previous,previousStripe});
  const status=await(await f.request({action:"status"})).json();
  assert.equal(status.billingState,expected);assert.equal(status.canStartCheckout,canStart);assert.notEqual(status.canResumeCheckout,true);
  assert.notEqual((await f.request(resumeBody(remote))).status,200);noPurchase(f);
 }
});
test("resume rejects altered owner, price, expiry, session ID, currency, incomplete cart, unapproved Family and unsafe URL",async()=>{
 const hold=recoveryHold(),remote=recoverySession(hold);
 for(const variation of [
  {id:"cs_test_other"},{client_reference_id:other},{livemode:true},{mode:"payment"},
  {status:"complete"},{payment_status:"paid"},{subscription:subID},
  {expires_at:clock()-1},{expires_at:clock()+3600},
  {url:"https://checkout.stripe.com.evil.invalid/c/pay/mock"},
  {url:"https://name@checkout.stripe.com/c/pay/mock"},
  {line_items:{has_more:true,data:remote.line_items.data}},
  {line_items:list([{price:{...price,unit_amount:999},quantity:1}])},
  {line_items:list([{price,quantity:2}])},
  {line_items:list([{price,quantity:1},{price:familyPrice,quantity:1}])}
 ]){
  const f=billingFixture({local:null,previous:hold,previousStripe:{...remote,...variation}});
  const info=await(await f.request({action:"status"})).json();
  assert.equal(info.canStartCheckout,false);assert.notEqual(info.canResumeCheckout,true);
  assert.notEqual((await f.request(resumeBody(remote))).status,200);noPurchase(f);
 }
 for(const patch of [{expiresAt:remote.expires_at+1},{expectedCents:999},{familyPack:true},{plan:"plus"},{extra:"unknown"}]){
  const f=billingFixture({local:null,previous:hold,previousStripe:remote});
  assert.notEqual((await f.request({...resumeBody(remote),...patch})).status,200);noPurchase(f);
 }
});
test("known completed canceled subscription remains eligible but no prior session can resume",async()=>{
 const previous=freshCompletedHold(),f=billingFixture({local:member("canceled"),subscriptions:list([stripeSub("canceled")]),previous,previousStripe:completedSession,strictPriorHold:true});
 const status=await(await f.request({action:"status"})).json();
 assert.equal(status.billingState,"ended");assert.equal(status.canStartCheckout,true);assert.notEqual(status.canResumeCheckout,true);noPurchase(f);
});
test("closure and revoked-session boundaries deny resume",async()=>{
 const hold=recoveryHold(),remote=recoverySession(hold);
 for(const config of [{closurePending:true},{sessionValid:false},{sessionRpcReady:false}]){
  const f=billingFixture({local:null,previous:hold,previousStripe:remote,...config});
  assert.notEqual((await f.request(resumeBody(remote))).status,200);noPurchase(f);
 }
});

test("resume rechecks session, closure, reservation generation and membership after provider IO",async()=>{
 const hold=recoveryHold(),remote=recoverySession(hold);
 for(const config of [{resumeSessionAfter:false},{resumeClosureAfter:true},{resumeHoldAfter:{...hold,session_id:"cs_test_replaced"}},{resumeHoldAfter:null},{resumeMembershipAfter:member("active")}]){
  const f=billingFixture({local:null,previous:hold,previousStripe:remote,...config});
  assert.notEqual((await f.request(resumeBody(remote))).status,200);noPurchase(f);
 }
});


const modernKeys={SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:"sb_publishable_synthetic"}),
 SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_synthetic"})};
test("modern billing keys keep the real user bearer and never send a secret as bearer",async()=>{
 const f=billingFixture({featureEnv:modernKeys,local:member("active"),subscriptions:list([stripeSub("active")])});
 const r=await f.request({action:"status"});assert.equal(r.status,200);
 const state=await r.json();assert.equal(state.membership,"basic");assert.equal(state.canStartCheckout,false);
 const db=f.calls.filter(c=>c.path.startsWith("/rest/v1/")&&!c.path.includes("has_current_session"));
 assert.ok(db.length>0);for(const c of db){assert.equal(c.key,"sb_secret_synthetic");assert.equal(c.auth,undefined);}
 for(const c of f.calls.filter(c=>c.path==="/auth/v1/user"||c.path.includes("has_current_session"))){
  assert.equal(c.key,"sb_publishable_synthetic");assert.equal(c.auth,"Bearer mock");
 }
 const legacy=billingFixture({local:member("active"),subscriptions:list([stripeSub("active")])});
 assert.equal((await legacy.request({action:"status"})).status,200);
 for(const c of legacy.calls.filter(c=>c.path.startsWith("/rest/v1/")&&!c.path.includes("has_current_session"))){assert.equal(c.key,"mock");assert.equal(c.auth,"Bearer mock");}
});
test("signed webhook reconciliation uses modern secret apikey only",async()=>{
 const f=webhookFixture(modernKeys);assert.equal((await f.deliver()).status,200);assert.equal(f.applied.length,1);
 const db=f.headers.filter(c=>c.path.startsWith("/rest/v1/"));assert.ok(db.length>=2);
 for(const c of db){assert.equal(c.key,"sb_secret_synthetic");assert.equal(c.auth,undefined);}
 const legacy=webhookFixture();assert.equal((await legacy.deliver()).status,200);
 for(const c of legacy.headers.filter(c=>c.path.startsWith("/rest/v1/"))){assert.equal(c.key,"mock");assert.equal(c.auth,"Bearer mock");}
});
test("bad modern key configuration fails closed without falling back or attempting new checkout",async()=>{
 for(const value of ["", "{}", "not-json", JSON.stringify({default:"sb_publishable_wrong"}),JSON.stringify({default:"sb_secret_"})]){
  const f=billingFixture({featureEnv:{...modernKeys,SUPABASE_SECRET_KEYS:value},local:null});
  // Status must not advertise availability or create a checkout when the service key is unavailable.
  assert.notEqual((await f.request(order)).status,200);assert.equal(f.calls.some(c=>c.path==="/v1/checkout/sessions"),false);
  const w=webhookFixture({...modernKeys,SUPABASE_SECRET_KEYS:value});assert.equal((await w.deliver()).status,503);assert.equal(w.applied.length,0);assert.equal(w.calls.length,0);
 }
 for(const value of ["{}",JSON.stringify({default:"sb_secret_wrong"}),"invalid"]){
  const f=billingFixture({featureEnv:{...modernKeys,SUPABASE_PUBLISHABLE_KEYS:value}});
  assert.equal((await f.request({action:"status"})).status,401);assert.equal(f.calls.length,0);
 }
});

test("legacy checkout click reuses only the exact verified open session; valid retry is read-only",async()=>{
 const hold=recoveryHold(),remote=recoverySession(hold);
 const f=billingFixture({local:null,previous:hold,previousStripe:remote});
 const result=await f.request(order);assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{environment:"test",url:remote.url});noPurchase(f);
 for(const patch of [{id:"cs_test_different"},{status:"open",payment_status:"paid"},{subscription:subID},
  {expires_at:clock()-1},{expires_at:clock()+3600},{url:"https://checkout.stripe.com/c/pay/cs_test_different"},
  {url:"https://checkout.stripe.com.evil.invalid/c/pay/cs_test_resume"},{url:"https://username@checkout.stripe.com/c/pay/cs_test_resume"},
  {client_reference_id:other},{line_items:{has_more:true,data:remote.line_items.data}}]){
  const g=billingFixture({local:null,previous:hold,previousStripe:{...remote,...patch}});
  const res=await g.request(order);assert.equal(res.status,409);assert.equal((await res.json()).url,undefined);noPurchase(g);
 }
 for(const cfg of [{resumeSessionAfter:false},{resumeClosureAfter:true},{resumeMembershipAfter:member("active")},
  {resumeHoldAfter:null},{resumeHoldAfter:{...hold,created_at:new Date().toISOString()}}]){
  const g=billingFixture({local:null,previous:hold,previousStripe:remote,...cfg});
  assert.notEqual((await g.request(order)).status,200);noPurchase(g);
 }
});

test("a losing concurrent checkout may only resume the winner using identical checks",async()=>{
 const winner=recoveryHold(),remote=recoverySession(winner);
 // No initial hold. Another process wins the atomic reservation, so the
 // losing request sees a new exact hold after the claim failed.
 for(const [patch,status] of [[{},200],[{id:"cs_test_other"},409],[{payment_status:"paid"},409],[{url:"https://checkout.stripe.com/c/pay/cs_test_other"},409]]){
  const f=billingFixture({local:null,denyReserve:true,winnerAfterReserve:winner,previousStripe:{...remote,...patch}});
  const res=await f.request(order);assert.equal(res.status,status);
  const data=await res.json();
  assert.equal(data.url,status===200?remote.url:undefined);
  assert.equal(f.calls.filter(c=>c.path.includes("reserve_checkout")).length,1);
  assert.equal(f.calls.filter(c=>c.path==="/v1/checkout/sessions").length,0);
  assert.equal(f.calls.filter(c=>c.method==="PATCH").length,0);
 }
});
test("new checkout rechecks signed session, membership and reservation after price verification; no Stripe write on stale preflight",async()=>{
 for(const cfg of [{sessionAfterPrice:false},{memberAfterPrice:member("active")},
  {holdAfterPrice:{...recoveryHold(),session_id:"cs_test_other"}}]){
  const f=billingFixture({local:null,...cfg});
  const res=await f.request(order);assert.notEqual(res.status,200);
  assert.equal(f.calls.some(c=>c.path==="/v1/checkout/sessions"),false);
  const release=f.calls.find(c=>c.method==="PATCH");
  if(release){const q=new URLSearchParams(release.query);assert.equal(q.get("session_id"),"is.null");assert.match(q.get("expires_at"),/^eq\./);}
 }
});

test("sandbox accepts both Stripe checkout paths only for the bound test session",async()=>{
 for(const [path,status] of [['c/pay/cs_test_synthetic',200],['g/pay/cs_test_synthetic',200],
   ['g/pay/cs_test_other',409],['g/pay/cs_live_synthetic',409],['unknown/pay/cs_test_synthetic',409]]){
  const url='https://checkout.stripe.com/'+path+'#fragment';
  const f=billingFixture({local:null,checkoutResponsePatch:{url}});
  const res=await f.request(order);
  assert.equal(res.status,status);
  assert.equal((await res.json()).url,status===200?url:undefined);
 }
});

test("late revocation, closure, membership change and unsafe redirect withhold checkout URL but retain exact known provider session",async()=>{
 for(const cfg of [{sessionAfterCreate:false},{closureAfterCreate:true},{memberAfterCreate:member("active")},
  {checkoutResponsePatch:{url:"https://checkout.stripe.com/c/pay/cs_test_other"}},
  {checkoutResponsePatch:{url:"https://checkout.stripe.com@evil.invalid/c/pay/cs_test_synthetic"}}]){
  const f=billingFixture({local:null,...cfg});
  const result=await f.request(order);assert.equal(result.status,409);assert.equal((await result.json()).url,undefined);
  assert.equal(f.calls.filter(c=>c.path==="/v1/checkout/sessions").length,1);
  const patches=f.calls.filter(c=>c.method==="PATCH");assert.equal(patches.length,1);
  assert.deepEqual(JSON.parse(patches[0].body),{session_id:"cs_test_synthetic"});
 }
 for(const patch of [{livemode:true},{client_reference_id:other},{payment_status:"paid"},{subscription:subID},{customer:"not-a-customer"}]){
  const f=billingFixture({local:null,checkoutResponsePatch:patch});
  const result=await f.request(order);assert.equal(result.status,503);
  assert.equal((await result.json()).url,undefined);
  // Unknown/inconsistent provider response: retain original ambiguous hold,
  // never mark it preflight-released.
  assert.equal(f.calls.filter(c=>c.method==="PATCH").length,0);
 }
});

test("payment recovery portal verifies exact Stripe session, customer and config, and denies late auth or account changes",async()=>{
 const f=billingFixture({closurePending:true});
 assert.equal((await f.request({action:"portal"})).status,200);
 for(const patch of [{livemode:true},{livemode:null},{id:"other"},{customer:"cus_other"},{configuration:"bpc_other"},
  {return_url:"https://evil.invalid"},{url:"https://billing.stripe.com.evil.invalid/p/session"},{url:"https://billing.stripe.com/not-a-portal"}]){
  const g=billingFixture({portalResponsePatch:patch});
  const result=await g.request({action:"portal"});assert.equal(result.status,503);assert.equal((await result.json()).url,undefined);
 }
 for(const cfg of [{sessionAfterPortal:false},{memberAfterPortal:member("active")}]){
  const g=billingFixture(cfg);const result=await g.request({action:"portal"});
  assert.equal(result.status,409);assert.equal((await result.json()).url,undefined);
 }
});

test("billing provider, auth and database HTTP calls reject redirects, use deadlines and never cache",async()=>{
 const f=billingFixture({local:null});
 assert.equal((await f.request(order)).status,200);
 assert.ok(f.calls.every(c=>c.redirect==="error"&&c.cache==="no-store"&&c.signal instanceof AbortSignal));
});
