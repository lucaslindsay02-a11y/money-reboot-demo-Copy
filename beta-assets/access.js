// Public pages contain only the tour. On invitation-only routes, require
// server verification before exposing the workspace, including restored tabs.
(()=>{
  const root=document.documentElement;
  const academy=!root.hasAttribute('data-customer-beta');
  const gate=document.createElement('section');
  gate.id='beta-access';
  gate.innerHTML='<img src="brand/money-reboot-logo.webp" width="124" alt="Money Reboot"><h1>Private beta</h1><p>Sign in with the account from your invitation to use the workspace.</p><button type="button">Sign in</button><a href="index.html">Browse the view-only demo</a><a href="waitlist.html">Join the waitlist</a>';
  document.body.append(gate);
  const client=academy?window.supabase?.createClient('https://abgkkvkcslezrmbqxbht.supabase.co','sb_publishable_S2CfoBSG7_9rk4n4CmGbNw_Y98b38FK',
    {auth:{storageKey:'money-reboot-auth-v1',detectSessionInUrl:false}}):window.moneyRebootAuthClient;
  gate.querySelector('button').onclick=()=>{
    if(academy)location.replace('beta.html');
    else document.getElementById('mr-account-open')?.click();
  };
  let epoch=0;
  function lock(){
    epoch++;
    root.setAttribute('data-locked','');
    document.querySelectorAll('dialog[open]:not(#mr-account-dialog)').forEach(dialog=>dialog.close());
  }
  async function check(){
    const version=++epoch;
    let authorized=false;
    try{
      const {data:{session}}=await client.auth.getSession();
      if(session?.access_token&&!session.user?.is_anonymous){
        const {data:{user},error}=await client.auth.getUser(session.access_token);
        authorized=!error&&!!user?.email_confirmed_at&&user.id===session.user.id&&!user.is_anonymous;
      }
    }catch{/* Locked when offline or invalid */}
    if(version!==epoch)return;
    if(authorized&&!window.moneyRebootRecoveryPending?.()&&!localStorage.getItem('money-reboot-password-recovery-v1')){
      root.removeAttribute('data-locked');
    }else{
      lock();
      if(academy)location.replace('index.html#academy');
    }
  }
  client?.auth.onAuthStateChange((event,session)=>{
    if(!session||event==='PASSWORD_RECOVERY'||event==='SIGNED_OUT')lock();
    setTimeout(check,0);
  });
  window.addEventListener('storage',e=>{if(e.key==='money-reboot-password-recovery-v1'&&e.newValue)lock()});
  window.addEventListener('pagehide',lock);
  window.addEventListener('pageshow',check);
  check();
})();
