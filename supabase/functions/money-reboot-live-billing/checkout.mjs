// Production only. No credentials, customer IDs, prices or return URLs from the browser.
export const events=new Set([
 'checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed',
 'customer.subscription.created','customer.subscription.updated','customer.subscription.deleted',
 'customer.subscription.paused','customer.subscription.resumed',
 'invoice.paid','invoice.payment_failed','invoice.payment_action_required','invoice.voided',
 'invoice.marked_uncollectible','charge.refunded','charge.dispute.created','charge.dispute.updated',
 'charge.dispute.closed','radar.early_fraud_warning.created','radar.early_fraud_warning.updated'
]);
// Stripe sends a pinned event snapshot. Only its type and object IDs are
// used for routing. Payment evidence is retrieved on the SDK's API version.
export const eventVersion='2026-09-30.endive';
export const webhookUrl='https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-live-billing/webhook';
export const origin='https://mymoneyreboot.com';
export const returnUrl=origin+'/app.html';
export const amounts=Object.freeze({basic:699,plus:1199,founding:299});
export const ref=x=>typeof x==='string'?x:x?.id;
export const ensure=ok=>{if(!ok)throw Error('Unverified provider state')};
export function complete(list){
  ensure(list?.has_more===false&&Array.isArray(list.data));
  return list.data;
}
export function credentialStatus(env){
  return {keyPresent:/^rk_live_[a-zA-Z0-9_]{20,}$/.test(env('MONEY_REBOOT_LIVE_STRIPE_KEY')),
    signingSecretPresent:/^whsec_[a-zA-Z0-9_]{16,}$/.test(env('MONEY_REBOOT_LIVE_WEBHOOK_SECRET'))};
}
export function config(env,c){
  try{
    if(!c||!/^acct_[a-zA-Z0-9]+$/.test(c.account)||!/^bpc_[a-zA-Z0-9]+$/.test(c.portal))return null;
    const regular=['basic','plus'];
    const mode=env('MONEY_REBOOT_LIVE_SALES');
    const founding=mode==='founding'&&c.foundingReady===true;
    for(const tier of regular){
      if(!/^price_[a-zA-Z0-9]+$/.test(c[tier]?.price)||!/^prod_[a-zA-Z0-9]+$/.test(c[tier]?.product))return null;
    }
    if(c.basic.price===c.plus.price||c.basic.product===c.plus.product)return null;
    const key=env('MONEY_REBOOT_LIVE_STRIPE_KEY'),secret=env('MONEY_REBOOT_LIVE_WEBHOOK_SECRET');
    const status=credentialStatus(env);
    if(!status.keyPresent||!status.signingSecretPresent)return null;
    const ready=founding&&/^price_[a-zA-Z0-9]+$/.test(c.founding?.price)&&/^prod_[a-zA-Z0-9]+$/.test(c.founding?.product)&&
      regular.every(t=>c[t].price!==c.founding.price&&c[t].product!==c.founding.product);
    const plans=ready?['founding','basic']:mode==='enabled'?regular:mode==='basic_only'?['basic']:[];
    return {...c,key,secret,plans,sales:plans.length>0&&c.termsReviewed===true&&
      c.taxReviewed===true&&/^we_[a-zA-Z0-9]+$/.test(c.endpoint)&&/^txcd_[0-9]{8}$/.test(c.taxCode)&&/^taxreg_[a-zA-Z0-9]+$/.test(c.registration)};
  }catch{return null}
}
export function priceMatches(price,c,tier){
  return price?.id===c[tier].price&&price.livemode===true&&ref(price.product)===c[tier].product&&
    price.currency==='usd'&&price.unit_amount===amounts[tier]&&price.tax_behavior==='exclusive'&&
    price.recurring?.interval==='month'&&price.recurring.interval_count===1&&price.recurring.usage_type==='licensed'&&
    !price.recurring.trial_period_days&&price.billing_scheme==='per_unit'&&!price.transform_quantity&&!price.custom_unit_amount;
}
async function portalConfig(stripe,c){
  const portal=await stripe.billingPortal.configurations.retrieve(c.portal);
  const f=portal.features;
  ensure(portal.livemode===true&&portal.active===true&&portal.id===c.portal&&
    f?.subscription_cancel?.enabled===true&&f.subscription_cancel.mode==='at_period_end'&&
    f.payment_method_update?.enabled===true&&f.subscription_update?.enabled===false);
}
export async function account(stripe,c){
  const a=await stripe.accounts.retrieve(null);
  ensure(a.id===c.account);
  return a;
}
export async function preflight(stripe,c){
  ensure(c.sales);
  const [a,settings,registration,hook]=await Promise.all([
    account(stripe,c),stripe.tax.settings.retrieve(),stripe.tax.registrations.retrieve(c.registration),
    stripe.webhookEndpoints.retrieve(c.endpoint),
    portalConfig(stripe,c),...c.plans.map(async tier=>{
      const p=await stripe.prices.retrieve(c[tier].price,{expand:['product']});
      ensure(priceMatches(p,c,tier)&&p.active===true&&p.product.active===true&&p.product.livemode===true&&
        ref(p.product.tax_code)===c.taxCode);
    })
  ]);
  ensure(hook.id===c.endpoint&&hook.livemode===true&&hook.status==='enabled'&&hook.url===webhookUrl&&
    hook.api_version===eventVersion&&Array.isArray(hook.enabled_events)&&[...events].every(type=>hook.enabled_events.includes(type)));
  ensure(a.charges_enabled===true&&a.payouts_enabled===true&&a.details_submitted===true&&
    settings.livemode===true&&settings.status==='active'&&registration.id===c.registration&&
    registration.livemode===true&&registration.status==='active'&&registration.country==='US'&&
    registration.country_options?.us?.state==='TX'&&registration.country_options.us.type==='state_sales_tax');
}
export function validateSession(s,row,c){
  ensure(s?.livemode===true&&/^cs_live_[a-zA-Z0-9]+$/.test(s.id)&&s.mode==='subscription'&&
    (!row.session_id||s.id===row.session_id)&&s.client_reference_id===row.user_id&&
    s.metadata?.mr_attempt===row.attempt&&s.metadata.mr_plan===row.plan&&
    s.currency==='usd'&&s.amount_subtotal===amounts[row.plan]&&s.automatic_tax?.enabled===true&&
    s.success_url===returnUrl+'?billing=success'&&s.cancel_url===returnUrl+'?billing=cancel'&&
    (!row.customer_id||ref(s.customer)===row.customer_id));
  const lines=complete(s.line_items);
  ensure(lines.length===1&&lines[0].quantity===1&&ref(lines[0].price)===c[row.plan].price);
}
export async function sessionFor(stripe,row,c){
  const s=await stripe.checkout.sessions.retrieve(row.session_id,{expand:['line_items']});
  validateSession(s,row,c);
  return s;
}
function destination(s){
  const url=new URL(s.url);
  ensure(s.status==='open'&&s.payment_status==='unpaid'&&!s.subscription&&s.expires_at>Date.now()/1000&&
    s.consent_collection?.terms_of_service==='required'&&
    url.origin==='https://checkout.stripe.com'&&!url.username&&!url.password&&
    (url.pathname==='/c/pay/'+s.id||url.pathname==='/g/pay/'+s.id));
  return {url:s.url};
}
export async function inspect(stripe,row,c){
  if(!row)return {state:'new'};
  if(!row.session_id)return {state:'resume',plan:row.plan};
  const s=await sessionFor(stripe,row,c);
  if(s.status==='open'&&!row.subscription_id)return {state:'resume',plan:row.plan,session:s};
  if(s.status==='expired'&&!s.subscription&&!row.subscription_id)return {state:'new'};
  if(!row.subscription_id)return {state:'pending'};
  ensure(s.status==='complete'&&ref(s.subscription)===row.subscription_id);
  const subs=complete(await stripe.subscriptions.list({customer:row.customer_id,status:'all',limit:100}));
  ensure(subs.every(sub=>sub.livemode===true&&ref(sub.customer)===row.customer_id));
  const current=subs.find(sub=>sub.id===row.subscription_id);
  ensure(current?.metadata?.mr_attempt===row.attempt);
  return {state:subs.every(sub=>['canceled','incomplete_expired'].includes(sub.status))?'new':'manage'};
}
// Availability is advisory. The locked reservation below decides who gets
// the final place. A page load or a trial alone cannot claim a place.
export async function offers({db,stripe,c,user,row},state){
  if(state!=='new'||!c.plans.includes('founding'))return c.plans;
  const slots=await db.slots();
  ensure(Array.isArray(slots)&&slots.length<=100);
  const own=slots.find(x=>x.user_id===user.id);
  if(!own&&slots.length<100)return c.plans;
  if(own?.claimed_at)return c.plans.filter(p=>p!=='founding');
  // Recover from missed expiry notifications. Elapsed time alone is never proof.
  const stale=own?[own]:slots.filter(x=>!x.claimed_at&&Date.now()-Date.parse(x.held_at)>=3600000).slice(0,3);
  for(const slot of stale){
    const hold=own?row:await db.find('attempt',slot.attempt);
    if(hold?.attempt!==slot.attempt||hold.plan!=='founding'||!hold.session_id||hold.subscription_id)continue;
    const s=await sessionFor(stripe,hold,c);
    if(s.status==='expired'&&s.payment_status==='unpaid'&&!s.subscription&&await db.release(hold))return c.plans;
  }
  return c.plans.filter(p=>p!=='founding');
}
export async function checkout({stripe,c,db,user,row,plan,verify}){
  ensure(c.plans.includes(plan));
  await preflight(stripe,c);
  const state=await inspect(stripe,row,c);
  ensure(state.state==='new'||(state.state==='resume'&&state.plan===plan));
  if(row?.customer_id&&state.state==='new'&&!row.subscription_id){
    const subs=complete(await stripe.subscriptions.list({customer:row.customer_id,status:'all',limit:100}));
    ensure(subs.every(sub=>sub.livemode===true&&ref(sub.customer)===row.customer_id&&['canceled','incomplete_expired'].includes(sub.status)));
  }
  await verify();
  if(state.state==='new'){
    if(row?.plan==='founding'&&!row.subscription_id){
      const previous=await sessionFor(stripe,row,c);
      ensure(previous.status==='expired'&&previous.payment_status==='unpaid'&&!previous.subscription);
      await db.release(row);
    }
    row=await db.reserve(user.id,plan,row?.version??null);
  }
  ensure(row?.user_id===user.id&&row.plan===plan&&row.attempt&&row.version&&!row.subscription_id);
  let s=state.session;
  if(!s){
    // Persisted attempt survives a timeout. Never create a replacement if a
    // previous POST may have succeeded outside Stripe's idempotency window.
    const age=Date.now()-Date.parse(row.started_at);
    ensure(age>=-60000&&age<23*3600000);
    const metadata={mr_attempt:row.attempt,mr_plan:plan};
    // Use a fixed expiry across retries. Recovery of an unbound older attempt
    // requires verifying its Stripe state before issuing another session.
    if(plan==='founding')ensure(age<28*60000);
    s=await stripe.checkout.sessions.create({
      ...(plan==='founding'?{
        expires_at:Math.floor(Date.parse(row.started_at)/1000)+3600,
        custom_text:{submit:{message:"Plus + Family costs $2.99 per month plus applicable tax for up to 12 monthly payments. Cancel before renewal. Billing stops after the first year. Continuing requires a new purchase."}}
      }:{}),
      mode:'subscription',line_items:[{price:c[plan].price,quantity:1}],
      client_reference_id:user.id,metadata,subscription_data:{metadata,billing_mode:{type:'flexible'}},
      ...(row.customer_id?{customer:row.customer_id,customer_update:{address:'auto'}}:{customer_email:user.email}),
      automatic_tax:{enabled:true},billing_address_collection:'required',allow_promotion_codes:false,
      consent_collection:{terms_of_service:'required'},expand:['line_items'],
      success_url:returnUrl+'?billing=success',cancel_url:returnUrl+'?billing=cancel'
    },{idempotencyKey:'mr-live-'+row.attempt});
    validateSession(s,row,c);
    await db.bind(row,s.id);
  }
  await verify();
  const current=await db.load(user.id);
  ensure(current?.attempt===row.attempt&&current.session_id===s.id&&!current.subscription_id);
  return destination(s);
}
// Stripe returns either a path token or a session secret in the query.
// Never log these URLs or attach them to error messages.
function isBillingPortal(url){
  if(url.origin!=='https://billing.stripe.com'||url.username||url.password)return false;
  if(/^\/p\/session\/[^/]+$/.test(url.pathname))return true;
  const secrets=url.searchParams.getAll('secret');
  return url.pathname==='/p/session'&&secrets.length===1&&secrets[0].trim().length>0;
}

