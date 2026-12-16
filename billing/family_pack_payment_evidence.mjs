// STAGED ONLY. This pure, sandbox-only reconciliation contract does not create
// subscriptions, persist membership, or authorize Academy or production access.
// The caller must fetch complete fresh Stripe evidence for the trusted mapping.
import {eligibleSandboxBaseWithOptionalFamily,eligibleSandboxFamilyPack,FAMILY_PACK_SANDBOX} from "./family_pack_contract.mjs";
import {matchesSandboxBasePrice} from "./stripe_sandbox_catalog.mjs";
const id=(v,p)=>typeof v==="string"&&v.startsWith(p)&&/^[A-Za-z0-9_]+$/.test(v);
const ref=v=>typeof v==="string"?v:v?.id;
const list=v=>v?.has_more===false&&Array.isArray(v.data)?v.data:null;
const empty=(reason)=>Object.freeze({environment:"test",baseEligible:false,familyEligible:false,reason});
const cents=v=>Number.isSafeInteger(v)&&v>=0;
export function reconcileFamilyPackPayment(context,evidence){
 const {subscription,invoice,customerId,plan}=context;
 if(!eligibleSandboxBaseWithOptionalFamily(context))return empty("base_invoice_unverified");
 if(subscription.metadata?.money_reboot_plan!==plan||invoice.amount_remaining!==0||
    !Number.isSafeInteger(invoice.status_transitions?.paid_at)||invoice.status_transitions.paid_at<=0||
    invoice.status_transitions.paid_at>context.nowSeconds)return empty("invoice_scope_unverified");
 const payments=list(evidence?.payments);
 if(!payments||!evidence?.chargesByIntent||!evidence?.riskByCharge)return empty("incomplete_evidence");
 let captured=0,remaining=0,refunds=0;
 const seenIntents=new Set(),seenCharges=new Set();
 for(const payment of payments){
  if(payment?.livemode!==false||payment.currency!=="usd"||ref(payment.invoice)!==invoice.id)return empty("payment_scope_unverified");
  if(payment.status!=="paid")continue;
  if(payment.payment?.type!=="payment_intent")return empty("unsupported_payment");
  const intent=ref(payment.payment.payment_intent);
  if(!id(intent,"pi_")||seenIntents.has(intent)||!cents(payment.amount_paid)||payment.amount_paid===0)return empty("invalid_payment");
  seenIntents.add(intent);
  const charges=list(evidence.chargesByIntent[intent]);
  if(!charges)return empty("incomplete_charge_evidence");
  let intentCaptured=0,intentRefunded=0;
  for(const charge of charges){
   if(!id(charge?.id,"ch_")||seenCharges.has(charge.id)||charge.livemode!==false||
      ref(charge.payment_intent)!==intent||ref(charge.customer)!==customerId||charge.currency!=="usd")return empty("charge_scope_unverified");
   seenCharges.add(charge.id);
   if(charge.paid!==true||charge.status!=="succeeded"||charge.captured!==true)continue;
   if(!cents(charge.amount_captured)||charge.amount_captured===0||!cents(charge.amount_refunded)||charge.amount_refunded>charge.amount_captured)return empty("invalid_charge");
   const risk=evidence.riskByCharge[charge.id],disputes=list(risk?.disputes),warnings=list(risk?.warnings);
   if(!disputes||!warnings||[...disputes,...warnings].some(x=>x.livemode!==false||ref(x.charge)!==charge.id))return empty("incomplete_risk_evidence");
   if((charge.disputed===true&&!disputes.length)||disputes.some(x=>!["won","warning_closed"].includes(x.status))||warnings.some(x=>x.actionable!==false))return empty("payment_risk");
   intentCaptured+=charge.amount_captured;intentRefunded+=charge.amount_refunded;
  }
  const allocated=Math.min(payment.amount_paid,intentCaptured);
  captured+=allocated;remaining+=Math.max(0,allocated-intentRefunded);refunds+=intentRefunded;
  if(![captured,remaining,refunds].every(cents))return empty("invalid_totals");
 }
 const base=subscription.items.data.find(item=>matchesSandboxBasePrice(item.price,plan,{allowLegacy:true}));
 const minimum=base.price.unit_amount;
 // Match the existing sandbox base policy: captured full base payment with
 // some unrefunded funds. An ambiguous refund never grants Family access.
 const baseEligible=captured>=minimum&&remaining>0;
 const familyEligible=baseEligible&&refunds===0&&remaining>=minimum+FAMILY_PACK_SANDBOX.amountCents&&eligibleSandboxFamilyPack(context);
 return Object.freeze({environment:"test",baseEligible,familyEligible,reason:familyEligible?"verified_both":baseEligible?"verified_base_only":"payment_unverified"});
}
