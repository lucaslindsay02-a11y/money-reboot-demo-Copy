// No real credentials, Stripe traffic, or network requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {offers,stopRenewal,events,webhookUrl,checkout,config,inspect,portal,preflight,origin,returnUrl} from '../supabase/functions/money-reboot-live-billing/checkout.mjs';
import {reconcile,anniversary} from '../supabase/functions/money-reboot-live-billing/reconcile.mjs';
import {handler} from '../supabase/functions/money-reboot-live-billing/handler.mjs';
import {database} from '../supabase/functions/money-reboot-live-billing/store.mjs';
const user={id:crypto.randomUUID(),email:'example@example.invalid'};
const cfg={endpoint:'we_test',account:'acct_qa',portal:'bpc_qa',basic:{price:'price_basic',product:'prod_basic'},
  plus:{price:'price_plus',product:'prod_plus'},taxReviewed:true,termsReviewed:true,taxCode:'txcd_00000000',registration:'taxreg_qa'};
const values={MONEY_REBOOT_LIVE_SALES:'enabled',
 MONEY_REBOOT_LIVE_STRIPE_KEY:['rk','live','x'.repeat(24)].join('_'),
 MONEY_REBOOT_LIVE_WEBHOOK_SECRET:['whsec','a'.repeat(20)].join('_')};
const env=k=>values[k];
const c=config(env,cfg);
const list=(...data)=>({data,has_more:false});
const live={livemode:true};
const registration={...live,id:c.registration,status:'active',country:'US',country_options:{us:{state:'TX',type:'state_sales_tax'}}};
const now=Math.floor(Date.now()/1000);
const start=now-100,end=now+2600000;
const event={...live,id:'evt_demo',type:'invoice.paid',data:{object:{parent:{subscription_details:{subscription:'sub_demo'}}}}};
const price=tier=>({...live,active:true,id:cfg[tier].price,product:{...live,id:cfg[tier].product,tax_code:cfg.taxCode,active:true},
 currency:'usd',unit_amount:tier==='basic'?699:1199,tax_behavior:'exclusive',billing_scheme:'per_unit',
 recurring:{interval:'month',interval_count:1,usage_type:'licensed'}});
