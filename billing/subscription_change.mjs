// Staged server-side contract for changes at the next paid monthly renewal.
// Inputs must be freshly fetched by the server; never accept Stripe objects
// or verified membership assertions from an HTTP client. Does not call Stripe.
import {matchesSandboxBasePrice,STRIPE_SANDBOX_CATALOG} from "./stripe_sandbox_catalog.mjs";
import {matchesFamilyPackPrice,eligibleSandboxBaseWithOptionalFamily,eligibleSandboxFamilyPack} from "./family_pack_contract.mjs";
const validId=(x,prefix)=>typeof x==="string"&&x.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(x);
const ref=x=>typeof x==="string"?x:x?.id;
const planNames=["basic","plus"];
const sum=items=>items.reduce((n,i)=>n+i.price.unit_amount,0);
const lineItems=items=>items.map(i=>({price:i.price.id,quantity:1}));
export function proposeSubscriptionChange(context){
 const {subscription:s,invoice,userId,customerId,subscriptionId,plan,nowSeconds,targetPlan,targetFamily,targetBasePrice,familyPrice,verifiedMembership,verifiedPayment}=context;
 if(!planNames.includes(plan)||!planNames.includes(targetPlan)||typeof targetFamily!=="boolean")throw Error("Choose a valid plan and Family option");
 if(s?.schedule||s?.cancel_at||s?.cancel_at_period_end||s?.pending_update||s?.collection_method!=="charge_automatically"||s?.trial_end>nowSeconds||s?.discounts?.length)throw Error("Subscription requires individual review");
 if(verifiedMembership?.userId!==userId||verifiedMembership?.subscriptionId!==subscriptionId||verifiedMembership?.customerId!==customerId||verifiedMembership?.plan!==plan||verifiedMembership?.status!=="active"||verifiedMembership?.environment!=="test")throw Error("Verified current membership required");
 if(!eligibleSandboxBaseWithOptionalFamily(context))throw Error("Current paid base required");
 const items=s.items.data,base=items.find(i=>matchesSandboxBasePrice(i.price,plan,{allowLegacy:true})),family=items.find(i=>matchesFamilyPackPrice(i.price));
 if(family&&!eligibleSandboxFamilyPack(context))throw Error("Existing Family payment requires review");
 const total=sum(items),start=base.current_period_start,end=base.current_period_end;
 if(verifiedMembership.periodEnd!==end||!validId(invoice.id,"in_")||verifiedPayment?.invoiceId!==invoice.id||verifiedPayment?.riskClear!==true||verifiedPayment?.remainingCents!==invoice.amount_paid||verifiedPayment.remainingCents<total||invoice.amount_remaining!==0)throw Error("Current captured invoice must be reconciled");
 if(targetPlan===plan&&targetFamily===Boolean(family))throw Error("Choose a different subscription");
 // Keep a legacy price only when retaining the same base plan; moving tiers
 // uses the current launch catalog and never silently reprices a legacy base.
 const nextBase=targetPlan===plan?base.price:targetBasePrice;
 if(!matchesSandboxBasePrice(nextBase,targetPlan,{allowLegacy:targetPlan===plan}))throw Error("Target price not verified");
 if(targetPlan!==plan&&nextBase.id!==STRIPE_SANDBOX_CATALOG.plans[targetPlan].priceId)throw Error("Target launch price required");
 if(targetFamily&&!matchesFamilyPackPrice(familyPrice))throw Error("Target Family price not verified");
 const next=[{price:nextBase},...(targetFamily?[{price:familyPrice}]:[])];
 return {environment:"test",userId,customerId,subscriptionId,invoiceId:invoice.id,currentPlan:plan,currentFamily:Boolean(family),targetPlan,targetFamily,effectiveAt:end,periodStart:start,currentItems:lineItems(items),nextItems:lineItems(next),currentMonthlySubtotalCents:total,nextMonthlySubtotalCents:sum(next),immediateChargeCents:0,accessAfterPaidRenewal:true};
}
export function confirmSubscriptionChange({proposal,context,quote,nowSeconds}){
 const fresh=proposeSubscriptionChange(context);
 if(JSON.stringify(fresh)!==JSON.stringify(proposal))throw Error("Subscription changed; refresh quote");
 if(!quote||quote.confirmed!==true||quote.environment!=="test"||quote.userId!==fresh.userId||quote.subscriptionId!==fresh.subscriptionId||quote.invoiceId!==fresh.invoiceId||quote.targetPlan!==fresh.targetPlan||quote.targetFamily!==fresh.targetFamily||quote.effectiveAt!==fresh.effectiveAt||quote.subtotalCents!==fresh.nextMonthlySubtotalCents||quote.immediateChargeCents!==0||!Number.isSafeInteger(quote.taxCents)||quote.taxCents<0||quote.totalCents!==quote.subtotalCents+quote.taxCents||!Number.isSafeInteger(nowSeconds)||nowSeconds!==context.nowSeconds||!Number.isSafeInteger(quote.expiresAt)||quote.expiresAt<=nowSeconds||quote.expiresAt>nowSeconds+900||quote.expiresAt>=fresh.effectiveAt)throw Error("Fresh confirmed Stripe preview required");
 // This is an intent, not executable schedule params. The worker must acquire
 // a per-subscription lock, retrieve again, create from_subscription, and
 // preserve Stripe's exact current phase settings before updating the schedule.
 return {environment:"test",subscriptionId:fresh.subscriptionId,userId:fresh.userId,expectedInvoiceId:fresh.invoiceId,effectiveAt:fresh.effectiveAt,items:fresh.nextItems,prorationBehavior:"none",metadata:{money_reboot_user_id:fresh.userId,money_reboot_plan:fresh.targetPlan,money_reboot_family_pack:fresh.targetFamily?"true":""},accessAfterPaidRenewal:true};
}
