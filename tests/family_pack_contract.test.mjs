import test from "node:test";
import assert from "node:assert/strict";
import {FAMILY_PACK_SANDBOX,matchesFamilyPackPrice,buildFamilyPackSandboxCheckout,eligibleSandboxFamilyPack,eligibleSandboxBaseWithOptionalFamily} from "../billing/family_pack_contract.mjs";
import {STRIPE_SANDBOX_CATALOG} from "../billing/stripe_sandbox_catalog.mjs";
const userId="11111111-1111-4111-8111-111111111111",customerId="cus_test",subscriptionId="sub_test";
const nowSeconds=1800000000;
const price=(p)=>({id:p.priceId,product:p.productId,active:true,livemode:false,currency:"usd",unit_amount:p.amountCents,billing_scheme:"per_unit",tax_behavior:"exclusive",recurring:{interval:"month",interval_count:1,usage_type:"licensed"}});
const family=price(FAMILY_PACK_SANDBOX);
const base=price(STRIPE_SANDBOX_CATALOG.plans.basic);
const item=(id,price)=>({id,price,quantity:1,current_period_start:nowSeconds-100,current_period_end:nowSeconds+1000});
const items=[item("si_base",base),item("si_family",family)];
const line=i=>({parent:{subscription_item_details:{subscription_item:i.id,proration:false}},pricing:{price_details:{price:i.price.id}},quantity:1,amount:i.price.unit_amount,period:{start:i.current_period_start,end:i.current_period_end}});
const invoice={id:"in_test",livemode:false,customer:customerId,parent:{subscription_details:{subscription:subscriptionId}},status:"paid",currency:"usd",amount_paid:base.unit_amount+family.unit_amount,lines:{data:items.map(line),has_more:false}};
const subscription={id:subscriptionId,livemode:false,customer:customerId,metadata:{money_reboot_user_id:userId},status:"active",latest_invoice:invoice.id,items:{data:items,has_more:false}};
const context={userId,customerId,subscriptionId,plan:"basic",nowSeconds,subscription,invoice};
const check=overrides=>eligibleSandboxFamilyPack({...context,...overrides});
test("Family Pack uses a verified $2.99 exclusive-tax monthly sandbox price",()=>{
 assert.equal(FAMILY_PACK_SANDBOX.checkoutEnabled,false);
 assert.equal(FAMILY_PACK_SANDBOX.amountCents,299);
 assert.equal(matchesFamilyPackPrice(family),true);
 for(const bad of [{...family,livemode:true},{...family,unit_amount:399},{...family,product:"prod_other"},{...family,tax_behavior:"inclusive"},{...family,recurring:{...family.recurring,usage_type:"metered"}}])assert.equal(matchesFamilyPackPrice(bad),false);
});
test("New sandbox checkout contains exactly one base plan and one optional family item",()=>{
 for(const plan of ["basic","plus"]){
  const basePrice=price(STRIPE_SANDBOX_CATALOG.plans[plan]);
  const params=buildFamilyPackSandboxCheckout({plan,userId,basePrice,familyPrice:family,existingSubscription:false,successUrl:"https://money-reboot-demo.onrender.com/?checkout=success",cancelUrl:"https://money-reboot-demo.onrender.com/?checkout=cancel"});
  assert.deepEqual(params.line_items,[{price:basePrice.id,quantity:1},{price:family.id,quantity:1}]);
  assert.equal(params.subscription_data.metadata.money_reboot_family_pack,"true");
  assert.equal(params.subscription_data.metadata.money_reboot_user_id,userId);
  assert.equal(params.automatic_tax.enabled,true);
 }
 assert.throws(()=>buildFamilyPackSandboxCheckout({plan:"basic",userId,basePrice:base,familyPrice:family,existingSubscription:true}),/Existing subscription/);
});
test("Eligible family membership requires two distinct licensed items and a matching paid full-period invoice",()=>{
 assert.equal(check({}),true);
 for(const bad of [{...subscription,status:"past_due"},{...subscription,livemode:true},{...subscription,pending_update:{}},{...subscription,customer:"cus_other"},{...subscription,items:{data:[items[0]],has_more:false}},{...subscription,items:{data:[items[0],items[1],items[1]],has_more:false}},{...subscription,items:{data:[items[0],{...items[1],quantity:2}],has_more:false}},{...subscription,items:{data:items,has_more:true}}])assert.equal(check({subscription:bad}),false);
});
test("Reject unpaid, unrelated, partial, discounted, duplicate, prorated or incomplete invoice evidence",()=>{
 for(const bad of [{...invoice,status:"open"},{...invoice,customer:"cus_other"},{...invoice,amount_paid:base.unit_amount},{...invoice,lines:{data:[line(items[0])],has_more:false}},{...invoice,lines:{data:invoice.lines.data,has_more:true}},{...invoice,lines:{data:[...invoice.lines.data,line(items[1])],has_more:false}},{...invoice,lines:{data:[line(items[0]),{...line(items[1]),parent:{subscription_item_details:{subscription_item:items[1].id,proration:true}}}],has_more:false}}])assert.equal(check({invoice:bad}),false);
 assert.equal(check({userId:"22222222-2222-4222-8222-222222222222"}),false);
 assert.equal(check({nowSeconds:nowSeconds+1001}),false);
});

test("adding an unpaid Family Pack preserves Basic access without unlocking Academy",()=>{
 const baseInvoice={...invoice,amount_paid:base.unit_amount,lines:{data:[line(items[0])],has_more:false}};
 assert.equal(eligibleSandboxBaseWithOptionalFamily({...context,invoice:baseInvoice}),true);
 assert.equal(eligibleSandboxFamilyPack({...context,invoice:baseInvoice}),false);
 assert.equal(eligibleSandboxBaseWithOptionalFamily(context),true);
 const removed={...subscription,items:{data:[items[0]],has_more:false}};
 assert.equal(eligibleSandboxBaseWithOptionalFamily({...context,subscription:removed}),true);
 assert.equal(eligibleSandboxFamilyPack({...context,subscription:removed}),false);
 assert.equal(eligibleSandboxBaseWithOptionalFamily({...context,invoice:{...invoice,status:"open"}}),false);
 assert.equal(eligibleSandboxBaseWithOptionalFamily({...context,userId:"22222222-2222-4222-8222-222222222222"}),false);
 assert.equal(eligibleSandboxBaseWithOptionalFamily({...context,subscription:{...subscription,items:{data:[items[0],{...items[1],price:{...family,unit_amount:1}}],has_more:false}}}),false);
});
