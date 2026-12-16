// Staging only. Trusted backend resolves the local owner mapping and exact
// Stripe objects, rather than trusting IDs or payment claims from a browser.
import {STRIPE_SANDBOX_CATALOG,matchesSandboxBasePrice} from "./stripe_sandbox_catalog.mjs";
import {FAMILY_PACK_SANDBOX,matchesFamilyPackPrice} from "./family_pack_contract.mjs";
import {buildRenewalPreviewRequest} from "./subscription_renewal_quote.mjs";
const fail=code=>Object.assign(Error(code),{code});
const assert=(x,code="renewal_payment_review_required")=>{if(!x)throw fail(code);};
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const id=(x,p)=>typeof x==="string"&&x.startsWith(p)&&/^[A-Za-z0-9_]+$/.test(x);
const ref=x=>typeof x==="string"?x:x?.id;
const cents=x=>Number.isSafeInteger(x)&&x>=0;
const list=x=>{assert(x?.object==="list"&&x.has_more===false&&Array.isArray(x.data)&&x.data.length<=100);return x.data;};
const terminal=new Set(["canceled","incomplete_expired"]);
const plans=["basic","plus"];
// Strictly more conservative than current access reconciliation: a partial
// refund or non-card/mixed/ambiguous payment cannot authorize a plan change.
export async function verifyPaidRenewalEvidence(provider,invoice,customerId,nowSeconds){
 assert(id(invoice?.id,"in_")&&invoice.livemode===false&&ref(invoice.customer)===customerId&&invoice.status==="paid"&&invoice.currency==="usd"&&invoice.amount_remaining===0&&cents(invoice.amount_paid)&&invoice.amount_paid>0&&invoice.paid_out_of_band!==true&&Number.isSafeInteger(invoice.status_transitions?.paid_at)&&invoice.status_transitions.paid_at>0&&invoice.status_transitions.paid_at<=nowSeconds);
 const payments=list(await provider.listInvoicePayments(invoice.id));
 const seenPayments=new Set(),seenIntents=new Set(),seenCharges=new Set();let captured=0;
 for(const payment of payments){
  assert(id(payment?.id,"inpay_")&&!seenPayments.has(payment.id)&&payment.livemode===false&&ref(payment.invoice)===invoice.id&&payment.currency==="usd");
  seenPayments.add(payment.id);
  if(payment.status!=="paid")continue;
  const intent=ref(payment.payment?.payment_intent);
  assert(payment.payment?.type==="payment_intent"&&id(intent,"pi_")&&!seenIntents.has(intent)&&cents(payment.amount_paid)&&payment.amount_paid>0);seenIntents.add(intent);
  const charges=list(await provider.listCharges(intent));let allocated=0;
  for(const ch of charges){
   assert(id(ch?.id,"ch_")&&!seenCharges.has(ch.id)&&ch.livemode===false&&ref(ch.customer)===customerId&&ref(ch.payment_intent)===intent&&ch.currency==="usd");seenCharges.add(ch.id);
   if(ch.paid!==true||ch.captured!==true||ch.status!=="succeeded")continue;
   assert(ch.payment_method_details?.type==="card"&&cents(ch.amount_captured)&&ch.amount_captured>0&&ch.amount_refunded===0&&ch.refunded===false);
   const [disputes,warnings]=await Promise.all([provider.listDisputes(ch.id),provider.listWarnings(ch.id)]);
   const ds=list(disputes),ws=list(warnings);
   assert([...ds,...ws].every(x=>x.livemode===false&&ref(x.charge)===ch.id));
   assert(!(ch.disputed===true&&ds.length===0)&&ds.every(x=>["won","warning_closed"].includes(x.status))&&ws.every(x=>x.actionable===false));
   allocated+=ch.amount_captured;assert(cents(allocated));
  }
  // Do not reuse/over-allocate another invoice's payment. Existing multi-use
  // credit, balance and split-intent arrangements require individual review.
  assert(allocated===payment.amount_paid);
  captured+=allocated;assert(cents(captured));
 }
 assert(captured===invoice.amount_paid);
 return {invoiceId:invoice.id,riskClear:true,remainingCents:captured};
}
// auth is an already verified, email-confirmed, non-anonymous current user
// session from the trusted auth adapter. Never derive it from request JSON.
export async function loadVerifiedRenewalContext({auth,target,provider,membershipStore,clock=()=>Math.floor(Date.now()/1000),expectedSchedule=null}){
 assert(typeof document==="undefined"&&uuid(auth?.userId)&&uuid(auth?.sessionId)&&auth.emailConfirmed===true&&auth.currentSession===true&&auth.anonymous===false,"renewal_auth_required");
 assert(plans.includes(target?.plan)&&typeof target.family==="boolean","renewal_invalid_target");
 const nowSeconds=clock();assert(Number.isSafeInteger(nowSeconds)&&nowSeconds>0);
 assert(expectedSchedule===null||id(expectedSchedule,"sub_sched_"));
 const row=await membershipStore.getCurrent(auth.userId,auth.sessionId);
 assert(row?.user_id===auth.userId&&row.billing_mode==="test"&&row.status==="active"&&plans.includes(row.plan)&&row.pending_closure===false&&row.verified_at&&Number.isFinite(Date.parse(row.verified_at)),"renewal_membership_review_required");
 const customerId=row.stripe_customer_id,subscriptionId=row.stripe_subscription_id,periodEnd=Date.parse(row.current_period_end)/1000;
 assert(id(customerId,"cus_")&&id(subscriptionId,"sub_")&&Number.isSafeInteger(periodEnd)&&periodEnd>nowSeconds,"renewal_membership_review_required");
 const subscriptions=list(await provider.listSubscriptions(customerId));
 assert(subscriptions.every(x=>x.livemode===false&&id(x.id,"sub_")&&ref(x.customer)===customerId)&&new Set(subscriptions.map(x=>x.id)).size===subscriptions.length);
 const linked=subscriptions.filter(x=>x.id===subscriptionId);
 assert(linked.length===1&&linked[0].status==="active"&&subscriptions.every(x=>x.id===subscriptionId||terminal.has(x.status)));
 const [subscription,targetBasePrice,familyPrice]=await Promise.all([provider.retrieveSubscription(subscriptionId),provider.retrievePrice(STRIPE_SANDBOX_CATALOG.plans[target.plan].priceId),provider.retrievePrice(FAMILY_PACK_SANDBOX.priceId)]);
 assert(subscription?.livemode===false&&subscription.id===subscriptionId&&ref(subscription.customer)===customerId&&subscription.metadata?.money_reboot_user_id===auth.userId&&subscription.metadata?.money_reboot_plan===row.plan&&subscription.status==="active"&&ref(subscription.latest_invoice)===ref(linked[0].latest_invoice));
 assert(matchesSandboxBasePrice(targetBasePrice,target.plan,{allowLegacy:false})&&matchesFamilyPackPrice(familyPrice));
 const invoiceId=ref(subscription.latest_invoice);assert(id(invoiceId,"in_"));
 const invoice=await provider.retrieveInvoice(invoiceId);
 assert(invoice?.id===invoiceId&&ref(invoice.parent?.subscription_details?.subscription??invoice.subscription)===subscriptionId);
 const verifiedPayment=await verifyPaidRenewalEvidence(provider,invoice,customerId,nowSeconds);
 const context={userId:auth.userId,sessionId:auth.sessionId,customerId,subscriptionId,plan:row.plan,nowSeconds,subscription,invoice,familyPrice,targetPlan:target.plan,targetFamily:target.family,targetBasePrice,
  verifiedMembership:{userId:auth.userId,customerId,subscriptionId,plan:row.plan,status:"active",environment:"test",periodEnd},verifiedPayment};
 // Existing server contract verifies actual invoice lines and catalog items.
 // A read-only status check may validate a specifically bound existing schedule.
 // Never remove that schedule from the returned provider object or enable writes.
 assert((ref(subscription.schedule)??null)===expectedSchedule,"renewal_membership_review_required");
 buildRenewalPreviewRequest(expectedSchedule?{...context,subscription:{...subscription,schedule:null}}:context);
 return context;
}
