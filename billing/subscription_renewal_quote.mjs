// STAGING ONLY. A server-side, sandbox-only quote contract for a future
// existing-subscriber renewal change. Never import this in the public UI.
// Stripe create_preview does not create/pay an invoice or change a subscription.
import {proposeSubscriptionChange,confirmSubscriptionChange} from "./subscription_change.mjs";
import {matchesSandboxBasePrice} from "./stripe_sandbox_catalog.mjs";
import {FAMILY_PACK_SANDBOX,matchesFamilyPackPrice} from "./family_pack_contract.mjs";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const id=(x,prefix)=>typeof x==="string"&&x.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(x);
const ref=x=>typeof x==="string"?x:x?.id;
const cents=x=>Number.isSafeInteger(x)&&x>=0;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=code=>Object.assign(Error(code),{code});
const own=(o,k)=>Object.hasOwn(o||{},k);
const zero=x=>x===0;
const noAmounts=x=>Array.isArray(x)&&x.length===0;
function guard(context){
 if(typeof document!=="undefined"||!uuid(context?.userId)||!uuid(context?.sessionId)||!Number.isSafeInteger(context?.nowSeconds))throw fail("quote_unavailable");
 const p=proposeSubscriptionChange(context),s=context.subscription;
 // Only the deliberately simple sandbox subscription configuration is
 // supported. Require tax to be preserved, never silently toggle it.
 if(s.automatic_tax?.enabled!==true||s.automatic_tax?.disabled_reason!=null||s.automatic_tax?.liability?.type!=="self"||s.automatic_tax.liability.account||
  s.default_tax_rates?.length||s.pause_collection||s.pending_setup_intent||s.pending_invoice_item_interval||s.next_pending_invoice_item_invoice||
  s.billing_thresholds||s.billing_schedules?.length||s.transfer_data||s.application||s.on_behalf_of||s.application_fee_percent!=null||
  s.managed_payments?.enabled===true||s.customer_account||s.default_source||s.trial_start||s.trial_end||s.cancel_at||s.cancel_at_period_end||
  !Number.isSafeInteger(p.effectiveAt)||p.effectiveAt<=context.nowSeconds+60)throw fail("unsupported_subscription_configuration");
 return p;
}
export function buildRenewalPreviewRequest(context){
 const p=guard(context),items=context.subscription.items.data;
 const base=items.find(i=>matchesSandboxBasePrice(i.price,p.currentPlan,{allowLegacy:true}));
 const family=items.find(i=>matchesFamilyPackPrice(i.price));
 if(!id(base?.id,"si_")||family&&!id(family.id,"si_")||family&&family.id===base.id)throw fail("invalid_subscription_items");
 const nextBase=p.nextItems[0],nextFamily=p.nextItems[1];
 const changes=[{id:base.id,price:nextBase.price,quantity:1}];
 if(family&&nextFamily)changes.push({id:family.id,price:nextFamily.price,quantity:1});
 else if(family)changes.push({id:family.id,deleted:true});
 else if(nextFamily)changes.push({price:nextFamily.price,quantity:1});
 return {subscription:p.subscriptionId,automatic_tax:{enabled:true},subscription_details:{items:changes,proration_behavior:"none"}};
}
function verifyPreview(context,preview,p){
 // A hypothetical immediate change is used only to preview the next invoice,
 // not to apply that change. The actual line periods must prove renewal, not
 // merely a zero-proration response.
 if(!id(preview?.id,"upcoming_in")||preview.object!=="invoice"||preview.livemode!==false||preview.status!=="draft"||
  preview.currency!=="usd"||ref(preview.customer)!==p.customerId||preview.parent?.type!=="subscription_details"||
  ref(preview.parent.subscription_details?.subscription)!==p.subscriptionId||preview.automatic_tax?.enabled!==true||preview.automatic_tax.status!=="complete"||
  preview.automatic_tax?.disabled_reason!=null||!zero(preview.starting_balance)||!zero(preview.ending_balance)||
  !zero(preview.pre_payment_credit_notes_amount)||!zero(preview.post_payment_credit_notes_amount)||
  !noAmounts(preview.total_discount_amounts)||preview.shipping_cost!=null||preview.lines?.has_more!==false||
  !Array.isArray(preview.lines?.data)||preview.lines.data.length!==p.nextItems.length||
  preview.subtotal!==p.nextMonthlySubtotalCents||preview.subtotal_excluding_tax!==p.nextMonthlySubtotalCents||
  preview.total_excluding_tax!==p.nextMonthlySubtotalCents||!Array.isArray(preview.total_taxes)||preview.total_taxes.length<1)throw fail("preview_requires_review");
 const wanted=new Map(p.nextItems.map(i=>[i.price,i.price===p.nextItems[0].price?p.nextMonthlySubtotalCents-(p.targetFamily?FAMILY_PACK_SANDBOX.amountCents:0):FAMILY_PACK_SANDBOX.amountCents]));
 let lineTax=0,end=null;const reasons=new Set();
 for(const l of preview.lines.data){
  const price=ref(l?.pricing?.price_details?.price),subtotal=wanted.get(price);
  if(subtotal===undefined||l.livemode!==false||l.currency!=="usd"||l.quantity!==1||l.amount!==subtotal||l.subtotal!==subtotal||
   l.pricing?.type!=="price_details"||l.parent?.type!=="subscription_item_details"||
   ref(l.parent.subscription_item_details?.subscription)!==p.subscriptionId||l.parent.subscription_item_details.proration!==false||
   l.period?.start!==p.effectiveAt||!Number.isSafeInteger(l.period?.end)||l.period.end-p.effectiveAt<27*86400||l.period.end-p.effectiveAt>32*86400||
   end!==null&&l.period.end!==end||!noAmounts(l.discount_amounts)||!noAmounts(l.pretax_credit_amounts)||!Array.isArray(l.taxes)||l.taxes.length<1)
   throw fail("preview_requires_review");
  wanted.delete(price);end=l.period.end;
  for(const tax of l.taxes){
   if(!cents(tax.amount)||tax.tax_behavior!=="exclusive"||typeof tax.taxability_reason!=="string"||!tax.taxability_reason)throw fail("preview_requires_review");
   lineTax+=tax.amount;reasons.add(tax.taxability_reason);
  }
 }
 let totalTax=0;const totalReasons=new Set();
 for(const tax of preview.total_taxes){
  if(!cents(tax.amount)||tax.tax_behavior!=="exclusive"||typeof tax.taxability_reason!=="string"||!tax.taxability_reason)throw fail("preview_requires_review");
  totalTax+=tax.amount;totalReasons.add(tax.taxability_reason);
 }
 if(wanted.size||!cents(lineTax)||!cents(totalTax)||lineTax!==totalTax||!eq([...reasons].sort(),[...totalReasons].sort())||
  !cents(preview.total)||preview.total!==p.nextMonthlySubtotalCents+totalTax||preview.amount_due!==preview.total)throw fail("preview_requires_review");
 return {taxCents:totalTax,totalCents:preview.total,taxReasons:[...reasons].sort(),nextPeriodEnd:end};
}
export function issueRenewalQuote({context,preview,quoteId}){
 if(!uuid(quoteId))throw fail("quote_unavailable");
 const p=guard(context),validated=verifyPreview(context,preview,p);
 const expiresAt=Math.min(context.nowSeconds+300,p.effectiveAt-30);
 if(expiresAt<=context.nowSeconds)throw fail("quote_unavailable");
 return {
  quoteId,ownerId:p.userId,sessionId:context.sessionId,proposal:p,previewId:preview.id,
  quote:{confirmed:false,environment:"test",userId:p.userId,subscriptionId:p.subscriptionId,invoiceId:p.invoiceId,targetPlan:p.targetPlan,targetFamily:p.targetFamily,
   effectiveAt:p.effectiveAt,subtotalCents:p.nextMonthlySubtotalCents,taxCents:validated.taxCents,totalCents:validated.totalCents,immediateChargeCents:0,expiresAt},
  taxReasons:validated.taxReasons,nextPeriodEnd:validated.nextPeriodEnd
 };
}
export function publicRenewalQuote(record){
 const q=record?.quote;
 if(!uuid(record?.quoteId)||q?.environment!=="test")throw fail("quote_unavailable");
 return {quoteId:record.quoteId,currentPlan:record.proposal.currentPlan,currentFamily:record.proposal.currentFamily,
  targetPlan:q.targetPlan,targetFamily:q.targetFamily,effectiveAt:q.effectiveAt,expiresAt:q.expiresAt,subtotalCents:q.subtotalCents,taxCents:q.taxCents,
  totalCents:q.totalCents,immediateChargeCents:0,taxStatus:record.taxReasons.includes("not_collecting")?"sandbox_tax_not_collecting":"calculated_sandbox",
  accessAfterPaidRenewal:true};
}
// Browser sends only the quote ID + every displayed choice/amount and an explicit
// consent boolean. Load record through a trusted owner/session-bound store.
// Never trust a client-provided record, invoice, Stripe identifiers, or eligibility.
const consentKeys=["accepted","quoteId","targetPlan","targetFamily","effectiveAt","subtotalCents","taxCents","totalCents","immediateChargeCents"].sort();
export function confirmStoredRenewalQuote({record,context,freshPreview,consent}){
 if(!record||!consent||!eq(Object.keys(consent).sort(),consentKeys)||consent.accepted!==true||
  record.ownerId!==context.userId||record.sessionId!==context.sessionId||record.quote?.confirmed!==false||!Number.isSafeInteger(record.quote.expiresAt)||record.quote.expiresAt<=context.nowSeconds)throw fail("quote_refresh_required");
 const q=record.quote;
 for(const k of consentKeys.filter(k=>!["accepted","quoteId"].includes(k)))if(!own(q,k)||q[k]!==consent[k])throw fail("quote_refresh_required");
 if(record.quoteId!==consent.quoteId)throw fail("quote_refresh_required");
 const fresh=issueRenewalQuote({context,preview:freshPreview,quoteId:record.quoteId});
 if(!eq(fresh.proposal,record.proposal)||fresh.quote.invoiceId!==q.invoiceId||fresh.quote.subtotalCents!==q.subtotalCents||
  fresh.quote.taxCents!==q.taxCents||fresh.quote.totalCents!==q.totalCents||fresh.nextPeriodEnd!==record.nextPeriodEnd||!eq(fresh.taxReasons,record.taxReasons))
  throw fail("quote_refresh_required");
 // Growth/UI flags cannot grant access. The future worker must claim a durable
 // intent and set up the scheduled Stripe phases; existing webhook payment
 // evidence remains the authority for access. No provider mutation here.
 return confirmSubscriptionChange({proposal:record.proposal,context,quote:{...q,confirmed:true},nowSeconds:context.nowSeconds});
}
