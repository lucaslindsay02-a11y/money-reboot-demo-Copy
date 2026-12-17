import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {webcrypto,createHmac} from "node:crypto";
import {STRIPE_SANDBOX_CATALOG as catalog,LEGACY_SANDBOX_PRICES,matchesSandboxBasePrice} from "../billing/stripe_sandbox_catalog.mjs";
import {FAMILY_PACK_SANDBOX,buildFamilyPackSandboxCheckout,eligibleSandboxFamilyPack} from "../billing/family_pack_contract.mjs";
import {proposeFamilyPackAtRenewal} from "../billing/family_pack_renewal.mjs";

const uid="11111111-1111-4111-8111-111111111111";
const origin="https://money-reboot-demo.onrender.com";
const price=p=>({id:p.priceId,product:p.productId,active:true,livemode:false,currency:"usd",unit_amount:p.amountCents,billing_scheme:"per_unit",tax_behavior:"exclusive",recurring:{interval:"month",interval_count:1,usage_type:"licensed"}});
const now=()=>Math.floor(Date.now()/1000);
const env={SUPABASE_URL:"https://mock.example",SUPABASE_ANON_KEY:"mock",SUPABASE_SERVICE_ROLE_KEY:"mock",MONEY_REBOOT_TEST_CHECKOUT_ENABLED:"true",MONEY_REBOOT_TEST_WEBHOOK_ENABLED:"true",MONEY_REBOOT_STRIPE_TEST_KEY:"sk_test_synthetic",MONEY_REBOOT_STRIPE_TEST_WEBHOOK_SECRET:"whsec_synthetic"};
const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status});
function loadHandler(slug,fetch){
 let handler;
 const source=readFileSync(new URL("../supabase/functions/"+slug+"/index.js",import.meta.url),"utf8");
 runInNewContext(source,{Deno:{env:{get:name=>env[name]},serve:fn=>{handler=fn;}},fetch,Response,Request,URL,URLSearchParams,TextEncoder,TextDecoder,AbortSignal,crypto:webcrypto,console:{error(){}}});
 return handler;
}
function billingMock({pendingPrice,failOnCreate=false,plan="basic"}={}){
 const calls=[];
 let reserved=!!pendingPrice;
 const hold={plan,session_id:pendingPrice?"cs_test_legacy":null,created_at:new Date().toISOString(),expires_at:new Date(Date.now()+35*60000).toISOString()};
 const handler=loadHandler("money-reboot-billing",async(url,opts={})=>{
  const u=new URL(url),path=u.pathname;
  calls.push({path,query:u.search,method:opts.method,body:opts.body});
  if(path==="/auth/v1/user")return json({id:uid,email:"synthetic@example.invalid",email_confirmed_at:"2026-12-16T12:00:00Z",role:"authenticated",is_anonymous:false});
  if(path==="/rest/v1/rpc/money_reboot_has_current_session"){assert.equal(opts.headers.Authorization,"Bearer mock");return json(true);}
  if(path==="/rest/v1/money_reboot_deletion_requests")return json([]);
  if(path==="/rest/v1/money_reboot_memberships")return json([]);
  if(path==="/rest/v1/rpc/money_reboot_reserve_checkout"){if(reserved)return json(false);reserved=true;return json(true);}
  if(path==="/rest/v1/money_reboot_checkout_reservations"){
   if(opts.method==="PATCH"){
    assert.equal(reserved,true);
    assert.equal(u.searchParams.get("created_at"),"eq."+hold.created_at);
    assert.equal(u.searchParams.get("plan"),"eq."+hold.plan);
    assert.equal(u.searchParams.get("expires_at"),"eq."+hold.expires_at);
    assert.equal(u.searchParams.get("session_id"),"is.null");
    Object.assign(hold,JSON.parse(opts.body));
   }
   return json(reserved?[hold]:[]);
  }
  if(path==="/v1/checkout/sessions/cs_test_legacy")return json({id:hold.session_id,livemode:false,status:"open",client_reference_id:uid,mode:"subscription",payment_status:"unpaid",subscription:null,customer:null,expires_at:Math.floor(Date.parse(hold.expires_at)/1000)-180,url:"https://checkout.stripe.com/c/pay/cs_test_legacy",line_items:{has_more:false,data:[{quantity:1,price:pendingPrice}]}});
  if(path.startsWith("/v1/prices/")){const found=Object.values(catalog.plans).find(p=>path.endsWith(p.priceId));return json(price(found));}
  if(path==="/v1/checkout/sessions"){
   if(failOnCreate)throw Error("simulated lost response");
   return json({id:"cs_test_synthetic",livemode:false,client_reference_id:uid,mode:"subscription",status:"open",payment_status:"unpaid",subscription:null,customer:null,expires_at:Number(new URLSearchParams(opts.body).get("expires_at")),url:"https://checkout.stripe.com/c/pay/cs_test_synthetic"});
  }
  throw Error("Unexpected mock request "+path);
 });
 const request=body=>handler(new Request(origin+"/",{method:"POST",headers:{origin,authorization:"Bearer mock"},body:JSON.stringify(body)}));
 return {calls,request};
}
const order={action:"checkout",plan:"basic",pricingVersion:catalog.pricingVersion,expectedCents:699};
test("server advertises new sandbox amounts and new checkout sends exactly the approved price",async()=>{
 const {calls,request}=billingMock();
 const status=await(await request({action:"status"})).json();
 assert.equal(status.pricingVersion,catalog.pricingVersion);
 assert.deepEqual(status.monthlyCents,{basic:699,plus:1199});
 for(const plan of ["basic","plus"]){
  const mock=billingMock({plan}), result=await mock.request({...order,plan,expectedCents:catalog.plans[plan].amountCents});
  assert.equal(result.status,200);
  const create=mock.calls.find(c=>c.path==="/v1/checkout/sessions");
  const params=new URLSearchParams(create.body);
  assert.equal(params.get("line_items[0][price]"),catalog.plans[plan].priceId);
  assert.equal(params.get("line_items[0][quantity]"),"1");
 }
 assert.equal(calls.some(c=>c.path.startsWith("/v1/")),false);
});
test("stale and misleading checkout requests fail before reserving or contacting Stripe",async()=>{
 for(const body of [{action:"checkout",plan:"basic"},{...order,expectedCents:999},{...order,pricingVersion:"old"},{...order,expectedCents:1}]){
  const {calls,request}=billingMock();
  assert.equal((await request(body)).status,409);
  assert.equal(calls.some(c=>c.path.startsWith("/v1/")||c.path.includes("reserve_checkout")),false);
 }
});
test("pending legacy checkout is not reopened; approved pending checkout can resume",async()=>{
 const old=billingMock({pendingPrice:price(LEGACY_SANDBOX_PRICES.basic)});
 assert.equal((await old.request(order)).status,409);
 assert.equal(old.calls.some(c=>c.path==="/v1/checkout/sessions"),false);
 const current=billingMock({pendingPrice:price(catalog.plans.basic)});
 assert.equal((await current.request(order)).status,200);
 assert.equal(current.calls.some(c=>c.path==="/v1/checkout/sessions"),false);
});
test("ambiguous checkout network error preserves hold instead of permitting duplicate creation",async()=>{
 const {calls,request}=billingMock({failOnCreate:true});
 assert.equal((await request(order)).status,503);
 assert.equal(calls.some(c=>c.path==="/v1/checkout/sessions"),true);
 assert.equal(calls.some(c=>c.method==="PATCH"&&c.path.includes("reservations")),false);
});
function familyContext(p){
 const base=price(p),family=price(FAMILY_PACK_SANDBOX),customerId="cus_synthetic",subscriptionId="sub_synthetic";
 const t=now(),item=(id,p)=>({id,price:p,quantity:1,current_period_start:t-100,current_period_end:t+3600});
 const items=[item("si_base",base),item("si_family",family)];
 const lines=items.map(i=>({subscription_item:i.id,price:i.price.id,proration:false,quantity:1,amount:i.price.unit_amount,period:{start:i.current_period_start,end:i.current_period_end}}));
 const invoice={id:"in_synthetic",livemode:false,customer:customerId,subscription:subscriptionId,status:"paid",currency:"usd",amount_paid:base.unit_amount+family.unit_amount,lines:{data:lines,has_more:false}};
 const subscription={id:subscriptionId,livemode:false,customer:customerId,metadata:{money_reboot_user_id:uid},status:"active",collection_method:"charge_automatically",latest_invoice:invoice.id,items:{data:items,has_more:false}};
 return {subscription,invoice,userId:uid,customerId,subscriptionId,plan:"basic",nowSeconds:t,familyPrice:family};
}
test("existing legacy Family Pack remains valid; new checkout can never use the legacy amount",()=>{
 const old=price(LEGACY_SANDBOX_PRICES.basic);
 assert.equal(matchesSandboxBasePrice(old,"basic"),false);
 assert.equal(matchesSandboxBasePrice(old,"basic",{allowLegacy:true}),true);
 const c=familyContext(LEGACY_SANDBOX_PRICES.basic);
 assert.equal(eligibleSandboxFamilyPack(c),true);
 assert.throws(()=>buildFamilyPackSandboxCheckout({plan:"basic",userId:uid,basePrice:old,familyPrice:c.familyPrice,existingSubscription:false}),/Unverified sandbox price/);
 c.subscription.items.data.pop();c.invoice.lines.data.pop();c.invoice.amount_paid=999;
 assert.equal(proposeFamilyPackAtRenewal(c).monthlySubtotalCents,1298);
});
test("new Family Pack subtotals are $9.98 and $14.98 before applicable tax",()=>{
 assert.equal(catalog.plans.basic.amountCents+FAMILY_PACK_SANDBOX.amountCents,998);
 assert.equal(catalog.plans.plus.amountCents+FAMILY_PACK_SANDBOX.amountCents,1498);
});
test("webhook recognizes both launch and existing legacy price IDs; rejects invalid amounts",async()=>{
 for(const plan of ["basic","plus"])for(const p of [catalog.plans[plan],LEGACY_SANDBOX_PRICES[plan]]){
  for(const mismatch of [false,true]){
   const paid=price(p), applied=[];
   if(mismatch)paid.unit_amount+=1;
   const t=now(), start=t-100,end=t+3600;
   const sub={id:"sub_synthetic",livemode:false,customer:"cus_synthetic",metadata:{money_reboot_user_id:uid,money_reboot_plan:plan},status:"active",items:{has_more:false,data:[{id:"si_synthetic",price:paid,quantity:1,current_period_start:start,current_period_end:end}]},latest_invoice:{id:"in_synthetic",livemode:false,customer:"cus_synthetic",subscription:"sub_synthetic",currency:"usd",status:"paid",amount_remaining:0,amount_paid:p.amountCents,status_transitions:{paid_at:t},lines:{has_more:false,data:[{subscription_item:"si_synthetic",price:p.priceId,proration:false,quantity:1,amount:p.amountCents,period:{start,end}}]}}};
   const handler=loadHandler("money-reboot-stripe-webhook",async(url,opts)=>{
    const path=new URL(url).pathname;
    if(path.startsWith("/v1/subscriptions/"))return json(sub);
    if(path==="/rest/v1/money_reboot_memberships")return json([]);
    if(path==="/v1/invoice_payments")return json({has_more:false,data:[{livemode:false,currency:"usd",amount_paid:p.amountCents,invoice:"in_synthetic",status:"paid",payment:{type:"payment_intent",payment_intent:"pi_synthetic"}}]});
    if(path==="/v1/charges")return json({has_more:false,data:[{id:"ch_synthetic",livemode:false,customer:"cus_synthetic",currency:"usd",payment_intent:"pi_synthetic",paid:true,status:"succeeded",captured:true,amount_captured:p.amountCents,amount_refunded:0}]})
    if(path==="/v1/disputes"||path==="/v1/radar/early_fraud_warnings")return json({has_more:false,data:[]});;
    if(path.includes("money_reboot_apply_stripe_event")){applied.push(JSON.parse(opts.body));return json(true);}
    throw Error("Unexpected test request "+path);
   });
   const stamp=now(),body=JSON.stringify({id:"evt_synthetic",created:stamp,livemode:false,type:"customer.subscription.updated",data:{object:{id:sub.id}}});
   const signature="t="+stamp+",v1="+createHmac("sha256",env.MONEY_REBOOT_STRIPE_TEST_WEBHOOK_SECRET).update(stamp+"."+body).digest("hex");
   const response=await handler(new Request(origin+"/",{method:"POST",headers:{"stripe-signature":signature},body}));
   assert.equal(response.status,200);
   if(mismatch)assert.equal(applied.length,0);
   else {assert.equal(applied.length,1);assert.equal(applied[0].p_plan,plan);assert.equal(applied[0].p_status,"active");}
  }
 }
});
