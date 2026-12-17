import test from "node:test";
import assert from "node:assert/strict";
import {auditSandboxBilling} from "../billing/sandbox_billing_audit.mjs";
import {STRIPE_SANDBOX_CATALOG,LEGACY_SANDBOX_PRICES} from "../billing/stripe_sandbox_catalog.mjs";
const user="12345678-1234-4234-8234-123456789abc",other="12345678-1234-4234-8234-223456789abc";
const now=Date.parse("2026-12-16T12:00:00Z")/1000,start=now-3600,end=now+2592000;
const iso=t=>new Date(t*1000).toISOString();
const p=(price)=>({id:price.priceId,product:price.productId,unit_amount:price.amountCents,livemode:false,active:true,currency:"usd",tax_behavior:"exclusive",recurring:{interval:"month",interval_count:1,usage_type:"licensed"},billing_scheme:"per_unit"});
function fixture(){
 const item={price:p(STRIPE_SANDBOX_CATALOG.plans.basic),quantity:1,current_period_start:start,current_period_end:end};
 const sub={id:"sub_Synthetic",customer:"cus_Synthetic",status:"active",livemode:false,metadata:{money_reboot_user_id:user},items:{has_more:false,data:[item]},latest_invoice:{livemode:false,status:"paid",currency:"usd",customer:"cus_Synthetic",parent:{subscription_details:{subscription:"sub_Synthetic"}},amount_paid:699,amount_remaining:0}};
 const m={user_id:user,stripe_customer_id:sub.customer,stripe_subscription_id:sub.id,status:"active",plan:"basic",billing_mode:"test",verified_at:iso(start),updated_at:iso(start),current_period_end:iso(end)};
 return {stripe:{has_more:false,data:[sub]},db:{complete:true,checked_at:iso(now),live_membership_count:0,memberships:[m],family:[],reservations:[]}};
}
const report=(change)=>{const f=fixture();change?.(f);return auditSandboxBilling(f)};
test("matching sandbox active state emits aggregate only",()=>{let r=report();assert.equal(r.status,"no_summary_discrepancies");assert.equal(r.observed.activeMatching,1);assert.doesNotMatch(JSON.stringify(r),/cus_Synthetic|sub_Synthetic|12345678/);});
test("reject incomplete or mixed-mode Stripe or DB input",()=>{
 for(const fn of [f=>f.stripe.has_more=true,f=>f.db.complete=false,f=>f.stripe.data[0].livemode=true,f=>f.db.memberships[0].billing_mode="live"])assert.throws(()=>report(fn));
});
test("live membership in sandbox project requires review without outputting IDs",()=>{let r=report(f=>f.db.live_membership_count=1);assert.equal(r.findings.unexpected_live_memberships,1);assert.equal(r.status,"review_required");});
test("missing stripe and missing app row detected",()=>{
 assert.equal(report(f=>f.stripe.data=[]).findings.missing_stripe_subscription,1);
 assert.equal(report(f=>f.db.memberships=[]).findings.missing_active_membership,1);
});
test("owner and customer binding mismatch",()=>{
 assert.equal(report(f=>f.stripe.data[0].metadata.money_reboot_user_id=other).findings.identity_mismatch,1);
 assert.equal(report(f=>f.stripe.data[0].customer="cus_Other").findings.identity_mismatch,1);
});
test("plan and period mismatch",()=>{
 assert.equal(report(f=>f.db.memberships[0].plan="plus").findings.plan_mismatch,1);
 assert.equal(report(f=>f.db.memberships[0].current_period_end=iso(end+3600)).findings.period_mismatch,1);
});
test("active entitlement without a paid current invoice flagged",()=>{
 for(const change of [s=>s.latest_invoice.status="open",s=>s.latest_invoice.amount_paid=0,s=>s.latest_invoice.parent.subscription_details.subscription="sub_Other",s=>s.status="past_due",s=>s.cancel_at=now,s=>s.pause_collection={}])assert.equal(report(f=>change(f.stripe.data[0])).findings.active_without_paid_summary,1);
});
test("a paid summary without active app membership flagged",()=>{assert.equal(report(f=>f.db.memberships[0].status="inactive").findings.paid_without_active_membership,1);});
test("legacy price is accepted and future cancellation counted, no live revenue",()=>{let r=report(f=>{let s=f.stripe.data[0];s.items.data[0].price=p(LEGACY_SANDBOX_PRICES.basic);s.latest_invoice.amount_paid=999;s.cancel_at=end;});assert.equal(r.observed.activeMatching,1);assert.equal(r.observed.legacyMatching,1);assert.equal(r.observed.scheduledCancellations,1);});
test("malformed items cannot be mistaken for matched subscriptions",()=>{
 for(const change of [s=>s.items.has_more=true,s=>s.items.data[0].quantity=2,s=>s.items.data[0].price.unit_amount=1,s=>s.items.data[0].price.livemode=true])assert.equal(report(f=>change(f.stripe.data[0])).findings.invalid_linked_subscription,1);
});
test("duplicate active subscription and missing app binding detected",()=>{
 let r=report(f=>f.stripe.data.push({...structuredClone(f.stripe.data[0]),id:"sub_Duplicate"}));assert.equal(r.findings.duplicate_active_subscriptions,1);assert.equal(r.findings.missing_active_membership,1);
});
test("unlinked active candidates are reviewed; canceled test fixtures ignored",()=>{
 let r=report(f=>{f.stripe.data.push({...structuredClone(f.stripe.data[0]),id:"sub_Unlinked",metadata:{}});f.stripe.data.push({...structuredClone(f.stripe.data[0]),id:"sub_Canceled",metadata:{},status:"canceled"});});assert.equal(r.findings.unlinked_active_subscription,1);assert.equal(r.observed.unlinkedInactiveSubscriptions,1);
});
test("eligible family row requires matching revision, item and paid total",()=>{
 let r=report(f=>f.db.family.push({user_id:user,eligible:true,stripe_subscription_id:"sub_Synthetic",base_revision:iso(start),current_period_end:iso(end)}));assert.equal(r.findings.invalid_family_eligibility,1);
 r=report(f=>{let s=f.stripe.data[0];s.items.data.push({...s.items.data[0],price:{...s.items.data[0].price,id:"price_1Un2kj3sMfEtaFyhiJTShlgf",product:"prod_Vog64tgiAwlrSA",unit_amount:299}});s.latest_invoice.amount_paid=998;f.db.family.push({user_id:user,eligible:true,stripe_subscription_id:s.id,base_revision:iso(start),current_period_end:iso(end)});});assert.equal(r.observed.activeFamilyMatching,1);assert.equal(r.status,"no_summary_discrepancies");
});
test("expired ambiguous reservations highlighted; active and historical session holds counted",()=>{
 let r=report(f=>f.db.reservations.push({has_session:false,created_at:iso(start-100),expires_at:iso(start)},{has_session:true,created_at:iso(start-100),expires_at:iso(start)},{has_session:true,created_at:iso(start),expires_at:iso(now+60)}));assert.equal(r.findings.ambiguous_expired_reservation,1);assert.equal(r.observed.expiredWithSession,1);assert.equal(r.observed.openReservations,1);
});


