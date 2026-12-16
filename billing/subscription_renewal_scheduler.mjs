// STAGING ONLY — trusted server code. No public UI import or production entitlement write.
// Stripe subscription schedules perform the renewal. No manual payment/invoice creation.
import {buildRenewalPreviewRequest,confirmStoredRenewalQuote} from "./subscription_renewal_quote.mjs";
const fail=code=>Object.assign(Error(code),{code});
const id=(x,p)=>typeof x==="string"&&x.startsWith(p)&&/^[A-Za-z0-9_]+$/.test(x);
const ref=x=>typeof x==="string"?x:x?.id??null;
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const empty=x=>x==null||Array.isArray(x)&&x.length===0||plain(x)&&Object.keys(x).length===0;
const safeMeta=x=>plain(x)&&Object.entries(x).every(([k,v])=>typeof v==="string"&&k.length<=40&&v.length<=500);
const canonical=x=>Array.isArray(x)?x.map(canonical):plain(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const eq=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const unix=x=>Number.isSafeInteger(x)&&x>0;
const assert=(ok,code="unsupported_schedule_configuration")=>{if(!ok)throw fail(code);};
const rejectExtra=(o,allowed)=>{assert(plain(o));for(const [k,v] of Object.entries(o))if(!allowed.includes(k)&&!empty(v))throw fail("unsupported_schedule_configuration");};
const supportedTax=t=>{if(t==null)return null;rejectExtra(t,["enabled","liability","disabled_reason","provider"]);assert(typeof t.enabled==="boolean"&&t.disabled_reason==null&&(!t.provider||t.provider==="stripe"));if(!t.enabled){assert(t.liability==null);return {enabled:false};}assert(t.liability?.type==="self"&&t.liability.account==null);return {enabled:true,liability:{type:"self"}};};
const supportedInvoiceSettings=i=>{if(i==null)return null;rejectExtra(i,["issuer","account_tax_ids","days_until_due","custom_fields","description","footer"]);assert(empty(i.account_tax_ids)&&i.days_until_due==null&&empty(i.custom_fields)&&i.description==null&&i.footer==null&&i.issuer?.type==="self"&&i.issuer.account==null);return {issuer:{type:"self"}};};
const supportedSettings=["application_fee_percent","automatic_tax","billing_cycle_anchor","billing_thresholds","collection_method","default_payment_method","default_source","default_tax_rates","description","invoice_settings","on_behalf_of","transfer_data","currency","discounts","pause_collection","tax_filing_currency","trial_settings"];
function settings(x){
 assert(plain(x));
 for(const k of ["application_fee_percent","billing_thresholds","default_source","default_tax_rates","description","on_behalf_of","transfer_data","discounts","pause_collection","tax_filing_currency","trial_settings"])assert(empty(x[k]));
 assert(x.currency==null||x.currency==="usd");
 assert(x.collection_method==null||x.collection_method==="charge_automatically");
 assert(x.billing_cycle_anchor==null||["automatic","phase_start"].includes(x.billing_cycle_anchor));
 const out={};
 if(x.automatic_tax!=null)out.automatic_tax=supportedTax(x.automatic_tax);
 if(x.billing_cycle_anchor!=null)out.billing_cycle_anchor=x.billing_cycle_anchor;
 if(x.collection_method!=null)out.collection_method=x.collection_method;
 if(x.default_payment_method!=null){assert(id(ref(x.default_payment_method),"pm_"));out.default_payment_method=ref(x.default_payment_method);}
 if(x.invoice_settings!=null)out.invoice_settings=supportedInvoiceSettings(x.invoice_settings);
 return out;
}
function checkItems(items,wanted){
 assert(Array.isArray(items)&&items.length===wanted.length);
 const got=[];
 for(const i of items){
  rejectExtra(i,["price","plan","quantity","metadata","tax_rates","discounts","billing_thresholds","billing_cycle_anchor","billing_schedule","billing_schedules"]);
  const price=ref(i.price);
  assert(id(price,"price_")&&i.quantity===1&&(i.plan==null||ref(i.plan)===price));
  for(const k of ["metadata","tax_rates","discounts","billing_thresholds","billing_cycle_anchor","billing_schedule","billing_schedules"])assert(empty(i[k]));
  got.push({price,quantity:1});
 }
 assert(eq(got.toSorted((a,b)=>a.price.localeCompare(b.price)),wanted.toSorted((a,b)=>a.price.localeCompare(b.price))));
 return got;
}
function readPhase(phase,wanted){
 rejectExtra(phase,[...supportedSettings,"add_invoice_items","items","metadata","start_date","end_date","proration_behavior","trial_end","trial","trial_continuation","effective_at"]);
 assert(unix(phase.start_date)&&unix(phase.end_date)&&phase.start_date<phase.end_date&&phase.currency==="usd");
 assert(empty(phase.add_invoice_items)&&phase.trial_end==null&&(!phase.trial)&&(!phase.trial_continuation||phase.trial_continuation==="none"));
 assert(phase.effective_at==null||phase.effective_at==="phase_start");
 assert(["none","create_prorations","always_invoice"].includes(phase.proration_behavior));
 const meta=phase.metadata??{};assert(safeMeta(meta));
 return {start_date:phase.start_date,end_date:phase.end_date,items:checkItems(phase.items,wanted),...settings(phase),metadata:{...meta},proration_behavior:phase.proration_behavior};
}
function scheduleShape(s,p,count){
 assert(s?.object==="subscription_schedule"&&id(s.id,"sub_sched_")&&s.livemode===false&&s.status==="active"&&ref(s.customer)===p.customerId&&ref(s.subscription)===p.subscriptionId&&s.end_behavior==="release"&&!s.application&&!s.customer_account&&!s.released_subscription&&empty(s.pause_schedules)&&empty(s.billing_schedules)&&empty(s.prebilling)&&empty(s.renewal_interval));
 assert(s.billing_mode?.type==="flexible"&&s.billing_mode.flexible?.proration_discounts==="included");
 assert(s.current_phase?.start_date===p.periodStart&&s.current_phase?.end_date===p.effectiveAt&&Array.isArray(s.phases)&&s.phases.length===count);
 rejectExtra(s.default_settings,supportedSettings);
 return settings(s.default_settings);
}
// Snapshot relevant current billing evidence, not just a displayed plan.
// Only support the simple fixed-price flexible Monthly Sandbox shape.
export function paidSubscriptionSnapshot(s,p,expectedSchedule=null){
 assert(s?.object==="subscription"&&s.livemode===false&&s.id===p.subscriptionId&&ref(s.customer)===p.customerId&&s.status==="active"&&s.collection_method==="charge_automatically"&&ref(s.latest_invoice)===p.invoiceId&&ref(s.schedule)===expectedSchedule,"subscription_changed");
 assert(s.currency==="usd"&&s.billing_mode?.type==="flexible"&&s.billing_mode.flexible?.proration_discounts==="included"&&unix(s.billing_cycle_anchor)&&s.billing_cycle_anchor<=p.periodStart&&s.billing_cycle_anchor_config==null,"unsupported_subscription_configuration");
 for(const k of ["pause_collection","pending_update","pending_setup_intent","default_source","trial_start","trial_end","cancel_at","cancel_at_period_end","discounts","default_tax_rates","billing_schedules","billing_thresholds","pending_invoice_item_interval","next_pending_invoice_item_invoice","application","application_fee_percent","on_behalf_of","transfer_data","customer_account","description"])assert(empty(s[k])||k==="cancel_at_period_end"&&s[k]===false,"unsupported_subscription_configuration");
 assert(!s.managed_payments?.enabled&&safeMeta(s.metadata)&&s.metadata.money_reboot_user_id===p.userId,"unsupported_subscription_configuration");
 assert(s.items?.has_more===false&&Array.isArray(s.items.data)&&s.items.data.length===p.currentItems.length,"subscription_changed");
 const items=s.items.data.map(i=>{
  assert(id(i.id,"si_")&&i.quantity===1&&i.current_period_start===p.periodStart&&i.current_period_end===p.effectiveAt&&empty(i.metadata)&&empty(i.discounts)&&empty(i.tax_rates)&&empty(i.billing_thresholds)&&empty(i.current_trial),"unsupported_subscription_configuration");
  return {id:i.id,price:ref(i.price),quantity:1,current_period_start:i.current_period_start,current_period_end:i.current_period_end};
 }).sort((a,b)=>a.id.localeCompare(b.id));
 assert(eq(items.map(({price,quantity})=>({price,quantity})).sort((a,b)=>a.price.localeCompare(b.price)),p.currentItems.toSorted((a,b)=>a.price.localeCompare(b.price))),"subscription_changed");
 assert(s.automatic_tax?.enabled===true&&supportedTax(s.automatic_tax),"unsupported_subscription_configuration");
 const pm=ref(s.default_payment_method);assert(id(pm,"pm_"),"unsupported_subscription_configuration");
 // Preserve actual invoice/payment settings, even though the schedule API may
 // not allow all of them to be restated. Readback must prove they did not change.
 return canonical({id:s.id,customer:ref(s.customer),invoice:ref(s.latest_invoice),status:s.status,collection_method:s.collection_method,billing_cycle_anchor:s.billing_cycle_anchor,billing_mode:s.billing_mode,currency:s.currency,items,metadata:s.metadata,automatic_tax:supportedTax(s.automatic_tax),default_payment_method:pm,invoice_settings:s.invoice_settings??null,payment_settings:s.payment_settings??null,trial_settings:s.trial_settings??null});
}
export function compileRenewalSchedule({schedule,record,intent,snapshot}){
 const p=record?.proposal;
 assert(p?.environment==="test"&&intent?.environment==="test"&&intent.subscriptionId===p.subscriptionId&&intent.userId===p.userId&&intent.expectedInvoiceId===p.invoiceId&&intent.effectiveAt===p.effectiveAt&&intent.prorationBehavior==="none"&&intent.accessAfterPaidRenewal===true&&eq(intent.items,p.nextItems),"invalid_intent");
 assert(eq(intent.metadata,{money_reboot_user_id:p.userId,money_reboot_plan:p.targetPlan,money_reboot_family_pack:p.targetFamily?"true":""}),"invalid_intent");
 assert(snapshot?.id===p.subscriptionId&&snapshot.invoice===p.invoiceId&&snapshot.metadata?.money_reboot_user_id===p.userId,"subscription_changed");
 const defaults=scheduleShape(schedule,p,1),old=readPhase(schedule.phases[0],p.currentItems);
 assert(old.start_date===p.periodStart&&old.end_date===p.effectiveAt);
 // Never silently change inherited tax, owner, collection or payment method.
 const effective={...defaults,...old};
 assert(effective.collection_method==="charge_automatically"&&effective.automatic_tax?.enabled===true&&effective.automatic_tax.liability?.type==="self"&&effective.default_payment_method===snapshot.default_payment_method);
 assert(eq(effective.automatic_tax,snapshot.automatic_tax));
 const invoice=supportedInvoiceSettings(snapshot.invoice_settings);
 assert(eq(effective.invoice_settings??null,invoice));
 for(const [k,v] of Object.entries(old.metadata))assert(snapshot.metadata[k]===v);
 const next={...old,items:intent.items.map(i=>({...i})),metadata:{...old.metadata,...snapshot.metadata,...intent.metadata},start_date:p.effectiveAt,proration_behavior:"none"};
 delete next.end_date;
 next.duration={interval:"month",interval_count:1};
 // Keep actual current phase start/end, price items, inherited settings and
 // metadata. Only the future phase changes. Top-level no proration protects
 // the existing paid invoice even if Stripe interprets an update as a change.
 return {scheduleId:schedule.id,defaultSettings:canonical(schedule.default_settings),currentPhase:old,expectedNextEnd:record.nextPeriodEnd,
  params:{end_behavior:"release",proration_behavior:"none",phases:[{...old},next]}};
}
export function verifyScheduledRenewal({schedule,record,compiled}){
 const p=record.proposal;assert(schedule?.id===compiled.scheduleId,"schedule_readback_mismatch");
 scheduleShape(schedule,p,2);
 assert(eq(schedule.default_settings,compiled.defaultSettings),"schedule_readback_mismatch");
 const current=readPhase(schedule.phases[0],p.currentItems),next=readPhase(schedule.phases[1],p.nextItems);
 const expectedCurrent=compiled.currentPhase,expectedNext={...compiled.params.phases[1],end_date:compiled.expectedNextEnd};delete expectedNext.duration;
 assert(eq(current,expectedCurrent)&&eq(next,expectedNext)&&next.start_date===p.effectiveAt&&next.proration_behavior==="none","schedule_readback_mismatch");
 return true;
}
// A durable adapter must bind store methods to the exact stored quote, owner
// and session and return true only when its DB CAS actually succeeded.
// External calls occur only after their corresponding durable claim.
// No implicit retry: a timeout/crash requires operator reconciliation.
export async function scheduleConfirmedRenewal({enabled=false,record,consent,store,provider,loadFreshContext}){
 if(!enabled||typeof document!=="undefined")throw fail("renewal_scheduler_disabled");
 let reserved=false,calling=false,knownSchedule=null;
 const key={quoteId:record?.quoteId,userId:record?.ownerId,sessionId:record?.sessionId};
 try{
  let context=await loadFreshContext(key),freshPreview=await provider.preview(buildRenewalPreviewRequest(context));
  const intent=confirmStoredRenewalQuote({record,context,freshPreview,consent});
  const snapshot=paidSubscriptionSnapshot(context.subscription,record.proposal);
  if(await store.reserve({key,intent,expiresAt:record.quote.expiresAt})!==true)throw fail("renewal_claim_unavailable");
  reserved=true;
  // Re-read all paid evidence after reservation. The durable claim checks the
  // current session and closure once more directly before each provider write.
  context=await loadFreshContext(key);freshPreview=await provider.preview(buildRenewalPreviewRequest(context));
  assert(eq(confirmStoredRenewalQuote({record,context,freshPreview,consent}),intent),"quote_refresh_required");
  assert(eq(paidSubscriptionSnapshot(context.subscription,record.proposal),snapshot),"subscription_changed");
  if(await store.beginCreate(key)!==true)throw fail("renewal_claim_unavailable");
  calling=true;
  const created=await provider.createFromSubscription(intent.subscriptionId,"money-reboot-renewal-create-"+record.quoteId);
  assert(created?.livemode===false&&created.object==="subscription_schedule"&&id(created.id,"sub_sched_")&&ref(created.customer)===record.proposal.customerId&&ref(created.subscription)===intent.subscriptionId,"schedule_readback_mismatch");
  knownSchedule=created.id;
  if(await store.recordCreated(key,knownSchedule)!==true)throw fail("renewal_receipt_unavailable");
  const retrieved=await provider.retrieveSchedule(knownSchedule);
  const compiled=compileRenewalSchedule({schedule:retrieved,record,intent,snapshot});
  assert(eq(paidSubscriptionSnapshot(await provider.retrieveSubscription(intent.subscriptionId),record.proposal,knownSchedule),snapshot),"subscription_changed");
  // Must not issue the second write if caller signed out, requested closure,
  // quote expired, or current membership changed after schedule creation.
  if(await store.beginUpdate(key,knownSchedule)!==true)throw fail("renewal_claim_unavailable");
  await provider.updateSchedule(knownSchedule,compiled.params,"money-reboot-renewal-update-"+record.quoteId);
  const readback=await provider.retrieveSchedule(knownSchedule);
  verifyScheduledRenewal({schedule:readback,record,compiled});
  assert(eq(paidSubscriptionSnapshot(await provider.retrieveSubscription(intent.subscriptionId),record.proposal,knownSchedule),snapshot),"subscription_changed");
  if(await store.finish(key,knownSchedule,true)!==true)throw fail("renewal_receipt_unavailable");
  return {status:"scheduled",effectiveAt:intent.effectiveAt,targetPlan:record.proposal.targetPlan,targetFamily:record.proposal.targetFamily,accessAfterPaidRenewal:true,immediateChargeCents:0};
 }catch(e){
  // A DB failure can itself be ambiguous. Never automatically release a claim,
  // retry a provider write, or leak raw Stripe details to a browser.
  if(reserved){try{await store.hold(key,knownSchedule);}catch{}}
  throw fail(calling?"renewal_requires_reconciliation":e?.code==="renewal_claim_unavailable"?"renewal_claim_unavailable":"renewal_quote_refresh_required");
 }
}
