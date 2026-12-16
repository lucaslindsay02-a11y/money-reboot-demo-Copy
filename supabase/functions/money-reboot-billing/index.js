// Money Reboot TEST checkout / customer portal (Supabase Edge Function).
// Not a live checkout. Requests fail closed until explicit server-side secrets and
// MONEY_REBOOT_TEST_CHECKOUT_ENABLED=true are configured. NEVER put Stripe secrets in GitHub.
const ORIGIN = "https://money-reboot-demo.onrender.com";
const URL = Deno.env.get("SUPABASE_URL") || "";
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const ADMIN_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const PRICE = Object.freeze({
 basic: {id:"price_1Un2xZ3sMfEtaFyhQo3jK6uu", product:"prod_Vo2U1aGj90k1xI",cents:699},
 plus: {id:"price_1Un2xb3sMfEtaFyhmEIcUJOg", product:"prod_Vo2Uhu5OBQC4xJ",cents:1199}
});
const PRICING_VERSION = "launch_2026_12";
const PORTAL_CONFIG = "bpc_1UmQQn3sMfEtaFyhU1v0KvOl";
const cors = {
 "Access-Control-Allow-Origin":ORIGIN,
 "Access-Control-Allow-Methods":"POST, OPTIONS",
 "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Vary":"Origin",
 "Cache-Control":"no-store"
};
const reply=(status,data)=>new Response(JSON.stringify(data),{
 status,headers:{"Content-Type":"application/json; charset=utf-8",...cors}
});
function checkoutSetupIssue(){
 const key=Deno.env.get("MONEY_REBOOT_STRIPE_TEST_KEY")||"";
 if(Deno.env.get("MONEY_REBOOT_TEST_CHECKOUT_ENABLED")!=="true")return "checkout_flag_off";
 if(!key)return "test_key_missing";
 if(!/^sk_test_[A-Za-z0-9]+$/.test(key))return "test_key_invalid_format";
 if(!URL||!PUBLIC_KEY||!ADMIN_KEY)return "supabase_credentials_missing";
 return "ready";
}
function ready(){return checkoutSetupIssue()==="ready";}
async function requestJson(path,options={}){
 if(!URL||!ADMIN_KEY)throw Error("Database backend not configured");
 const response=await fetch(URL+path,{
  ...options,
  headers:{"apikey":ADMIN_KEY,"Authorization":"Bearer "+ADMIN_KEY,
   "Content-Type":"application/json",...(options.headers||{})}
 });
 if(!response.ok)throw Error("Database service error: "+response.status);
 const body=await response.text();return body?JSON.parse(body):null;
}
async function stripe(method,path,params,idem){
 const key=Deno.env.get("MONEY_REBOOT_STRIPE_TEST_KEY")||"";
 if(!/^sk_test_[A-Za-z0-9]+$/.test(key))throw Error("Test-only Stripe key missing");
 const headers={"Authorization":"Bearer "+key};
 if(idem)headers["Idempotency-Key"]=idem;
 if(params)headers["Content-Type"]="application/x-www-form-urlencoded";
 const response=await fetch("https://api.stripe.com/v1"+path,{
  method,headers,body:params?new URLSearchParams(params).toString():undefined
 });
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw Error("Stripe request failed: "+response.status+" "+String(result.error?.code||""));
 if(result.livemode===true)throw Error("Unexpected live Stripe object");
 return result;
}
async function userFromJWT(request){
 const authorization=request.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/.test(authorization))return null;
 if(!URL||!PUBLIC_KEY)return null;
 const res=await fetch(URL+"/auth/v1/user",{
  method:"GET",headers:{"apikey":PUBLIC_KEY,"authorization":authorization}
 });
 if(!res.ok)return null;
 const user=await res.json().catch(()=>null);
 if(!user || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(user.id)))return null;
 return user;
}
async function ownMembership(id){
 const data=await requestJson("/rest/v1/money_reboot_memberships?select=plan,status,billing_mode,current_period_end,stripe_customer_id,stripe_subscription_id&user_id=eq."+encodeURIComponent(id)+"&limit=1");
 return Array.isArray(data)?data[0]||null:null;
}
async function pending(id){
 const data=await requestJson("/rest/v1/money_reboot_checkout_reservations?select=plan,session_id,expires_at,created_at&user_id=eq."+encodeURIComponent(id)+"&limit=1");
 return Array.isArray(data)?data[0]||null:null;
}
async function reserve(id,plan){
 return await requestJson("/rest/v1/rpc/money_reboot_reserve_checkout",{
  method:"POST",body:JSON.stringify({p_user_id:id,p_plan:plan})
 })===true;
}
async function updatePending(id,fields){
 await requestJson("/rest/v1/money_reboot_checkout_reservations?user_id=eq."+encodeURIComponent(id),{
  method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify(fields)
 });
}
function priceMatches(price,plan){
 const expected=PRICE[plan];
 return Boolean(expected&&price.id===expected.id&&price.active===true&&price.livemode===false&&
  price.product===expected.product&&price.currency==="usd"&&price.unit_amount===expected.cents&&
  price.recurring?.interval==="month"&&price.recurring?.interval_count===1&&
  price.recurring?.usage_type==="licensed"&&price.billing_scheme==="per_unit"&&
  !price.transform_quantity&&price.tax_behavior==="exclusive");
}
async function checkout(user,plan,pricingVersion,expectedCents){
 if(!Object.hasOwn(PRICE,plan))return reply(400,{error:"Choose Basic or Plus."});
 if(pricingVersion!==PRICING_VERSION||expectedCents!==PRICE[plan].cents)return reply(409,{error:"Pricing has changed. Refresh Money Reboot before starting test checkout."});
 if(!ready())return reply(503,{error:"Test checkout is not ready. No payment was started."});
 if(!user.email_confirmed_at)return reply(403,{error:"Confirm your account email before starting a test checkout."});
 const member=await ownMembership(user.id);
 if(member?.billing_mode==="live")return reply(409,{error:"A live billing account cannot be managed in the test environment."});
 if(member?.status==="active" && Date.parse(member.current_period_end)>Date.now())
  return reply(409,{error:"You already have an active membership. Manage it from billing settings."});
 const claimed=await reserve(user.id,plan);
 if(!claimed){
  const old=await pending(user.id);
  if(old?.plan===plan && old.session_id && Date.parse(old.expires_at)>Date.now()){
   const existing=await stripe("GET","/checkout/sessions/"+encodeURIComponent(old.session_id)+"?expand%5B%5D=line_items");
   const lines=existing.line_items?.data;
   if(existing.livemode===false&&existing.status==="open"&&existing.client_reference_id===user.id&&
      existing.mode==="subscription"&&existing.line_items?.has_more===false&&Array.isArray(lines)&&lines.length===1&&
      lines[0].quantity===1&&priceMatches(lines[0].price,plan)&&typeof existing.url==="string")
    return reply(200,{url:existing.url,environment:"test"});
   // Old-price sessions are never reopened as the new price. Preserve the
   // existing hold until expiration rather than risk a second subscription.
   return reply(409,{error:"An earlier test checkout is still reserved. Wait for it to expire before opening a new checkout."});
  }
  return reply(409,{error:"A test checkout is already in progress. Try again after it expires."});
 }
 let sessionRequested=false;
 try{
  const price=await stripe("GET","/prices/"+encodeURIComponent(PRICE[plan].id));
  if(!priceMatches(price,plan))throw Error("Configured sandbox price does not match approved plan");
  const hold=await pending(user.id);
  if(!hold||hold.plan!==plan||!hold.created_at||Date.parse(hold.expires_at)<=Date.now())throw Error("Checkout reservation could not be verified");
  const expires=Math.floor(Date.now()/1000)+32*60;
  const params={
   mode:"subscription",
   "line_items[0][price]":price.id,
   "line_items[0][quantity]":"1",
   client_reference_id:user.id,
   "subscription_data[metadata][money_reboot_user_id]":user.id,
   "subscription_data[metadata][money_reboot_plan]":plan,
   "automatic_tax[enabled]":"true",
   billing_address_collection:"required",
   allow_promotion_codes:"false",
   success_url:ORIGIN+"/?billing=success",
   cancel_url:ORIGIN+"/?billing=cancel",
   expires_at:String(expires)
  };
  if(member?.stripe_customer_id?.startsWith("cus_"))params.customer=member.stripe_customer_id;
  else params.customer_email=user.email;
  sessionRequested=true; // a lost response may still mean Stripe created a session
  const session=await stripe("POST","/checkout/sessions",params,
   "moneyreboot-"+user.id+"-"+plan+"-"+String(hold?.created_at||""));
  if(session.livemode!==false || !session.id?.startsWith("cs_test_") || !session.url)
   throw Error("Unexpected Stripe checkout session");
  await updatePending(user.id,{session_id:session.id,expires_at:new Date(expires*1000).toISOString()});
  return reply(200,{url:session.url,environment:"test"});
 }catch(error){
  // Never release a reservation for a Stripe session that might still be open.
  // The 35-minute database hold outlasts the 32-minute Stripe session expiry.
  if(!sessionRequested){try{await updatePending(user.id,{expires_at:new Date(0).toISOString()});}catch(_){}}
  console.error("Money Reboot test checkout failed:",String(error?.message||"unknown"));
  return reply(503,{error:"Test checkout could not be confirmed. If a checkout was created, its reservation will expire before a retry."});
 }
}
async function portal(user){
 if(!ready())return reply(503,{error:"Test billing portal is not ready."});
 const member=await ownMembership(user.id);
 if(member?.billing_mode!=="test"||!member?.stripe_customer_id?.startsWith("cus_"))
  return reply(404,{error:"No Stripe billing account linked to this login."});
 try{
  const config=await stripe("POST","/billing_portal/sessions",{
   customer:member.stripe_customer_id,
   configuration:PORTAL_CONFIG,return_url:ORIGIN+"/"
  });
  if(typeof config.url!=="string" || !config.url.startsWith("https://billing.stripe.com/"))
   throw Error("Unexpected billing portal URL");
  return reply(200,{url:config.url,environment:"test"});
 }catch(error){
  console.error("Money Reboot test portal error:",String(error?.message||"unknown"));
  return reply(503,{error:"Unable to open the test billing portal."});
 }
}
Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(request.method!=="POST")return reply(405,{error:"POST required"});
 if(request.headers.get("origin")!==ORIGIN)return reply(403,{error:"Origin not allowed"});
 if(Number(request.headers.get("content-length")||0)>4096)return reply(413,{error:"Request too large"});
 try{
  const user=await userFromJWT(request);
  if(!user)return reply(401,{error:"Sign in with a verified Money Reboot account."});
  let body;try{body=JSON.parse(await request.text());}catch{return reply(400,{error:"Invalid JSON"});}
  if(!body||typeof body!=="object"||Array.isArray(body))return reply(400,{error:"Invalid request"});
  if(body.action==="status"){
   const m=await ownMembership(user.id);
   const permitted=m?.billing_mode==="test" && m?.status==="active" && Date.parse(m.current_period_end)>Date.now();
   return reply(200,{environment:"test",checkoutReady:ready(),pricingVersion:PRICING_VERSION,monthlyCents:{basic:PRICE.basic.cents,plus:PRICE.plus.cents},checkoutSetupIssue:checkoutSetupIssue(),membership:permitted?m.plan:"none",expiresAt:permitted?m.current_period_end:null});
  }
  if(body.action==="checkout")return await checkout(user,body.plan,body.pricingVersion,body.expectedCents);
  if(body.action==="portal")return await portal(user);
  return reply(400,{error:"Unknown action"});
 }catch(error){
  console.error("Money Reboot billing request failed:",String(error?.message||"unknown"));
  return reply(503,{error:"Billing service temporarily unavailable. No charge was started."});
 }
});
