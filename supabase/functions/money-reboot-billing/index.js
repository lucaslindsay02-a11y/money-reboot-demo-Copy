// Money Reboot TEST checkout / customer portal (Supabase Edge Function).
// Not a live checkout. Requests fail closed until explicit server-side secrets and
// MONEY_REBOOT_TEST_CHECKOUT_ENABLED=true are configured. NEVER put Stripe secrets in GitHub.
const ORIGIN = "https://money-reboot-demo.onrender.com";
const URL = Deno.env.get("SUPABASE_URL") || "";
// Prefer independently rotatable platform-managed API keys. A present but
// invalid modern key dictionary fails closed instead of hiding misconfiguration
// behind a legacy fallback. No secret key is sent as a bearer JWT.
function supabaseKey(dictionary,legacy,prefix){
 const raw=Deno.env.get(dictionary);
 if(raw===undefined||raw===null)return {value:Deno.env.get(legacy)||"",modern:false};
 try{
  const value=JSON.parse(raw)?.default;
  return {value:typeof value==="string"&&value.startsWith(prefix)&&value.length>prefix.length?value:"",modern:true};
 }catch{return {value:"",modern:true};}
}
const PUBLIC_KEY=supabaseKey("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY","sb_publishable_").value;
const ADMIN=supabaseKey("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY","sb_secret_");
const ADMIN_KEY=ADMIN.value;
const adminHeaders=()=>({"apikey":ADMIN_KEY,...(ADMIN.modern?{}:{"Authorization":"Bearer "+ADMIN_KEY})});
const PRICE = Object.freeze({
 basic: {id:"price_1Un2xZ3sMfEtaFyhQo3jK6uu", product:"prod_Vo2U1aGj90k1xI",cents:699},
 plus: {id:"price_1Un2xb3sMfEtaFyhmEIcUJOg", product:"prod_Vo2Uhu5OBQC4xJ",cents:1199}
});
const FAMILY_PRICE=Object.freeze({id:"price_1Un2kj3sMfEtaFyhiJTShlgf",product:"prod_Vog64tgiAwlrSA",cents:299});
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
  ...options,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),
  headers:{...adminHeaders(),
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
  method,headers,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),body:params?new URLSearchParams(params).toString():undefined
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
  method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"apikey":PUBLIC_KEY,"authorization":authorization}
 });
 if(!res.ok)return null;
 const user=await res.json().catch(()=>null);
 if(!user || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(user.id)) ||
    user.is_anonymous===true || user.role!=="authenticated" || typeof user.email!=="string" ||
    !user.email.includes("@") || typeof user.email_confirmed_at!=="string" ||
    !Number.isFinite(Date.parse(user.email_confirmed_at)))return null;
 // Auth /user confirms identity, but a still-valid JWT must not outlive
 // the authenticated session for billing operations using the admin key.
 const gate=await fetch(URL+"/rest/v1/rpc/money_reboot_has_current_session",{
  method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"apikey":PUBLIC_KEY,"Authorization":authorization,"Content-Type":"application/json"},body:"{}"
 });
 if(!gate.ok)throw Error("Current session verification unavailable");
 if(await gate.json()!==true)return null;
 return user;
}
async function closureRequested(id){
 const rows=await requestJson("/rest/v1/money_reboot_deletion_requests?select=status&user_id=eq."+encodeURIComponent(id)+"&limit=2");
 if(!Array.isArray(rows)||rows.length>1||rows.some(r=>!["pending","processing"].includes(r.status)))throw Error("Account closure status could not be verified");
 return rows.length===1;
}
async function ownMembership(id){
 const data=await requestJson("/rest/v1/money_reboot_memberships?select=plan,status,billing_mode,current_period_end,stripe_customer_id,stripe_subscription_id&user_id=eq."+encodeURIComponent(id)+"&limit=1");
 if(!Array.isArray(data)||data.length>1)throw Error("Billing row lookup could not be verified");
 return data[0]||null;
}
// A failed/paused/incomplete subscription is still an existing billing obligation.
// Retrieve Stripe's current state before ever opening a replacement checkout.
const terminalStatuses=new Set(["canceled","incomplete_expired"]);
const stripeId=(value,prefix)=>typeof value==="string"&&value.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(value);
const ref=value=>typeof value==="string"?value:value?.id;
async function accessOptions(member,userId){
 if(member?.billing_mode==="live")return {canStartCheckout:false,canOpenPortal:false,billingState:"live_account"};
 if(!member)return {canStartCheckout:true,canOpenPortal:false,billingState:"new"};
 const customer=member.stripe_customer_id,subId=member.stripe_subscription_id;
 if(member.billing_mode!=="test"||!stripeId(customer,"cus_")||!stripeId(subId,"sub_"))
  return {canStartCheckout:false,canOpenPortal:false,billingState:"review_required"};
 if(!ready())return {canStartCheckout:false,canOpenPortal:false,billingState:"unavailable"};
 const result=await stripe("GET","/subscriptions?customer="+encodeURIComponent(customer)+"&status=all&limit=100");
 if(result.has_more!==false||!Array.isArray(result.data))throw Error("Incomplete Stripe subscription listing");
 const records=result.data;
 if(records.some(x=>x.livemode!==false||ref(x.customer)!==customer||!stripeId(x.id,"sub_")))throw Error("Invalid sandbox subscription listing");
 const linked=records.find(x=>x.id===subId);
 // Stripe metadata is supplementary to the trusted local ownership mapping.
 // A mismatch or a missing subscription requires review rather than a new charge.
 if(!linked||linked.metadata?.money_reboot_user_id!==userId)
  return {canStartCheckout:false,canOpenPortal:false,billingState:"review_required"};
 const otherOpen=records.some(x=>x.id!==subId&&!terminalStatuses.has(x.status));
 if(otherOpen)return {canStartCheckout:false,canOpenPortal:true,billingState:"review_required"};
 if(terminalStatuses.has(linked.status)){
  const localActive=member.status==="active"&&Date.parse(member.current_period_end)>Date.now();
  return {canStartCheckout:!localActive,canOpenPortal:true,billingState:localActive?"sync_pending":"ended"};
 }
 const state=linked.status==="past_due"||linked.status==="unpaid"||linked.status==="incomplete"?"payment_recovery":
  linked.status==="active"&&member.status==="active"&&Date.parse(member.current_period_end)>Date.now()?"active":linked.status==="paused"?"paused":"review_required";
 // Only disclose cancellation timing for a verified, current linked subscription.
 const cancellationScheduled=state==="active"&&(linked.cancel_at_period_end===true||
  Number.isSafeInteger(linked.cancel_at)&&linked.cancel_at>Math.floor(Date.now()/1000));
 return {canStartCheckout:false,canOpenPortal:true,billingState:state,cancellationScheduled};
}
async function pending(id){
 const data=await requestJson("/rest/v1/money_reboot_checkout_reservations?select=plan,session_id,expires_at,created_at&user_id=eq."+encodeURIComponent(id)+"&limit=1");
 if(!Array.isArray(data)||data.length>1)throw Error("Billing row lookup could not be verified");
 return data[0]||null;
}
async function reserve(id,plan){
 return await requestJson("/rest/v1/rpc/money_reboot_reserve_checkout",{
  method:"POST",body:JSON.stringify({p_user_id:id,p_plan:plan})
 })===true;
}
// Only the specific unsaved reservation generation may be finalized or released.
async function updatePending(id,hold,fields){
 if(!hold?.created_at)throw Error("Missing reservation generation");
 const rows=await requestJson("/rest/v1/money_reboot_checkout_reservations?user_id=eq."+encodeURIComponent(id)+
  "&created_at=eq."+encodeURIComponent(hold.created_at)+"&plan=eq."+encodeURIComponent(hold.plan)+"&session_id=is.null&expires_at=eq."+encodeURIComponent(hold.expires_at)+"&select=plan,session_id,expires_at,created_at",{
  method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify(fields)
 });
 if(!Array.isArray(rows)||rows.length!==1||rows[0].created_at!==hold.created_at||rows[0].plan!==hold.plan)
  throw Error("Checkout reservation changed");
 if(fields.session_id&&(rows[0].session_id!==fields.session_id||rows[0].expires_at!==hold.expires_at))throw Error("Checkout session not recorded");
 if(fields.expires_at&& (rows[0].session_id!=null||Date.parse(rows[0].expires_at)!==Date.parse(fields.expires_at)))throw Error("Checkout release not recorded");
}
// An existing hold can be shortened ONLY after Stripe and the verified local
// membership agree that this exact checkout completed and its subscription ended.
// Preserve the session ID for audit; CAS matches the original hold generation.
// Never release an unknown, open, mismatched, or concurrently replaced session.
async function releaseCompletedTerminalHold(request,user,member,options,hold){
 const userId=user.id;
 if(options.billingState!=="ended"||member?.billing_mode!=="test"||member.status!=="canceled"||
    !stripeId(hold?.session_id,"cs_test_")||!hold.created_at||
    !Number.isFinite(Date.parse(hold.created_at))||!(Date.parse(hold.expires_at)>Date.now()))return false;
 const historical=await stripe("GET","/checkout/sessions/"+encodeURIComponent(hold.session_id));
 if(historical.id!==hold.session_id||historical.livemode!==false||
    historical.client_reference_id!==userId||historical.mode!=="subscription"||
    historical.status!=="complete"||ref(historical.customer)!==member.stripe_customer_id||
    ref(historical.subscription)!==member.stripe_subscription_id)return false;
 if(!await billingContextCurrent(request,user,member,{hold}))return false;
 const rows=await requestJson("/rest/v1/money_reboot_checkout_reservations?user_id=eq."+encodeURIComponent(userId)+
  "&created_at=eq."+encodeURIComponent(hold.created_at)+"&session_id=eq."+encodeURIComponent(hold.session_id)+
  "&expires_at=eq."+encodeURIComponent(hold.expires_at)+"&select=session_id,expires_at,created_at",{
  method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({expires_at:new Date(0).toISOString()})
 });
 if(!Array.isArray(rows)||rows.length!==1||rows[0].created_at!==hold.created_at||
    rows[0].session_id!==hold.session_id||Date.parse(rows[0].expires_at)!==0)
  throw Error("Completed checkout hold changed; retry after reconciliation");
 return true;
}
// A null session ID is ambiguous, not proof Stripe never created one.
// A zero timestamp is reserved for a confirmed pre-Stripe release.
function unresolvedReservation(hold){
 return !!hold&&!hold.session_id&&Date.parse(hold.expires_at)!==0&&
   !(Date.parse(hold.expires_at)>Date.now());
}
function priceMatches(price,plan){
 const expected=PRICE[plan];
 return Boolean(expected&&price.id===expected.id&&price.active===true&&price.livemode===false&&
  price.product===expected.product&&price.currency==="usd"&&price.unit_amount===expected.cents&&
  price.recurring?.interval==="month"&&price.recurring?.interval_count===1&&
  price.recurring?.usage_type==="licensed"&&price.billing_scheme==="per_unit"&&
  !price.transform_quantity&&price.tax_behavior==="exclusive");
}
function familyEnabled(id){const qa=Deno.env.get("MONEY_REBOOT_TEST_FAMILY_QA_USER_ID")||"";return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(qa)&&id===qa&&Deno.env.get("MONEY_REBOOT_TEST_FAMILY_ENABLED")==="true"&&Deno.env.get("MONEY_REBOOT_TEST_FAMILY_WEBHOOK_ENABLED")==="true";}
function familyPriceMatches(price){
 return price?.id===FAMILY_PRICE.id&&price.product===FAMILY_PRICE.product&&price.active===true&&price.livemode===false&&price.currency==="usd"&&price.unit_amount===FAMILY_PRICE.cents&&price.recurring?.interval==="month"&&price.recurring?.interval_count===1&&price.recurring?.usage_type==="licensed"&&price.billing_scheme==="per_unit"&&!price.transform_quantity&&price.tax_behavior==="exclusive";
}
async function familyReady(id){
 if(!familyEnabled(id)||!ready())return false;
 try{return typeof await requestJson("/rest/v1/rpc/money_reboot_family_test_eligible",{method:"POST",body:JSON.stringify({p_user_id:id})})==="boolean";}
 catch{return false;}
}
// Status is read-only and scoped to the verified bearer identity. Existing
// Family entitlements remain visible when new Family checkout is disabled.
async function familyMembership(id,permitted){
 const qa=Deno.env.get("MONEY_REBOOT_TEST_FAMILY_QA_USER_ID")||"";
 if(!permitted||id!==qa||Deno.env.get("MONEY_REBOOT_TEST_FAMILY_WEBHOOK_ENABLED")!=="true")return null;
 try{
  const eligible=await requestJson("/rest/v1/rpc/money_reboot_family_test_eligible",{method:"POST",body:JSON.stringify({p_user_id:id})});
  return typeof eligible==="boolean"?eligible:null;
 }catch{return null;}
}
// Read-only reservation reconciliation. Do not trust a return URL or a local
// hold as payment evidence; only a verified provider session is resumable.
// Never send a Stripe ID or URL in the status response.
const held=(options,state)=>({...options,canStartCheckout:false,billingState:state});
const reservationMatches=(a,b)=>!!a&&!!b&&["plan","session_id","created_at","expires_at"].every(k=>a[k]===b[k]);
function safeCheckoutDestination(value,sessionId){
 try{const u=new globalThis.URL(value);return u.origin==="https://checkout.stripe.com"&&!u.username&&!u.password&&stripeId(sessionId,"cs_test_")&&
  (u.pathname==="/c/pay/"+sessionId||u.pathname==="/g/pay/"+sessionId);}catch{return false;}
}
function safePortalDestination(value){
 try{const u=new globalThis.URL(value);return u.origin==="https://billing.stripe.com"&&!u.username&&!u.password&&(u.pathname==="/p/session"||u.pathname.startsWith("/p/session/"));}catch{return false;}
}
const membershipMatches=(a,b)=>!a&&!b||!!a&&!!b&&["billing_mode","status","plan","stripe_customer_id","stripe_subscription_id","current_period_end"].every(k=>a[k]===b[k]);
async function billingContextCurrent(request,user,member,{hold,blockClosure=true}={}){
 // Recheck the original signed token; never infer current auth from the
 // Stripe customer or the local reservation. Portal remains available during
 // closure so the owner can cancel an existing billing obligation.
 if((await userFromJWT(request))?.id!==user.id)return false;
 if(blockClosure&&await closureRequested(user.id))return false;
 if(!membershipMatches(member,await ownMembership(user.id)))return false;
 if(hold!==undefined&&!reservationMatches(hold,await pending(user.id)))return false;
 return true;
}
async function inspectCheckout(user,member,options,hold){
 if(!options.canStartCheckout||!hold||!ready())return {options};
 const expiry=Date.parse(hold.expires_at),created=Date.parse(hold.created_at),now=Date.now();
 const review=()=>({options:held(options,"review_required")});
 if(!Object.hasOwn(PRICE,hold.plan)||!Number.isFinite(expiry)||!Number.isFinite(created))return review();
 if(!hold.session_id){
  if(expiry===0)return {options};
  return {options:held(options,expiry>now?"checkout_pending":"review_required")};
 }
 if(!stripeId(hold.session_id,"cs_test_"))return review();
 try{
  const session=await stripe("GET","/checkout/sessions/"+encodeURIComponent(hold.session_id)+"?expand%5B%5D=line_items");
  if(session.id!==hold.session_id||session.livemode!==false||session.mode!=="subscription"||session.client_reference_id!==user.id||
    member&&ref(session.customer)!==member.stripe_customer_id)return review();
  if(session.status==="complete"){
   // A prior, conclusively canceled subscription may be replaced. The
   // existing checkout action still verifies/releases the exact hold by CAS.
   if(options.billingState==="ended"&&member?.status==="canceled"&&ref(session.subscription)===member.stripe_subscription_id)return {options};
   return {options:held(options,"sync_pending")};
  }
  if(session.status==="expired")return {options:expiry<=now?options:held(options,"checkout_pending")};
  if(session.status!=="open"||expiry<=now||session.subscription!=null||session.payment_status!=="unpaid"||
    !Number.isSafeInteger(session.expires_at)||session.expires_at*1000<=now||session.expires_at*1000>expiry||
    !safeCheckoutDestination(session.url,session.id))return review();
  const lines=session.line_items?.data;
  if(session.line_items?.has_more!==false||!Array.isArray(lines)||![1,2].includes(lines.length)||
   !lines.every(l=>l.quantity===1)||lines.filter(l=>priceMatches(l.price,hold.plan)).length!==1)return review();
  const family=lines.length===2;
  if(family&&(lines.filter(l=>familyPriceMatches(l.price)).length!==1||!await familyReady(user.id)))return review();
  const pendingCheckout={plan:hold.plan,familyPack:family,monthlyCents:PRICE[hold.plan].cents+(family?FAMILY_PRICE.cents:0),expiresAt:session.expires_at};
  return {options:{...held(options,"checkout_open"),canResumeCheckout:true,pendingCheckout},url:session.url};
 }catch{return review();}
}
async function resumeCheckout(request,user,body){
 const keys=Object.keys(body).sort().join(",");
 if(keys!=="action,expectedCents,expiresAt,familyPack,plan,pricingVersion"||!Object.hasOwn(PRICE,body.plan)||
    body.pricingVersion!==PRICING_VERSION||typeof body.familyPack!=="boolean"||
    body.expectedCents!==PRICE[body.plan].cents+(body.familyPack?FAMILY_PRICE.cents:0)||
    !Number.isSafeInteger(body.expiresAt))return reply(400,{error:"Refresh billing before resuming checkout."});
 if(!ready()||await closureRequested(user.id))return reply(409,{error:"Checkout is unavailable. Refresh billing."});
 const member=await ownMembership(user.id),options=await accessOptions(member,user.id),hold=await pending(user.id);
 const inspected=await inspectCheckout(user,member,options,hold);
 const p=inspected.options.pendingCheckout;
 if(inspected.options.canResumeCheckout!==true||p.plan!==body.plan||p.familyPack!==body.familyPack||
    p.monthlyCents!==body.expectedCents||p.expiresAt!==body.expiresAt)return reply(409,{error:"The earlier checkout is no longer available. Refresh billing."});
 // This route cannot create a session, reserve a hold, or change entitlements.
 return await returnVerifiedCheckout(request,user,member,hold,inspected);
}
async function returnVerifiedCheckout(request,user,member,hold,inspected){
 const p=inspected.options.pendingCheckout;
 if(inspected.options.canResumeCheckout!==true||!p||
    (p.familyPack&&!await familyReady(user.id))||
    !await billingContextCurrent(request,user,member,{hold})||p.expiresAt*1000<=Date.now())return reply(409,{error:"Billing changed. Refresh billing."});
 return reply(200,{environment:"test",url:inspected.url});
}
async function duplicateCheckout(request,user,member,options,hold,plan,familyPack,expectedCents){
 const inspected=await inspectCheckout(user,member,options,hold),p=inspected.options.pendingCheckout;
 if(inspected.options.canResumeCheckout===true&&p?.plan===plan&&p.familyPack===familyPack&&p.monthlyCents===expectedCents)
  return await returnVerifiedCheckout(request,user,member,hold,inspected);
 return reply(409,{error:"An earlier test checkout is still reserved. Refresh billing before trying again."});
}
// The existing verified account status remains the source of customer access.
// This optional, read-only extension uses the same caller JWT, never an admin
// bearer, and is limited to the singleton QA account with both feature gates.
async function renewalStatus(request,user,member,options,closurePending,family){
 const qa=Deno.env.get("MONEY_REBOOT_RENEWAL_SANDBOX_USER_ID")||"";
 const enabled=Deno.env.get("MONEY_REBOOT_RENEWAL_SANDBOX_ENABLED")==="true"&&
  Deno.env.get("MONEY_REBOOT_TEST_WEBHOOK_ENABLED")==="true"&&user.id===qa&&familyEnabled(user.id)&&
  URL==="https://abgkkvkcslezrmbqxbht.supabase.co"&&ready();
 if(!enabled||closurePending!==false||options.billingState!=="active"||options.canOpenPortal!==true||options.canStartCheckout!==false||
  options.cancellationScheduled!==false||member?.billing_mode!=="test"||member.status!=="active"||typeof family!=="boolean"||!Object.hasOwn(PRICE,member.plan))return {};
 const review={renewalReady:false,renewalReviewRequired:true};
 const end=Date.parse(member.current_period_end)/1000;
 if(!Number.isSafeInteger(end)||end<=Math.floor(Date.now()/1000)+60)return {};
 try{
  const authorization=request.headers.get("authorization");
  if(!/^Bearer\s+\S+$/.test(authorization||"")||authorization.length>12000)return {};
  const response=await fetch(URL+"/functions/v1/money-reboot-renewal",{
   method:"POST",headers:{authorization,apikey:PUBLIC_KEY,origin:ORIGIN,"Content-Type":"application/json"},
   body:JSON.stringify({action:"status"}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)
  });
  if(!response.ok)return review;
  const result=await response.json();
  if(result?.renewalReady!==true)return result?.renewalState==="review_required"?review:{};
  if(result.currentPlan!==member.plan||result.currentFamily!==family||result.currentEffectiveAt!==end||
   ![PRICE[member.plan].cents,member.plan==="basic"?999:1499].includes(result.renewalBaseMonthlyCents))return review;
  const sanitized={renewalReady:true,renewalState:result.renewalState,renewalBaseMonthlyCents:result.renewalBaseMonthlyCents};
  if(result.renewalState==="scheduled"){
   const pending=result.pendingRenewal;
   if(pending?.verified!==true||!Object.hasOwn(PRICE,pending.targetPlan)||typeof pending.targetFamily!=="boolean"||
    pending.effectiveAt!==end||pending.accessAfterPaidRenewal!==true)return review;
   sanitized.pendingRenewal={verified:true,targetPlan:pending.targetPlan,targetFamily:pending.targetFamily,effectiveAt:end,accessAfterPaidRenewal:true};
  }else if(result.renewalState!=="available"||result.pendingRenewal!==undefined)return review;
  // A renewal response can take multiple provider reads. Do not pass it to the
  // UI if the caller signed out, requested closure, or membership changed.
  if((await userFromJWT(request))?.id!==user.id||await closureRequested(user.id))return {};
  const fresh=await ownMembership(user.id);
  if(!fresh||["billing_mode","status","plan","stripe_customer_id","stripe_subscription_id","current_period_end"].some(k=>fresh[k]!==member[k])||
   await familyMembership(user.id,true)!==family||end<=Math.floor(Date.now()/1000)+60)return review;
  return sanitized;
 }catch{return review;}
}
async function checkout(request,user,plan,pricingVersion,expectedCents,familyPack=false){
 if(!Object.hasOwn(PRICE,plan))return reply(400,{error:"Choose Basic or Plus."});
 if(typeof familyPack!=="boolean")return reply(400,{error:"Invalid Family Pack option."});
 if(pricingVersion!==PRICING_VERSION||expectedCents!==PRICE[plan].cents+(familyPack?FAMILY_PRICE.cents:0))return reply(409,{error:"Pricing has changed. Refresh Money Reboot before starting test checkout."});
 if(!ready())return reply(503,{error:"Test checkout is not ready. No payment was started."});
 if(!user.email_confirmed_at)return reply(403,{error:"Confirm your account email before starting a test checkout."});
 if(await closureRequested(user.id))return reply(409,{error:"Account closure is pending. Cancel your request before opening a new checkout."});
 if(familyPack&&!await familyReady(user.id))return reply(503,{error:"Family Pack sandbox checkout is not ready. No payment was started."});
 const member=await ownMembership(user.id);
 const options=await accessOptions(member,user.id);
 if(!options.canStartCheckout)return reply(409,{error:options.canOpenPortal?"Manage or recover your existing subscription in the test billing portal before starting another.":"Your billing account requires verification. No new test subscription was started."});
 // A completed Checkout can outlive the local reservation if a webhook is
 // delayed. Do not replace an old completed session before ownership sync.
 const previous=await pending(user.id);
 if(unresolvedReservation(previous))return reply(409,{error:"An earlier test checkout could not be confirmed. Billing support must reconcile it before a new purchase."});
 if(previous?.session_id&&Date.parse(previous.expires_at)<=Date.now()){
  if(!stripeId(previous.session_id,"cs_test_"))return reply(409,{error:"An earlier checkout requires review."});
  const historical=await stripe("GET","/checkout/sessions/"+encodeURIComponent(previous.session_id));
  if(historical.id!==previous.session_id||historical.livemode!==false||historical.client_reference_id!==user.id||historical.mode!=="subscription"||member&&ref(historical.customer)!==member.stripe_customer_id)
   throw Error("Unexpected historical checkout");
  if(historical.status==="complete"&&(!member||ref(historical.subscription)!==member.stripe_subscription_id))
   return reply(409,{error:"A previous test checkout completed but billing is still being verified. Please wait or contact support."});
  if(historical.status!=="expired"&&historical.status!=="complete")
   return reply(409,{error:"A previous test checkout is still open. Wait for it to expire before trying again."});
 }
 // Only a conclusively terminal, matching completed session can be released
 // early. The existing reservation RPC is still the exclusive new-claim fence.
 if(previous&&Date.parse(previous.expires_at)>Date.now()){
  const released=previous.session_id&&options.billingState==="ended"&&
   await releaseCompletedTerminalHold(request,user,member,options,previous);
  if(!released)return await duplicateCheckout(request,user,member,options,previous,plan,familyPack,expectedCents);
 }
 // If identity or billing ownership changed during preflight, do not reserve.
 if(!await billingContextCurrent(request,user,member))return reply(409,{error:"Billing changed. Refresh billing."});
 const claimed=await reserve(user.id,plan);
 if(!claimed){
  // Another request may have won the reservation. Re-read, never create a
  // replacement or return an unvalidated capability from the losing request.
  return await duplicateCheckout(request,user,member,options,await pending(user.id),plan,familyPack,expectedCents);
 }
 let sessionRequested=false,hold=null;
 try{
  const claimedHold=await pending(user.id);
  if(!claimedHold||claimedHold.plan!==plan||claimedHold.session_id||!claimedHold.created_at||!(Date.parse(claimedHold.expires_at)>Date.now()))throw Error("Checkout reservation could not be verified");
  hold=claimedHold;
  const price=await stripe("GET","/prices/"+encodeURIComponent(PRICE[plan].id));
  if(!priceMatches(price,plan))throw Error("Configured sandbox price does not match approved plan");
  if(familyPack){
   const familyPrice=await stripe("GET","/prices/"+encodeURIComponent(FAMILY_PRICE.id));
   if(!familyPriceMatches(familyPrice))throw Error("Configured Family Pack sandbox price is invalid");
  }
  // Use the reservation's original expiry, not a fresh clock which could
  // extend Stripe's session past the database hold. Require a full 30-minute
  // Stripe checkout window with an additional minute of request margin.
  const expires=Math.floor(Date.parse(hold.expires_at)/1000)-180;
  if(expires<Math.floor(Date.now()/1000)+31*60)throw Error("Checkout reservation is too old");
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
  if(familyPack){
   params["line_items[1][price]"]=FAMILY_PRICE.id;
   params["line_items[1][quantity]"]="1";
   params["subscription_data[metadata][money_reboot_family_pack]"]="true";
  }
  if(member?.stripe_customer_id?.startsWith("cus_"))params.customer=member.stripe_customer_id;
  else params.customer_email=user.email;
  if((familyPack&&!await familyReady(user.id))||
     !await billingContextCurrent(request,user,member,{hold}))throw Error("Checkout preflight changed");
  sessionRequested=true; // a lost response may still mean Stripe created a session
  const session=await stripe("POST","/checkout/sessions",params,
   "moneyreboot-"+user.id+"-"+plan+(familyPack?"-family":"")+"-"+String(hold?.created_at||""));
  if(session.livemode!==false||!stripeId(session.id,"cs_test_")||
     session.client_reference_id!==user.id||session.mode!=="subscription"||session.status!=="open"||
     session.payment_status!=="unpaid"||session.subscription!=null||
     (member?ref(session.customer)!==member.stripe_customer_id:session.customer!=null&&!stripeId(ref(session.customer),"cus_"))||
     session.expires_at!==expires)throw Error("Unexpected Stripe checkout session");
  // Persist the exact known session even if URL handoff or auth subsequently
  // fails. Do not release a session that might still allow payment.
  await updatePending(user.id,hold,{session_id:session.id});
  if(!safeCheckoutDestination(session.url,session.id)||
     (familyPack&&!await familyReady(user.id))||
     !await billingContextCurrent(request,user,member,{hold:{...hold,session_id:session.id}})||session.expires_at*1000<=Date.now())
   return reply(409,{error:"Checkout was reserved, but billing changed. Refresh billing before trying again."});
  return reply(200,{url:session.url,environment:"test"});
 }catch(error){
  // Never release a reservation for a Stripe session that might still be open.
  // The original database hold outlasts Stripe expiry. Ambiguous null-session
  // reservations remain blocked after expiry until reconciliation.
  if(!sessionRequested&&hold&&!hold.session_id){try{await updatePending(user.id,hold,{expires_at:new Date(0).toISOString()});}catch(_){}}
  console.error("Money Reboot test checkout failed; reconciliation may be required");
  return reply(503,{error:"Test checkout could not be confirmed. If an earlier checkout cannot be verified, billing support must review it before another purchase."});
 }
}
async function portal(request,user){
 if(!ready())return reply(503,{error:"Test billing portal is not ready."});
 const member=await ownMembership(user.id);
 if(member?.billing_mode!=="test"||!stripeId(member?.stripe_customer_id,"cus_"))
  return reply(404,{error:"No Stripe billing account linked to this login."});
 try{
  const options=await accessOptions(member,user.id);
  if(!options.canOpenPortal)return reply(409,{error:"The billing account requires verification before opening the portal."});
  if(!await billingContextCurrent(request,user,member,{blockClosure:false}))return reply(409,{error:"Billing changed. Refresh billing."});
  const config=await stripe("POST","/billing_portal/sessions",{
   customer:member.stripe_customer_id,
   configuration:PORTAL_CONFIG,return_url:ORIGIN+"/"
  });
  if(config.livemode!==false||!stripeId(config.id,"bps_")||ref(config.customer)!==member.stripe_customer_id||
     ref(config.configuration)!==PORTAL_CONFIG||config.return_url!==ORIGIN+"/"||!safePortalDestination(config.url))
   throw Error("Unexpected billing portal session");
  if(!await billingContextCurrent(request,user,member,{blockClosure:false}))return reply(409,{error:"Billing changed. Refresh billing."});
  return reply(200,{url:config.url,environment:"test"});
 }catch(error){
  console.error("Money Reboot test portal error");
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
  let body;try{const raw=await request.text();if(raw.length>4096)return reply(413,{error:"Request too large"});body=JSON.parse(raw);}catch{return reply(400,{error:"Invalid JSON"});}
  if(!body||typeof body!=="object"||Array.isArray(body))return reply(400,{error:"Invalid request"});
  if(body.action==="status"){
   const m=await ownMembership(user.id);
   let options=await accessOptions(m,user.id);
   const closurePending=await closureRequested(user.id);
   let statusHold;
   if(!closurePending&&options.canStartCheckout){
    statusHold=await pending(user.id);
    options=(await inspectCheckout(user,m,options,statusHold)).options;
   }
   if(closurePending)options={...options,canStartCheckout:false,canResumeCheckout:false};
   // Recheck session after additional Stripe reads, before exposing status.
   if(options.canResumeCheckout===true&&!await billingContextCurrent(request,user,m,{hold:statusHold})){
    return reply(409,{error:"Billing changed. Refresh billing."});
   }
   const permitted=m?.billing_mode==="test" && m?.status==="active" && Date.parse(m.current_period_end)>Date.now()&&options.billingState==="active";
   const family=await familyMembership(user.id,permitted);
   const renewal=permitted?await renewalStatus(request,user,m,options,closurePending,family):{};
   return reply(200,{environment:"test",checkoutReady:ready(),closurePending,pricingVersion:PRICING_VERSION,monthlyCents:{basic:PRICE.basic.cents,plus:PRICE.plus.cents},familyMembership:family,familyCheckoutReady:options.canStartCheckout&&await familyReady(user.id),familyMonthlyCents:FAMILY_PRICE.cents,membership:permitted?m.plan:"none",expiresAt:permitted?m.current_period_end:null,...options,...renewal});
  }
  if(body.action==="checkout")return await checkout(request,user,body.plan,body.pricingVersion,body.expectedCents,body.familyPack===undefined?false:body.familyPack);
  if(body.action==="resume")return await resumeCheckout(request,user,body);
  if(body.action==="portal")return await portal(request,user);
  return reply(400,{error:"Unknown action"});
 }catch(error){
  console.error("Money Reboot billing request failed");
  return reply(503,{error:"Billing service temporarily unavailable. Refresh billing before retrying."});
 }
});
