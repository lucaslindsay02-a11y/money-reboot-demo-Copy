import {proposeSubscriptionChange} from "../billing/subscription_change.mjs";
import {STRIPE_SANDBOX_CATALOG as catalog,LEGACY_SANDBOX_PRICES as legacy} from "../billing/stripe_sandbox_catalog.mjs";
import {FAMILY_PACK_SANDBOX} from "../billing/family_pack_contract.mjs";
export const uid="11111111-1111-4111-8111-111111111111",customerId="cus_test",subscriptionId="sub_test",nowSeconds=1800000000,start=nowSeconds-100,end=nowSeconds+86400;
const price=p=>({id:p.priceId,product:p.productId,active:true,livemode:false,currency:"usd",unit_amount:p.amountCents,billing_scheme:"per_unit",tax_behavior:"exclusive",recurring:{interval:"month",interval_count:1,usage_type:"licensed"}});
const item=(id,p)=>({id,price:price(p),quantity:1,current_period_start:start,current_period_end:end});
export function fixture(plan,currentFamily,targetPlan,targetFamily,legacyBase=false){
 const items=[item("si_base",(legacyBase?legacy:catalog.plans)[plan]),...(currentFamily?[item("si_family",FAMILY_PACK_SANDBOX)]:[])];
 const paid=items.reduce((sum,i)=>sum+i.price.unit_amount,0);
 const invoice={id:"in_test",livemode:false,customer:customerId,parent:{subscription_details:{subscription:subscriptionId}},status:"paid",currency:"usd",amount_paid:paid,amount_remaining:0,lines:{has_more:false,data:items.map(i=>({parent:{subscription_item_details:{subscription_item:i.id,proration:false}},pricing:{price_details:{price:i.price.id}},quantity:1,amount:i.price.unit_amount,period:{start,end}}))}};
 const subscription={automatic_tax:{enabled:true,liability:{type:"self"},disabled_reason:null},id:subscriptionId,livemode:false,customer:customerId,metadata:{money_reboot_user_id:uid},status:"active",collection_method:"charge_automatically",latest_invoice:invoice.id,items:{data:items,has_more:false}};
 return {sessionId:"22222222-2222-4222-8222-222222222222",userId:uid,customerId,subscriptionId,plan,nowSeconds,subscription,invoice,familyPrice:price(FAMILY_PACK_SANDBOX),targetPlan,targetFamily,targetBasePrice:price(catalog.plans[targetPlan]),verifiedMembership:{userId:uid,customerId,subscriptionId,plan,status:"active",environment:"test",periodEnd:end},verifiedPayment:{invoiceId:invoice.id,riskClear:true,remainingCents:paid}};
}
import {buildRenewalPreviewRequest,issueRenewalQuote,publicRenewalQuote,confirmStoredRenewalQuote} from "../billing/subscription_renewal_quote.mjs";
export const quoteId="33333333-3333-4333-8333-333333333333";
export function preview(c,tax=0) {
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
export function consent(record){const {quoteId,targetPlan,targetFamily,effectiveAt,subtotalCents,taxCents,totalCents,immediateChargeCents}=publicRenewalQuote(record);return {accepted:true,quoteId,targetPlan,targetFamily,effectiveAt,subtotalCents,taxCents,totalCents,immediateChargeCents};}
export function setup(c=fixture("plus",true,"basic",true),tax=0){const v=preview(c,tax);const record=issueRenewalQuote({context:c,preview:v,quoteId});return {record,context:c,freshPreview:v,consent:consent(record)};}
