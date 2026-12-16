import test from "node:test";
import assert from "node:assert/strict";
import {proposeSubscriptionChange,confirmSubscriptionChange} from "../billing/subscription_change.mjs";
import {STRIPE_SANDBOX_CATALOG as catalog,LEGACY_SANDBOX_PRICES as legacy} from "../billing/stripe_sandbox_catalog.mjs";
import {FAMILY_PACK_SANDBOX} from "../billing/family_pack_contract.mjs";
const uid="11111111-1111-4111-8111-111111111111",customerId="cus_test",subscriptionId="sub_test",nowSeconds=1800000000,start=nowSeconds-100,end=nowSeconds+86400;
const price=p=>({id:p.priceId,product:p.productId,active:true,livemode:false,currency:"usd",unit_amount:p.amountCents,billing_scheme:"per_unit",tax_behavior:"exclusive",recurring:{interval:"month",interval_count:1,usage_type:"licensed"}});
const item=(id,p)=>({id,price:price(p),quantity:1,current_period_start:start,current_period_end:end});
function fixture(plan,currentFamily,targetPlan,targetFamily,legacyBase=false){
 const items=[item("si_base",(legacyBase?legacy:catalog.plans)[plan]),...(currentFamily?[item("si_family",FAMILY_PACK_SANDBOX)]:[])];
 const paid=items.reduce((sum,i)=>sum+i.price.unit_amount,0);
 const invoice={id:"in_test",livemode:false,customer:customerId,parent:{subscription_details:{subscription:subscriptionId}},status:"paid",currency:"usd",amount_paid:paid,amount_remaining:0,lines:{has_more:false,data:items.map(i=>({parent:{subscription_item_details:{subscription_item:i.id,proration:false}},pricing:{price_details:{price:i.price.id}},quantity:1,amount:i.price.unit_amount,period:{start,end}}))}};
 const subscription={id:subscriptionId,livemode:false,customer:customerId,metadata:{money_reboot_user_id:uid},status:"active",collection_method:"charge_automatically",latest_invoice:invoice.id,items:{data:items,has_more:false}};
 return {userId:uid,customerId,subscriptionId,plan,nowSeconds,subscription,invoice,familyPrice:price(FAMILY_PACK_SANDBOX),targetPlan,targetFamily,targetBasePrice:price(catalog.plans[targetPlan]),verifiedMembership:{userId:uid,customerId,subscriptionId,plan,status:"active",environment:"test",periodEnd:end},verifiedPayment:{invoiceId:invoice.id,riskClear:true,remainingCents:paid}};
}
function quote(p){return {confirmed:true,environment:"test",userId:p.userId,subscriptionId:p.subscriptionId,invoiceId:p.invoiceId,targetPlan:p.targetPlan,targetFamily:p.targetFamily,effectiveAt:p.effectiveAt,subtotalCents:p.nextMonthlySubtotalCents,taxCents:100,totalCents:p.nextMonthlySubtotalCents+100,immediateChargeCents:0,expiresAt:nowSeconds+300};}
test("all 12 meaningful Basic/Plus/Family changes target next renewal without a second checkout",()=>{
 for(const plan of ["basic","plus"])for(const hasFamily of [false,true])for(const target of ["basic","plus"])for(const family of [false,true]){
  const c=fixture(plan,hasFamily,target,family);
  if(plan===target&&hasFamily===family){assert.throws(()=>proposeSubscriptionChange(c));continue;}
  const p=proposeSubscriptionChange(c),intent=confirmSubscriptionChange({proposal:p,context:c,quote:quote(p),nowSeconds});
  assert.equal(p.nextMonthlySubtotalCents,catalog.plans[target].amountCents+(family?299:0));
  assert.equal(intent.subscriptionId,subscriptionId);assert.equal(intent.effectiveAt,end);assert.equal(intent.metadata.money_reboot_plan,target);
  assert.equal(intent.metadata.money_reboot_family_pack,family?"true":"");assert.equal(intent.prorationBehavior,"none");assert.equal(p.immediateChargeCents,0);
 }
});
test("legacy pricing is retained when only Family changes, but a tier switch uses the current price",()=>{
 const p=proposeSubscriptionChange(fixture("basic",false,"basic",true,true));assert.equal(p.nextMonthlySubtotalCents,1298);assert.equal(p.nextItems[0].price,legacy.basic.priceId);
 const q=proposeSubscriptionChange(fixture("basic",false,"plus",true,true));assert.equal(q.nextMonthlySubtotalCents,1498);
});
test("rejects unsettled, scheduled, wrong-account, risky, malformed and unconfirmed changes",()=>{
 const c=fixture("basic",false,"plus",true);
 for(const patch of [{schedule:"sub_sched_test"},{cancel_at_period_end:true},{pending_update:{}},{livemode:true},{customer:"cus_other"}])assert.throws(()=>proposeSubscriptionChange({...c,subscription:{...c.subscription,...patch}}));
 for(const patch of [{riskClear:false},{remainingCents:698},{invoiceId:"in_other"}])assert.throws(()=>proposeSubscriptionChange({...c,verifiedPayment:{...c.verifiedPayment,...patch}}));
 assert.throws(()=>proposeSubscriptionChange({...c,verifiedMembership:{...c.verifiedMembership,userId:"other"}}));
 const p=proposeSubscriptionChange(c),q=quote(p);
 for(const bad of [{confirmed:false},{expiresAt:nowSeconds},{targetFamily:false},{targetPlan:"basic"},{taxCents:-1},{totalCents:0},{immediateChargeCents:299},{invoiceId:"in_other"}])assert.throws(()=>confirmSubscriptionChange({proposal:p,context:c,quote:{...q,...bad},nowSeconds}));
});