function fixture(){
 const row={attempt:crypto.randomUUID(),user_id:user.id,plan:'basic',version:crypto.randomUUID(),
   session_id:'cs_live_demo',customer_id:'cus_demo',subscription_id:'sub_demo',started_at:new Date().toISOString()};
 const metadata={mr_attempt:row.attempt,mr_plan:'basic'};
 const session={...live,id:row.session_id,mode:'subscription',currency:'usd',client_reference_id:user.id,metadata,
  amount_subtotal:699,customer:row.customer_id,subscription:row.subscription_id,
  automatic_tax:{enabled:true},payment_status:'paid',status:'complete',consent:{terms_of_service:'accepted'},
  line_items:list({quantity:1,price:'price_basic'}),success_url:returnUrl+'?billing=success',cancel_url:returnUrl+'?billing=cancel'};
 const invoice={...live,id:'in_demo',customer:'cus_demo',parent:event.data.object.parent,status:'paid',amount_paid:754,total:754,
  currency:'usd',amount_remaining:0,status_transitions:{paid_at:start},automatic_tax:{enabled:true,status:'complete'},
  lines:list({amount:699,quantity:1,period:{start,end},pricing:{price_details:{price:'price_basic'}},
    parent:{subscription_item_details:{subscription_item:'si_demo',proration:false}}})};
 const sub={...live,id:'sub_demo',customer:'cus_demo',metadata,status:'active',collection_method:'charge_automatically',
  items:list({id:'si_demo',quantity:1,current_period_start:start,current_period_end:end,price:price('basic')}),latest_invoice:invoice};
 const charge={...live,id:'ch_demo',customer:'cus_demo',currency:'usd',payment_intent:'pi_demo',status:'succeeded',
  paid:true,captured:true,amount_captured:754,amount_refunded:0};
 const payment={...live,invoice:invoice.id,currency:'usd',amount_paid:754,status:'paid',payment:{type:'payment_intent',payment_intent:'pi_demo'}};
 const stripe={
  webhookEndpoints:{retrieve:async()=>({...live,id:c.endpoint,url:webhookUrl,status:'enabled',
    api_version:'2026-09-30.endive',enabled_events:[...events]})},
  accounts:{retrieve:async()=>({id:c.account,charges_enabled:true,payouts_enabled:true,details_submitted:true})},
  billingPortal:{configurations:{retrieve:async()=>({...live,active:true,id:c.portal,features:{
   subscription_cancel:{enabled:true,mode:'at_period_end'},payment_method_update:{enabled:true},subscription_update:{enabled:false}}})},
   sessions:{create:async params=>({...live,...params,url:'https://billing.stripe.com/p/session/example'})}},
  tax:{settings:{retrieve:async()=>({...live,status:'active'})},registrations:{retrieve:async()=>registration}},
  prices:{retrieve:async id=>price(id.slice(6))},
  checkout:{sessions:{retrieve:async()=>session}},subscriptions:{retrieve:async()=>sub,list:async()=>list(sub)},
  invoicePayments:{list:async()=>list(payment)},charges:{list:async()=>list(charge),retrieve:async()=>charge},
  disputes:{list:async()=>list()},radar:{earlyFraudWarnings:{list:async()=>list()}}};
 const writes=[];
 const db={authenticate:async()=>user,blocked:async()=>false,launch:async()=>{},trial:async()=>null,find:async()=>row,load:async()=>row,
  sync:async x=>{writes.push(x);return true}};
 return {stripe,c,db,user,row,plan:'basic',verify:async()=>{},writes,session,sub,invoice,charge,payment};
}
test('live gate rejects sandbox credentials and requires explicit sales and tax approval',()=>{
 assert.equal(config(()=>undefined),null);
 assert.equal(config(k=>k.endsWith('KEY')?'test':env(k),cfg),null);
 assert.equal(config(k=>k.endsWith('SALES')?'off':env(k),cfg).sales,false);
 assert.equal(config(env,{...cfg,taxReviewed:false}).sales,false);
 assert.equal(config(env,{...cfg,termsReviewed:false}).sales,false);
 assert.equal(config(env,{...cfg,registration:null}).sales,false);
 assert.equal(c.sales,true);
});
test('preflight checks merchant, verified catalog, tax, payout and portal readiness',async()=>{
 const f=fixture();await preflight(f.stripe,c);
 for(const mutate of [
   s=>s.webhookEndpoints.retrieve=async()=>({...live,id:c.endpoint,status:'disabled'}),
   s=>s.webhookEndpoints.retrieve=async()=>({...live,id:c.endpoint,status:'enabled',url:webhookUrl,
     api_version:'2026-09-30.endive',enabled_events:[...events].filter(type=>type!=='invoice.paid')}),
   s=>s.webhookEndpoints.retrieve=async()=>({...live,id:c.endpoint,status:'enabled',url:webhookUrl,
     api_version:'2024-06-20',enabled_events:[...events]}),
   s=>s.accounts.retrieve=async()=>({id:'acct_other'}),
   s=>s.prices.retrieve=async()=>({...price('basic'),unit_amount:100}),
   s=>s.tax.settings.retrieve=async()=>({...live,status:'pending'}),
   s=>s.tax.registrations.retrieve=async()=>({...registration,status:'expired'}),
   s=>s.billingPortal.configurations.retrieve=async()=>({active:false})
 ]){
  const {stripe}=fixture();mutate(stripe);await assert.rejects(preflight(stripe,c));
 }
});
test('checkout requires this merchant’s active live Texas sales tax registration',async()=>{
 for(const change of [
  {livemode:false},{country:'CA'},{country_options:null},{id:'taxreg_other'},
  {country_options:{us:{state:'FL',type:'state_sales_tax'}}},
  {country_options:{us:{state:'TX',type:'state_communications_tax'}}}
 ]){
  const {stripe}=fixture();
  stripe.tax.registrations.retrieve=async()=>({...registration,...change});
  await assert.rejects(preflight(stripe,c));
 }
});
test('first checkout ties a single reusable session to authenticated owner and approved price',async()=>{
 const f=fixture(),hold={...f.row,customer_id:null,subscription_id:null,session_id:null};
 f.row=null;
 let created=0;
 f.db.reserve=async(id,tier,version)=>{assert.equal(id,user.id);assert.equal(tier,'basic');assert.equal(version,null);return hold};
 Object.assign(f.session,{consent_collection:{terms_of_service:'required'},subscription:null,customer:null,status:'open',payment_status:'unpaid',expires_at:now+1000,
  url:'https://checkout.stripe.com/c/pay/cs_live_demo#safe'});
 f.stripe.checkout.sessions.create=async(params,opts)=>{
   created++;assert.equal(params.line_items[0].price,c.basic.price);
   assert.equal(params.client_reference_id,user.id);assert.equal(params.automatic_tax.enabled,true);
   assert.equal(params.customer_email,user.email);assert.equal(params.subscription_data.metadata.mr_attempt,hold.attempt);
   assert.equal(params.consent_collection.terms_of_service,'required');
   assert.equal(opts.idempotencyKey,'mr-live-'+hold.attempt);return f.session;
 };
 f.db.bind=async(row,id)=>{hold.session_id=id};
 f.db.load=async()=>hold;
 assert.equal((await checkout(f)).url,f.session.url);
 f.row=hold;
 assert.equal((await checkout(f)).url,f.session.url);
 assert.equal(created,1);
 f.session.consent_collection=null;
 await assert.rejects(checkout(f));
 f.session.consent_collection={terms_of_service:'none'};
 await assert.rejects(checkout(f));
 f.session.consent_collection.terms_of_service='required';
 f.session.url='https://checkout.stripe.com/g/pay/cs_live_demo#safe';
 assert.equal((await checkout(f)).url,f.session.url);
 for(const dest of ['attacker.invalid/c/pay/cs_live_demo','checkout.stripe.com/g/pay/cs_live_other',
   'checkout.stripe.com/x/pay/cs_live_demo','checkout.stripe.com/g/pay/cs_test_demo',
   'user@checkout.stripe.com/g/pay/cs_live_demo','checkout.stripe.com/g/pay/cs_live_demo/extra']){
   f.session.url='https://'+dest;
   await assert.rejects(checkout(f));
 }
 f.row.session_id=null;f.row.started_at=new Date(Date.now()-24*3600000).toISOString();
 await assert.rejects(checkout(f));assert.equal(created,1);
});
test('delinquent customer can manage but cannot pay twice',async()=>{
 const f=fixture();f.sub.status='past_due';
 assert.equal((await inspect(f.stripe,f.row,c)).state,'manage');
 await assert.rejects(checkout(f));
 assert.match((await portal(f)).url,/billing.stripe.com/);
 const send=url=>f.stripe.billingPortal.sessions.create=async params=>({...live,...params,url});
 const route='https://billing.stripe.com/p/session?secret=synthetic';
 send(route);assert.equal((await portal(f)).url,route);
 for(const url of ['https://billing.stripe.com/p/session','https://billing.stripe.com/p/session?secret=',
  'https://billing.stripe.com/p/session?secret=one&secret=two',
  'https://billing.stripe.com.attacker.invalid/p/session?secret=fake',
  'https://user@billing.stripe.com/p/session?secret=fake',
  'https://billing.stripe.com/p/sessionXYZ?secret=fake']){
   send(url);await assert.rejects(portal(f));
 }
 send(route);f.sub.customer='cus_other';await assert.rejects(portal(f));
});
test('no session replay or unrelated Stripe objects can unlock a workspace',async()=>{
 const f=fixture();
 assert.equal(await reconcile(f,{...event,livemode:false}),false);
 assert.equal(await reconcile(f,{...event,account:'acct_other'}),false);
 f.session.client_reference_id=crypto.randomUUID();
 await assert.rejects(reconcile(f,event));assert.equal(f.writes.length,0);
});
test('receipt follows current payment, never an obsolete event snapshot',async()=>{
 const f=fixture();
 for(const type of ['invoice.payment_failed','customer.subscription.updated','checkout.session.completed','checkout.session.async_payment_succeeded','charge.refunded']){
  const e={...event,type,data:{object:{...event.data.object,id:type.startsWith('customer')?'sub_demo':type.startsWith('checkout')?'cs_live_demo':'ch_demo'}}};
  await reconcile(f,e);assert.equal(f.writes.at(-1).p_status,'active');
 }
 f.sub.cancel_at=now+7200;
 await reconcile(f,event);assert.equal(f.writes.at(-1).p_end,new Date((now+7200)*1000).toISOString());
});
for(const [name,mutate,status='inactive'] of [
 ['unpaid Checkout',f=>f.session.payment_status='unpaid'],['unconfirmed terms',f=>f.session.consent=null],
 ['wrong period',f=>f.invoice.lines.data[0].period.start--],['proration',f=>f.invoice.lines.data[0].parent.subscription_item_details.proration=true],
 ['wrong price',f=>f.sub.items.data[0].price.unit_amount++],['old invoice',f=>f.invoice.status='open'],
 ['out of band',f=>f.invoice.paid_out_of_band=true],['payment not captured',f=>f.charge.captured=false],
 ['sandbox payment',f=>f.payment.livemode=false],['full refund',f=>f.charge.amount_refunded=754],
 ['partial refund',f=>f.charge.amount_refunded=100,'active'],
 ['unresolved dispute',f=>f.stripe.disputes.list=async()=>list({...live,charge:'ch_demo',status:'needs_response'})],
 ['fraud warning',f=>f.stripe.radar.earlyFraudWarnings.list=async()=>list({...live,charge:'ch_demo',actionable:true})],
 ['failed renewal',f=>f.sub.status='past_due','past_due'],['cancellation',f=>f.sub.status='canceled','canceled'],
 ['paused billing',f=>f.sub.pause_collection={}],['expired',f=>f.sub.items.data[0].current_period_end=now-1]
])test('reconcile '+name,async()=>{
 const f=fixture();mutate(f);
 await reconcile(f,event);assert.equal(f.writes[0].p_status,status);
 if(status!=='active')assert.equal(f.writes[0].p_end,null);
});
test('no write on incomplete evidence, revoked sessions or modified requests',async()=>{
 const f=fixture();f.stripe.charges.list=async()=>({has_more:true,data:[]});
 await assert.rejects(reconcile(f,event));assert.equal(f.writes.length,0);
 const run=handler({env,catalog:()=>cfg,setup:()=>f});
 const req=(body,site=origin)=>new Request('https://example.invalid/billing',{method:'POST',headers:{origin:site},body:JSON.stringify(body)});
 const body={action:'checkout',plan:'basic',currency:'usd',interval:'month',cents:699};
 assert.equal((await run(req({...body,cents:399}))).status,400);
 assert.equal((await run(req({...body,user_id:user.id}))).status,400);
 assert.equal((await run(req(body,'https://other.invalid'))).status,403);
 f.db.blocked=async()=>true;assert.equal((await run(req(body))).status,403);
 f.db.authenticate=async()=>{throw Error()};assert.equal((await run(req(body))).status,401);
 const bad=new Request('https://example.invalid/billing/webhook',{method:'POST',body:'{}'});
 assert.equal((await run(bad)).status,400);
});
test('Basic-only sales enforce the offered plan on the server and preserve existing billing',async()=>{
 const f=fixture();
 const select=k=>k==='MONEY_REBOOT_LIVE_SALES'?'basic_only':env(k);
 const run=handler({env:select,catalog:()=>cfg,setup:()=>f});
 const post=body=>run(new Request('https://example.invalid/billing',{
   method:'POST',headers:{origin},body:JSON.stringify(body)}));
 const basic={action:'checkout',plan:'basic',currency:'usd',interval:'month',cents:699};
 const plus={...basic,plan:'plus',cents:1199};
 const status=async()=>(await post({action:'status'})).json();
 const load=f.db.load;
 f.db.load=async()=>null;
 assert.deepEqual(await status(),{state:'new',manage:false,plans:['basic']});
 assert.equal((await post(plus)).status,403);
 assert.equal((await post({...basic,plans:['plus']})).status,400);
 assert.equal(config(select,{...cfg,termsReviewed:false}).sales,false);
 assert.equal(config(select,{...cfg,taxReviewed:false}).sales,false);
 assert.equal(config(k=>k==='MONEY_REBOOT_LIVE_SALES'?'unknown':env(k),cfg).sales,false);
 assert.deepEqual(c.plans,['basic','plus']);
 assert.equal(f.writes.length,0);
 // No replacement purchase while a prior Plus attempt may still be open.
 f.db.load=async()=>({...f.row,plan:'plus',subscription_id:null,session_id:null,customer_id:null});
 assert.equal((await status()).state,'closed');
 assert.equal((await post(plus)).status,403);
 f.db.load=async()=>({...await load(),plan:'plus'});
 assert.equal((await post({action:'portal'})).status,200);
 f.db.load=async()=>({...f.row,subscription_id:null,customer_id:null});
 Object.assign(f.session,{subscription:null,customer:null,status:'open',payment_status:'unpaid',expires_at:now+1000,
  consent_collection:{terms_of_service:'required'},url:'https://checkout.stripe.com/g/pay/cs_live_demo#safe'});
 assert.equal((await status()).state,'resume');
 assert.equal((await post(basic)).status,200);
});
test('no admin credential is sent when authenticating user or checking session',async()=>{
 const vars={SUPABASE_URL:'https://abgkkvkcslezrmbqxbht.supabase.co',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'server'};
 const db=database(k=>vars[k],async(url,options)=>{
  assert.equal(options.headers.Authorization,'Bearer client');assert.equal(options.headers.apikey,'anon');
  return Response.json(url.endsWith('/user')?{...user,email_confirmed_at:'2026-12-01',role:'authenticated'}:false);
 });
 await assert.rejects(db.authenticate('Bearer client'),/Unverified/);
});
test('missing catalog keeps sales off, configured catalog never exposes keys',async()=>{
  for(const [read,ready] of [[async()=>{throw Error('unavailable')},false],[async()=>cfg,true]]){
    const run=handler({env,catalog:read,setup:()=>{throw Error('should not instantiate')}});
    const res=await run(new Request('https://example.invalid/billing'));
    assert.deepEqual(await res.json(),{configured:ready,salesConfigured:ready});
  }
});
test('key verification consumes one operator ticket, uses only reads and returns no private values',async()=>{
  const ticket=crypto.randomUUID();
  const {stripe}=fixture();
  const consumeSet=new Set([ticket]);
  const run=handler({env,catalog:async()=>cfg,consume:async t=>consumeSet.delete(t),setup:()=>({stripe})});
  const noRecords=async params=>{
    assert.deepEqual(params,{created:{lt:60},limit:1});
    return list();
  };
  for(const r of [stripe.charges,stripe.disputes,stripe.invoicePayments,stripe.checkout.sessions,
    stripe.subscriptions,stripe.radar.earlyFraudWarnings])r.list=noRecords;
  stripe.tax.registrations.list=async()=>list();
  stripe.disputes.list=async()=>{throw Object.assign(Error('sensitive diagnostic'),{statusCode:403})};
  const req=(token,extras={})=>new Request('https://example.invalid/verify-key',
    {method:'POST',headers:{Authorization:'Bearer '+token,...extras}});
  assert.equal((await run(req(ticket,{origin}))).status,403);
  assert.equal((await run(req(crypto.randomUUID()))).status,403);
  const res=await run(req(ticket));
  assert.equal(res.status,200);
  const output=await res.json();
  assert.deepEqual(output,{configured:true,signingSecretPresent:true,keyPresent:true,checks:{
    merchant:'ok',basic:'ok',plus:'ok',portal:'ok',webhook:'ok',taxSettings:'ok',taxRegistrations:'ok',
    checkout:'ok',subscriptions:'ok',invoices:'ok',charges:'ok',disputes:'permission',warnings:'ok'}});
  assert.equal((await run(req(ticket))).status,403);
});
test('operator check never queries customer or catalog resources on an account mismatch',async()=>{
  const {stripe}=fixture();
  stripe.accounts.retrieve=async()=>({id:'acct_wrong'});
  const run=handler({env,catalog:async()=>cfg,consume:async()=>true,setup:()=>({stripe})});
  const res=await run(new Request('https://example.invalid/verify-key',{method:'POST',headers:{authorization:'Bearer '+crypto.randomUUID()}}));
  assert.deepEqual((await res.json()).checks,{merchant:'mismatch'});
});

