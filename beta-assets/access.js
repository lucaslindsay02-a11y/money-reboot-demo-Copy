// The static entry contains auth controls only. Require a current server grant
// before mounting the pinned editor and renew it while the page remains open.
(()=>{
  const root=document.documentElement;
  const academy=!root.hasAttribute('data-customer-beta');
  const family=academy&&new URLSearchParams(location.search).get('access')==='trial';
  const beta=academy?!family:root.dataset.mode==='beta';
  if(family){
    for(const a of document.querySelectorAll('a[href]')){
      const url=new URL(a.href);
      if(url.origin!==location.origin)continue;
      if(url.pathname==='/beta.html')a.href='app.html';
      else if(/^\/(family-learning|academy-first-year|academy-independence)\.html$/.test(url.pathname)){
        url.searchParams.set('access','trial');a.href=url.href;
      }
    }
  }
  const gate=document.createElement('section');
  gate.id='beta-access';
  gate.innerHTML='<img src="brand/money-reboot-logo.webp" width="124" alt="Money Reboot"><h1></h1><p role="status"></p><button type="button">Sign in</button><button type="button" hidden>Data &amp; privacy</button><button type="button" hidden>Sign out</button><a href="index.html">Browse the view-only demo</a><a href="trial.html">Try Plus + Family free for 14 days</a>';
  document.body.append(gate);
  const [action,privacy,logout]=gate.querySelectorAll('button');
  const client=academy?window.supabase?.createClient('https://abgkkvkcslezrmbqxbht.supabase.co','sb_publishable_S2CfoBSG7_9rk4n4CmGbNw_Y98b38FK',
    {auth:{storageKey:'money-reboot-auth-v1',detectSessionInUrl:false}}):window.moneyRebootAuthClient;
  const signup=document.querySelector('#mr-account-tabs [data-mode="signup"]');
  if(signup)signup.hidden=true;
  const note=document.querySelector('.mr-account-note');
  if(note)note.textContent=beta?'Use your private invitation to set a password.':'Use the email you verified for your trial or subscription.';
  privacy.onclick=()=>document.getElementById('mr-account-privacy-open')?.click();
  logout.onclick=()=>document.getElementById('mr-account-logout')?.click();
  let billing;
  const enroll=gate.querySelector('a[href="trial.html"]');
  if(!beta&&!academy){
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
    const info=beta?'Sign in with the account from your invitation to use the workspace.':'Sign in to open your trial or paid plan.';
    const [heading,copy]={
      login:[title,info],
      denied:beta?['Invitation required','This account does not have private beta access. You can still explore the demo.']:
        ['Subscription required','This account has no active membership. You can still request help with your data.'],
      retry:['Access check unavailable','Your workspace is locked. Check your connection and try again.'],
      loading:['Opening your workspace','Checking your access…']
    }[state];
    enroll.hidden=state!=='login';
    if(!signedIn){enroll.href='trial.html';enroll.textContent='Try Plus + Family free for 14 days'}
    gate.querySelector('h1').textContent=heading;
    gate.querySelector('p').textContent=copy;
    action.hidden=state==='loading';
    action.textContent=state==='login'?'Sign in':'Check again';
    action.onclick=state==='login'?()=>document.getElementById('mr-account-open')?.click():check;
    privacy.hidden=logout.hidden=!signedIn||academy;
  }
  let epoch=0, owner=null, mounted=null, refresh, expiry, tools, tier;
  let bankCheck;
  function clearBankEntry(){
    bankCheck?.controller.abort();
    bankCheck=null;
    document.querySelectorAll('.bank-entry').forEach(link=>link.remove());
  }
  async function offerBank(session,version,locked){
    if(beta||academy||location.origin!=='https://mymoneyreboot.com'||location.search==='?bank=1')return;
    try{
      if(bankCheck?.id!==session.user.id){
        clearBankEntry();
        const controller=new AbortController();
        const timer=setTimeout(()=>controller.abort(),15000);
        const result=import('./bank/entry.mjs?v=2').then(async module=>({
          module,state:await module.checkBankEntry(session.access_token,controller.signal)
        })).finally(()=>clearTimeout(timer));
        bankCheck={id:session.user.id,controller,result};
      }
      const {module,state}=await bankCheck.result;
      if(version===epoch&&!recovery())module.showBankEntry(state,locked);
    }catch{
      // Banking is optional and must never block sign-in or the manual plan.
      if(version===epoch)clearBankEntry();
    }
  }
  function lock(){
    clearBankEntry();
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
  // A one-time setup preference only. Membership and plan permissions
  // always come from the separate server grant, never user metadata.
  let welcomeDone = false;
  function setupPreference(user) {
    if (beta || academy) return;
    const joined = Date.parse(user.created_at || user.email_confirmed_at);
    // Don't introduce a first-run question to older accounts with no plan.
    const newAccount = joined >= Date.parse('2026-12-29T07:07:25Z');
    welcomeDone ||= !newAccount || user.user_metadata?.mr_intro_complete === true;
    if (window.moneyRebootWelcome) return;
    window.moneyRebootWelcome = Object.freeze({
      required: () => !welcomeDone,
      async complete() {
        const current = await client.auth.getSession();
        const session = current.data?.session;
        const valid = () => session?.user.id === owner && !root.hasAttribute('data-locked') && !recovery();
        if (current.error || !session?.access_token || !valid()) return false;
        if (welcomeDone) return true;
        // Pin this preference write to the verified account even if another
        // tab changes sessions. The chosen goal and amounts stay out of Auth.
        const response = await fetch('https://abgkkvkcslezrmbqxbht.supabase.co/auth/v1/user',{
          method:'PUT',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
          headers:{'content-type':'application/json',apikey:'sb_publishable_S2CfoBSG7_9rk4n4CmGbNw_Y98b38FK',
            Authorization:'Bearer '+session.access_token},
          body:JSON.stringify({data:{mr_intro_complete:true}}),signal:AbortSignal.timeout(12000)
        });
        if (!response.ok) return false;
        const saved = await response.json();
        if (!valid() || saved.id !== owner || saved.user_metadata?.mr_intro_complete !== true) return false;
        welcomeDone = true;
        return true;
      }
    });
  }
  async function check(){
    const version=++epoch;
    let signedIn=false;
    try{
      const {data:{session},error}=await client.auth.getSession();
      if(version!==epoch)return;
      if(error||!session?.access_token||session.user?.is_anonymous||recovery()){
        if(academy)return location.replace(family?'app.html':'index.html#academy');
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
        if(academy)return location.replace(family?'app.html':'index.html#academy');
        if(mounted)return location.reload();
        message('denied',true);
        offerBank(session,epoch,true);
        const deniedAt=epoch;
        if(billing){
          const result=await client.rpc('mr_trial_state',{});
          if(deniedAt!==epoch)return;
          if(!result.error&&result.data?.state==='eligible'){
            gate.querySelector('h1').textContent='Finish your setup';
            gate.querySelector('p').textContent='Confirm the trial terms to open your account.';
            enroll.href='trial.html?resume';
            enroll.textContent='Finish starting my free trial';
            enroll.hidden=false;
            return;
          }
          if(result.data?.state==='ended'){
            gate.querySelector('h1').textContent='Your free trial has ended';
            gate.querySelector('p').textContent='Your saved plan is still here. Choose a paid plan to edit it again. You haven’t been charged.';
          }
          billing.then(b=>{if(deniedAt===epoch)b?.show(session,false)});
        }
        return;
      }
      if(family&&!['trial','founding'].includes(data.tier))return location.replace('app.html');
      if(data.owner!==user.id||!(beta?data.tier==='beta':['basic','plus','trial','founding'].includes(data.tier))||
        (data.tier==='trial'&&(!['trial','extended'].includes(data.trial?.state)||!Number.isFinite(Date.parse(data.trial.ends_at))))||
        !Number.isInteger(data.ttl)||data.ttl<1||data.ttl>60)throw Error('Invalid grant');
      if(tier&&tier!==data.tier){lock();return location.reload()}
      tier=data.tier;
      if(!academy&&!mounted){
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data.source));
        if(version!==epoch)return;
        if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==root.dataset.release)
          throw Error('Unexpected release');
        owner=user.id;
        mounted=mount(data.source);
      }
      if(!academy)await mounted;
      if(version===epoch)setupPreference(user);
      if(version!==epoch)return;
      if(!academy&&['trial','plus','founding'].includes(data.tier)){
        tools??=import('./trial-tools.mjs').then(m=>m.mountTools(data.tier));
        const update=await tools;
        if(version!==epoch)return;
        update(data.trial);
      }
      const remaining=data.ttl*1000-(performance.now()-start);
      if(remaining<=0||recovery())throw Error('Expired');
      clearTimeout(refresh);clearTimeout(expiry);
      expiry=setTimeout(()=>{lock();message('retry',true);if(tier==='trial'&&remaining<=5000)setTimeout(check,1100)},remaining);
      if(remaining>5000)refresh=setTimeout(check,Math.min(40000,remaining-2000));
      root.removeAttribute('data-locked');
      offerBank(session,version,false);
      billing?.then(async b=>{
        if(version!==epoch||!b)return;
        if(tier==='trial'){
          if(data.trial.checkout_open===false)await b.show(session,true);
        }else b.show(session,true);
      });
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
