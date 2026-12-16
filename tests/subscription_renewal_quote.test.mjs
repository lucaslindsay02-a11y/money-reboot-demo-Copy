import test from "node:test";
import assert from "node:assert/strict";
import {STRIPE_SANDBOX_CATALOG as catalog,LEGACY_SANDBOX_PRICES as legacy} from "../billing/stripe_sandbox_catalog.mjs";
import {FAMILY_PACK_SANDBOX} from "../billing/family_pack_contract.mjs";
import {buildRenewalPreviewRequest,issueRenewalQuote,publicRenewalQuote,confirmStoredRenewalQuote} from "../billing/subscription_renewal_quote.mjs";
import {uid,customerId,subscriptionId,nowSeconds,start,end,quoteId,fixture,preview,consent,setup} from "./subscription_renewal_fixture.mjs";
test("all twelve item transitions preview the intended renewal price and preserve item identity",()=>{
 let count=0;
 for(const plan of ["basic","plus"])for(const existing of [false,true])for(const target of ["basic","plus"])for(const family of [false,true]){
  if(plan===target&&existing===family)continue;
  count++;
  const c=fixture(plan,existing,target,family),req=buildRenewalPreviewRequest(c);
  assert.equal(req.subscription,subscriptionId);
  assert.equal(req.subscription_details.proration_behavior,"none");
  const expected=[{id:"si_base",price:catalog.plans[target].priceId,quantity:1}];
  if(existing&&family)expected.push({id:"si_family",price:FAMILY_PACK_SANDBOX.priceId,quantity:1});
  else if(existing)expected.push({id:"si_family",deleted:true});
  else if(family)expected.push({price:FAMILY_PACK_SANDBOX.priceId,quantity:1});
  assert.deepEqual(req.subscription_details.items,expected);
  const args=setup(c,100);
  const pub=publicRenewalQuote(args.record);
  assert.equal(pub.totalCents,catalog.plans[target].amountCents+(family?FAMILY_PACK_SANDBOX.amountCents:0)+100);
  const i=confirmStoredRenewalQuote(args);
  assert.equal(i.effectiveAt,end);assert.equal(i.prorationBehavior,"none");assert.equal(i.accessAfterPaidRenewal,true);
  assert.equal(i.metadata.money_reboot_plan,target);assert.equal(i.metadata.money_reboot_family_pack,family?"true":"");
 }
 assert.equal(count,12);
});
test("legacy base price preserved only on same-plan add-on changes",()=>{
 const c=fixture("basic",false,"basic",true,true);
 assert.equal(buildRenewalPreviewRequest(c).subscription_details.items[0].price,legacy.basic.priceId);
 assert.equal(publicRenewalQuote(setup(c).record).subtotalCents,1298);
 const d=fixture("basic",false,"plus",true,true);
 assert.equal(buildRenewalPreviewRequest(d).subscription_details.items[0].price,catalog.plans.plus.priceId);
});
test("actual-shaped tax-not-collecting preview and minimal public fields",()=>{
 const {record}=setup(),p=publicRenewalQuote(record);
 assert.equal(p.subtotalCents,998);assert.equal(p.taxCents,0);assert.equal(p.totalCents,998);assert.equal(p.taxStatus,"sandbox_tax_not_collecting");
 assert.equal(p.expiresAt,nowSeconds+300);assert.equal(p.immediateChargeCents,0);
 assert.deepEqual(Object.keys(p).sort(),["quoteId","currentPlan","currentFamily","targetPlan","targetFamily","effectiveAt","expiresAt","subtotalCents","taxCents","totalCents","immediateChargeCents","taxStatus","accessAfterPaidRenewal"].sort());
});
test("rejects provider preview discrepancies including pagination, currency, ownership, credits, and tax",()=>{
 const c=fixture("plus",true,"basic",true);
 const mutations=[
  v=>v.livemode=true,v=>v.customer="cus_other",v=>v.currency="eur",v=>v.parent.subscription_details.subscription="sub_other",
  v=>v.id="in_real",v=>v.status="paid",v=>v.lines.has_more=true,v=>v.lines.data.pop(),v=>v.lines.data.push(v.lines.data[0]),
  v=>v.lines.data[0].pricing.price_details.price="price_wrong",v=>v.lines.data[0].pricing.price_details.price=v.lines.data[1].pricing.price_details.price,
  v=>v.lines.data[0].parent.subscription_item_details.proration=true,v=>v.lines.data[0].parent.subscription_item_details.subscription="sub_wrong",
  v=>v.lines.data[0].period.start++,v=>v.lines.data[1].period.end++,v=>v.lines.data[0].quantity=2,v=>v.lines.data[0].amount++,
  v=>v.lines.data[0].subtotal++,v=>v.lines.data[0].taxes=[],v=>v.total_taxes=[],v=>v.total_taxes[0].amount=1,v=>v.total_taxes[0].tax_behavior="inclusive",
  v=>v.total_taxes[0].taxability_reason="standard_rated",v=>v.lines.data[0].discount_amounts=[{amount:1}],
  v=>v.lines.data[0].pretax_credit_amounts=[{amount:1}],v=>v.starting_balance=-1,v=>v.ending_balance=-1,v=>v.pre_payment_credit_notes_amount=1,
  v=>v.post_payment_credit_notes_amount=1,v=>v.total_discount_amounts=[{amount:1}],v=>v.shipping_cost={amount_total:1},
  v=>v.automatic_tax.enabled=false,v=>v.automatic_tax.status="requires_location_inputs",v=>v.amount_due++,v=>v.subtotal_excluding_tax--
 ];
 for(const mutate of mutations){const v=preview(c);mutate(v);assert.throws(()=>issueRenewalQuote({context:c,preview:v,quoteId}));}
});
test("rejects unsupported subscription settings and invalid session/quote identifiers",()=>{
 const c=fixture("plus",false,"basic",true);
 for(const patch of [{automatic_tax:{enabled:false}},{automatic_tax:{enabled:true,liability:{type:"account"}}},{schedule:"sub_sched_test"},{pause_collection:{}},{default_tax_rates:["txr_test"]},{default_source:"src_test"},{trial_start:1},{billing_thresholds:{}},{transfer_data:{}},{cancel_at_period_end:true}]){
  assert.throws(()=>buildRenewalPreviewRequest({...c,subscription:{...c.subscription,...patch}}));
 }
 assert.throws(()=>buildRenewalPreviewRequest({...c,sessionId:"bad"}));
 assert.throws(()=>issueRenewalQuote({context:c,preview:preview(c),quoteId:"bad"}));
});
test("consent must be exact and quote bound to authenticated owner, session and expiration",()=>{
 const args=setup();
 for(const patch of [{accepted:false},{quoteId:"44444444-4444-4444-8444-444444444444"},{targetPlan:"plus"},{targetFamily:false},{effectiveAt:end+1},{subtotalCents:1},{taxCents:1},{totalCents:1},{immediateChargeCents:1},{extra:true}]){
  assert.throws(()=>confirmStoredRenewalQuote({...args,consent:{...args.consent,...patch}}));
 }
 for(const patch of [{sessionId:"44444444-4444-4444-8444-444444444444"},{userId:"44444444-4444-4444-8444-444444444444"},{nowSeconds:nowSeconds+300},{targetFamily:false},{targetPlan:"plus"}]){
  assert.throws(()=>confirmStoredRenewalQuote({...args,context:{...args.context,...patch}}));
 }
 assert.throws(()=>confirmStoredRenewalQuote({...args,record:{...args.record,quote:{...args.record.quote,expiresAt:NaN}}}));
});
test("server must revalidate fresh preview; tax or subscription evidence change requires fresh consent",()=>{
 const a=setup();
 assert.throws(()=>confirmStoredRenewalQuote({...a,freshPreview:preview(a.context,23)}));
 const v=structuredClone(a.freshPreview);v.total_taxes[0].taxability_reason="standard_rated";v.lines.data.forEach(l=>l.taxes[0].taxability_reason="standard_rated");
 assert.throws(()=>confirmStoredRenewalQuote({...a,freshPreview:v}));
 const c=structuredClone(a.context);c.invoice.id="in_new";c.subscription.latest_invoice="in_new";c.verifiedPayment.invoiceId="in_new";
 assert.throws(()=>confirmStoredRenewalQuote({...a,context:c}));
 const result=confirmStoredRenewalQuote({...a,context:{...a.context,nowSeconds:nowSeconds+1}});
 assert.equal(result.expectedInvoiceId,"in_test");assert.equal(result.prorationBehavior,"none");assert.equal(result.accessAfterPaidRenewal,true);
 assert.equal(result.scheduleId,undefined);assert.equal(result.entitlements,undefined);
});
