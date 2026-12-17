import test from "node:test";
import assert from "node:assert/strict";
import {loadVerifiedRenewalContext} from "../billing/subscription_renewal_evidence.mjs";
import {verifyCompletedRenewal} from "../billing/subscription_renewal_completion.mjs";
import {createSandboxRenewalHandler} from "../billing/subscription_renewal_http.mjs";
import {compileRenewalSchedule} from "../billing/subscription_renewal_scheduler.mjs";
import {scenario,readback,scheduleId} from "./subscription_renewal_scheduler_fixture.mjs";
import {uid,customerId,subscriptionId,preview} from "./subscription_renewal_fixture.mjs";
const list=data=>({object:"list",has_more:false,data});
const origin="https://money-reboot-demo.onrender.com",newQuote="99999999-9999-4999-8999-999999999999";
function setup(){
 const old=scenario(),compiled=compileRenewalSchedule({schedule:old.schedule,record:old.record,intent:old.intent,snapshot:old.snapshot});
 const terminal=old.record.nextPeriodEnd,periodEnd=terminal+30*86400,now=terminal+100;
 const schedule={...readback(old.schedule,compiled.params,old.record),status:"completed",completed_at:terminal,current_phase:null,subscription:null,released_subscription:subscriptionId};
 const claim={status:"scheduled",scheduleId,effectiveAt:old.record.proposal.effectiveAt,record:old.record,intent:old.intent};
 const context=scenario("basic",true,"plus",false).context;
 context.nowSeconds=now;context.verifiedMembership.periodEnd=periodEnd;
 context.invoice.id="in_newterm";context.invoice.status_transitions={paid_at:terminal+1};
 context.subscription.latest_invoice=context.invoice.id;
 context.verifiedPayment.invoiceId=context.invoice.id;
 for(const item of context.subscription.items.data){item.current_period_start=terminal;item.current_period_end=periodEnd;}
 for(const line of context.invoice.lines.data)line.period={start:terminal,end:periodEnd};
 const auth={userId:uid,sessionId:context.sessionId,emailConfirmed:true,currentSession:true,anonymous:false};
 const membership={user_id:uid,plan:"basic",status:"active",billing_mode:"test",current_period_end:new Date(periodEnd*1000).toISOString(),verified_at:new Date(now*1000).toISOString(),stripe_customer_id:customerId,stripe_subscription_id:subscriptionId,pending_closure:false};
 const payment={id:"inpay_new",invoice:context.invoice.id,livemode:false,currency:"usd",status:"paid",amount_paid:998,payment:{type:"payment_intent",payment_intent:"pi_new"}};
 const charge={id:"ch_new",livemode:false,currency:"usd",customer:customerId,payment_intent:"pi_new",paid:true,captured:true,status:"succeeded",amount_captured:998,amount_refunded:0,refunded:false,disputed:false,payment_method_details:{type:"card"}};
 const provider={retrieveSchedule:async()=>structuredClone(schedule),retrieveSubscription:async()=>structuredClone(context.subscription),listSubscriptions:async()=>list([context.subscription]),retrievePrice:async p=>p===context.familyPrice.id?context.familyPrice:context.targetBasePrice,retrieveInvoice:async()=>structuredClone(context.invoice),listInvoicePayments:async()=>list([payment]),listCharges:async()=>list([charge]),listDisputes:async()=>list([]),listWarnings:async()=>list([]),preview:async()=>preview(context)};
 let active=claim,calls=[];
 const store={readReceipt:async()=>({eligible:true,claim:active}),completePrior:async input=>{calls.push(["complete",input]);if(!active)return false;active=null;return true;},saveQuote:async r=>{calls.push(["quote",r]);return active===null;}};
 const args={enabled:true,origin,qaUserId:uid,authenticate:async()=>auth,provider,membershipStore:{getCurrent:async()=>membership},store,clock:()=>now,randomId:()=>newQuote};
 return {old,claim,context,schedule,provider,args,store,auth,membership,calls,terminal,periodEnd,now};
}
const request=payload=>new Request(origin+"/renewal",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(payload)});
test("completed schedule with newer independently paid term can be settled; late explicit release also requires exact terminal proof",async()=>{
 const f=setup(),expected={quoteId:f.old.record.quoteId,scheduleId,invoiceId:"in_newterm",periodStart:f.terminal,periodEnd:f.periodEnd,terminalAt:f.terminal};
 assert.deepEqual(await verifyCompletedRenewal(f),expected);
 f.schedule.status="released";f.schedule.released_at=f.terminal;
 assert.deepEqual(await verifyCompletedRenewal(f),expected);
});
test("stale receipt remains locked for early release, unknown schedule, unpaid, wrong owner, changed items, or unresolved provider call",async()=>{
 const mutations=[f=>f.schedule.completed_at--,f=>f.schedule.livemode=true,f=>f.schedule.released_subscription="sub_wrong",f=>f.schedule.customer="cus_wrong",f=>f.schedule.status="active",f=>f.schedule.status="canceled",f=>f.schedule.phases[1].items[0].quantity=2,f=>f.claim.status="needs_review",f=>f.claim.intent.items=[],f=>f.context.invoice.status="open",f=>f.context.subscription.schedule="sub_sched_other",f=>f.context.subscription.items.data[0].current_period_start--,f=>f.schedule.phases[1].metadata.money_reboot_plan="plus"];
 for(const mutate of mutations){const f=setup();mutate(f);await assert.rejects(verifyCompletedRenewal(f));}
});
test("status remains read only; next quote archives old claim before storing new quote; no charge",async()=>{
 const f=setup(),handler=createSandboxRenewalHandler(f.args);
 const actual=await loadVerifiedRenewalContext({auth:f.auth,target:{plan:"plus",family:false},provider:f.provider,membershipStore:f.args.membershipStore,clock:f.args.clock});await verifyCompletedRenewal({claim:f.claim,context:actual,provider:f.provider});
 const status=await (await handler(request({action:"status"}))).json();
 assert.equal(status.renewalState,"available");assert.deepEqual(f.calls,[]);
 const res=await handler(request({action:"quote",targetPlan:"plus",targetFamily:false}));
 assert.equal(res.status,200);const body=await res.json();
 assert.equal(body.quote.quoteId,newQuote);assert.equal(body.quote.immediateChargeCents,0);
 assert.deepEqual(f.calls.map(c=>c[0]),["complete","quote"]);
});
test("failed completion CAS or revoked auth does not save a new quote",async()=>{
 const f=setup();f.store.completePrior=async()=>false;
 assert.equal((await createSandboxRenewalHandler(f.args)(request({action:"quote",targetPlan:"plus",targetFamily:false}))).status,409);
 assert.deepEqual(f.calls,[]);
 const g=setup();let count=0;g.args.authenticate=async()=>++count<3?g.auth:null;
 assert.equal((await createSandboxRenewalHandler(g.args)(request({action:"quote",targetPlan:"plus",targetFamily:false}))).status,409);
 assert.deepEqual(g.calls,[]);
});
