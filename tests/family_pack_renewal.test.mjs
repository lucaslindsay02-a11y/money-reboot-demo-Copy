import test from "node:test";
import assert from "node:assert/strict";
import {proposeFamilyPackAtRenewal,confirmRenewalProposal} from "../billing/family_pack_renewal.mjs";
import {FAMILY_PACK_SANDBOX} from "../billing/family_pack_contract.mjs";
import {STRIPE_SANDBOX_CATALOG} from "../billing/stripe_sandbox_catalog.mjs";
const userId="11111111-1111-4111-8111-111111111111",customerId="cus_test",subscriptionId="sub_test",nowSeconds=1800000000;
const price=p=>({id:p.priceId,product:p.productId,active:true,livemode:false,currency:"usd",unit_amount:p.amountCents,billing_scheme:"per_unit",tax_behavior:"exclusive",recurring:{interval:"month",interval_count:1,usage_type:"licensed"}});
function fixture(plan="basic"){
 const base=price(STRIPE_SANDBOX_CATALOG.plans[plan]);
 const item={id:"si_base",price:base,quantity:1,current_period_start:nowSeconds-100,current_period_end:nowSeconds+86400};
 const invoice={id:"in_test",livemode:false,customer:customerId,parent:{subscription_details:{subscription:subscriptionId}},status:"paid",currency:"usd",amount_paid:base.unit_amount,lines:{has_more:false,data:[{parent:{subscription_item_details:{subscription_item:item.id,proration:false}},pricing:{price_details:{price:base.id}},quantity:1,amount:base.unit_amount,period:{start:item.current_period_start,end:item.current_period_end}}]}};
 const subscription={id:subscriptionId,livemode:false,customer:customerId,metadata:{money_reboot_user_id:userId},status:"active",collection_method:"charge_automatically",latest_invoice:invoice.id,items:{data:[item],has_more:false}};
 return {userId,customerId,subscriptionId,plan,nowSeconds,subscription,invoice,familyPrice:price(FAMILY_PACK_SANDBOX)};
}
test("renewal proposal keeps the existing plan and adds $2.99 without an immediate charge",()=>{
 for(const plan of ["basic","plus"]){
  const c=fixture(plan),p=proposeFamilyPackAtRenewal(c);
  assert.equal(p.basePriceId,STRIPE_SANDBOX_CATALOG.plans[plan].priceId);
  assert.equal(p.monthlySubtotalCents,c.subscription.items.data[0].price.unit_amount+299);
  assert.equal(p.immediateChargeCents,0);
  assert.equal(p.effectiveAt,c.subscription.items.data[0].current_period_end);
  assert.equal(p.accessAfterPaidRenewal,true);
 }
});
test("duplicate add-ons, pending changes, cancellation, unpaid invoices and wrong account fail closed",()=>{
 const c=fixture(),s=c.subscription;
 for(const bad of [{...s,items:{data:[...s.items.data,{id:"si_family",price:c.familyPrice,quantity:1}],has_more:false}},{...s,pending_update:{}},{...s,schedule:"sub_sched_test"},{...s,cancel_at_period_end:true},{...s,livemode:true},{...s,customer:"cus_other"}])assert.throws(()=>proposeFamilyPackAtRenewal({...c,subscription:bad}));
 assert.throws(()=>proposeFamilyPackAtRenewal({...c,invoice:{...c.invoice,status:"open"}}));
 assert.throws(()=>proposeFamilyPackAtRenewal({...c,userId:"22222222-2222-4222-8222-222222222222"}));
});
test("confirmation requires a fresh exact quote, no immediate charge, and affirmative consent",()=>{
 const c=fixture(),p=proposeFamilyPackAtRenewal(c);
 const q={confirmed:true,environment:"test",subscriptionId:p.subscriptionId,effectiveAt:p.effectiveAt,monthlySubtotalCents:p.monthlySubtotalCents,monthlyTotalCents:p.monthlySubtotalCents+100,immediateChargeCents:0,expiresAt:nowSeconds+300};
 const args={proposal:p,freshContext:c,confirmedQuote:q,nowSeconds};
 assert.deepEqual(confirmRenewalProposal(args),{subscriptionId:p.subscriptionId,effectiveAt:p.effectiveAt,basePriceId:p.basePriceId,familyPriceId:p.familyPriceId,prorationBehavior:"none",accessAfterPaidRenewal:true});
 for(const bad of [{...q,confirmed:false},{...q,expiresAt:nowSeconds},{...q,monthlyTotalCents:0},{...q,immediateChargeCents:299},{...q,subscriptionId:"sub_other"},{...q,monthlySubtotalCents:999}])assert.throws(()=>confirmRenewalProposal({...args,confirmedQuote:bad}));
 assert.throws(()=>confirmRenewalProposal({...args,proposal:{...p,effectiveAt:p.effectiveAt+1}}));
});
