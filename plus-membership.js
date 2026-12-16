/**
 * Money Reboot Basic and Plus subscription status — information only.
 *
 * Entitlements are server-managed (Supabase Postgres RLS: SELECT own row,
 * no INSERT/UPDATE/DELETE permissions for signed-in customers).
 *
 * IMPORTANT: This script does not unlock premium features. Actual premium
 * endpoints must independently verify status, payment and expiration on
 * the server; never trust this DOM, localStorage, or the browser clock.
 */
(() => {
  "use strict";
  const offer=document.querySelector("#pro-command-center");
  const intro=offer?.querySelector(".mr-plus-hero-copy");
  if(!intro || document.querySelector("#mr-plus-membership"))return;

  const status=document.createElement("div");
  status.id="mr-plus-membership";
  status.className="mr-plus-membership";
  status.setAttribute("role","status");
  status.setAttribute("aria-live","polite");
  status.textContent="Sign in to check your Basic or Plus membership. Subscriptions are not being sold yet.";
  intro.append(status);

  let sequence=0;
  const text=value=>{status.textContent=value;};
  const signedOut=()=>text("No paid membership is active in this browser. Sign in to check your account. Subscriptions are coming soon.");
  const pending=()=>text("Checking subscription membership securely…");
  const unavailable=()=>text("Unable to verify membership right now. Paid features remain locked; please try again later.");
  const activeRecord=record=>{
    if(!record || !["basic","plus"].includes(record.plan) || record.status!=="active" || typeof record.verified_at!=="string")return false;
    const expiration=Date.parse(record.current_period_end);
    const verification=Date.parse(record.verified_at);
    return Number.isFinite(expiration)&&Number.isFinite(verification)&&expiration>Date.now();
  };

  async function refresh(){
    const attempt=++sequence;
    if(window.moneyRebootRecoveryPending?.()){signedOut();return;}
    const client=window.moneyRebootAuthClient;
    if(!client?.auth?.getUser || !client?.from){unavailable();return;}
    pending();
    try{
      // getUser() verifies the identity against the Auth server, not the
      // potentially stale or locally editable cached session object.
      const identity=await client.auth.getUser();
      if(attempt!==sequence||window.moneyRebootRecoveryPending?.())return;
      if(identity.error){
        // Supabase returns AuthSessionMissingError for ordinary signed-out
        // visitors. That is not a backend outage and never grants access.
        const message=String(identity.error.name||"")+" "+String(identity.error.code||"")+" "+String(identity.error.message||"");
        if(/AuthSessionMissingError|session_not_found|Auth session missing/i.test(message)){signedOut();return;}
        throw identity.error;
      }
      const user=identity.data?.user;
      if(!user?.id){signedOut();return;}
      const result=await client.from("money_reboot_memberships")
        .select("plan,status,current_period_end,verified_at")
        .eq("user_id",user.id)
        .maybeSingle();
      if(attempt!==sequence||window.moneyRebootRecoveryPending?.())return;
      if(result.error)throw result.error;
      // A canonical active/inactive decision is computed in PostgreSQL
      // using the caller's verified user ID and the DATABASE clock.
      const [basePermission,plusPermission]=await Promise.all([
        client.rpc("money_reboot_has_active_plan",{required_plan:"basic"}),
        client.rpc("money_reboot_has_active_plan",{required_plan:"plus"})
      ]);
      if(attempt!==sequence||window.moneyRebootRecoveryPending?.())return;
      if(basePermission.error || plusPermission.error)throw (basePermission.error||plusPermission.error);
      const verified=activeRecord(result.data);
      const basicActive=verified&&basePermission.data===true;
      const plusActive=basicActive&&result.data.plan==="plus"&&plusPermission.data===true;
      const tierConsistent=basicActive&&(result.data.plan==="plus" ? plusActive : plusPermission.data===false);
      if(tierConsistent){
        const expiry=new Date(result.data.current_period_end).toLocaleDateString("en-US",{year:"numeric",month:"short",day:"numeric"});
        const tier=plusActive?"Plus":"Basic";
        text("Your verified Money Reboot "+tier+" membership record is active through "+expiry+". Paid app features remain in prelaunch lockout until secure checkout and full app access are ready.");
      }else{
        text("No active Basic or Plus subscription was verified for this account. You can compare the two plans here; checkout and paid app access are not available yet.");
      }
    }catch(_){
      if(attempt===sequence)unavailable();
    }
  }

  window.addEventListener("moneyreboot:auth",()=>{void refresh();});
  window.addEventListener("pageshow",event=>{if(event.persisted)void refresh();});
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden && !offer.hidden)void refresh();
  });
  // The auth script loads earlier but may still be validating the initial session.
  void refresh();
})();
