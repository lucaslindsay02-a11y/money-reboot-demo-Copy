// The static entry contains auth controls only. Require a current server grant
// before mounting the pinned editor and renew it while the page remains open.
(()=>{
  const root=document.documentElement;
  const academy=!root.hasAttribute('data-customer-beta');
  const beta=academy||root.dataset.mode==='beta';
  const gate=document.createElement('section');
  gate.id='beta-access';
  gate.innerHTML='<img src="brand/money-reboot-logo.webp" width="124" alt="Money Reboot"><h1></h1><p role="status"></p><button type="button">Sign in</button><button type="button" hidden>Data &amp; privacy</button><button type="button" hidden>Sign out</button><a href="index.html">Browse the view-only demo</a><a href="waitlist.html">Join the waitlist</a>';
  document.body.append(gate);
  const [action,privacy,logout]=gate.querySelectorAll('button');
  const client=academy?window.supabase?.createClient('https://abgkkvkcslezrmbqxbht.supabase.co','sb_publishable_S2CfoBSG7_9rk4n4CmGbNw_Y98b38FK',
    {auth:{storageKey:'money-reboot-auth-v1',detectSessionInUrl:false}}):window.moneyRebootAuthClient;
  const signup=document.querySelector('#mr-account-tabs [data-mode="signup"]');
  if(signup)signup.hidden=true;
  const note=document.querySelector('.mr-account-note');
  if(note)note.textContent=beta?'Use your private invitation to set a password.':'Sign in with the account linked to your subscription.';
  privacy.onclick=()=>document.getElementById('mr-account-privacy-open')?.click();
  logout.onclick=()=>document.getElementById('mr-account-logout')?.click();
  let billing;
  if(!beta){
    const panel=document.createElement('div');
    panel.id='member-billing';
    const policies=document.createElement('div');
    policies.className='member-policies';
    policies.innerHTML='<a href="terms.html" target="_blank" rel="noopener noreferrer">Subscription terms</a> <a href="privacy.html" target="_blank" rel="noopener noreferrer">Member privacy</a>';
    action.after(panel,policies);
    billing=import('./member-billing.mjs').then(module=>module.connectBilling(client,gate,panel)).catch(()=>null);
  }
  function message(state,signedIn=false){
    if(state!=='denied')billing?.then(b=>b?.clear());
    const title=beta?'Private beta':'Member sign in';
    const info=beta?'Sign in with the account from your invitation to use the workspace.':'Sign in to check your Basic or Plus subscription.';
    const [heading,copy]={
      login:[title,info],
      denied:beta?['Invitation required','This account does not have private beta access. You can still explore the demo.']:
        ['Subscription required','We couldn’t find an active Basic or Plus subscription on this account. Join the waitlist to hear when subscriptions open.'],
      retry:['Access check unavailable','Your workspace is locked. Check your connection and try again.'],
      loading:['Opening your workspace','Checking your access…']
    }[state];
    gate.querySelector('h1').textContent=heading;
    gate.querySelector('p').textContent=copy;
    action.hidden=state==='loading';
    action.textContent=state==='login'?'Sign in':'Check again';
    action.onclick=state==='login'?()=>document.getElementById('mr-account-open')?.click():check;
    privacy.hidden=logout.hidden=!signedIn||academy;
  }
  let epoch=0, owner=null, mounted=null, refresh, expiry;
  function lock(){
    epoch++;
    clearTimeout(refresh);clearTimeout(expiry);
    root.setAttribute('data-locked','');
    document.querySelectorAll('dialog[open]:not(#mr-account-dialog):not(#mr-account-privacy)').forEach(dialog=>dialog.close());
  }
  function reset(){
    lock();
    if(mounted)location.reload();
    else message('login');
  }
  const recovery=()=>window.moneyRebootRecoveryPending?.()||localStorage.getItem('money-reboot-password-recovery-v1');
  async function mount(source){
    const template=document.createElement('template');
    template.innerHTML=source;
    const scripts=[...template.content.querySelectorAll('script')];
    scripts.forEach(s=>s.remove());
    template.content.querySelector('main').prepend(document.getElementById('mr-top-account-bar'));
    document.querySelector('main').replaceWith(template.content);
    for(const original of scripts){
      const script=document.createElement('script');
      script.type=original.type;
      if(original.src){
        await new Promise((resolve,reject)=>{
          script.onload=resolve;script.onerror=reject;
          script.src=original.src;
          document.body.append(script);
        });
      }else{
        script.textContent=original.textContent;
        document.body.append(script);
      }
    }
    if(!window.moneyRebootApp||!window.moneyRebootCloud||!document.getElementById('beta-home'))throw Error('Incomplete editor');
  }
  async function check(){
    const version=++epoch;
    let signedIn=false;
    try{
      const {data:{session},error}=await client.auth.getSession();
      if(version!==epoch)return;
      if(error||!session?.access_token||session.user?.is_anonymous||recovery()){
        if(academy)return location.replace('index.html#academy');
        return reset();
      }
      signedIn=true;
      if(owner&&owner!==session.user.id)return reset();
      if(root.hasAttribute('data-locked'))message('loading');
      const identity=await client.auth.getUser(session.access_token);
      const user=identity.data?.user;
      if(identity.error||!user?.email_confirmed_at||user.id!==session.user.id||user.is_anonymous)throw Error('Unverified');
      const start=performance.now();
      const {data,error:denied}=await client.rpc('money_reboot_workspace_access',{
        private_beta:beta,release_hash:academy||mounted?null:root.dataset.release
      });
      const latest=await client.auth.getSession();
      if(version!==epoch)return;
      if(denied||latest.error||latest.data?.session?.access_token!==session.access_token||recovery())throw Error('Session changed');
      if(!data){
        lock();
        if(academy)return location.replace('index.html#academy');
        if(mounted)return location.reload();
        message('denied',true);
        const deniedAt=epoch;
        billing?.then(b=>{if(deniedAt===epoch)b?.show(session,false)});
        return;
      }
      if(data.owner!==user.id||!(beta?data.tier==='beta':['basic','plus'].includes(data.tier))||
        !Number.isInteger(data.ttl)||data.ttl<1||data.ttl>60)throw Error('Invalid grant');
      if(!academy&&!mounted){
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data.source));
        if(version!==epoch)return;
        if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==root.dataset.release)
          throw Error('Unexpected release');
        owner=user.id;
        mounted=mount(data.source);
      }
      if(!academy)await mounted;
      if(version!==epoch)return;
      const remaining=data.ttl*1000-(performance.now()-start);
      if(remaining<=0||recovery())throw Error('Expired');
      clearTimeout(refresh);clearTimeout(expiry);
      expiry=setTimeout(()=>{lock();message('retry',true)},remaining);
      if(remaining>5000)refresh=setTimeout(check,Math.min(40000,remaining-2000));
      root.removeAttribute('data-locked');
      billing?.then(b=>{if(version===epoch)b?.show(session,true)});
    }catch{
      if(version!==epoch)return;
      lock();
      if(academy)return location.replace('index.html#academy');
      message('retry',signedIn);
      if(mounted)action.onclick=()=>location.reload();
    }
  }
  message('login');
  client?.auth.onAuthStateChange((event,session)=>{
    if(!session||event==='PASSWORD_RECOVERY'||event==='SIGNED_OUT'||(owner&&owner!==session.user.id))return reset();
    setTimeout(check,0);
  });
  window.addEventListener('storage',e=>{if(e.key==='money-reboot-password-recovery-v1'&&e.newValue)reset()});
  window.addEventListener('pagehide',lock);
  window.addEventListener('pageshow',check);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()});
  check();
})();
