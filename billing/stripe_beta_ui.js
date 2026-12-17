import {mountRenewalPanel} from "./subscription_renewal_ui.mjs?v=20261216-renewal-panel1";
/* Money Reboot Stripe sandbox UI. No live purchases or client-side feature unlocks.
 * Backend readiness and entitlements are always verified server-side.
 * Read-only plan comparison remains unchanged until TEST checkout is configured.
 */
(()=>{
 "use strict";
 const pricingVersion="launch_2026_12";
 const expectedCents={basic:699,plus:1199};
 const familyCents=299;
 const api="https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-billing";
 const target=document.querySelector("#pro-command-center .mr-plus-price");
 if(!target || document.querySelector("#mr-billing-test-panel"))return;
 const unavailable=target.querySelector(".mr-plus-not-available");
 const panel=document.createElement("div");
 panel.id="mr-billing-test-panel";
 panel.className="mr-billing-test-panel";
 panel.hidden=false;
 const heading=document.createElement("strong");
 heading.textContent="Stripe test billing";
 const text=document.createElement("p");
 text.textContent="Sandbox only — no real charges or paid access. Use Stripe test cards. New test subscriptions match the planned prices above. Existing test subscriptions retain their original prices.";
 const controls=document.createElement("div");
 controls.className="mr-billing-test-controls";
 const basic=document.createElement("button");
 basic.type="button";basic.textContent="Test Basic — $6.99/mo";
 const plus=document.createElement("button");
 plus.type="button";plus.textContent="Test Plus — $11.99/mo";
 const portal=document.createElement("button");
 portal.type="button";portal.textContent="Test billing portal";
 const familyOption=document.createElement("label");
 familyOption.hidden=true;familyOption.className="mr-billing-family-option";
 const familyCheck=document.createElement("input");familyCheck.type="checkbox";familyCheck.checked=false;
 const familyText=document.createElement("span");familyText.textContent="Include Family Pack (+$2.99/mo; sandbox)";
 familyOption.append(familyCheck,familyText);
 const resume=document.createElement("button");
 resume.type="button";resume.textContent="Resume test checkout";resume.hidden=true;
 const recheck=document.createElement("button");
 recheck.type="button";recheck.textContent="Refresh billing status";recheck.hidden=true;recheck.className="mr-billing-refresh";
 controls.append(familyOption,basic,plus,portal,resume,recheck);
 basic.hidden=true;plus.hidden=true;portal.hidden=true;
 const notice=document.createElement("p");notice.setAttribute("role","status");
 notice.setAttribute("aria-live","polite");
 panel.append(heading,text,controls,notice);
 notice.textContent="Sign in using Log In / Sign Up at the top-right to check Stripe sandbox checkout.";
 target.append(panel);
 const renewal=mountRenewalPanel({parent:panel,getIdentity:session,stillOwner});
 let sequence=0;
 let busy=false,readyOwner=null,pendingCheckout=null;
 function updatePricing(){
  const family=!familyOption.hidden&&familyCheck.checked;
  basic.textContent=family?"Test Basic + Family — $9.98/mo":"Test Basic — $6.99/mo";
  plus.textContent=family?"Test Plus + Family — $14.98/mo":"Test Plus — $11.99/mo";
 }
 familyCheck.addEventListener("change",updatePricing);
 const hide=(reason,allowRefresh=false)=>{
  readyOwner=null;pendingCheckout=null;recheck.hidden=!allowRefresh;
  renewal.invalidate();
  panel.hidden=false;
  basic.hidden=true;plus.hidden=true;portal.hidden=true;resume.hidden=true;familyOption.hidden=true;familyCheck.checked=false;updatePricing();
  notice.textContent=reason||"Sign in using Log In / Sign Up at the top-right to check Stripe sandbox checkout.";
  if(unavailable)unavailable.hidden=false;
 };
 async function session(){
  if(window.moneyRebootRecoveryPending?.())return null;
  const client=window.moneyRebootAuthClient;
  if(!client?.auth?.getSession || !client?.auth?.getUser)return null;
  const result=await client.auth.getSession();
  const stored=result.data?.session;
  if(result.error || !stored?.access_token || !stored.user?.id)return null;
  const verified=await client.auth.getUser(stored.access_token);
  if(verified.error||verified.data?.user?.id!==stored.user.id||verified.data?.user?.is_anonymous===true||!verified.data?.user?.email_confirmed_at)return null;
  return {token:stored.access_token,owner:stored.user.id};
 }
 async function stillOwner(owner,token){
  const fresh=await window.moneyRebootAuthClient?.auth?.getSession?.();
  return !window.moneyRebootRecoveryPending?.() && !fresh?.error && fresh?.data?.session?.user?.id===owner && fresh?.data?.session?.access_token===token;
 }
 async function request(action,plan,current,expectedOwner=null,familyPack=false,resumeQuote=null){
  const identity=await session();
  if(!identity)throw Error("Sign in to your Money Reboot account first.");
  if(current!==sequence||expectedOwner&&expectedOwner!==identity.owner||!await stillOwner(identity.owner,identity.token)||current!==sequence)
   throw Error("Your account changed. Please check billing again.");
  recheck.hidden=false;
  const response=await fetch(api,{
   method:"POST",
   headers:{"Authorization":"Bearer "+identity.token,"Content-Type":"application/json"},
   body:JSON.stringify(action==="resume"
    ?{action,plan:resumeQuote.plan,pricingVersion,expectedCents:resumeQuote.monthlyCents,familyPack:resumeQuote.familyPack,expiresAt:resumeQuote.expiresAt}
    :plan?{action,plan,pricingVersion,expectedCents:expectedCents[plan]+(familyPack?familyCents:0),...(familyPack?{familyPack:true}:{})}:{action}),
   cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000)
  });
  const result=await response.json().catch(()=>({}));
  // Never publish a status or navigate to a hosted session if auth changed while
  // the request was in flight. The token is pinned to the original request.
  if(current!==sequence||!await stillOwner(identity.owner,identity.token)||current!==sequence)
   throw Error("Your account changed. Please check billing again.");
  if(!response.ok)throw Error(response.status===401?"Sign in with a verified Money Reboot account": "Billing request could not be verified.");
  return {result,owner:identity.owner,identity};
 }
 function validStripeUrl(value,action){
  try{
   const url=new URL(value);
   return url.protocol==="https:" && !url.username && !url.password && !url.port
    && url.hostname===(action==="portal"?"billing.stripe.com":"checkout.stripe.com");
  }catch{return false;}
 }
 async function refresh(){
  if(busy)return;
  const current=++sequence;
  hide("Checking sandbox billing…");
  recheck.disabled=true;
  try{
   const {result,owner,identity}=await request("status",undefined,current);
   if(current!==sequence)return;
   if(result.environment!=="test"){hide("Unable to verify the Stripe sandbox environment. No checkout is available.",true);return;}
   if(result.checkoutReady!==true){
    hide("Sandbox billing is temporarily unavailable. Please try again later or contact support.",true);
    return;
   }
   if(typeof result.canStartCheckout!=="boolean"||typeof result.canOpenPortal!=="boolean"){
    hide("Billing is being updated. Please refresh and try again later.",true);return;
   }
   const pricingMatches=result.pricingVersion===pricingVersion&&result.monthlyCents?.basic===expectedCents.basic&&result.monthlyCents?.plus===expectedCents.plus;
   const canCheckout=result.canStartCheckout&&["new","ended"].includes(result.billingState)&&pricingMatches&&result.closurePending!==true;
   const canPortal=result.canOpenPortal;
   const p=result.pendingCheckout;
   pendingCheckout=pricingMatches&&result.closurePending===false&&result.billingState==="checkout_open"&&
    result.canStartCheckout===false&&result.canResumeCheckout===true&&Object.hasOwn(expectedCents,p?.plan)&&
    typeof p.familyPack==="boolean"&&p.monthlyCents===expectedCents[p.plan]+(p.familyPack?familyCents:0)&&
    Number.isSafeInteger(p.expiresAt)&&p.expiresAt*1000>Date.now()?{plan:p.plan,familyPack:p.familyPack,monthlyCents:p.monthlyCents,expiresAt:p.expiresAt}:null;
   const resumeLabel=pendingCheckout?({basic:"Basic",plus:"Plus"}[pendingCheckout.plan]+(pendingCheckout.familyPack?" + Family Pack":"")+" — $"+(pendingCheckout.monthlyCents/100).toFixed(2)+"/mo"):"";
   resume.textContent=pendingCheckout?"Resume test checkout: "+resumeLabel:"Resume test checkout";
   resume.hidden=!pendingCheckout;
   panel.hidden=false;
   if(unavailable)unavailable.hidden=canCheckout||canPortal||!!pendingCheckout;
   basic.hidden=!canCheckout;plus.hidden=!canCheckout;portal.hidden=!canPortal;
   familyOption.hidden=!(canCheckout&&result.familyCheckoutReady===true&&result.familyMonthlyCents===familyCents);updatePricing();
   readyOwner=canCheckout||canPortal||pendingCheckout?owner:null;
   if(canPortal&&pricingMatches)renewal.configure(result,identity);
   const planLabel={basic:"Basic",plus:"Plus"}[result.membership];
   let activeMessage=planLabel
    ?"Your verified sandbox membership is "+planLabel+(result.familyMembership===true?" + Family Pack":"")+"."
    :"Your sandbox membership is being verified.";
   if(planLabel && typeof result.expiresAt==="string"){
    const paidThrough=new Date(result.expiresAt);
    if(Number.isFinite(paidThrough.getTime())&&paidThrough.getTime()>Date.now()){
     const formatted=paidThrough.toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric",timeZone:"UTC"});
     activeMessage+=" Current paid term ends "+formatted+" (UTC).";
     if(result.cancellationScheduled===true)activeMessage+=" Cancellation is scheduled; no replacement subscription is needed.";
    }
   }
   if(planLabel&&result.familyMembership===false)activeMessage+=" Family Pack is not currently verified.";
   if(result.renewalReviewRequired===true)activeMessage+=" Plan-change status needs review. Do not submit another plan change; refresh billing or contact support.";
   activeMessage+=" Manage payments, invoices or cancellation in the test billing portal.";
   const messages={
    new:"Your account is ready for a sandbox checkout. Test card numbers only.",
    active:activeMessage,
    payment_recovery:"Your existing test subscription needs payment attention. Open the test billing portal to update your payment method; do not purchase another plan.",
    paused:"Your test subscription is paused. Open the billing portal to manage it.",
    ended:"Your previous test subscription has ended. Start a new test subscription or view your billing history.",
    checkout_open:pendingCheckout?"An unfinished test checkout is ready to resume. Only the same plan can be resumed; no new subscription will be created.":"Your earlier test checkout needs review. Refresh billing before starting another.",
    checkout_pending:"An earlier test checkout is still reserved. Wait and refresh billing before trying again.",
    sync_pending:"Stripe has an earlier checkout or billing update that is still being verified. Do not start another subscription. Refresh billing status shortly.",
    review_required:"Your previous billing status requires review. Use the test billing portal if available, or contact support.",
    live_account:"Live billing accounts cannot be managed through the test environment."
   };
   notice.textContent=result.closurePending===true?((result.billingState==="active"?activeMessage+" ":"")+"Account closure is pending. New checkout is paused. Manage existing billing or cancel the request in Data & privacy."):result.canStartCheckout&&!pricingMatches?"Test pricing is being updated. Please refresh and try again later.":messages[result.billingState]||"Billing verification is in progress.";

  }catch(error){
   if(current!==sequence)return;
   const message=String(error?.message||"");
   if(/Sign in to your Money Reboot account first/i.test(message))
    hide("Sign in using Log In / Sign Up at the top-right, then return to Plus to see the sandbox checkout buttons.");
   else if(/Failed to fetch|NetworkError/i.test(message))
    hide("Could not reach the sandbox billing service. Check your connection and refresh the page.",!recheck.hidden);
   else if(/Sign in with a verified Money Reboot account/i.test(message))
    hide("Your session needs to be verified. Sign out, sign in again, and return to Plus.");
   else hide("Sandbox billing could not be verified. Refresh billing status and try again.",!recheck.hidden);
  }finally{if(current===sequence)recheck.disabled=false;}
 }
 async function act(action,plan){
  const button=action==="portal"?portal:action==="resume"?resume:plan==="basic"?basic:plus;
  if(busy||!readyOwner||button.hidden)return;
  const owner=readyOwner,current=++sequence,quote=pendingCheckout;
  if(action==="resume"&&(!quote||quote.expiresAt*1000<=Date.now())){void refresh();return;}
  const withFamily=action==="checkout"&&!familyOption.hidden&&familyCheck.checked===true;
  let navigating=false;
  busy=true;renewal.invalidate();basic.disabled=true;plus.disabled=true;portal.disabled=true;resume.disabled=true;recheck.disabled=true;familyCheck.disabled=true;
  notice.textContent="Opening secure Stripe test billing…";
  try{
   const {result}=await request(action,plan,current,owner,withFamily,quote);
   if(current!==sequence)return;
   if(result.environment!=="test" || !validStripeUrl(result.url,action))
    throw Error("Unexpected checkout destination.");
   window.location.assign(result.url);
   navigating=true;
  }catch(e){
   if(current===sequence){
    if(/account changed|Sign in to your Money Reboot/i.test(String(e?.message||"")))hide("Your account changed. Sign in and check billing again.");
    else{
     const invalid=String(e?.message||"")==="Unexpected checkout destination.";
     hide(invalid?"Unexpected checkout destination. Refresh billing before trying again.":"We could not confirm that billing opened. Refresh billing status before retrying, so an earlier checkout is not repeated.",true);
    }
   }
  }finally{
   if(current===sequence&&!navigating){busy=false;basic.disabled=false;plus.disabled=false;portal.disabled=false;resume.disabled=false;recheck.disabled=false;familyCheck.disabled=false;}
  }
 }
 basic.addEventListener("click",()=>void act("checkout","basic"));
 plus.addEventListener("click",()=>void act("checkout","plus"));
 portal.addEventListener("click",()=>void act("portal"));
 resume.addEventListener("click",()=>void act("resume"));
 recheck.addEventListener("click",()=>void refresh());
 function invalidateAndRefresh(){
  ++sequence;busy=false;hide("Checking sandbox billing…");
  basic.disabled=false;plus.disabled=false;portal.disabled=false;resume.disabled=false;recheck.disabled=false;familyCheck.disabled=false;
  void refresh();
 }
 window.addEventListener("moneyreboot:auth",invalidateAndRefresh);
 window.addEventListener("moneyreboot:closure",invalidateAndRefresh);
 window.addEventListener("pageshow",invalidateAndRefresh);
 // Initial auth script may still be restoring a session; the auth event retries.
 void refresh();
 // Returning from Checkout never grants access by itself.
 const returned=new URLSearchParams(window.location.search).get("billing");
 if(returned==="success"||returned==="cancel"){
  const note=document.createElement("p");
  note.className="mr-billing-return-notice";
  note.setAttribute("role","status");
  note.textContent=returned==="success"
   ?"Stripe test checkout returned. Billing status will be verified on the server before any access changes."
   :"Stripe test checkout was canceled. No paid access has been granted.";
  document.querySelector("main")?.prepend(note);
  window.history.replaceState(null,"",window.location.pathname+window.location.hash);
 }
})();

