// Money Reboot Stripe TEST webhook. No live payment entitlement can be granted.
// Stripe signatures are verified against the exact raw body before JSON parsing.
// The endpoint stays unavailable until sandbox-only secrets are configured.
const URL=Deno.env.get("SUPABASE_URL")||"";
const ADMIN_KEY=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
// Keep exact legacy price IDs for existing test subscriptions. Never initiate new
// checkouts using those IDs; the checkout endpoint only uses the launch prices.
const PRICES=Object.freeze({
 "price_1Un2xZ3sMfEtaFyhQo3jK6uu":{plan:"basic",cents:699,product:"prod_Vo2U1aGj90k1xI"},
 "price_1Un2xb3sMfEtaFyhmEIcUJOg":{plan:"plus",cents:1199,product:"prod_Vo2Uhu5OBQC4xJ"},
 "price_1UmQP33sMfEtaFyh6JNMRyit":{plan:"basic",cents:999,product:"prod_Vo2U1aGj90k1xI"},
 "price_1UmQP53sMfEtaFyhzLfYkktb":{plan:"plus",cents:1499,product:"prod_Vo2Uhu5OBQC4xJ"}
});
const accepted=new Set([
 "checkout.session.completed","checkout.session.async_payment_succeeded",
 "customer.subscription.created","customer.subscription.updated",
 "customer.subscription.deleted","customer.subscription.paused",
 "customer.subscription.resumed","invoice.paid","invoice.payment_failed",
 "invoice.voided","invoice.marked_uncollectible","charge.refunded"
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
async function applyState(o){
 const r=await fetch(URL+"/rest/v1/rpc/money_reboot_apply_stripe_event",{
  method:"POST",headers:{"apikey":ADMIN_KEY,
   "Authorization":"Bearer "+ADMIN_KEY,"Content-Type":"application/json"},
  body:JSON.stringify(o)
 });
 if(!r.ok)throw Error("Membership sync database rejected update "+r.status);
 return await r.json();
}
function subscriptionFromInvoice(invoice){
 return invoice?.subscription ||
  invoice?.parent?.subscription_details?.subscription ||
  invoice?.lines?.data?.[0]?.parent?.subscription_item_details?.subscription || null;
}
// Reconcile refunds with the current paid invoice on EVERY subscription event.
 // A charge.refunded event is not the only event that can arrive after a refund;
 // later subscription.updated events must not re-grant access to a fully refunded invoice.
async function hasUnrefundedPaidCardCharge(invoice,minimumCents){
 if(!invoice?.id?.startsWith("in_"))return false;
 const payments=await stripeGet("/invoice_payments?invoice="+encodeURIComponent(invoice.id)+"&limit=100");
 if(!Array.isArray(payments.data))throw Error("Invalid invoice payments response");
 let captured=0,remaining=0;
 for(const item of payments.data){
  if(item.invoice!==invoice.id || item.status!=="paid" ||
   item.payment?.type!=="payment_intent")continue;
  const pi=item.payment.payment_intent;
  if(typeof pi!=="string"||!/^pi_[A-Za-z0-9]+$/.test(pi))continue;
  const charges=await stripeGet("/charges?payment_intent="+encodeURIComponent(pi)+"&limit=100");
  if(!Array.isArray(charges.data))throw Error("Invalid charge listing");
  for(const charge of charges.data){
   if(charge.livemode!==false||charge.payment_intent!==pi)
    throw Error("Unexpected payment charge scope");
   if(charge.paid!==true||charge.status!=="succeeded")continue;
   const amount=Number(charge.amount),refunded=Number(charge.amount_refunded||0);
   if(!Number.isSafeInteger(amount)||amount<=0 ||
      !Number.isSafeInteger(refunded)||refunded<0||refunded>amount)
    throw Error("Invalid Stripe charge amounts");
   captured+=amount;
   remaining+=amount-refunded;
  }
 }
 // An adjustment/partial refund need not revoke the remaining paid term,
 // but an entirely refunded invoice must never support active membership.
 return captured>=minimumCents && remaining>0;
}
async function process(event){
 const obj=event.data?.object||{};
 let subscriptionId=null,refundInvoiceId=null;
 if(event.type.startsWith("customer.subscription."))subscriptionId=obj.id;
 else if(event.type.startsWith("checkout.session."))subscriptionId=obj.subscription;
 else if(event.type.startsWith("invoice."))subscriptionId=subscriptionFromInvoice(obj);
 else if(event.type==="charge.refunded" && Number(obj.amount_refunded)>0){
  if(typeof obj.invoice==="string"&&obj.invoice.startsWith("in_"))
   refundInvoiceId=obj.invoice;
  else if(typeof obj.payment_intent==="string"&&obj.payment_intent.startsWith("pi_")){
   // Modern Charge objects may omit 'invoice'. Resolve it through invoice_payments.
   const linked=await stripeGet("/invoice_payments?payment%5Btype%5D=payment_intent&payment%5Bpayment_intent%5D="+encodeURIComponent(obj.payment_intent)+"&limit=20");
   const hit=linked.data?.find(p=>p.payment?.type==="payment_intent"&&
    p.payment?.payment_intent===obj.payment_intent&&typeof p.invoice==="string");
   refundInvoiceId=hit?.invoice||null;
  }
 }
 if(refundInvoiceId){
  const refundInvoice=await stripeGet("/invoices/"+encodeURIComponent(refundInvoiceId));
  subscriptionId=subscriptionFromInvoice(refundInvoice);
 }
 if(typeof subscriptionId!=="string"||!/^sub_[A-Za-z0-9]+$/.test(subscriptionId))
  return {ignored:true};
 const subscription=await stripeGet("/subscriptions/"+encodeURIComponent(subscriptionId)+"?expand%5B%5D=latest_invoice");
 if(subscription.livemode!==false || subscription.id!==subscriptionId)
  throw Error("Expected the sandbox subscription only");
 const userId=subscription.metadata?.money_reboot_user_id;
 if(!UUID.test(String(userId)))return {ignored:true};
 const items=subscription.items?.data;
 if(subscription.items?.has_more!==false||!Array.isArray(items)||items.length!==1||items[0].quantity!==1)return {ignored:true};
 const item=items[0];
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
 const customer=typeof subscription.customer==="string"?subscription.customer:subscription.customer?.id;
 if(!/^cus_[A-Za-z0-9]+$/.test(String(customer)))throw Error("No verified test customer");
 if(event.type.startsWith("checkout.session.") && obj.client_reference_id!==userId)
  throw Error("Checkout user mismatch");
 let invoice=subscription.latest_invoice;
 if(typeof invoice==="string")invoice=await stripeGet("/invoices/"+encodeURIComponent(invoice));
 const period=Number(item.current_period_end??subscription.current_period_end);
 const until=Number.isSafeInteger(period)&&period>0?new Date(period*1000).toISOString():null;
 // Modern Stripe invoices omit the former 'paid' boolean. Require the
 // Stripe-verified invoice to be fully paid for the expected plan amount.
 const paid=invoice?.livemode===false && invoice?.status==="paid" &&
  invoice?.amount_remaining===0 &&
  Number.isSafeInteger(invoice?.amount_paid) && invoice.amount_paid>=expected.cents &&
  Number.isSafeInteger(invoice?.status_transitions?.paid_at) &&
  await hasUnrefundedPaidCardCharge(invoice,expected.cents);
 const active=subscription.status==="active" && !subscription.pause_collection && paid &&
  period>Math.floor(Date.now()/1000);
 let status=active?"active":subscription.status==="canceled"?"canceled":
  ["past_due","unpaid"].includes(subscription.status)?"past_due":"inactive";

 const applied=await applyState({
  p_event_id:event.id,p_event_timestamp:event.created,p_user_id:userId,
  p_plan:expected.plan,p_status:status,p_customer_id:customer,
  p_subscription_id:subscriptionId,p_period_end:until
 });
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