export async function portal({stripe,c,db,user,row,verify}){
  ensure(row?.user_id===user.id&&row.customer_id&&row.subscription_id);
  await Promise.all([account(stripe,c),portalConfig(stripe,c)]);
  const sub=await stripe.subscriptions.retrieve(row.subscription_id);
  ensure(sub.livemode===true&&sub.id===row.subscription_id&&ref(sub.customer)===row.customer_id&&sub.metadata?.mr_attempt===row.attempt);
  await verify();
  const s=await stripe.billingPortal.sessions.create({customer:row.customer_id,configuration:c.portal,return_url:returnUrl});
  const url=new URL(s.url);
  ensure(s.livemode===true&&ref(s.customer)===row.customer_id&&ref(s.configuration)===c.portal&&
    s.return_url===returnUrl&&isBillingPortal(url));
  await verify();
  ensure((await db.load(user.id))?.attempt===row.attempt);
  return {url:s.url};
}

// The portal may already show a future cancellation at the annual deadline.
// Let the owner explicitly shorten it to the current paid month.
export async function stopRenewal({stripe,c,db,user,row,verify}){
  ensure(row?.plan==='founding'&&row.user_id===user.id&&row.customer_id&&row.subscription_id);
  await account(stripe,c);
  const sub=await stripe.subscriptions.retrieve(row.subscription_id);
  const items=complete(sub.items),item=items[0];
  ensure(sub.livemode===true&&sub.id===row.subscription_id&&ref(sub.customer)===row.customer_id&&
    sub.metadata?.mr_attempt===row.attempt&&sub.metadata.mr_plan==='founding'&&
    items.length===1&&item.quantity===1&&priceMatches(item.price,c,'founding')&&sub.status==='active');
  const end=item.current_period_end;
  ensure(Number.isSafeInteger(end)&&end>Date.now()/1000);
  await verify();
  ensure((await db.load(user.id))?.version===row.version);
  if(!sub.cancel_at_period_end&&(!sub.cancel_at||sub.cancel_at>end)){
    const result=await stripe.subscriptions.update(sub.id,{cancel_at:end,proration_behavior:'none'},
      {idempotencyKey:'mr-end-'+row.attempt+'-'+end});
    ensure(result.id===sub.id&&result.livemode===true&&ref(result.customer)===row.customer_id&&result.cancel_at===end);
  }
  return {endsAt:Math.min(sub.cancel_at||end,end)};
}
