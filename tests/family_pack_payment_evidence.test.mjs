import test from "node:test";
import assert from "node:assert/strict";
import {reconcileFamilyPackPayment} from "../billing/family_pack_payment_evidence.mjs";
import {FAMILY_PACK_SANDBOX} from "../billing/family_pack_contract.mjs";
import {STRIPE_SANDBOX_CATALOG} from "../billing/stripe_sandbox_catalog.mjs";
const nowSeconds=1800000000,userId="11111111-1111-4111-8111-111111111111",customerId="cus_test",subscriptionId="sub_test";
const list=data=>({data,has_more:false});
const price=p=>({id:p.priceId,product:p.productId,active:true,livemode:false,currency:"usd",unit_amount:p.amountCents,billing_scheme:"per_unit",tax_behavior:"exclusive",recurring:{interval:"month",interval_count:1,usage_type:"licensed"}});
function fixture(plan="basic"){
 const base=price(STRIPE_SANDBOX_CATALOG.plans[plan]),family=price(FAMILY_PACK_SANDBOX),start=nowSeconds-100,end=nowSeconds+1000;
 const items=[{id:"si_base",price:base,quantity:1,current_period_start:start,current_period_end:end},{id:"si_family",price:family,quantity:1,current_period_start:start,current_period_end:end}];
 const total=base.unit_amount+299,invoice={id:"in_test",livemode:false,customer:customerId,subscription:subscriptionId,status:"paid",currency:"usd",amount_paid:total,amount_remaining:0,status_transitions:{paid_at:nowSeconds-90},lines:list(items.map(i=>({subscription_item:i.id,price:i.price.id,proration:false,quantity:1,amount:i.price.unit_amount,period:{start,end}})))};
 const subscription={id:subscriptionId,livemode:false,customer:customerId,metadata:{money_reboot_user_id:userId,money_reboot_plan:plan},status:"active",latest_invoice:invoice.id,items:list(items)};
 const payment={invoice:invoice.id,livemode:false,currency:"usd",status:"paid",amount_paid:total,payment:{type:"payment_intent",payment_intent:"pi_test"}};
 const charge={id:"ch_test",livemode:false,customer:customerId,currency:"usd",payment_intent:"pi_test",status:"succeeded",paid:true,captured:true,amount_captured:total,amount_refunded:0,disputed:false};
 const evidence={payments:list([payment]),chargesByIntent:{pi_test:list([charge])},riskByCharge:{ch_test:{disputes:list([]),warnings:list([])}}};
 return {context:{userId,customerId,subscriptionId,plan,nowSeconds,subscription,invoice},evidence,invoice,subscription,payment,charge,base};
}
const result=f=>reconcileFamilyPackPayment(f.context,f.evidence);
test("both approved monthly totals require paid current invoice and fully captured risk-cleared test payment",()=>{
 for(const plan of ["basic","plus"]){const f=fixture(plan);assert.deepEqual(result(f),{environment:"test",baseEligible:true,familyEligible:true,reason:"verified_both"});assert.equal(f.invoice.amount_paid,plan==="basic"?998:1498);}
});
test("base-only paid invoice never unlocks Family; missing or partial capture fails closed",()=>{
 const f=fixture();f.invoice.lines.data.pop();f.invoice.amount_paid=f.base.unit_amount;f.payment.amount_paid=f.base.unit_amount;f.charge.amount_captured=f.base.unit_amount;
 assert.equal(result(f).baseEligible,true);assert.equal(result(f).familyEligible,false);
 f.charge.amount_captured=1;assert.equal(result(f).baseEligible,false);
});
test("partial refund preserves existing base policy but withholds Family; full refund revokes both",()=>{
 const f=fixture();f.charge.amount_refunded=299;assert.equal(result(f).baseEligible,true);assert.equal(result(f).familyEligible,false);
 f.charge.amount_refunded=f.charge.amount_captured;assert.equal(result(f).baseEligible,false);
});
test("scope mismatches, unknown risk, duplicate charges or intents, disputed and incomplete evidence deny both",()=>{
 for(const change of [
 f=>f.subscription.metadata.money_reboot_plan="plus",f=>f.invoice.amount_remaining=1,f=>f.invoice.status_transitions.paid_at=nowSeconds+3,
 f=>f.payment.invoice="in_other",f=>f.charge.customer="cus_other",f=>f.charge.livemode=true,
 f=>f.evidence.payments.has_more=true,f=>delete f.evidence.riskByCharge.ch_test,
 f=>f.evidence.payments.data.push(f.payment),f=>f.evidence.chargesByIntent.pi_test.data.push(f.charge),
 f=>f.charge.disputed=true,f=>f.evidence.riskByCharge.ch_test.warnings.data.push({livemode:false,charge:"ch_test",actionable:true}),
 f=>f.evidence.riskByCharge.ch_test.disputes.data.push({livemode:false,charge:"ch_test",status:"lost"})
 ]){const f=fixture();change(f);assert.equal(result(f).baseEligible,false);assert.equal(result(f).familyEligible,false);}
});