test('trials have no early checkout and launch is recorded only after a successful preflight',async()=>{
 const f=fixture();f.db.load=async()=>null;
 const run=handler({env,catalog:()=>cfg,setup:()=>f});
 const post=body=>run(new Request('https://example.invalid/billing',{method:'POST',headers:{origin},body:JSON.stringify(body)}));
 const status=async()=>(await post({action:'status'})).json();
 const buy={action:'checkout',plan:'basic',currency:'usd',interval:'month',cents:699};
 let launches=0;
 f.db.launch=async()=>{launches++};
 for(const state of ['eligible','trial','extended']){
   f.db.trial=async()=>({state});
   assert.equal((await post(buy)).status,403);
 }
 assert.equal(launches,0);
 assert.equal((await status()).state,'closed');
 assert.equal(launches,1);
 f.db.trial=async()=>({state:'ended'});
 assert.equal((await status()).state,'new');
 assert.equal(launches,2);
 f.stripe.tax.registrations.retrieve=async()=>({...registration,status:'expired'});
 assert.equal((await status()).state,'unavailable');
 assert.equal(launches,2);
 assert.equal(f.writes.length,0);
});

const foundingCfg={...cfg,foundingReady:true,founding:{price:'price_f',product:'prod_f'}};
const foundingEnv=k=>k==='MONEY_REBOOT_LIVE_SALES'?'founding':env(k);
function founding(){
 const f=fixture();
 f.c=config(foundingEnv,foundingCfg);
 f.plan=f.row.plan=f.session.metadata.mr_plan='founding';
 f.sub.start_date=start;
 f.session.amount_subtotal=f.invoice.lines.data[0].amount=299;
 f.session.line_items.data[0].price=f.invoice.lines.data[0].pricing.price_details.price='price_f';
 f.invoice.amount_paid=f.invoice.total=f.charge.amount_captured=f.payment.amount_paid=319;
 const p={...price('plus'),id:'price_f',unit_amount:299,product:{...price('plus').product,id:'prod_f'}};
 f.sub.items.data[0].price=p;
 f.stripe.prices.retrieve=async id=>id==='price_f'?p:price('basic');
 f.db.slots=async()=>[];
 return f;
}
test('founding offer requires explicit release, distinct prices and verified tax and terms',async()=>{
 const f=founding();
 assert.deepEqual(f.c.plans,['founding','basic']);
 for(const change of [{foundingReady:false},{termsReviewed:false},{taxReviewed:false},{founding:cfg.plus}]){
   assert.equal(config(foundingEnv,{...foundingCfg,...change}).sales,false);
 }
 assert.deepEqual(config(env,foundingCfg).plans,['basic','plus']);
 await preflight(f.stripe,f.c);
 f.sub.items.data[0].price.unit_amount=1199;
 await assert.rejects(preflight(f.stripe,f.c));
});
test('founding Checkout reserves one time-limited session and includes exact paid terms',async()=>{
 const f=founding(),hold={...f.row,customer_id:null,subscription_id:null,session_id:null};
 f.db.reserve=async (id,plan)=>{assert.equal(plan,'founding');return hold};
 f.row=null;
 Object.assign(f.session,{consent_collection:{terms_of_service:'required'},subscription:null,customer:null,status:'open',
  payment_status:'unpaid',expires_at:now+3600,url:'https://checkout.stripe.com/c/pay/cs_live_demo'});
 f.db.bind=async(row,id)=>{hold.session_id=id};f.db.load=async()=>hold;
 f.stripe.checkout.sessions.create=async p=>{
  assert.equal(p.line_items[0].price,'price_f');assert.equal(p.automatic_tax.enabled,true);
  assert.ok(p.expires_at>=now+3500&&p.expires_at<=now+3700);
  assert.match(p.custom_text.submit.message,/12 monthly payments/);
  assert.match(p.custom_text.submit.message,/Billing stops/);
  return f.session;
 };
 assert.equal((await checkout(f)).url,f.session.url);
});
test('founding annual cutoff precedes access and respects an earlier cancellation',async()=>{
 const f=founding();
 assert.equal(anniversary(Date.UTC(2024,1,29,1)/1000),Date.UTC(2025,1,28,1)/1000);
 f.stripe.subscriptions.update=async(id,p)=>{
  assert.equal(id,f.sub.id);assert.deepEqual(p,{proration_behavior:'none',cancel_at:anniversary(start)});
  assert.equal(f.writes.length,0);return {...f.sub,...p};
 };
 await reconcile(f,event);assert.equal(f.writes[0].p_status,'active');
 f.sub.cancel_at=end-86400;
 await reconcile(f,event);assert.equal(f.writes[1].p_end,new Date(f.sub.cancel_at*1000).toISOString());
 f.sub.status='canceled';await reconcile(f,event);assert.equal(f.writes[2].p_status,'canceled');
});
test('missing subscription permission or an unverified stop or price cannot grant founding access',async()=>{
 for(const failure of ['denied','mismatch','wrong product']){
  const f=founding();let changed=false;
  f.stripe.subscriptions.update=async()=>{changed=true;if(failure==='denied')throw Error('permission');return f.sub};
  if(failure==='wrong product')f.sub.items.data[0].price.product.id='prod_addon';
  await assert.rejects(reconcile(f,event));
  assert.equal(changed,failure!=='wrong product');assert.equal(f.writes.length,0);
 }
});
test('only an expired, unpaid and unbound founding checkout releases its hold',async()=>{
 const f=founding();f.row.subscription_id=f.session.subscription=null;
 const expired={...event,type:'checkout.session.expired',data:{object:{id:f.row.session_id}}};
 f.session.status='expired';let released=0;f.db.release=async()=>{released++;return true};
 await reconcile(f,expired);assert.equal(released,0);
 f.session.payment_status='unpaid';await reconcile(f,expired);assert.equal(released,1);
 f.session.status='open';await reconcile(f,expired);assert.equal(released,1);
 const full=Array.from({length:100},()=>({claimed_at:new Date().toISOString()}));
 f.db.slots=async()=>full;
 assert.deepEqual(await offers(f,'new'),['basic']);
 full.pop();assert.deepEqual(await offers(f,'new'),['founding','basic']);
 full[0].user_id=user.id;assert.deepEqual(await offers(f,'new'),['basic']);
});
test('early cancellation is bound to the owner and can only shorten the term',async()=>{
 const f=founding();
 f.sub.cancel_at=anniversary(start);
 let changes=0;
 f.stripe.subscriptions.update=async(id,p)=>{changes++;assert.equal(p.cancel_at,end);return {...f.sub,...p}};
 assert.deepEqual(await stopRenewal(f),{endsAt:end});
 f.sub.cancel_at=end-120;
 assert.deepEqual(await stopRenewal(f),{endsAt:end-120});
 f.sub.metadata.mr_attempt='different';await assert.rejects(stopRenewal(f));assert.equal(changes,1);
});

