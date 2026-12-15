import test from "node:test";
import assert from "node:assert/strict";
import {STRIPE_SANDBOX_CATALOG as catalog} from "../billing/stripe_sandbox_catalog.mjs";
import {matchesPlanPrice, buildCheckoutParams} from "../billing/stripe_contract.mjs";

const userId="11111111-1111-4111-8111-111111111111";

test("Money Reboot Stripe catalog is test-only and cannot activate checkout",()=>{
  assert.equal(catalog.environment,"test");
  assert.equal(catalog.checkoutEnabled,false);
  assert.equal(catalog.taxRegistrationVerified,false);
  assert.equal(catalog.pricesIncludeTax,false);
});
test("saved sandbox prices align with contract and advertise exactly one monthly tier",()=>{
  const ids=new Set();
  for(const tier of ["basic","plus"]){
    const p=catalog.plans[tier];
    assert.match(p.productId,/^prod_[A-Za-z0-9]+$/);
    assert.match(p.priceId,/^price_[A-Za-z0-9]+$/);
    assert.equal(ids.has(p.priceId),false);
    ids.add(p.priceId);
    const verifiedPrice={
      id:p.priceId, active:true, currency:p.currency,
      unit_amount:p.amountCents, recurring:{interval:p.interval,interval_count:1},
      tax_behavior:p.taxBehavior
    };
    assert.equal(matchesPlanPrice(verifiedPrice,p.priceId,tier),true);
    const params=buildCheckoutParams({
      plan:tier,userId,configuredPriceId:p.priceId,verifiedPrice,
      successUrl:"https://money-reboot-demo.onrender.com/?checkout=success",
      cancelUrl:"https://money-reboot-demo.onrender.com/?checkout=cancel"
    });
    assert.deepEqual(params.automatic_tax,{enabled:true});
    assert.equal(params.line_items.length,1);
    assert.equal(params.line_items[0].price,p.priceId);
    assert.equal(params.subscription_data.metadata.money_reboot_plan,tier);
    assert.equal(params.client_reference_id,userId);
  }
  assert.equal(catalog.plans.basic.amountCents,699);
  assert.equal(catalog.plans.plus.amountCents,1199);
});
