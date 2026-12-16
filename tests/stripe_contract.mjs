import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {
  BASIC_MONTHLY_CENTS,
  PLUS_MONTHLY_CENTS,
  matchesPlanPrice,
  buildCheckoutParams,
  eligibleSubscription,
  matchesPlusPrice,
  buildPlusCheckoutParams,
  verifyStripeWebhook,
  eligiblePlusSubscription
} from "../billing/stripe_contract.mjs";

const userId="11111111-1111-4111-8111-111111111111";
const priceId="price_moneyreboot1199";
const verifiedPrice={
  id:priceId,active:true,currency:"usd",unit_amount:1199,
  recurring:{interval:"month",interval_count:1},tax_behavior:"exclusive"
};
const nowSec=1765683000;
const validSubscription={
  status:"active",
  latest_invoice:{status:"paid"},
  current_period_end:nowSec+86400*30,
  items:{data:[{price:verifiedPrice,current_period_end:nowSec+86400*30}]}
};
const body=JSON.stringify({
  id:"evt_money_reboot_test_only",
  object:"event",type:"customer.subscription.updated",
  data:{object:{id:"sub_testing_only",status:"active"}}
});
const webhookSecret="whsec_fake_webhook_secret_for_unit_testing";
function sign(raw,{timestamp=nowSec,secret=webhookSecret}={}){
  const payload=String(timestamp)+"."+raw;
  const signature=createHmac("sha256",secret).update(payload).digest("hex");
  return "t="+timestamp+",v1="+signature;
}

test("Plus planned price is exactly 1199 cents, active USD monthly",()=>{
  assert.equal(PLUS_MONTHLY_CENTS,1199);
  assert.equal(matchesPlusPrice(verifiedPrice,priceId),true);
  for(const bad of [
    {...verifiedPrice,unit_amount:1399},
    {...verifiedPrice,active:false},
    {...verifiedPrice,currency:"eur"},
    {...verifiedPrice,recurring:{interval:"year",interval_count:1}},
    {...verifiedPrice,recurring:{interval:"month",interval_count:3}},
    {...verifiedPrice,id:"price_some_other_price"}
  ])assert.equal(matchesPlusPrice(bad,priceId),false);
});

test("checkout descriptor always ties subscription to supplied verified user",()=>{
  const result=buildPlusCheckoutParams({
    userId,configuredPriceId:priceId,verifiedPrice,
    successUrl:"https://money-reboot-demo.onrender.com/?checkout=success",
    cancelUrl:"https://money-reboot-demo.onrender.com/?checkout=cancel"
  });
  assert.equal(result.mode,"subscription");
  assert.equal(result.client_reference_id,userId);
  assert.equal(result.subscription_data.metadata.money_reboot_user_id,userId);
  assert.deepEqual(result.line_items,[{price:priceId,quantity:1}]);
});

test("invalid identity and an unverified price fail closed",()=>{
  assert.throws(()=>buildPlusCheckoutParams({
    userId:"customer_override",configuredPriceId:priceId,verifiedPrice,
    successUrl:"https://money-reboot-demo.onrender.com/",
    cancelUrl:"https://money-reboot-demo.onrender.com/"
  }),/Verified Supabase user ID/);
  assert.throws(()=>buildPlusCheckoutParams({
    userId,configuredPriceId:priceId,verifiedPrice:{...verifiedPrice,unit_amount:1},
    successUrl:"https://money-reboot-demo.onrender.com/",
    cancelUrl:"https://money-reboot-demo.onrender.com/"
  }),/Stripe Price/);
});

test("insecure checkout redirects are rejected",()=>{
  assert.throws(()=>buildPlusCheckoutParams({
    userId,configuredPriceId:priceId,verifiedPrice,
    successUrl:"http://unsafe.example.com",cancelUrl:"https://money-reboot-demo.onrender.com"
  }),/approved Money Reboot HTTPS/);
});

test("valid signed raw webhook is verified before parsed",()=>{
  const event=verifyStripeWebhook(Buffer.from(body),sign(body),webhookSecret,{nowMs:nowSec*1000});
  assert.equal(event.id,"evt_money_reboot_test_only");
  assert.equal(event.type,"customer.subscription.updated");
});

