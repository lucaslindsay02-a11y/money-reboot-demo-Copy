// Sandbox-only settlement of an already confirmed schedule. No provider writes
// or entitlement changes. Ambiguous/early releases remain locked for review.
import {proposeSubscriptionChange} from "./subscription_change.mjs";
import {paidSubscriptionSnapshot} from "./subscription_renewal_scheduler.mjs";
const id=(x,p)=>typeof x==="string"&&x.startsWith(p)&&/^[A-Za-z0-9_]+$/.test(x);
const ref=x=>typeof x==="string"?x:x?.id??null;
const unix=x=>Number.isSafeInteger(x)&&x>0;
const items=x=>Array.isArray(x)&&x.length>0&&x.every(i=>id(ref(i.price),"price_")&&i.quantity===1)?x.map(i=>ref(i.price)).sort().join(","):null;
const fail=()=>{throw Object.assign(Error("renewal_requires_reconciliation"),{code:"renewal_requires_reconciliation"});};
export async function verifyCompletedRenewal({claim,context,provider}){
 const r=claim?.record,p=r?.proposal,q=r?.quote,i=claim?.intent,sub=context.subscription;
 const start=r?.nextPeriodEnd,now=context.nowSeconds;
 if(claim?.status!=="scheduled"||!id(claim.scheduleId,"sub_sched_")||!p||!q||!i||p.environment!=="test"||q.environment!=="test"||i.environment!=="test"||
  r.ownerId!==context.userId||p.userId!==context.userId||q.userId!==context.userId||i.userId!==context.userId||p.customerId!==context.customerId||
  p.subscriptionId!==context.subscriptionId||q.subscriptionId!==p.subscriptionId||i.subscriptionId!==p.subscriptionId||q.invoiceId!==p.invoiceId||i.expectedInvoiceId!==p.invoiceId||
  p.effectiveAt!==claim.effectiveAt||q.effectiveAt!==p.effectiveAt||i.effectiveAt!==p.effectiveAt||!unix(start)||start-p.effectiveAt<27*86400||start-p.effectiveAt>32*86400||now<start||
  p.targetPlan!==context.plan||q.targetPlan!==p.targetPlan||q.targetFamily!==p.targetFamily||typeof p.targetFamily!=="boolean"||i.prorationBehavior!=="none"||i.accessAfterPaidRenewal!==true||
  !items(p.nextItems)||items(p.nextItems)!==items(i.items)||i.metadata?.money_reboot_user_id!==context.userId||i.metadata?.money_reboot_plan!==p.targetPlan||i.metadata?.money_reboot_family_pack!==(p.targetFamily?"true":""))fail();
 // The independently verified, currently paid provider context is necessary,
 // not merely the previous schedule receipt or the user's requested target.
 const current=proposeSubscriptionChange(context),snapshot=paidSubscriptionSnapshot(sub,current);
 if(current.currentPlan!==p.targetPlan||current.currentFamily!==p.targetFamily||items(current.currentItems)!==items(p.nextItems)||current.periodStart<start||current.effectiveAt<=now+60||current.invoiceId===p.invoiceId)fail();
 const s=await provider.retrieveSchedule(claim.scheduleId);
 const terminalAt=s?.status==="completed"?s.completed_at:s?.status==="released"?s.released_at:null;
 const finalPhase=s?.phases?.[1];
 if(s?.object!=="subscription_schedule"||s.id!==claim.scheduleId||s.livemode!==false||ref(s.customer)!==context.customerId||ref(s.released_subscription)!==context.subscriptionId||ref(s.subscription)!==null||s.current_phase!=null||s.end_behavior!=="release"||s.canceled_at!=null||
  !unix(terminalAt)||terminalAt<start||terminalAt>now||s.phases?.length!==2||finalPhase?.start_date!==p.effectiveAt||finalPhase.end_date!==start||finalPhase.proration_behavior!=="none"||items(finalPhase.items)!==items(p.nextItems)||
  finalPhase.metadata?.money_reboot_user_id!==context.userId||finalPhase.metadata?.money_reboot_plan!==p.targetPlan||finalPhase.metadata?.money_reboot_family_pack!==(p.targetFamily?"true":""))fail();
 // A concurrently attached schedule or changed payment/term invalidates proof.
 if(JSON.stringify(paidSubscriptionSnapshot(await provider.retrieveSubscription(p.subscriptionId),current))!==JSON.stringify(snapshot))fail();
 return {quoteId:r.quoteId,scheduleId:s.id,invoiceId:current.invoiceId,periodStart:current.periodStart,periodEnd:current.effectiveAt,terminalAt};
}