test('trial page sees a boolean only in founding mode with a spare slot',async()=>{
 const check=(run,headers={origin},method='GET')=>run(new Request('https://example.invalid/billing/offer',{headers,method}));
 for(const [read,settings,room,expected] of [
   [foundingEnv,foundingCfg,true,true],[env,foundingCfg,true,false],
   [foundingEnv,foundingCfg,false,false],[foundingEnv,cfg,true,false],
   [foundingEnv,{...foundingCfg,taxReviewed:false},true,false],
   [foundingEnv,foundingCfg,null,false]]){
   let calls=0;
   const run=handler({env:read,catalog:async()=>settings,hasRoom:async()=>{
     calls++;if(room===null)throw Error('unavailable');return room;
   },setup:()=>assert.fail('no checkout, Stripe call or account lookup')});
   assert.equal((await check(run,{})).status,403);
   assert.equal((await check(run,{origin},'POST')).status,405);
   for(let i=0;i<2;i++){
     const res=await check(run);
     assert.equal(res.headers.get('cache-control'),'no-store');
     assert.deepEqual(await res.json(),{foundingAvailable:expected});
   }
   assert.ok(calls<=1);
 }
});
test('offer check counts all slots and never reads customer data',async()=>{
 const vars={SUPABASE_URL:'https://abgkkvkcslezrmbqxbht.supabase.co',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'server'};
 for(const [range,status,available] of [['*/0',200,true],['0-0/99',206,true],['0-0/100',206,false],['0-0/*',200,false],['',200,false],['*/0',503,false]]){
   const db=database(k=>vars[k],async(url,options)=>{
     assert.equal(options.method,'HEAD');
     assert.equal(options.headers.Prefer,'count=exact');
     assert.equal(url,vars.SUPABASE_URL+'/rest/v1/money_reboot_founding_slots?select=slot&limit=1');
     return new Response(null,{status,headers:{'content-range':range}});
   });
   assert.equal(await db.hasRoom(),available);
 }
});