test("forged, modified, stale and unsigned webhooks are rejected",()=>{
  const header=sign(body);
  assert.throws(()=>verifyStripeWebhook(body.replace("active","canceled"),header,webhookSecret,{nowMs:nowSec*1000}),/signature mismatch/);
  assert.throws(()=>verifyStripeWebhook(body,sign(body,{secret:"whsec_wrong"}),webhookSecret,{nowMs:nowSec*1000}),/signature mismatch/);
  assert.throws(()=>verifyStripeWebhook(body,sign(body,{timestamp:nowSec-600}),webhookSecret,{nowMs:nowSec*1000}),/timestamp outside/);
  assert.throws(()=>verifyStripeWebhook(body,"t="+nowSec+",v1=malformed",webhookSecret,{nowMs:nowSec*1000}),/valid Stripe v1/);
  // Empty headers have no timestamp. A non-string header is a missing signature configuration.
  // Both must be rejected; their exact error reasons are intentionally different.
  assert.throws(()=>verifyStripeWebhook(body,"",webhookSecret,{nowMs:nowSec*1000}),/Invalid webhook timestamp/);
  assert.throws(()=>verifyStripeWebhook(body,null,webhookSecret,{nowMs:nowSec*1000}),/signature missing/);
});

test("subscription eligibility fails closed for canceled paused expired or wrong price",()=>{
  assert.equal(eligiblePlusSubscription(validSubscription,priceId,nowSec),true);
  assert.equal(eligiblePlusSubscription({...validSubscription,status:"canceled"},priceId,nowSec),false);
  assert.equal(eligiblePlusSubscription({...validSubscription,pause_collection:{behavior:"void"}},priceId,nowSec),false);
  assert.equal(eligiblePlusSubscription({...validSubscription,current_period_end:nowSec-1,items:{data:[{price:verifiedPrice,current_period_end:nowSec-1}]}},priceId,nowSec),false);
  assert.equal(eligiblePlusSubscription({...validSubscription,items:{data:[{price:{...verifiedPrice,unit_amount:1399},current_period_end:nowSec+4000}]}},priceId,nowSec),false);
  assert.equal(eligiblePlusSubscription({...validSubscription,items:{data:[]}},priceId,nowSec),false);
});


test("Basic costs $6.99 and is distinct from $11.99 Plus",()=>{
  assert.equal(BASIC_MONTHLY_CENTS,699);
  assert.equal(PLUS_MONTHLY_CENTS,1199);
  const basePrice={...verifiedPrice,id:"price_moneyreboot699",unit_amount:699};
  assert.equal(matchesPlanPrice(basePrice,basePrice.id,"basic"),true);
  assert.equal(matchesPlanPrice(basePrice,basePrice.id,"plus"),false);
  assert.equal(matchesPlanPrice(verifiedPrice,priceId,"plus"),true);
  assert.equal(matchesPlanPrice(verifiedPrice,priceId,"basic"),false);
  const noTax={...basePrice,tax_behavior:"unspecified"};
  assert.equal(matchesPlanPrice(noTax,basePrice.id,"basic"),false);
});

test("both plans require automatic Stripe Tax with billing address collection",()=>{
  for(const plan of ["basic","plus"]){
    const priceId=plan==="basic"?"price_moneyreboot699":"price_moneyreboot1199";
    const verifiedPrice={
      id:priceId,unit_amount:plan==="basic"?699:1199,active:true,
      currency:"usd",tax_behavior:"exclusive",
      recurring:{interval:"month",interval_count:1}
    };
    const params=buildCheckoutParams({
      plan,userId,configuredPriceId:priceId,verifiedPrice,
      successUrl:"https://money-reboot-demo.onrender.com/?checkout=success",
      cancelUrl:"https://money-reboot-demo.onrender.com/?checkout=cancel"
    });
    assert.deepEqual(params.automatic_tax,{enabled:true});
    assert.equal(params.billing_address_collection,"required");
    assert.equal(params.subscription_data.metadata.money_reboot_plan,plan);
    assert.equal(params.line_items[0].quantity,1);
  }
});

test("a paid invoice is required for either subscription tier",()=>{
  assert.equal(eligiblePlusSubscription({...validSubscription,latest_invoice:{status:"open"}},priceId,nowSec),false);
  assert.equal(eligiblePlusSubscription({...validSubscription,latest_invoice:null},priceId,nowSec),false);
  const basePrice={...verifiedPrice,id:"price_moneyreboot699",unit_amount:699};
  const baseSub={...validSubscription,items:{data:[{price:basePrice,current_period_end:nowSec+3600}]}};
  assert.equal(eligibleSubscription(baseSub,basePrice.id,"basic",nowSec),true);
  assert.equal(eligibleSubscription(baseSub,basePrice.id,"plus",nowSec),false);
});
