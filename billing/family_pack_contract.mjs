// Sandbox-only server contract; not a checkout endpoint. No live charges.
import {buildCheckoutParams,matchesPlanPrice} from "./stripe_contract.mjs";
import {STRIPE_SANDBOX_CATALOG} from "./stripe_sandbox_catalog.mjs";
export const FAMILY_PACK_SANDBOX=Object.freeze({
 environment:"test",checkoutEnabled:false,productId:"prod_Vog64tgiAwlrSA",
 priceId:"price_1Un2kj3sMfEtaFyhiJTShlgf",amountCents:299,currency:"usd",
 interval:"month",taxBehavior:"exclusive"
});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=(value,prefix)=>typeof value==="string"&&value.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(value);
const ref=value=>typeof value==="string"?value:value?.id;
const fixedMonthly=price=>price?.livemode===false&&price.active===true&&price.currency==="usd"&&price.recurring?.interval==="month"&&price.recurring?.interval_count===1&&price.recurring?.usage_type==="licensed"&&price.tax_behavior==="exclusive"&&price.billing_scheme==="per_unit"&&!price.transform_quantity;
export function matchesFamilyPackPrice(price){
 return Boolean(fixedMonthly(price)&&price.id===FAMILY_PACK_SANDBOX.priceId&&ref(price.product)===FAMILY_PACK_SANDBOX.productId&&price.unit_amount===FAMILY_PACK_SANDBOX.amountCents);
}
function basePriceMatches(price,plan){
 return ["basic","plus"].includes(plan)&&fixedMonthly(price)&&matchesPlanPrice(price,STRIPE_SANDBOX_CATALOG.plans[plan].priceId,plan);
}
// This only builds parameters for a verified NEW subscription. Existing
// subscribers require a separately reviewed item-update and invoice-preview flow.
export function buildFamilyPackSandboxCheckout({plan,userId,basePrice,familyPrice,successUrl,cancelUrl,existingSubscription}){
 if(existingSubscription!==false)throw Error("Existing subscription status must be verified before checkout");
 if(!basePriceMatches(basePrice,plan)||!matchesFamilyPackPrice(familyPrice)||basePrice.id===familyPrice.id)throw Error("Unverified sandbox price");
 const params=buildCheckoutParams({plan,userId,configuredPriceId:basePrice.id,verifiedPrice:basePrice,successUrl,cancelUrl});
 params.line_items.push({price:familyPrice.id,quantity:1});
 params.subscription_data.metadata.money_reboot_family_pack="true";
 return params;
}
// Input must be freshly retrieved by a trusted server from the configured
// Stripe sandbox, with a separately verified account/subscription mapping and
// full invoice line list. This predicate never grants production entitlements.
export function eligibleSandboxFamilyPack({subscription,invoice,userId,customerId,subscriptionId,plan,nowSeconds}){
 if(!uuid.test(String(userId))||!id(customerId,"cus_")||!id(subscriptionId,"sub_")||!Number.isSafeInteger(nowSeconds)||nowSeconds<=0)return false;
 if(subscription?.livemode!==false||subscription.id!==subscriptionId||ref(subscription.customer)!==customerId||subscription.metadata?.money_reboot_user_id!==userId||subscription.status!=="active"||subscription.pause_collection||subscription.pending_update||(subscription.cancel_at&&subscription.cancel_at<=nowSeconds))return false;
 const items=subscription.items?.data;
 if(subscription.items?.has_more!==false||!Array.isArray(items)||items.length!==2||items.some(x=>x.quantity!==1||!id(x.id,"si_")))return false;
 const base=items.find(x=>basePriceMatches(x.price,plan)),family=items.find(x=>matchesFamilyPackPrice(x.price));
 if(!base||!family||base.id===family.id)return false;
 if(!items.every(x=>Number.isSafeInteger(x.current_period_start)&&Number.isSafeInteger(x.current_period_end)&&x.current_period_start<=nowSeconds&&x.current_period_end>nowSeconds))return false;
 if(base.current_period_start!==family.current_period_start||base.current_period_end!==family.current_period_end)return false;
 if(invoice?.livemode!==false||!id(invoice.id,"in_")||ref(subscription.latest_invoice)!==invoice.id||ref(invoice.customer)!==customerId||ref(invoice.parent?.subscription_details?.subscription??invoice.subscription)!==subscriptionId||invoice.status!=="paid"||invoice.currency!=="usd"||invoice.paid_out_of_band===true||!Number.isSafeInteger(invoice.amount_paid)||invoice.amount_paid<base.price.unit_amount+family.price.unit_amount)return false;
 const lines=invoice.lines?.data;
 if(invoice.lines?.has_more!==false||!Array.isArray(lines))return false;
 // Require an actual paid, non-prorated full-period line for EACH item.
 // Conservative pre-launch contract: discounts, partial-period updates and
 // alternative billing arrangements require a separate reviewed flow.
 return items.every(item=>{
  const matches=lines.filter(line=>{
   const details=line.parent?.subscription_item_details;
   const itemId=ref(details?.subscription_item??line.subscription_item);
   const priceId=ref(line.pricing?.price_details?.price??line.price);
   const proration=details?.proration??line.proration;
   return itemId===item.id&&priceId===item.price.id&&proration===false&&line.quantity===1&&line.amount===item.price.unit_amount&&line.period?.start===item.current_period_start&&line.period?.end===item.current_period_end;
  });
  return matches.length===1;
 });
}

