/* Money Reboot Stripe sandbox UI. No live purchases or client-side feature unlocks.
 * Backend readiness and entitlements are always verified server-side.
 * Read-only plan comparison remains unchanged until TEST checkout is configured.
 */
(()=>{
 "use strict";
 const pricingVersion="launch_2026_12";
 const expectedCents={basic:699,plus:1199};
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
 controls.append(basic,plus,portal);
 basic.hidden=true;plus.hidden=true;portal.hidden=true;
 const notice=document.createElement("p");notice.setAttribute("role","status");
 notice.setAttribute("aria-live","polite");
 panel.append(heading,text,controls,notice);
 notice.textContent="Sign in using Log In / Sign Up at the top-right to check Stripe sandbox checkout.";
 target.append(panel);
 let sequence=0;
 let busy=false;
 const hide=(reason)=>{
  panel.hidden=false;
  basic.hidden=true;plus.hidden=true;portal.hidden=true;
  notice.textContent=reason||"Sign in using Log In / Sign Up at the top-right to check Stripe sandbox checkout.";
  if(unavailable)unavailable.hidden=false;
 };
 async function session(){
  const client=window.moneyRebootAuthClient;
  if(!client?.auth?.getSession || !client?.auth?.getUser)return null;
  const result=await client.auth.getSession();
  if(result.error || !result.data?.session?.access_token)return null;
  const token=result.data.session.access_token;
  const user=await client.auth.getUser(token);
  if(user.error||!user.data?.user?.id)return null;
  return token;
 }
 async function request(action,plan){
  const token=await session();
  if(!token)throw Error("Sign in to your Money Reboot account first.");
  const response=await fetch(api,{
   method:"POST",
   headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},
   body:JSON.stringify(plan?{action,plan,pricingVersion,expectedCents:expectedCents[plan]}:{action}),
   cache:"no-store"
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(String(result.error||"Sandbox billing isn't ready."));
  return result;
 }
 function validStripeUrl(value){
  try{
   const url=new URL(value);
   return url.protocol==="https:" && ["checkout.stripe.com","billing.stripe.com"].includes(url.hostname);
  }catch{return false;}
 }
 async function refresh(){
  const current=++sequence;
  if(busy)return;
  try{
   const result=await request("status");
   if(current!==sequence)return;
   if(result.environment!=="test"){hide("Unable to verify the Stripe sandbox environment. No checkout is available.");return;}
   if(result.checkoutReady!==true){
    const reason={
     checkout_flag_off:"Supabase setting MONEY_REBOOT_TEST_CHECKOUT_ENABLED is missing or is not exactly true. Open Edge Function Secrets, set the value to true, and save.",
     test_key_missing:"Supabase cannot find MONEY_REBOOT_STRIPE_TEST_KEY. Check that exact secret name in Edge Function Secrets; use a Stripe sandbox secret key, not the webhook signing secret.",
     test_key_invalid_format:"MONEY_REBOOT_STRIPE_TEST_KEY is present but is not a valid-looking Stripe sandbox secret key. It must begin with sk_test_ and contain no spaces or quotation marks.",
     supabase_credentials_missing:"The Edge Function is missing a required Supabase system credential. Check your project's function configuration."
    }[result.checkoutSetupIssue];
    hide(reason||"Sandbox checkout is not ready. Open Supabase Edge Function Secrets and verify the Stripe sandbox key and the checkout enable flag.");
    return;
   }
   if(typeof result.canStartCheckout!=="boolean"||typeof result.canOpenPortal!=="boolean"){
    hide("Billing is being updated. Please refresh and try again later.");return;
   }
   const pricingMatches=result.pricingVersion===pricingVersion&&result.monthlyCents?.basic===expectedCents.basic&&result.monthlyCents?.plus===expectedCents.plus;
   const canCheckout=result.canStartCheckout&&pricingMatches;
   const canPortal=result.canOpenPortal;
   panel.hidden=false;
   if(unavailable)unavailable.hidden=canCheckout||canPortal;
   basic.hidden=!canCheckout;plus.hidden=!canCheckout;portal.hidden=!canPortal;
   const messages={
    new:"Your account is ready for a sandbox checkout. Test card numbers only.",
    active:"Your verified sandbox membership is "+result.membership+". Manage your payment details or cancel in the test billing portal.",
    payment_recovery:"Your existing test subscription needs payment attention. Open the test billing portal to update your payment method; do not purchase another plan.",
    paused:"Your test subscription is paused. Open the billing portal to manage it.",
    ended:"Your previous test subscription has ended. Start a new test subscription or view your billing history.",
    sync_pending:"Your billing status is still synchronizing. Please wait before choosing another subscription.",
    review_required:"Your previous billing status requires review. Use the test billing portal if available, or contact support.",
    live_account:"Live billing accounts cannot be managed through the test environment."
   };
   notice.textContent=result.canStartCheckout&&!pricingMatches?"Test pricing is being updated. Please refresh and try again later.":messages[result.billingState]||"Billing verification is in progress.";

  }catch(error){
   if(current!==sequence)return;
   const message=String(error?.message||"");
   if(/Sign in to your Money Reboot account first/i.test(message))
    hide("Sign in using Log In / Sign Up at the top-right, then return to Plus to see the sandbox checkout buttons.");
   else if(/Failed to fetch|NetworkError/i.test(message))
    hide("Could not reach the sandbox billing service. Check your connection and refresh the page.");
   else if(/Sign in with a verified Money Reboot account/i.test(message))
    hide("Your session needs to be verified. Sign out, sign in again, and return to Plus.");
   else hide("Sandbox billing verification failed: "+(message||"Please refresh the page and try again.").slice(0,160));
  }
 }
 async function act(action,plan){
  if(busy)return;
  busy=true;basic.disabled=true;plus.disabled=true;portal.disabled=true;
  notice.textContent="Opening secure Stripe test billing…";
  try{
   const result=await request(action,plan);
   if(result.environment!=="test" || !validStripeUrl(result.url))
    throw Error("Unexpected checkout destination.");
   window.location.assign(result.url);
  }catch(e){
   notice.textContent=String(e?.message||"Unable to open test billing.");
  }finally{
   busy=false;basic.disabled=false;plus.disabled=false;portal.disabled=false;
  }
 }
 basic.addEventListener("click",()=>void act("checkout","basic"));
 plus.addEventListener("click",()=>void act("checkout","plus"));
 portal.addEventListener("click",()=>void act("portal"));
 window.addEventListener("moneyreboot:auth",()=>void refresh());
 window.addEventListener("pageshow",()=>void refresh());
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
