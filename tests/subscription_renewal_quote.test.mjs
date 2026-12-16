import test from "node:test";
import assert from "node:assert/strict";
import {proposeSubscriptionChange} from "../billing/subscription_change.mjs";
import {STRIPE_SANDBOX_CATALOG as catalog,LEGACY_SANDBOX_PRICES as legacy} from "../billing/stripe_sandbox_catalog.mjs";
import {FAMILY_PACK_SANDBOX} from "../billing/family_pack_contract.mjs";
const uid="11111111-1111-4111-8111-111111111111",customerId="cus_test",subscriptionId="sub_test",nowSeconds=1800000000,start=nowSeconds-100,end=nowSeconds+86400;
const price=p=>({id:p.priceId,product:p.productId,active:true,livemode:false,currency:"usd",unit_amount:p.amountCents,billing_scheme:"per_unit",tax_behavior:"exclusive",recurring:{interval:"month",interval_count:1,usage_type:"licensed"}});
const item=(id,p)=>({id,price:price(p),quantity:1,current_period_start:start,current_period_end:end});
function fixture(plan,currentFamily,targetPlan,targetFamily,legacyBase=false){
 const items=[item("si_base",(legacyBase?legacy:catalog.plans)[plan]),...(currentFamily?[item("si_family",FAMILY_PACK_SANDBOX)]:[])];
 const paid=items.reduce((sum,i)=>sum+i.price.unit_amount,0);
 const invoice={id:"in_test",livemode:false,customer:customerId,parent:{subscription_details:{subscription:subscriptionId}},status:"paid",currency:"usd",amount_paid:paid,amount_remaining:0,lines:{has_more:false,data:items.map(i=>({parent:{subscription_item_details:{subscription_item:i.id,proration:false}},pricing:{price_details:{price:i.price.id}},quantity:1,amount:i.price.unit_amount,period:{start,end}}))}};
 const subscription={automatic_tax:{enabled:true,liability:{type:"self"},disabled_reason:null},id:subscriptionId,livemode:false,customer:customerId,metadata:{money_reboot_user_id:uid},status:"active",collection_method:"charge_automatically",latest_invoice:invoice.id,items:{data:items,has_more:false}};
 return {sessionId:"22222222-2222-4222-8222-222222222222",userId:uid,customerId,subscriptionId,plan,nowSeconds,subscription,invoice,familyPrice:price(FAMILY_PACK_SANDBOX),targetPlan,targetFamily,targetBasePrice:price(catalog.plans[targetPlan]),verifiedMembership:{userId:uid,customerId,subscriptionId,plan,status:"active",environment:"test",periodEnd:end},verifiedPayment:{invoiceId:invoice.id,riskClear:true,remainingCents:paid}};
}
import {buildRenewalPreviewRequest,issueRenewalQuote,publicRenewalQuote,confirmStoredRenewalQuote} from "../billing/subscription_renewal_quote.mjs";
const quoteId="33333333-3333-4333-8333-333333333333";
function preview(c,tax=0) {
 const p=proposeSubscriptionChange(c);
 const baseSubtotal=p.nextMonthlySubtotalCents-(p.targetFamily?FAMILY_PACK_SANDBOX.amountCents:0);
 const taxEntry=amount=>({amount,tax_behavior:"exclusive",taxability_reason:tax?"standard_rated":"not_collecting"});
 const lines=p.nextItems.map((i,n)=>{const amount=n?FAMILY_PACK_SANDBOX.amountCents:baseSubtotal;return {
  livemode:false,currency:"usd",quantity:1,amount,subtotal:amount,
  pricing:{type:"price_details",price_details:{price:i.price}},parent:{type:"subscription_item_details",subscription_item_details:{subscription:subscriptionId,proration:false}},
  period:{start:p.effectiveAt,end:p.effectiveAt+30*86400},discount_amounts:[],pretax_credit_amounts:[],taxes:[taxEntry(n?0:tax)]};
 });
 return {id:"upcoming_in_fixture",object:"invoice",livemode:false,status:"draft",currency:"usd",customer:customerId,parent:{type:"subscription_details",subscription_details:{subscription:subscriptionId}},
  automatic_tax:{enabled:true,status:"complete",disabled_reason:null},starting_balance:0,ending_balance:0,pre_payment_credit_notes_amount:0,post_payment_credit_notes_amount:0,total_discount_amounts:[],shipping_cost:null,
  subtotal:p.nextMonthlySubtotalCents,subtotal_excluding_tax:p.nextMonthlySubtotalCents,total_excluding_tax:p.nextMonthlySubtotalCents,total:p.nextMonthlySubtotalCents+tax,amount_due:p.nextMonthlySubtotalCents+tax,
  total_taxes:[taxEntry(tax)],lines:{has_more:false,data:lines}};
}
function consent(record){const {quoteId,targetPlan,targetFamily,effectiveAt,subtotalCents,taxCents,totalCents,immediateChargeCents}=publicRenewalQuote(record);return {accepted:true,quoteId,targetPlan,targetFamily,effectiveAt,subtotalCents,taxCents,totalCents,immediateChargeCents};}
function setup(c=fixture("plus",true,"basic",true),tax=0){const v=preview(c,tax);const record=issueRenewalQuote({context:c,preview:v,quoteId});return {record,context:c,freshPreview:v,consent:consent(record)};}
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