// Separate base-plan access from Family Pack eligibility: an unpaid add-on
// must not revoke the already-paid base plan. Server mapping is mandatory.
// Sandbox only; not wired to the production membership resolver.
export function eligibleSandboxBaseWithOptionalFamily({subscription,invoice,userId,customerId,subscriptionId,plan,nowSeconds}){
 if(!uuid.test(String(userId))||!id(customerId,"cus_")||!id(subscriptionId,"sub_")||!Number.isSafeInteger(nowSeconds)||nowSeconds<=0)return false;
 if(subscription?.livemode!==false||subscription.id!==subscriptionId||ref(subscription.customer)!==customerId||subscription.metadata?.money_reboot_user_id!==userId||subscription.status!=="active"||subscription.pause_collection||(subscription.cancel_at&&subscription.cancel_at<=nowSeconds))return false;
 const items=subscription.items?.data;
 if(subscription.items?.has_more!==false||!Array.isArray(items)||items.length<1||items.length>2||items.some(x=>x.quantity!==1||!id(x.id,"si_")))return false;
 const bases=items.filter(x=>basePriceMatches(x.price,plan));
 if(bases.length!==1)return false;
 const base=bases[0];
 if(items.some(x=>x!==base&&(!matchesFamilyPackPrice(x.price)||x.id===base.id)))return false;
 if(!Number.isSafeInteger(base.current_period_start)||!Number.isSafeInteger(base.current_period_end)||base.current_period_start>nowSeconds||base.current_period_end<=nowSeconds)return false;
 if(invoice?.livemode!==false||!id(invoice.id,"in_")||ref(subscription.latest_invoice)!==invoice.id||ref(invoice.customer)!==customerId||ref(invoice.parent?.subscription_details?.subscription??invoice.subscription)!==subscriptionId||invoice.status!=="paid"||invoice.currency!=="usd"||invoice.paid_out_of_band===true||!Number.isSafeInteger(invoice.amount_paid)||invoice.amount_paid<base.price.unit_amount||invoice.lines?.has_more!==false||!Array.isArray(invoice.lines?.data))return false;
 const matches=invoice.lines.data.filter(line=>{
  const details=line.parent?.subscription_item_details;
  return ref(details?.subscription_item??line.subscription_item)===base.id&&ref(line.pricing?.price_details?.price??line.price)===base.price.id&&(details?.proration??line.proration)===false&&line.quantity===1&&line.amount===base.price.unit_amount&&line.period?.start===base.current_period_start&&line.period?.end===base.current_period_end;
 });
 return matches.length===1;
}