function addPaidFamily(f){
 const s=f.stripe.data[0];
 s.items.data.push({...s.items.data[0],price:{...s.items.data[0].price,id:"price_1Un2kj3sMfEtaFyhiJTShlgf",product:"prod_Vog64tgiAwlrSA",unit_amount:299}});
 s.latest_invoice.amount_paid=998;
 return s;
}
const familyState=(s,eligible=true,revision=iso(start))=>({user_id:user,eligible,stripe_subscription_id:s.id,base_revision:revision,current_period_end:iso(end)});
test("paid Family add-on without a local eligibility row is detected",()=>{
 const r=report(addPaidFamily);
 assert.equal(r.findings.paid_family_without_eligibility,1);
 assert.equal(r.status,"review_required");
});
test("paid Family add-on with false or stale eligibility is detected",()=>{
 for(const mutate of [f=>f.db.family.push(familyState(addPaidFamily(f),false)),f=>f.db.family.push(familyState(addPaidFamily(f),true,iso(start-1)))]){
  const r=report(mutate);
  assert.equal(r.findings.paid_family_without_eligibility,1);
  assert.equal(r.observed.activeFamilyMatching,0);
  assert.equal(r.status,"review_required");
 }
});
test("Family item with incomplete paid total or different billing periods requires review",()=>{
 for(const change of [s=>s.latest_invoice.amount_paid=699,s=>s.items.data[1].current_period_end=end+3600]){
  const r=report(f=>change(addPaidFamily(f)));
  assert.equal(r.findings.unverified_family_payment,1);
  assert.equal(r.findings.paid_family_without_eligibility,0);
  assert.equal(r.status,"review_required");
 }
});
test("duplicate family state cannot cause duplicate aggregate access counts",()=>{
 const r=report(f=>{const s=addPaidFamily(f);f.db.family.push(familyState(s),familyState(s));});
 assert.equal(r.observed.activeFamilyMatching,1);
 assert.equal(r.findings.duplicate_family_state,1);
 assert.equal(r.status,"review_required");
});
test("ordinary base membership without Family add-on is not flagged",()=>{
 const r=report();
 assert.equal(r.findings.paid_family_without_eligibility,0);
 assert.equal(r.findings.unverified_family_payment,0);
 assert.equal(r.status,"no_summary_discrepancies");
});
