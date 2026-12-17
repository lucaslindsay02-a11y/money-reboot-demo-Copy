// Money Reboot Stripe TEST webhook. No live payment entitlement can be granted.
// Stripe signatures are verified against the exact raw body before JSON parsing.
// The endpoint stays unavailable until sandbox-only secrets are configured.
const URL=Deno.env.get("SUPABASE_URL")||"";
// Match the billing function's migration behavior. Stripe signature validation
// is unchanged; only service-only PostgREST calls use the modern secret key.
function supabaseAdminKey(){
 const raw=Deno.env.get("SUPABASE_SECRET_KEYS");
 if(raw===undefined||raw===null)return {value:Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"",modern:false};
 try{
  const value=JSON.parse(raw)?.default;
  return {value:typeof value==="string"&&value.startsWith("sb_secret_")&&value.length>"sb_secret_".length?value:"",modern:true};
 }catch{return {value:"",modern:true};}
}
const ADMIN=supabaseAdminKey();
const ADMIN_KEY=ADMIN.value;
const adminHeaders=()=>({"apikey":ADMIN_KEY,...(ADMIN.modern?{}:{"Authorization":"Bearer "+ADMIN_KEY})});
// Keep exact legacy price IDs for existing test subscriptions. Never initiate new
// checkouts using those IDs; the checkout endpoint only uses the launch prices.
const PRICES=Object.freeze({
 "price_1Un2xZ3sMfEtaFyhQo3jK6uu":{plan:"basic",cents:699,product:"prod_Vo2U1aGj90k1xI"},
 "price_1Un2xb3sMfEtaFyhmEIcUJOg":{plan:"plus",cents:1199,product:"prod_Vo2Uhu5OBQC4xJ"},
 "price_1UmQP33sMfEtaFyh6JNMRyit":{plan:"basic",cents:999,product:"prod_Vo2U1aGj90k1xI"},
 "price_1UmQP53sMfEtaFyhzLfYkktb":{plan:"plus",cents:1499,product:"prod_Vo2Uhu5OBQC4xJ"}
});
const FAMILY_PRICE=Object.freeze({id:"price_1Un2kj3sMfEtaFyhiJTShlgf",product:"prod_Vog64tgiAwlrSA",cents:299});
const familyEnabled=userId=>{const qa=Deno.env.get("MONEY_REBOOT_TEST_FAMILY_QA_USER_ID")||"";return UUID.test(qa)&&userId===qa&&Deno.env.get("MONEY_REBOOT_TEST_FAMILY_WEBHOOK_ENABLED")==="true";};
const accepted=new Set([
 "checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed",
 "customer.subscription.created","customer.subscription.updated",
 "customer.subscription.deleted","customer.subscription.paused",
 "customer.subscription.resumed","invoice.paid","invoice.payment_failed",
 "invoice.voided","invoice.marked_uncollectible","charge.refunded",
 "charge.dispute.created","charge.dispute.updated","charge.dispute.closed","radar.early_fraud_warning.created","radar.early_fraud_warning.updated"
]);
const json=(code,body)=>new Response(JSON.stringify(body),{
 status:code,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}
});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function enabled(){
 const key=Deno.env.get("MONEY_REBOOT_STRIPE_TEST_KEY")||"";
 const secret=Deno.env.get("MONEY_REBOOT_STRIPE_TEST_WEBHOOK_SECRET")||"";
 return Deno.env.get("MONEY_REBOOT_TEST_WEBHOOK_ENABLED")==="true"
  && /^sk_test_[A-Za-z0-9]+$/.test(key)
  && /^whsec_[A-Za-z0-9]+$/.test(secret) && !!(URL&&ADMIN_KEY);
}
function hex(bytes){return Array.from(bytes,x=>x.toString(16).padStart(2,"0")).join("");}
function equalConstantTime(a,b){
 if(a.length!==b.length)return false;
 let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
 return diff===0;
}
async function verify(raw,signature){
 const secret=Deno.env.get("MONEY_REBOOT_STRIPE_TEST_WEBHOOK_SECRET")||"";
 const entries=String(signature||"").split(",").map(x=>x.trim().split("="));
 const stamp=entries.find(([k])=>k==="t")?.[1];
 const hashes=entries.filter(([k,v])=>k==="v1"&&/^[0-9a-fA-F]{64}$/.test(v||"")).map(([,v])=>v.toLowerCase());
 if(!stamp||!/^\d{9,15}$/.test(stamp)||hashes.length===0)return false;
 const seconds=Number(stamp);
 if(!Number.isSafeInteger(seconds)||Math.abs(Date.now()-seconds*1000)>300000)return false;
 const material=new Uint8Array(new TextEncoder().encode(stamp+".").length+raw.length);
 const prefix=new TextEncoder().encode(stamp+".");
 material.set(prefix,0);material.set(raw,prefix.length);
 const cryptoKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),
  {name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const expected=hex(new Uint8Array(await crypto.subtle.sign("HMAC",cryptoKey,material)));
 return hashes.some(candidate=>equalConstantTime(expected,candidate));
}
async function stripeGet(path){
 const key=Deno.env.get("MONEY_REBOOT_STRIPE_TEST_KEY")||"";
 const r=await fetch("https://api.stripe.com/v1"+path,{
  headers:{"Authorization":"Bearer "+key}
 });
 const payload=await r.json().catch(()=>({}));
 if(!r.ok || payload.livemode===true)throw Error("Stripe test retrieval failed: "+r.status);
 return payload;
}
async function applyState(o,family){
 const rpc=familyEnabled(o.p_user_id)?"money_reboot_apply_family_test_event":"money_reboot_apply_stripe_event_cas";
 const r=await fetch(URL+"/rest/v1/rpc/"+rpc,{
  method:"POST",headers:{...adminHeaders(),"Content-Type":"application/json"},
  body:JSON.stringify(familyEnabled(o.p_user_id)?{...o,p_family_eligible:family===true}:o)
 });
 if(!r.ok)throw Error("Membership sync database rejected update "+r.status);
 const result=await r.json();
 if(typeof result!=="boolean")throw Error("Unexpected database reconciliation result");
 return result;
}
// Read the membership revision before retrieving the complete payment evidence.
async function expectedRevision(userId){
 const r=await fetch(URL+"/rest/v1/money_reboot_memberships?select=updated_at&user_id=eq."+encodeURIComponent(userId)+"&limit=2",{
  headers:adminHeaders()
 });
 if(!r.ok)throw Error("Membership revision unavailable");
 const rows=await r.json();
 if(!Array.isArray(rows)||rows.length>1)throw Error("Unexpected membership revision");
 if(rows.length===0)return null;
 const timestamp=rows[0]?.updated_at;
 // Keep exact database microseconds, never round through Date.
 if(typeof timestamp!=="string"||!Number.isFinite(Date.parse(timestamp)))throw Error("Invalid membership revision");
 return timestamp;
}
const ref=value=>typeof value==="string"?value:value?.id;
const id=(value,prefix)=>typeof value==="string"&&value.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(value);
function subscriptionFromInvoice(invoice){
 return ref(invoice?.subscription || invoice?.parent?.subscription_details?.subscription ||
  invoice?.lines?.data?.[0]?.parent?.subscription_item_details?.subscription);
}
function completeList(value){
 if(value?.has_more!==false||!Array.isArray(value.data))throw Error("Incomplete Stripe evidence");
 return value.data;
}
// Require actual invoice evidence for the current paid term and exact plan,
// not an unrelated paid invoice or an invoice from a previous billing period.
function invoiceMatches(invoice,subscription,item,expected,customer,start,end){
 if(invoice?.livemode!==false||!id(invoice.id,"in_")||invoice.currency!=="usd"||
    ref(invoice.customer)!==customer||subscriptionFromInvoice(invoice)!==subscription.id||
    invoice.paid_out_of_band===true||invoice.status!=="paid"||invoice.amount_remaining!==0||
    !Number.isSafeInteger(invoice.amount_paid)||invoice.amount_paid<expected.cents||
    !Number.isSafeInteger(invoice.status_transitions?.paid_at)||
    !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=end||
    !id(item.id,"si_"))return false;
 const lines=completeList(invoice.lines);
 const matches=lines.filter(line=>{
  const detail=line.parent?.subscription_item_details;
  return ref(detail?.subscription_item??line.subscription_item)===item.id&&
   ref(line.pricing?.price_details?.price??line.price)===ref(item.price)&&
   (detail?.proration??line.proration)===false&&line.quantity===1&&line.amount===expected.cents&&
   line.period?.start===start&&line.period?.end===end;
 });
 return matches.length===1;
}
async function paymentRisk(charge){
 if(!id(charge.id,"ch_"))throw Error("Missing verified charge ID");
 const [disputes,warnings]=await Promise.all([
  stripeGet("/disputes?charge="+encodeURIComponent(charge.id)+"&limit=100"),
  stripeGet("/radar/early_fraud_warnings?charge="+encodeURIComponent(charge.id)+"&limit=100")
 ]);
 const ds=completeList(disputes),ws=completeList(warnings);
 if([...ds,...ws].some(x=>x.livemode!==false||ref(x.charge)!==charge.id))throw Error("Unexpected charge risk evidence");
 // A dispute won by the business or a closed inquiry no longer blocks access.
 // Actionable fraud warnings and all unresolved/lost disputes require review.
 return (charge.disputed===true&&ds.length===0)||
  ds.some(x=>!["won","warning_closed"].includes(x.status))||ws.some(x=>x.actionable!==false);
}
async function paidCardEvidence(invoice,customer){
 const payments=completeList(await stripeGet("/invoice_payments?invoice="+encodeURIComponent(invoice.id)+"&limit=100"));
 let captured=0,remaining=0,refunds=0;
 const seenIntents=new Set(),seenCharges=new Set();
 for(const item of payments){
  if(item.invoice!==invoice.id||item.livemode!==false||item.currency!=="usd")throw Error("Unexpected invoice payment scope");
  if(item.status!=="paid"||item.payment?.type!=="payment_intent")continue;
  const pi=ref(item.payment.payment_intent);
  if(!id(pi,"pi_")||seenIntents.has(pi)||!Number.isSafeInteger(item.amount_paid)||item.amount_paid<=0)
   throw Error("Invalid paid invoice allocation");
  seenIntents.add(pi);
  const charges=completeList(await stripeGet("/charges?payment_intent="+encodeURIComponent(pi)+"&limit=100"));
  let intentCaptured=0,intentRefunded=0;
  for(const charge of charges){
   if(!id(charge.id,"ch_")||seenCharges.has(charge.id)||charge.livemode!==false||ref(charge.payment_intent)!==pi||ref(charge.customer)!==customer||charge.currency!=="usd")
    throw Error("Unexpected payment charge scope");
   seenCharges.add(charge.id);
   if(charge.paid!==true||charge.status!=="succeeded"||charge.captured!==true)continue;
   const amount=charge.amount_captured,refunded=charge.amount_refunded;
   if(!Number.isSafeInteger(amount)||amount<=0||!Number.isSafeInteger(refunded)||refunded<0||refunded>amount)
    throw Error("Invalid Stripe charge amounts");
   if(await paymentRisk(charge))return {captured:0,remaining:0,refunds:0};
   intentCaptured+=amount;intentRefunded+=refunded;
  }
  const allocated=Math.min(item.amount_paid,intentCaptured);
  captured+=allocated;remaining+=Math.max(0,allocated-intentRefunded);refunds+=intentRefunded;
  if(![captured,remaining,refunds].every(Number.isSafeInteger))throw Error("Invalid card payment totals");
 }
 // Preserve access after a legitimate partial refund; fully refunded current
 // terms and payments requiring risk review do not confer test entitlement.
 return {captured,remaining,refunds};
}
// Modern charges may not link directly to an invoice. Resolve their PaymentIntent
// through invoice_payments. Never guess an account from an unrelated charge.
async function subscriptionForRiskEvent(event,obj){
 let charge=event.type==="charge.refunded"?obj:null;
 let pi=ref(obj.payment_intent);
 if(!charge&&(!id(pi,"pi_"))){
  const chargeId=ref(obj.charge);
  if(!id(chargeId,"ch_"))return null;
  charge=await stripeGet("/charges/"+encodeURIComponent(chargeId));
  if(charge.livemode!==false||charge.id!==chargeId)throw Error("Unexpected risk charge");
  pi=ref(charge.payment_intent);
 }
 const directInvoice=ref(charge?.invoice);
 const ids=new Set();
 if(id(directInvoice,"in_"))ids.add(directInvoice);
 if(!ids.size&&id(pi,"pi_")){
  const linked=completeList(await stripeGet("/invoice_payments?payment%5Btype%5D=payment_intent&payment%5Bpayment_intent%5D="+encodeURIComponent(pi)+"&limit=100"));
  for(const record of linked){
   if(record.livemode!==false||record.payment?.type!=="payment_intent"||ref(record.payment.payment_intent)!==pi||!id(record.invoice,"in_"))
    throw Error("Unexpected risk invoice mapping");
   ids.add(record.invoice);
  }
 }
 const subs=new Set();
 for(const invoiceId of ids){
  const invoice=await stripeGet("/invoices/"+encodeURIComponent(invoiceId));
  if(invoice.livemode!==false||invoice.id!==invoiceId)throw Error("Unexpected risk invoice");
  const sub=subscriptionFromInvoice(invoice);
  if(id(sub,"sub_"))subs.add(sub);
 }
 if(subs.size>1)throw Error("Ambiguous payment-to-subscription mapping; review required");
 return [...subs][0]||null;
}
async function process(event){
 const obj=event.data?.object||{};
 let subscriptionId=null;
 if(event.type.startsWith("customer.subscription."))subscriptionId=obj.id;
 else if(event.type.startsWith("checkout.session."))subscriptionId=ref(obj.subscription);
 else if(event.type.startsWith("invoice."))subscriptionId=subscriptionFromInvoice(obj);
 else if(event.type==="charge.refunded"||event.type.startsWith("charge.dispute.")||event.type.startsWith("radar.early_fraud_warning."))
  subscriptionId=await subscriptionForRiskEvent(event,obj);
 if(typeof subscriptionId!=="string"||!/^sub_[A-Za-z0-9]+$/.test(subscriptionId))
  return {ignored:true};
 // First resolve identity only. Do NOT use this pre-revision snapshot for entitlement.
 const path="/subscriptions/"+encodeURIComponent(subscriptionId);
 const identity=await stripeGet(path);
 if(identity.livemode!==false||identity.id!==subscriptionId)throw Error("Expected sandbox subscription only");
 const userId=identity.metadata?.money_reboot_user_id;
 if(!UUID.test(String(userId)))return {ignored:true};
 const revision=await expectedRevision(userId);
 const subscription=await stripeGet(path+"?expand%5B%5D=latest_invoice");
 if(subscription.livemode!==false||subscription.id!==subscriptionId||subscription.metadata?.money_reboot_user_id!==userId)
  throw Error("Subscription identity changed while reconciling");
 const items=subscription.items?.data;
 if(subscription.items?.has_more!==false||!Array.isArray(items)||items.length<1||items.length>2||items.some(x=>x.quantity!==1))return {ignored:true};
 const bases=items.filter(x=>Object.hasOwn(PRICES,ref(x.price)));
 if(bases.length!==1)return {ignored:true};
 const item=bases[0];
 const addon=items.find(x=>x!==item);
 if(addon&&!familyEnabled(userId))return {ignored:true};
 let family=addon&&ref(addon.price)===FAMILY_PRICE.id&&id(addon.id,"si_")&&addon.id!==item.id&&subscription.metadata?.money_reboot_family_pack==="true"?addon:null;
 // An unexpected add-on does not preserve stale Family access; a separately
 // verified paid base line may still be retained by the atomic test wrapper.
 const priceId=typeof item.price==="string"?item.price:item.price?.id;
 if(!Object.hasOwn(PRICES,priceId))return {ignored:true};
 const expected=PRICES[priceId];
 if(subscription.metadata?.money_reboot_plan!==expected.plan)return {ignored:true};
 const price=typeof item.price==="string"?await stripeGet("/prices/"+encodeURIComponent(priceId)):item.price;
 const valid=price?.id===priceId && price?.active===true &&
  price?.livemode===false && price?.currency==="usd" &&
  price?.product===expected.product && price?.unit_amount===expected.cents &&
  price?.tax_behavior==="exclusive" && price?.recurring?.interval==="month" &&
  price?.recurring?.interval_count===1&&price.recurring?.usage_type==="licensed"&&
  price.billing_scheme==="per_unit"&&!price.transform_quantity;
 if(!valid)return {ignored:true};
 if(family){
  const fp=typeof family.price==="string"?await stripeGet("/prices/"+encodeURIComponent(FAMILY_PRICE.id)):family.price;
  if(fp?.id!==FAMILY_PRICE.id||fp.active!==true||fp.livemode!==false||fp.currency!=="usd"||fp.product!==FAMILY_PRICE.product||fp.unit_amount!==FAMILY_PRICE.cents||fp.tax_behavior!=="exclusive"||fp.recurring?.interval!=="month"||fp.recurring?.interval_count!==1||fp.recurring?.usage_type!=="licensed"||fp.billing_scheme!=="per_unit"||fp.transform_quantity)family=null;
 }
 const customer=typeof subscription.customer==="string"?subscription.customer:subscription.customer?.id;
 if(!/^cus_[A-Za-z0-9]+$/.test(String(customer)))throw Error("No verified test customer");
 if(event.type.startsWith("checkout.session.") && obj.client_reference_id!==userId)
  throw Error("Checkout user mismatch");
 let invoice=subscription.latest_invoice;
 if(typeof invoice==="string")invoice=await stripeGet("/invoices/"+encodeURIComponent(invoice));
 const start=item.current_period_start??subscription.current_period_start;
 const period=item.current_period_end??subscription.current_period_end;
 const until=Number.isSafeInteger(period)&&period>0?new Date(period*1000).toISOString():null;
 const now=Math.floor(Date.now()/1000);
 const potentiallyActive=subscription.status==="active"&&!subscription.pause_collection&&!subscription.pending_update&&
  Number.isSafeInteger(start)&&start<=now&&Number.isSafeInteger(period)&&period>now&&
  !(subscription.cancel_at&&subscription.cancel_at<=now);
 const baseInvoice=potentiallyActive&&invoiceMatches(invoice,subscription,item,expected,customer,start,period);
 const evidence=baseInvoice?await paidCardEvidence(invoice,customer):{captured:0,remaining:0,refunds:0};
 const active=baseInvoice&&evidence.captured>=expected.cents&&evidence.remaining>0;
 const familyPaid=Boolean(active&&family&&family.current_period_start===start&&family.current_period_end===period&&
  invoiceMatches(invoice,subscription,family,FAMILY_PRICE,customer,start,period)&&
  invoice.amount_paid>=expected.cents+FAMILY_PRICE.cents&&evidence.remaining>=expected.cents+FAMILY_PRICE.cents&&evidence.refunds===0);
 let status=active?"active":subscription.status==="canceled"?"canceled":
  ["past_due","unpaid"].includes(subscription.status)?"past_due":"inactive";

 const applied=await applyState({
  p_event_id:event.id,p_event_timestamp:event.created,p_user_id:userId,
  p_plan:expected.plan,p_status:status,p_customer_id:customer,
  p_subscription_id:subscriptionId,p_period_end:until,p_expected_updated_at:revision
 },familyPaid);
 return {processed:true,applied:applied===true};
}
Deno.serve(async req=>{
 // Health check exposes only a yes/no readiness signal, never credentials.
 if(req.method==="GET")return json(200,{mode:"test",ready:enabled()});
 if(req.method!=="POST")return json(405,{error:"POST only"});
 if(!enabled())return json(503,{error:"Test-mode webhook not configured"});
 if(Number(req.headers.get("content-length")||0)>2*1024*1024)
  return json(413,{error:"Payload too large"});
 try{
  const body=new Uint8Array(await req.arrayBuffer());
  if(body.length===0||body.length>2*1024*1024)return json(400,{error:"Invalid payload"});
  if(!await verify(body,req.headers.get("stripe-signature")))
   return json(400,{error:"Invalid Stripe signature"});
  const event=JSON.parse(new TextDecoder().decode(body));
  if(!/^evt_[A-Za-z0-9]+$/.test(String(event.id)) ||
     !Number.isSafeInteger(event.created)||event.created<=0 ||
     event.livemode!==false||!accepted.has(event.type))
   return json(200,{received:true,ignored:true});
  const outcome=await process(event);
  return json(200,{received:true,...outcome});
 }catch(error){
  console.error("Money Reboot test webhook failed:",String(error?.message||"unknown"));
  return json(500,{error:"Unable to process test webhook; retry later."});
 }
});

