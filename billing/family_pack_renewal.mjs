// Sandbox-only renewal proposal. No Stripe mutation or entitlement grant.
// A trusted backend must retrieve subscription, customer and invoice directly,
// serialize changes per subscription, preview actual tax and bill, and obtain
// explicit customer confirmation before creating a Stripe schedule.
import {matchesPlanPrice} from "./stripe_contract.mjs";
import {STRIPE_SANDBOX_CATALOG} from "./stripe_sandbox_catalog.mjs";
import {FAMILY_PACK_SANDBOX,matchesFamilyPackPrice} from "./family_pack_contract.mjs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ref=x=>typeof x==="string"?x:x?.id;
const validId=(x,prefix)=>typeof x==="string"&&x.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(x);
function paidBase({subscription,invoice,userId,customerId,subscriptionId,plan,nowSeconds}){
 if(!["basic","plus"].includes(plan)||!uuid.test(userId)||!validId(customerId,"cus_")||!validId(subscriptionId,"sub_")||!Number.isSafeInteger(nowSeconds)||nowSeconds<=0)throw Error("Verified account and subscription required");
 if(subscription?.livemode!==false||subscription.id!==subscriptionId||ref(subscription.customer)!==customerId||subscription.metadata?.money_reboot_user_id!==userId||subscription.status!=="active"||subscription.pause_collection||subscription.pending_update||subscription.schedule||subscription.cancel_at||subscription.cancel_at_period_end||subscription.collection_method!=="charge_automatically")throw Error("Subscription requires individual review");
 const items=subscription.items?.data;
 if(subscription.items?.has_more!==false||!Array.isArray(items)||items.length!==1)throw Error("Expected exactly one existing base item");
 const base=items[0],price=base.price;
 if(!validId(base.id,"si_")||base.quantity!==1||price?.livemode!==false||price.billing_scheme!=="per_unit"||price.recurring?.usage_type!=="licensed"||price.transform_quantity||price.tax_behavior!=="exclusive"||!matchesPlanPrice(price,STRIPE_SANDBOX_CATALOG.plans[plan].priceId,plan))throw Error("Unverified base price");
 if(!Number.isSafeInteger(base.current_period_start)||!Number.isSafeInteger(base.current_period_end)||base.current_period_start>nowSeconds||base.current_period_end<=nowSeconds)throw Error("Current paid period required");
 if(invoice?.livemode!==false||!validId(invoice.id,"in_")||ref(subscription.latest_invoice)!==invoice.id||ref(invoice.customer)!==customerId||ref(invoice.parent?.subscription_details?.subscription??invoice.subscription)!==subscriptionId||invoice.status!=="paid"||invoice.currency!=="usd"||invoice.paid_out_of_band===true||!Number.isSafeInteger(invoice.amount_paid)||invoice.amount_paid<price.unit_amount||invoice.lines?.has_more!==false||!Array.isArray(invoice.lines?.data))throw Error("Paid base invoice required");
 const lines=invoice.lines.data.filter(line=>{
  const d=line.parent?.subscription_item_details;
  return ref(d?.subscription_item??line.subscription_item)===base.id&&ref(line.pricing?.price_details?.price??line.price)===price.id&&(d?.proration??line.proration)===false&&line.quantity===1&&line.amount===price.unit_amount&&line.period?.start===base.current_period_start&&line.period?.end===base.current_period_end;
 });
 if(lines.length!==1)throw Error("Current paid base line required");
 return base;
}
export function proposeFamilyPackAtRenewal(context){
 const base=paidBase(context);
 if(!matchesFamilyPackPrice(context.familyPrice))throw Error("Unverified Family Pack price");
 return Object.freeze({
  environment:"test",subscriptionId:context.subscriptionId,
  baseItemId:base.id,basePriceId:base.price.id,familyPriceId:FAMILY_PACK_SANDBOX.priceId,
  effectiveAt:base.current_period_end,monthlyBaseCents:base.price.unit_amount,
  monthlyAddOnCents:FAMILY_PACK_SANDBOX.amountCents,
  monthlySubtotalCents:base.price.unit_amount+FAMILY_PACK_SANDBOX.amountCents,
  immediateChargeCents:0,requiresStripePreview:true,requiresCustomerConfirmation:true,
  accessAfterPaidRenewal:true
 });
}
// Only a server-issued, short-lived, exact quote may be confirmed. This is
// a local consistency check, not a cryptographic signature or authorization.
export function confirmRenewalProposal({proposal,freshContext,confirmedQuote,nowSeconds}){
 const fresh=proposeFamilyPackAtRenewal(freshContext);
 if(!proposal||Object.keys(fresh).some(k=>fresh[k]!==proposal[k]))throw Error("Subscription changed; obtain a fresh quote");
 if(!confirmedQuote||confirmedQuote.confirmed!==true||confirmedQuote.environment!=="test"||confirmedQuote.subscriptionId!==fresh.subscriptionId||confirmedQuote.effectiveAt!==fresh.effectiveAt||confirmedQuote.monthlySubtotalCents!==fresh.monthlySubtotalCents||confirmedQuote.immediateChargeCents!==0||!Number.isSafeInteger(confirmedQuote.monthlyTotalCents)||confirmedQuote.monthlyTotalCents<fresh.monthlySubtotalCents||!Number.isSafeInteger(nowSeconds)||nowSeconds!==freshContext.nowSeconds||!Number.isSafeInteger(confirmedQuote.expiresAt)||confirmedQuote.expiresAt<=nowSeconds||confirmedQuote.expiresAt>nowSeconds+900||confirmedQuote.expiresAt>=fresh.effectiveAt)throw Error("Current confirmed Stripe preview required");
 return {subscriptionId:fresh.subscriptionId,effectiveAt:fresh.effectiveAt,basePriceId:fresh.basePriceId,familyPriceId:fresh.familyPriceId,prorationBehavior:"none",accessAfterPaidRenewal:true};
}
