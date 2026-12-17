/* Read-only diagnostic. Never use this report to grant access or mutate Stripe/DB.
 * Input is a complete private snapshot of sandbox Stripe and DB billing state.
 * Output deliberately contains aggregate counts only, not customer IDs or details.
 */
import {matchesSandboxBasePrice, LEGACY_SANDBOX_PRICES} from "./stripe_sandbox_catalog.mjs";
const FAMILY={id:"price_1Un2kj3sMfEtaFyhiJTShlgf",product:"prod_Vog64tgiAwlrSA",cents:299};
const ref=x=>typeof x==="string"?x:x?.id;
const ms=x=>typeof x==="string"?Date.parse(x):NaN;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sid=/^sub_[A-Za-z0-9_]+$/;
const cid=/^cus_[A-Za-z0-9_]+$/;
const familyPrice=p=>p?.id===FAMILY.id&&ref(p.product)===FAMILY.product&&p.livemode===false&&p.active===true&&p.currency==="usd"&&p.unit_amount===FAMILY.cents&&p.tax_behavior==="exclusive"&&p.recurring?.interval==="month"&&p.recurring?.interval_count===1&&p.recurring?.usage_type==="licensed"&&p.billing_scheme==="per_unit"&&!p.transform_quantity;
function basePlan(price){return ["basic","plus"].find(p=>matchesSandboxBasePrice(price,p,{allowLegacy:true}));}
function currentPaidSummary(s,item,cents,now){
 const invoice=s.latest_invoice,start=item.current_period_start,end=item.current_period_end;
 return s.status==="active"&&!s.pause_collection&&!s.pending_update&&
  Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start<=now&&end>now&&
  !(s.cancel_at&&s.cancel_at<=now)&&
  invoice?.livemode===false&&invoice.status==="paid"&&invoice.currency==="usd"&&
  ref(invoice.customer)===ref(s.customer)&&ref(invoice.parent?.subscription_details?.subscription??invoice.subscription)===s.id&&
  Number.isSafeInteger(invoice.amount_paid)&&invoice.amount_paid>=cents&&invoice.amount_remaining===0;
}
export function auditSandboxBilling({stripe,db}={}){
 if(stripe?.has_more!==false||!Array.isArray(stripe.data)||db?.complete!==true||!Array.isArray(db.memberships)||!Array.isArray(db.family)||!Array.isArray(db.reservations)||!Number.isSafeInteger(db.live_membership_count)||db.live_membership_count<0||!Number.isFinite(ms(db.checked_at)))
  throw Error("Incomplete sandbox billing snapshot.");
 if(db.memberships.some(m=>m.billing_mode!=="test")||stripe.data.some(s=>s.livemode!==false))
  throw Error("Mixed or non-sandbox billing snapshot.");
 const now=Math.floor(ms(db.checked_at)/1000);
 const findings={unexpected_live_memberships:db.live_membership_count,invalid_membership:0,duplicate_membership_subscription:0,duplicate_stripe_subscription:0,duplicate_active_subscriptions:0,unlinked_active_subscription:0,invalid_linked_subscription:0,missing_stripe_subscription:0,missing_active_membership:0,identity_mismatch:0,plan_mismatch:0,period_mismatch:0,active_without_paid_summary:0,paid_without_active_membership:0,invalid_family_eligibility:0,paid_family_without_eligibility:0,unverified_family_payment:0,duplicate_family_state:0,ambiguous_expired_reservation:0,invalid_reservation:0};
 const observed={stripeSubscriptions:stripe.data.length,linkedSubscriptions:0,testMemberships:db.memberships.length,activeMatching:0,scheduledCancellations:0,activeFamilyMatching:0,openReservations:0,expiredWithSession:0,unlinkedInactiveSubscriptions:0,legacyMatching:0};
 const ids=new Map(),owners=new Map(),membershipOwners=new Set(),membershipIds=new Set(),matching=new Map(),familyPaidOwners=new Set(),validFamilyOwners=new Set(),seenFamilyOwners=new Set();
 for(const s of stripe.data){
  if(!sid.test(s.id)||ids.has(s.id)){findings.duplicate_stripe_subscription++;continue;}
  ids.set(s.id,s);
  const owner=s.metadata?.money_reboot_user_id;
  if(!uuid.test(owner||"")){
   if(["active","trialing","past_due","unpaid","incomplete"].includes(s.status))findings.unlinked_active_subscription++;
   else observed.unlinkedInactiveSubscriptions++;
   continue;
  }
  observed.linkedSubscriptions++;
  if(["active","trialing","past_due","unpaid","incomplete"].includes(s.status)){
   const group=owners.get(owner)||[];group.push(s.id);owners.set(owner,group);
  }
 }
 for(const group of owners.values())if(group.length>1)findings.duplicate_active_subscriptions++;
 for(const m of db.memberships){
  if(!uuid.test(m.user_id||"")||!sid.test(m.stripe_subscription_id||"")||!cid.test(m.stripe_customer_id||"")||!["basic","plus"].includes(m.plan)||!["active","inactive","past_due","canceled"].includes(m.status)){
   findings.invalid_membership++;continue;
  }
  if(membershipOwners.has(m.user_id)||membershipIds.has(m.stripe_subscription_id)){findings.duplicate_membership_subscription++;continue;}
  membershipOwners.add(m.user_id);membershipIds.add(m.stripe_subscription_id);
  const s=ids.get(m.stripe_subscription_id);
  if(!s){findings.missing_stripe_subscription++;continue;}
  if(s.metadata?.money_reboot_user_id!==m.user_id||ref(s.customer)!==m.stripe_customer_id){findings.identity_mismatch++;continue;}
  const items=s.items?.data;
  if(s.items?.has_more!==false||!Array.isArray(items)||items.length<1||items.length>2||items.some(i=>i.quantity!==1)){findings.invalid_linked_subscription++;continue;}
  const base=items.filter(i=>basePlan(i.price));const family=items.filter(i=>familyPrice(i.price));
  if(base.length!==1||base.length+family.length!==items.length||family.length>1){findings.invalid_linked_subscription++;continue;}
  const item=base[0],plan=basePlan(item.price),end=item.current_period_end;
  if(plan!==m.plan){findings.plan_mismatch++;continue;}
  const paid=currentPaidSummary(s,item,item.price.unit_amount,now);
  const active=m.status==="active"&&Number.isFinite(ms(m.verified_at))&&ms(m.current_period_end)>now*1000;
  if(m.status==="active"&&!active)findings.active_without_paid_summary++;
  else if(active&&!paid)findings.active_without_paid_summary++;
  else if(paid&&!active)findings.paid_without_active_membership++;
  if(active&&paid){
   if(ms(m.current_period_end)!==end*1000){findings.period_mismatch++;continue;}
   observed.activeMatching++;
   if(item.price.id===LEGACY_SANDBOX_PRICES[plan].priceId)observed.legacyMatching++;
   if(s.cancel_at_period_end===true||Number.isSafeInteger(s.cancel_at)&&s.cancel_at>now)observed.scheduledCancellations++;
   matching.set(m.user_id,{m,s,item,family:family[0]});
   if(family[0]){
    if(family[0].current_period_end===item.current_period_end&&family[0].current_period_start===item.current_period_start&&
       currentPaidSummary(s,item,item.price.unit_amount+FAMILY.cents,now))familyPaidOwners.add(m.user_id);
    else findings.unverified_family_payment++;
   }
  }
 }
 // Report a current Stripe subscription with no local matching row.
 for(const [owner,group] of owners)for(const id of group)
  if(!membershipIds.has(id)&&ids.get(id)?.status==="active")findings.missing_active_membership++;
 for(const f of db.family){
  if(seenFamilyOwners.has(f.user_id)){findings.duplicate_family_state++;continue;}
  seenFamilyOwners.add(f.user_id);
  if(f.eligible!==true)continue;
  const match=matching.get(f.user_id);
  const {m,s,item,family} = match||{};
  if(!match||!family||f.stripe_subscription_id!==s.id||f.base_revision!==m.updated_at||
     ms(f.current_period_end)!==ms(m.current_period_end)||family.current_period_end!==item.current_period_end||family.current_period_start!==item.current_period_start||
     !currentPaidSummary(s,item,item.price.unit_amount+FAMILY.cents,now)){findings.invalid_family_eligibility++;continue;}
  validFamilyOwners.add(f.user_id);
  observed.activeFamilyMatching++;
 }
 // Reconcile in both directions: a paid Family item must have valid local eligibility,
 // not merely a locally eligible row that points at a paid item.
 for(const owner of familyPaidOwners)if(!validFamilyOwners.has(owner))findings.paid_family_without_eligibility++;
 for(const r of db.reservations){
  if(typeof r.has_session!=="boolean"||!Number.isFinite(ms(r.expires_at))||!Number.isFinite(ms(r.created_at))||ms(r.expires_at)<=ms(r.created_at)){findings.invalid_reservation++;continue;}
  if(ms(r.expires_at)>now*1000)observed.openReservations++;
  else if(r.has_session)observed.expiredWithSession++;
  else findings.ambiguous_expired_reservation++;
 }
 return {mode:"test",checkedAt:new Date(ms(db.checked_at)).toISOString(),status:Object.values(findings).some(n=>n>0)?"review_required":"no_summary_discrepancies",observed,findings,limitations:["Summary check only; invoice payment capture, refund, dispute and fraud evidence are not reconciled here.","Concurrent changes and subscriptions associated with separate test clocks may require an explicit second lookup.","No production revenue or paid entitlement is established."]};
}

