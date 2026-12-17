// Read-only, server-side Sandbox status. A saved claim is never payment evidence.
// Fail closed on any ambiguity, never automatically repeat provider mutations.
import {loadVerifiedRenewalContext} from "./subscription_renewal_evidence.mjs";
import {matchesFamilyPackPrice} from "./family_pack_contract.mjs";
import {matchesSandboxBasePrice} from "./stripe_sandbox_catalog.mjs";
import {proposeSubscriptionChange} from "./subscription_change.mjs";
import {compileRenewalSchedule,paidSubscriptionSnapshot,verifyScheduledRenewal} from "./subscription_renewal_scheduler.mjs";
import {verifyCompletedRenewal} from "./subscription_renewal_completion.mjs";
const review=()=>({renewalReady:false,renewalState:"review_required"});
const denied=()=>({renewalReady:false});
const canon=x=>Array.isArray(x)?x.map(canon):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])])):x;
const equal=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
const refs=x=>typeof x==="string"?x:x?.id;
const id=(x,p)=>typeof x==="string"&&x.startsWith(p)&&/^[A-Za-z0-9_]+$/.test(x);
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const validAuth=(a,b)=>uuid(a?.userId)&&uuid(a?.sessionId)&&a.userId===b?.userId&&a.sessionId===b?.sessionId&&a.currentSession===true&&a.emailConfirmed===true&&a.anonymous===false;
export async function readRenewalStatus({auth,reauthenticate,provider,membershipStore,store,clock}){
 try{
  if(typeof document!=="undefined"||!validAuth(auth,auth)||typeof reauthenticate!=="function"||typeof store?.readReceipt!=="function")return denied();
  const row=await membershipStore.getCurrent(auth.userId,auth.sessionId);
  const end=Date.parse(row?.current_period_end)/1000;
  if(row?.user_id!==auth.userId||row.billing_mode!=="test"||row.status!=="active"||row.pending_closure!==false||!["basic","plus"].includes(row.plan)||!id(row.stripe_subscription_id,"sub_")||!id(row.stripe_customer_id,"cus_")||!Number.isSafeInteger(end)||end<=clock()+60)return denied();
  const key={userId:auth.userId,sessionId:auth.sessionId,subscriptionId:row.stripe_subscription_id,effectiveAt:end};
  const receipt=await store.readReceipt(key);
  if(receipt?.eligible!==true)return denied();
  const claim=receipt.claim;
  let context,result;
  if(claim===null||claim?.effectiveAt<end){
   context=await loadVerifiedRenewalContext({auth,target:{plan:row.plan==="plus"?"basic":"plus",family:false},provider,membershipStore,clock});
   const proposal=proposeSubscriptionChange(context);
   paidSubscriptionSnapshot(context.subscription,proposal);
   if(claim!==null)await verifyCompletedRenewal({claim,context,provider});
   result={renewalReady:true,renewalState:"available"};
  }else{
   if(claim?.status!=="scheduled"||!id(claim.scheduleId,"sub_sched_")||claim.effectiveAt!==end)return review();
   const {record,intent}=claim,p=record?.proposal,q=record?.quote;
   if(record?.ownerId!==auth.userId||p?.userId!==auth.userId||p.subscriptionId!==key.subscriptionId||p.customerId!==row.stripe_customer_id||p.effectiveAt!==end||
    q?.environment!=="test"||q.userId!==auth.userId||q.subscriptionId!==p.subscriptionId||q.invoiceId!==p.invoiceId||q.effectiveAt!==end||q.targetPlan!==p.targetPlan||q.targetFamily!==p.targetFamily||
    q.subtotalCents!==p.nextMonthlySubtotalCents||q.immediateChargeCents!==0||!Number.isSafeInteger(q.taxCents)||q.taxCents<0||q.totalCents!==q.subtotalCents+q.taxCents||
    !Number.isSafeInteger(record.nextPeriodEnd)||record.nextPeriodEnd-end<27*86400||record.nextPeriodEnd-end>32*86400)return review();
   context=await loadVerifiedRenewalContext({auth,target:{plan:p.targetPlan,family:p.targetFamily},provider,membershipStore,clock,expectedSchedule:claim.scheduleId});
   // Verify the paid current term independently. Reconstruct the proposed
   // change for comparison only; the actual subscription still has its schedule.
   const proposal=proposeSubscriptionChange({...context,subscription:{...context.subscription,schedule:null}});
   if(!equal(proposal,p))return review();
   const snapshot=paidSubscriptionSnapshot(context.subscription,p,claim.scheduleId);
   const schedule=await provider.retrieveSchedule(claim.scheduleId);
   if(schedule?.phases?.length!==2||schedule.id!==claim.scheduleId||refs(context.subscription.schedule)!==schedule.id)return review();
   const compiled=compileRenewalSchedule({schedule:{...schedule,phases:[schedule.phases[0]]},record,intent,snapshot});
   if(!verifyScheduledRenewal({schedule,record,compiled}))return review();
   if(!equal(paidSubscriptionSnapshot(await provider.retrieveSubscription(p.subscriptionId),p,claim.scheduleId),snapshot))return review();
   result={renewalReady:true,renewalState:"scheduled",pendingRenewal:{verified:true,targetPlan:p.targetPlan,targetFamily:p.targetFamily,effectiveAt:end,accessAfterPaidRenewal:true}};
  }
  if(context.subscriptionId!==key.subscriptionId||context.verifiedMembership.periodEnd!==end)return review();
  // Re-check closing/revoked sessions and the durable receipt after provider IO.
  if(!validAuth(await reauthenticate(),auth))return denied();
  const after=await store.readReceipt(key);
  if(after?.eligible!==true)return denied();
  if(!equal(after,receipt)||clock()+60>=end)return review();
  const base=context.subscription.items.data.find(i=>matchesSandboxBasePrice(i.price,context.plan,{allowLegacy:true}));
  if(!Number.isSafeInteger(base?.price?.unit_amount)||base.price.unit_amount<=0)return review();
  return {...result,renewalBaseMonthlyCents:base.price.unit_amount,currentPlan:context.plan,currentFamily:context.subscription.items.data.some(i=>matchesFamilyPackPrice(i.price)),currentEffectiveAt:end};
 }catch{return review();}
}
