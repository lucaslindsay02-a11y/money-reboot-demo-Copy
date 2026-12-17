// Temporary, isolated provider QA. Never use this endpoint for customer billing.
// The checked-in config is disabled. No authentication or membership data is written.
import { config } from "./config.ts";
import { createSandboxRenewalStripeClient, RENEWAL_STRIPE_VERSION } from "../../../billing/subscription_renewal_stripe.mjs";
import { loadVerifiedRenewalContext, verifyPaidRenewalEvidence } from "../../../billing/subscription_renewal_evidence.mjs";
import { buildRenewalPreviewRequest, issueRenewalQuote, publicRenewalQuote } from "../../../billing/subscription_renewal_quote.mjs";
import { scheduleConfirmedRenewal } from "../../../billing/subscription_renewal_scheduler.mjs";
import { STRIPE_SANDBOX_CATALOG } from "../../../billing/stripe_sandbox_catalog.mjs";
import { FAMILY_PACK_SANDBOX, eligibleSandboxBaseWithOptionalFamily, eligibleSandboxFamilyPack } from "../../../billing/family_pack_contract.mjs";
const assert=(condition:unknown, code:string)=>{if(!condition)throw new Error(code)};
const ref=(x:any)=>typeof x==="string"?x:x?.id;
const valid=(x:unknown,p:string)=>typeof x==="string"&&x.startsWith(p)&&/^[A-Za-z0-9_]+$/.test(x);
const iso=(x:number)=>new Date(x*1000).toISOString();
const planPrice=(plan:"basic"|"plus")=>STRIPE_SANDBOX_CATALOG.plans[plan].priceId;
const familyPrice=FAMILY_PACK_SANDBOX.priceId;
const clockName="Money Reboot renewal QA "+config.run;
const email="renewal-qa-"+config.run+"@example.invalid";
const marker={money_reboot_renewal_qa:config.run};
const meta=(plan:"basic"|"plus")=>({...marker,money_reboot_user_id:config.owner,money_reboot_plan:plan,money_reboot_family_pack:"true"});
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function form(input:any){
 const q=new URLSearchParams();
 function put(k:string,v:any){if(v==null)return;if(Array.isArray(v)){v.forEach((item,i)=>put(k+"["+i+"]",item));return;}if(typeof v==="object"){for(const [key,item] of Object.entries(v))put(k+"["+key+"]",item);return;}q.set(k,String(v));}
 for(const [k,v] of Object.entries(input))put(k,v);
 return q;
}
async function auth(req:Request){
 if(!config.enabled||!["paid","declined","recovered"].includes(config.scenario)||Date.now()/1000>=config.expiresAt||req.method!=="POST")return null;
 const raw=await req.text();
 if(raw.length>4096)return null;
 let data:any;try{data=JSON.parse(raw)}catch{return null}
 if(typeof data.challenge!=="string"||!/^[-a-f0-9]{64}$/.test(data.challenge))return null;
 const h=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(data.challenge)));
 const hash=Array.from(h,x=>x.toString(16).padStart(2,"0")).join("");
 let different=hash.length!==config.challengeHash.length?1:0;
 for(let i=0;i<hash.length;i++)different|=hash.charCodeAt(i)^config.challengeHash.charCodeAt(i);
 if(different)return null;
 if(!["create","schedule","inspect","advance","recover","cleanup"].includes(data.action)||Object.keys(data).some(k=>!["challenge","action","clockId"].includes(k)))return null;
 if(data.action==="create"?data.clockId!==undefined:!valid(data.clockId,"clock_"))return null;
 return data;
}
Deno.serve(async(req)=>{
 let data:any;try{data=await auth(req)}catch{return json({error:"disabled_or_unauthorized"},403)}
 if(!data)return json({error:"disabled_or_unauthorized"},403);
 const key=Deno.env.get("MONEY_REBOOT_STRIPE_TEST_KEY")??"";
 if(!/^(sk|rk)_test_[A-Za-z0-9_]+$/.test(key))return json({error:"sandbox_key_required"},503);
 if(config.owner===Deno.env.get("MONEY_REBOOT_TEST_FAMILY_QA_USER_ID"))return json({error:"fixture_conflict"},503);
 const trace:any[]=[];
 let stage="start",clockId:string|undefined;
 // All requests are fixed Stripe REST endpoints over TLS. Never return credentials,
 // raw error messages, URLs with customer identifiers, or arbitrary provider data.
 const trackedFetch=async(url:string,init:any)=>{
  const response=await fetch(url,init);
  const operation=new URL(url).pathname.split("/").map(x=>/^(clock_|cus_|sub_|in_|pi_|ch_|price_|pm_|sub_sched_)/.test(x)?"{id}":x).join("/");
  let r:any;try{r=await response.clone().json()}catch{}
  trace.push({stage,method:init.method,operation,status:response.status,...(!response.ok?{code:r?.error?.code??r?.error?.type,param:r?.error?.param}:{} )});
  return response;
 };
 const provider=createSandboxRenewalStripeClient({key,enabled:true,fetchImpl:trackedFetch,timeoutMs:15000});
 async function request(method:string,path:string,body?:any,idem?:string,deletion=false){
  const headers:any={Authorization:"Bearer "+key,"Stripe-Version":RENEWAL_STRIPE_VERSION,Accept:"application/json"};
  if(method==="POST"){headers["Content-Type"]="application/x-www-form-urlencoded";headers["Idempotency-Key"]="money-reboot-clock-"+config.run+"-"+idem;}
  const resp=await trackedFetch("https://api.stripe.com/v1/"+path,{method,headers,...(method==="POST"?{body:form(body)}:{}),signal:AbortSignal.timeout(15000),redirect:"error"});
  const obj=await resp.json();assert(resp.ok,"stripe_request_failed");
  if(obj.object==="list"){assert(obj.has_more===false&&Array.isArray(obj.data)&&obj.data.every((x:any)=>x.livemode===false),"invalid_list");}
  else if(deletion){assert(obj.deleted===true,"deletion_not_confirmed");}
  else assert(obj.livemode===false,"not_sandbox");
  return obj;
 }
 const get=(path:string)=>request("GET",path);
 const post=(path:string,params:any,idem:string)=>request("POST",path,params,idem);
 const listInvoices=(customer:string)=>get("invoices?"+new URLSearchParams({customer,limit:"20"}));
 async function fixture(){
  stage="verify_clock";
  const clock=await get("test_helpers/test_clocks/"+data.clockId);
  assert(clock.name===clockName&&clock.id===data.clockId,"foreign_clock");
  clockId=clock.id;
  assert(clock.status==="ready"||clock.status==="advancing","clock_not_ready");
  stage="verify_fixture";
  const customers=await get("customers?"+new URLSearchParams({test_clock:clock.id,limit:"10"}));
  assert(customers.data.length===1,"fixture_customer_count");
  const c=customers.data[0];assert(ref(c.test_clock)===clock.id&&c.email===email&&c.metadata?.money_reboot_renewal_qa===config.run,"foreign_customer");
  const subs=await provider.listSubscriptions(c.id);
  assert(subs.data.length===1,"fixture_subscription_count");
  const s=await provider.retrieveSubscription(subs.data[0].id);
  assert(ref(s.test_clock)===clock.id&&ref(s.customer)===c.id&&s.metadata?.money_reboot_renewal_qa===config.run&&s.metadata?.money_reboot_user_id===config.owner&&s.metadata?.money_reboot_family_pack==="true","foreign_subscription");
  return {clock,c,s};
 }
 function scheduleShape(s:any){
  return {status:s.status,mode:s.billing_mode,phaseCount:s.phases?.length,
   current:s.current_phase,defaults:s.default_settings,
   phases:s.phases?.map((p:any)=>({fields:Object.keys(p),start:p.start_date,end:p.end_date,proration:p.proration_behavior,currency:p.currency,settings:Object.fromEntries(Object.entries(p).filter(([k])=>!["items","metadata","start_date","end_date","currency","proration_behavior"].includes(k))),items:p.items?.map((i:any)=>({fields:Object.keys(i),price:ref(i.price),quantity:i.quantity})),metadata:p.metadata}))};
 }
 try{
  if(data.action==="create"){
   stage="create_clock";
   const clock=await post("test_helpers/test_clocks",{frozen_time:config.frozenTime,name:clockName},"clock");
   assert(clock.name===clockName&&clock.status==="ready"&&clock.frozen_time===config.frozenTime,"invalid_clock");
   clockId=clock.id;
   stage="create_customer";
   const c=await post("customers",{test_clock:clock.id,email,name:"Fictional Money Reboot Renewal QA",address:{line1:"123 Test Street",city:"Dallas",state:"TX",postal_code:"75201",country:"US"},metadata:marker},"customer");
   assert(ref(c.test_clock)===clock.id&&c.email===email&&c.metadata?.money_reboot_renewal_qa===config.run,"invalid_customer");
   stage="attach_test_card";
   const pm=await post("payment_methods/pm_card_visa/attach",{customer:c.id},"card");
   assert(ref(pm.customer)===c.id&&pm.type==="card","invalid_test_card");
   stage="create_initial_subscription";
   const s=await post("subscriptions",{customer:c.id,items:[{price:planPrice("plus"),quantity:1},{price:familyPrice,quantity:1}],automatic_tax:{enabled:true,liability:{type:"self"}},billing_mode:{type:"flexible",flexible:{proration_discounts:"included"}},payment_behavior:"error_if_incomplete",default_payment_method:pm.id,metadata:meta("plus")},"subscription");
   assert(ref(s.customer)===c.id&&ref(s.test_clock)===clock.id&&s.metadata?.money_reboot_renewal_qa===config.run&&s.status==="active","invalid_subscription");
   const invoice=await provider.retrieveInvoice(ref(s.latest_invoice));
   const paid=await verifyPaidRenewalEvidence(provider,invoice,c.id,clock.frozen_time);
   assert(invoice.subtotal===1498&&paid.remainingCents===invoice.amount_paid&&invoice.billing_reason==="subscription_create","initial_payment_unverified");
   if(["declined","recovered"].includes(config.scenario)){
    stage="attach_declining_test_card";
    // Stripe's documented test PaymentMethod attaches successfully, but any
    // charge attempt is declined. It is attached only to this synthetic clock.
    const decline=await post("payment_methods/pm_card_chargeCustomerFail/attach",{customer:c.id},"decline-card");
    assert(ref(decline.customer)===c.id&&decline.type==="card"&&decline.id!==pm.id,"invalid_decline_test_card");
    stage="prepare_failed_renewal";
    const updated=await post("subscriptions/"+s.id,{default_payment_method:decline.id,proration_behavior:"none"},"decline-default");
    const invoices=await listInvoices(c.id);
    assert(updated.id===s.id&&ref(updated.customer)===c.id&&ref(updated.default_payment_method)===decline.id&&ref(updated.latest_invoice)===invoice.id&&updated.status==="active"&&invoices.data.length===1,"decline_setup_changed_current_payment");
   }

   return json({ok:true,clockId,initial:{subtotal:invoice.subtotal,amountPaid:invoice.amount_paid,status:invoice.status,periodEnd:s.items.data[0].current_period_end,taxReasons:invoice.total_taxes?.map((t:any)=>t.taxability_reason),captured:paid.remainingCents},trace});
  }
  const {clock,c,s}=await fixture();
  if(data.action==="schedule"){
   assert(clock.status==="ready"&&clock.frozen_time===config.frozenTime&&s.metadata.money_reboot_plan==="plus"&&s.schedule==null,"fixture_not_initial");
   stage="verify_current_evidence";
   const periodEnd=s.items.data[0].current_period_end;
   const auth={userId:config.owner,sessionId:config.session,emailConfirmed:true,currentSession:true,anonymous:false};
   const membershipStore={getCurrent:async(user:string,session:string)=>user===config.owner&&session===config.session?{user_id:config.owner,plan:"plus",status:"active",billing_mode:"test",current_period_end:iso(periodEnd),verified_at:iso(clock.frozen_time),stripe_customer_id:c.id,stripe_subscription_id:s.id,pending_closure:false}:null};
   const context=()=>loadVerifiedRenewalContext({auth,target:{plan:"basic",family:true},provider,membershipStore,clock:()=>clock.frozen_time});
   const verified=await context();
   stage="provider_preview";
   const preview=await provider.preview(buildRenewalPreviewRequest(verified));
   const record=issueRenewalQuote({context:verified,preview,quoteId:config.quote});
   const quote=publicRenewalQuote(record);assert(quote.subtotalCents===998&&quote.immediateChargeCents===0,"unexpected_quote");
   const consent={accepted:true,quoteId:record.quoteId,targetPlan:quote.targetPlan,targetFamily:quote.targetFamily,effectiveAt:quote.effectiveAt,subtotalCents:quote.subtotalCents,taxCents:quote.taxCents,totalCents:quote.totalCents,immediateChargeCents:0};
   // Fixture-only single invocation state machine, NOT the durable production store.
   let state="new",receipt:string|null=null;
   const transition=(from:string,to:string)=>{if(state!==from)return false;state=to;stage=to;return true};
   const store={reserve:async()=>transition("new","reserved"),beginCreate:async()=>transition("reserved","creating"),recordCreated:async(_k:any,id:string)=>{receipt=id;return transition("creating","created")},
    beginUpdate:async(_k:any,id:string)=>id===receipt&&transition("created","updating"),finish:async(_k:any,id:string,verified:boolean)=>id===receipt&&verified&&transition("updating","finished"),hold:async()=>{state="held";return true}};
   try{
    const result=await scheduleConfirmedRenewal({enabled:true,record,consent,store,provider,loadFreshContext:context});
    const inv=await listInvoices(c.id);
    assert(inv.data.length===1&&inv.data[0].id===ref(s.latest_invoice),"immediate_invoice_created");
    return json({ok:true,clockId,quote,result,initialInvoiceCount:inv.data.length,trace});
   }catch(e){
    const now=await provider.retrieveSubscription(s.id);
    const diagnostic=now.schedule?scheduleShape(await provider.retrieveSchedule(ref(now.schedule))):null;
    return json({ok:false,clockId,error:e instanceof Error?e.message:"schedule_failed",stage,state,quote,diagnostic,trace},409);
   }
  }
  stage="inspect";
  const inv=await listInvoices(c.id);
  const schedule= s.schedule?await provider.retrieveSchedule(ref(s.schedule)):null;
  const invoices=inv.data.map((i:any)=>({status:i.status,reason:i.billing_reason,subtotal:i.subtotal,paid:i.amount_paid,due:i.amount_due,periodStart:i.lines?.data?.[0]?.period?.start,periodEnd:i.lines?.data?.[0]?.period?.end,taxReasons:i.total_taxes?.map((t:any)=>t.taxability_reason),lines:i.lines?.data?.map((l:any)=>({price:ref(l.pricing?.price_details?.price),amount:l.amount,proration:l.parent?.subscription_item_details?.proration}))}));
  if(data.action==="advance"){
   assert(clock.status==="ready"&&clock.frozen_time===config.frozenTime&&schedule?.status==="active"&&schedule.phases?.length===2&&s.metadata.money_reboot_plan==="plus","not_scheduled");
   const [current,next]=schedule.phases;
   const prices=(p:any)=>p.items.map((i:any)=>ref(i.price)).sort().join(",");
   assert(prices(current)===[planPrice("plus"),familyPrice].sort().join(",")&&prices(next)===[planPrice("basic"),familyPrice].sort().join(",")&&next.proration_behavior==="none"&&next.start_date===current.end_date&&next.metadata?.money_reboot_plan==="basic"&&next.metadata?.money_reboot_user_id===config.owner&&next.metadata?.money_reboot_family_pack==="true"&&inv.data.length===1,"unsafe_schedule");
   stage="advance";
   const advanced=await post("test_helpers/test_clocks/"+clock.id+"/advance",{frozen_time:next.start_date+7200},"advance");
   return json({ok:true,clockId,status:advanced.status,requestedTime:next.start_date+7200,trace});
  }
  let paidRenewal=null,declinedRenewal=null;
  if(clock.status==="ready"&&s.metadata.money_reboot_plan==="basic"&&inv.data.length===2){
   stage="verify_renewal_payment";
   const invoice=await provider.retrieveInvoice(ref(s.latest_invoice));
   if(invoice.status==="paid"){
    const paid=await verifyPaidRenewalEvidence(provider,invoice,c.id,clock.frozen_time);
    const evidence={subscription:s,invoice,userId:config.owner,customerId:c.id,subscriptionId:s.id,plan:"basic",nowSeconds:clock.frozen_time};
    assert(invoice.billing_reason==="subscription_cycle"&&invoice.subtotal===998&&eligibleSandboxBaseWithOptionalFamily(evidence)&&eligibleSandboxFamilyPack(evidence)&&paid.remainingCents===invoice.amount_paid,"renewal_verification_failed");
    paidRenewal={verified:true,subtotal:invoice.subtotal,amountPaid:invoice.amount_paid,plan:"basic",family:true,invoiceCount:inv.data.length,proration:false};
   }else if(["declined","recovered"].includes(config.scenario)&&invoice.status==="open"&&invoice.attempted===true&&invoice.attempt_count>=1){
    // Even when Stripe has already changed the schedule's plan metadata,
    // the new invoice and new term must not qualify for any paid entitlement.
    const evidence={subscription:s,invoice,userId:config.owner,customerId:c.id,subscriptionId:s.id,plan:"basic",nowSeconds:clock.frozen_time};
    let paymentRejected=false;try{await verifyPaidRenewalEvidence(provider,invoice,c.id,clock.frozen_time)}catch{paymentRejected=true}
    const initial=inv.data.find((i:any)=>i.billing_reason==="subscription_create");
    const linePrices=invoice.lines?.data?.map((l:any)=>ref(l.pricing?.price_details?.price)).sort().join(",");
    assert(invoice.billing_reason==="subscription_cycle"&&invoice.subtotal===998&&invoice.amount_paid===0&&invoice.amount_remaining===invoice.amount_due&&invoice.amount_due>=998&&initial?.status==="paid"&&initial?.amount_paid===1498&&invoice.lines?.data?.length===2&&linePrices===[planPrice("basic"),familyPrice].sort().join(",")&&invoice.lines.data.every((l:any)=>l.parent?.subscription_item_details?.proration===false)&&paymentRejected&&!eligibleSandboxBaseWithOptionalFamily(evidence)&&!eligibleSandboxFamilyPack(evidence),"failed_renewal_evidence_inadequate");
    declinedRenewal={verified:true,subtotal:invoice.subtotal,amountPaid:0,amountDue:invoice.amount_due,invoiceStatus:invoice.status,attemptCount:invoice.attempt_count,subscriptionStatus:s.status,baseEntitlement:false,familyEntitlement:false,invoiceCount:inv.data.length,initialPaid:initial.amount_paid};

   }
  }
  if(data.action==="recover"){
   // Explicit action inside a single-use fictional recovery fixture only. This
   // is not a customer billing endpoint or an automatic real payment retry.
   assert(config.scenario==="recovered"&&clock.status==="ready"&&declinedRenewal?.verified===true,"recovery_requires_verified_decline");
   stage="verify_recovery_invoice";
   const invoice=await provider.retrieveInvoice(ref(s.latest_invoice));
   assert(invoice.status==="open"&&invoice.amount_paid===0&&invoice.amount_remaining===998&&invoice.amount_due===998&&invoice.subtotal===998&&invoice.billing_reason==="subscription_cycle"&&ref(invoice.customer)===c.id&&ref(invoice.parent?.subscription_details?.subscription??invoice.subscription)===s.id&&s.status==="past_due"&&valid(invoice.id,"in_"),"recovery_invoice_changed");
   // Attach a documented successful Sandbox test method to the same synthetic
   // customer, then pay precisely the existing invoice—not a second invoice.
   stage="attach_recovery_card";
   const pm=await post("payment_methods/pm_card_visa/attach",{customer:c.id},"recovery-card");
   assert(ref(pm.customer)===c.id&&pm.type==="card"&&valid(pm.id,"pm_"),"invalid_recovery_card");
   stage="pay_existing_test_invoice";
   const paid=await post("invoices/"+invoice.id+"/pay",{payment_method:pm.id},"recover-existing-invoice-v2");
   assert(paid.id===invoice.id&&ref(paid.customer)===c.id&&paid.status==="paid"&&paid.paid_out_of_band!==true&&paid.amount_paid===998&&paid.amount_remaining===0,"recovery_payment_unverified");
   const after=await listInvoices(c.id);
   assert(after.data.length===2&&after.data.some((i:any)=>i.id===invoice.id&&i.status==="paid"&&i.amount_paid===998)&&after.data.some((i:any)=>i.billing_reason==="subscription_create"&&i.status==="paid"&&i.amount_paid===1498),"recovery_invoice_count_or_amount_changed");
   const evidence=await verifyPaidRenewalEvidence(provider,await provider.retrieveInvoice(invoice.id),c.id,clock.frozen_time);
   assert(evidence.remainingCents===998,"recovery_capture_unverified");
   const current=await provider.retrieveSubscription(s.id);
   assert(current.id===s.id&&ref(current.customer)===c.id&&ref(current.latest_invoice)===invoice.id,"recovery_subscription_changed");
   const eligibility={subscription:current,invoice:await provider.retrieveInvoice(invoice.id),userId:config.owner,customerId:c.id,subscriptionId:s.id,plan:"basic",nowSeconds:clock.frozen_time};
   return json({ok:true,clockId,declinedRenewal,recovery:{sameInvoice:true,invoiceCount:after.data.length,amountPaid:998,captured:evidence.remainingCents,status:paid.status,subscriptionStatus:current.status,baseEntitlement:eligibleSandboxBaseWithOptionalFamily(eligibility),familyEntitlement:eligibleSandboxFamilyPack(eligibility)},trace});
  }
  if(data.action==="cleanup"){
   // Clock and all associated data are disposable, synthetic and independently
   // checked above. The endpoint never deletes an unrelated user's fixture.
   assert(clock.status==="ready"&&(config.scenario==="declined"?declinedRenewal?.verified===true:paidRenewal?.verified===true),"cleanup_requires_verified_renewal");
   stage="cleanup";
   const deleted=await request("DELETE","test_helpers/test_clocks/"+clock.id,undefined,undefined,true);
   return json({ok:true,clockId,deleted:deleted.deleted,paidRenewal,declinedRenewal,trace});
  }
  return json({ok:true,clockId,clock:{status:clock.status,frozenTime:clock.frozen_time},plan:s.metadata.money_reboot_plan,schedule:schedule?scheduleShape(schedule):null,invoices,paidRenewal,declinedRenewal,trace});
 }catch(e){
  return json({ok:false,clockId,stage,error:e instanceof Error&&/^[a-z_]{1,80}$/.test(e.message)?e.message:"fixture_failed",trace},409);
 }
});
