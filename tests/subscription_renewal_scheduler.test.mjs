import test from "node:test";
import assert from "node:assert/strict";
import {fixture,setup,preview,nowSeconds,start,end,uid,customerId,subscriptionId,quoteId} from "./subscription_renewal_fixture.mjs";
import {confirmStoredRenewalQuote} from "../billing/subscription_renewal_quote.mjs";
import {compileRenewalSchedule,paidSubscriptionSnapshot,verifyScheduledRenewal,scheduleConfirmedRenewal} from "../billing/subscription_renewal_scheduler.mjs";
import {createSandboxRenewalStripeClient,RENEWAL_STRIPE_VERSION} from "../billing/subscription_renewal_stripe.mjs";
const scheduleId="sub_sched_fixture";
const tax={enabled:true,liability:{type:"self"}},invoiceSettings={issuer:{type:"self"}};
const billingMode={type:"flexible",flexible:{proration_discounts:"included"}};
function scenario(plan="plus",hasFamily=true,target="basic",family=true,legacy=false){
 const c=fixture(plan,hasFamily,target,family,legacy);
 Object.assign(c.subscription,{object:"subscription",currency:"usd",billing_mode:billingMode,billing_cycle_anchor:start,default_payment_method:"pm_fixture",invoice_settings:invoiceSettings,payment_settings:{save_default_payment_method:"off"},
  metadata:{money_reboot_user_id:uid,money_reboot_plan:plan,...(hasFamily?{money_reboot_family_pack:"true"}:{}),source:"fixture"},cancel_at_period_end:false});
 const args=setup(c),p=args.record.proposal,intent=confirmStoredRenewalQuote(args),snapshot=paidSubscriptionSnapshot(c.subscription,p);
 const schedule={object:"subscription_schedule",id:scheduleId,livemode:false,status:"active",subscription:subscriptionId,customer:customerId,end_behavior:"release",billing_mode:billingMode,
  current_phase:{start_date:start,end_date:end},default_settings:{automatic_tax:tax,collection_method:"charge_automatically",billing_cycle_anchor:"automatic",default_payment_method:"pm_fixture",invoice_settings:invoiceSettings,default_source:null,on_behalf_of:null,description:null,transfer_data:null,application_fee_percent:null},
  phases:[{start_date:start,end_date:end,currency:"usd",items:p.currentItems.map(i=>({...i,plan:i.price,tax_rates:[],discounts:[],metadata:{}})),metadata:{},proration_behavior:"create_prorations",add_invoice_items:[],automatic_tax:null,default_tax_rates:[],invoice_settings:null,default_payment_method:null,trial_end:null}]};
 return {...args,intent,snapshot,schedule};
}
function readback(initial,params,record){
 return {...structuredClone(initial),phases:params.phases.map((p,i)=>{const n=structuredClone(p);delete n.duration;return {...n,currency:"usd",end_date:i?record.nextPeriodEnd:n.end_date,add_invoice_items:[],default_tax_rates:[],items:n.items.map(j=>({...j,plan:j.price,metadata:{},tax_rates:[],discounts:[]}))};})};
}
test("compiler preserves the paid phase and emits exactly one future monthly phase for all plan and Family changes",()=>{
 let transitions=0;
 for(const plan of ["basic","plus"])for(const hasFamily of [false,true])for(const target of ["basic","plus"])for(const family of [false,true]){
  if(plan===target&&hasFamily===family)continue;
  for(const legacy of [false,true]){
   const f=scenario(plan,hasFamily,target,family,legacy),z=compileRenewalSchedule(f),p=f.record.proposal;
   assert.equal(z.params.end_behavior,"release");assert.equal(z.params.proration_behavior,"none");
   assert.deepEqual(z.params.phases[0].items,p.currentItems);assert.equal(z.params.phases[0].start_date,start);assert.equal(z.params.phases[0].end_date,end);
   assert.deepEqual(z.params.phases[1].items,p.nextItems);assert.equal(z.params.phases[1].start_date,end);assert.equal(z.params.phases[1].end_date,undefined);
   assert.deepEqual(z.params.phases[1].duration,{interval:"month",interval_count:1});
   assert.equal(z.params.phases[1].proration_behavior,"none");assert.equal(z.params.phases[1].metadata.money_reboot_plan,target);assert.equal(z.params.phases[1].metadata.money_reboot_family_pack,family?"true":"");
   assert.equal(z.params.phases[1].metadata.source,"fixture");
   assert.equal(verifyScheduledRenewal({schedule:readback(f.schedule,z.params,f.record),compiled:z,record:f.record}),true);
   transitions++;
  }
 }
 assert.equal(transitions,24);
});
test("explicit phase tax, payment, invoice and billing anchor are copied, inherited defaults untouched",()=>{
 const f=scenario();Object.assign(f.schedule.phases[0],{automatic_tax:tax,default_payment_method:"pm_fixture",invoice_settings:invoiceSettings,billing_cycle_anchor:"phase_start",collection_method:"charge_automatically"});
 f.schedule.default_settings.automatic_tax={enabled:false,liability:null};
 const z=compileRenewalSchedule(f);assert.deepEqual(z.params.phases[0].automatic_tax,tax);assert.deepEqual(z.params.phases[1].automatic_tax,tax);
 assert.equal(z.params.phases[0].default_payment_method,"pm_fixture");assert.equal(z.params.phases[1].billing_cycle_anchor,"phase_start");assert.equal(z.params.default_settings,undefined);
 assert.equal(verifyScheduledRenewal({schedule:readback(f.schedule,z.params,f.record),compiled:z,record:f.record}),true);
});
test("compiler fails closed on live, wrong owner, wrong dates, changed payment method or any unsupported phase configuration",()=>{
 const mutations=[s=>s.livemode=true,s=>s.customer="cus_other",s=>s.subscription="sub_other",s=>s.status="not_started",s=>s.end_behavior="cancel",s=>s.current_phase.end_date++,s=>s.phases[0].end_date++,s=>s.phases[0].items[0].quantity=2,s=>s.phases.push(s.phases[0]),s=>s.phases[0].discounts=[{}],s=>s.phases[0].add_invoice_items=[{}],s=>s.phases[0].items[0].tax_rates=["txr_test"],s=>s.phases[0].items[0].metadata={unexpected:"x"},s=>s.default_settings.default_payment_method="pm_other",s=>s.default_settings.automatic_tax={enabled:false,liability:null},s=>s.phases[0].unknown_future_feature={value:1},s=>s.default_settings.application_fee_percent=1,s=>s.billing_mode.type="classic",s=>s.phases[0].metadata.money_reboot_plan="basic"];
 for(const mutate of mutations){const f=scenario();f.schedule=structuredClone(f.schedule);mutate(f.schedule);assert.throws(()=>compileRenewalSchedule(f));}
});
test("readback validates both phases, metadata unset, defaults, renewal and duration",()=>{
 const f=scenario("plus",true,"basic",false),z=compileRenewalSchedule(f);
 const mutations=[s=>s.id="sub_sched_other",s=>s.phases[0].items[0].price="price_other",s=>s.phases[0].proration_behavior="none",s=>s.phases[1].proration_behavior="always_invoice",s=>s.phases[1].start_date++,s=>s.phases[1].end_date++,s=>delete s.phases[1].metadata.money_reboot_family_pack,s=>s.phases[1].items[0].quantity=2,s=>s.default_settings.billing_cycle_anchor="phase_start",s=>s.end_behavior="cancel"];
 for(const mutate of mutations){const r=readback(f.schedule,z.params,f.record);mutate(r);assert.throws(()=>verifyScheduledRenewal({schedule:r,compiled:z,record:f.record}));}
});
function harness(f=scenario(),fault={}){
 let state="empty",known=null,calls=[],remote=null,sub=structuredClone(f.context.subscription);
 const store={
  async reserve(){calls.push("reserve");if(state!=="empty")return false;state="reserved";return true;},
  async beginCreate(){calls.push("beginCreate");if(state!=="reserved"||fault.beginCreate)return false;state="creating";return true;},
  async recordCreated(k,s){calls.push("recordCreated");if(fault.recordCreated)return false;state="created";known=s;return true;},
  async beginUpdate(k,s){calls.push("beginUpdate");if(fault.beginUpdate||state!=="created"||s!==known)return false;state="updating";return true;},
  async finish(k,s,verified){calls.push("finish");if(fault.finish||!verified||state!=="updating"||s!==known)return false;state="scheduled";return true;},
  async hold(k,s){calls.push("hold");if(state!=="scheduled"){known=known??s;state="review";}return true;}
 };
 let previews=0,contexts=0;
 const provider={
  async preview(){calls.push("preview");previews++;return fault.changedTax&&previews===2?preview(f.context,123):structuredClone(f.freshPreview);},
  async createFromSubscription(id,key){calls.push("create");assert.equal(id,subscriptionId);assert.equal(key,"money-reboot-renewal-create-"+quoteId);remote=structuredClone(f.schedule);sub.schedule=scheduleId;if(fault.create)throw Error("provider timeout");return structuredClone(remote);},
  async retrieveSchedule(id){calls.push("readSchedule");assert.equal(id,scheduleId);return structuredClone(remote);},
  async retrieveSubscription(id){calls.push("readSubscription");assert.equal(id,subscriptionId);if(fault.subAfterCreate)return {...sub,latest_invoice:"in_other"};return structuredClone(sub);},
  async updateSchedule(id,params,key){calls.push("update");assert.equal(id,scheduleId);assert.equal(key,"money-reboot-renewal-update-"+quoteId);remote=readback(f.schedule,params,f.record);if(fault.update)throw Error("provider timeout");if(fault.wrongReadback)remote.phases[1].end_date++;if(fault.prematureMetadata)sub.metadata.money_reboot_plan=f.record.proposal.targetPlan;return structuredClone(remote);}
 };
 const args={enabled:true,record:f.record,consent:f.consent,store,provider,loadFreshContext:async()=>{calls.push("context");contexts++;const c=structuredClone(f.context);if(fault.accountSwap&&contexts===2)c.sessionId="44444444-4444-4444-8444-444444444444";return c;}};
 return {args,calls,state:()=>state,known:()=>known};
}
test("worker schedules once, returns no entitlement or provider ID, and refuses duplicate requests",async()=>{
 const h=harness(),result=await scheduleConfirmedRenewal(h.args);
 assert.deepEqual(result,{status:"scheduled",effectiveAt:end,targetPlan:"basic",targetFamily:true,accessAfterPaidRenewal:true,immediateChargeCents:0});
 assert.deepEqual(h.calls,["context","preview","reserve","context","preview","beginCreate","create","recordCreated","readSchedule","readSubscription","beginUpdate","update","readSchedule","readSubscription","finish"]);
 assert.equal(h.state(),"scheduled");assert.equal(h.known(),scheduleId);
 await assert.rejects(scheduleConfirmedRenewal(h.args),{code:"renewal_claim_unavailable"});
 assert.equal(h.calls.filter(v=>v==="create").length,1);assert.equal(h.calls.filter(v=>v==="update").length,1);
});
test("disabled, reprice, account switch and invalid claim cannot mutate provider",async()=>{
 const h=harness();await assert.rejects(scheduleConfirmedRenewal({...h.args,enabled:false}),{code:"renewal_scheduler_disabled"});assert.equal(h.calls.length,0);
 for(const fault of [{changedTax:true},{accountSwap:true},{beginCreate:true}]){
  const h=harness(scenario(),fault);await assert.rejects(scheduleConfirmedRenewal(h.args));assert.equal(h.calls.includes("create"),false);assert.equal(h.calls.includes("update"),false);assert.equal(h.state(),"review");
 }
});
test("ambiguous writes, failed receipt, revoked session or changed current invoice hold and never retry",async()=>{
 for(const fault of [{create:true},{recordCreated:true},{subAfterCreate:true},{beginUpdate:true},{update:true},{wrongReadback:true},{prematureMetadata:true},{finish:true}]){
  const h=harness(scenario(),fault);await assert.rejects(scheduleConfirmedRenewal(h.args),{code:"renewal_requires_reconciliation"});
  assert.equal(h.state(),"review");assert.equal(h.calls.filter(v=>v==="create").length,1);
  if(fault.create||fault.recordCreated||fault.subAfterCreate||fault.beginUpdate)assert.equal(h.calls.includes("update"),false);
  if(!fault.create)assert.equal(h.known(),scheduleId);
  await assert.rejects(scheduleConfirmedRenewal(h.args));assert.equal(h.calls.filter(v=>v==="create").length,1);assert.ok(h.calls.filter(v=>v==="update").length<=1);
 }
});
test("provider adapter is test-mode-only, uses fixed host/idempotency and exact form encoding",async()=>{
 const testKey=["rk","test","fixture"].join("_"),liveKey=["rk","live","fixture"].join("_"),calls=[];
 const fetchImpl=async(url,init)=>{calls.push({url,method:init.method,headers:init.headers,body:init.body?.toString(),redirect:init.redirect});return {ok:true,json:async()=>({livemode:false})};};
 assert.throws(()=>createSandboxRenewalStripeClient({key:liveKey,enabled:true,fetchImpl}));
 assert.throws(()=>createSandboxRenewalStripeClient({key:testKey,fetchImpl}));
 const api=createSandboxRenewalStripeClient({key:testKey,enabled:true,fetchImpl});
 const f=scenario("plus",true,"basic",false),z=compileRenewalSchedule(f);
 await api.createFromSubscription(subscriptionId,"money-reboot-renewal-create-"+quoteId);
 await api.updateSchedule(scheduleId,z.params,"money-reboot-renewal-update-"+quoteId);
 await api.retrieveSchedule(scheduleId);
 assert.equal(calls[0].url,"https://api.stripe.com/v1/subscription_schedules");
 assert.equal(calls[0].body,"from_subscription=sub_test");
 assert.equal(calls[0].headers["Stripe-Version"],RENEWAL_STRIPE_VERSION);assert.equal(calls[0].headers["Idempotency-Key"],"money-reboot-renewal-create-"+quoteId);assert.equal(calls[0].redirect,"error");
 const body=new URLSearchParams(calls[1].body);
 assert.equal(body.get("phases[1][metadata][money_reboot_family_pack]"),"");
 assert.equal(body.get("phases[1][duration][interval]"),"month");assert.equal(body.get("proration_behavior"),"none");
 assert.equal(calls[2].method,"GET");
 await assert.rejects(api.retrieveSubscription("../unsafe"));await assert.rejects(api.createFromSubscription(subscriptionId,"wrong"));assert.equal(calls.length,3);
 const bad=createSandboxRenewalStripeClient({key:testKey,enabled:true,fetchImpl:async()=>({ok:true,json:async()=>({livemode:true})})});
 await assert.rejects(bad.retrieveSchedule(scheduleId),{code:"stripe_request_failed"});
});
