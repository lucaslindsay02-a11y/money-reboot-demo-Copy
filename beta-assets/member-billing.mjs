// Never grant editor access from URL parameters, checkout status or a payment
// redirect. The workspace RPC owns access. A return URL only changes the copy.
const endpoint='https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-live-billing';
const origin='https://mymoneyreboot.com';
const plans=[['founding','Plus + Family',299],['basic','Basic',699],['plus','Plus',1199]];
// Stripe returns either a path token or a session secret in the query.
// Never log these URLs or attach them to error messages.
function isBillingPortal(url){
  if(url.origin!=='https://billing.stripe.com'||url.username||url.password)return false;
  if(/^\/p\/session\/[^/]+$/.test(url.pathname))return true;
  const secrets=url.searchParams.getAll('secret');
  return url.pathname==='/p/session'&&secrets.length===1&&secrets[0].trim().length>0;
}

export function connectBilling(client,gate,panel){
  let version=0,bound=null,timer,attempts=0;
  const title=gate.querySelector('h1'),copy=gate.querySelector('p');
  const result=new URLSearchParams(location.search).get('billing');
  const account=document.createElement('button');
  account.id='member-manage';account.type='button';account.textContent='Manage billing';
  const stop=document.createElement('button');
  stop.type='button';stop.id='member-stop';
  function clear(){
    version++;
    clearTimeout(timer);
    bound=null;
    panel.replaceChildren();
    account.remove();stop.remove();
  }
  async function show(session,active){
    if(bound===session.access_token&&active&&account.isConnected)return;
    clear();
    bound=session.access_token;
    const current=version;
    async function check(){
      const {data,error}=await client.auth.getSession();
      if(error||current!==version||data?.session?.access_token!==session.access_token||
        data?.session?.user?.id!==session.user.id||window.moneyRebootRecoveryPending?.()||
        document.documentElement.hasAttribute('data-locked')===active)throw Error('Session changed');
    }
    async function call(body){
      await check();
      const res=await fetch(endpoint,{method:'POST',cache:'no-store',credentials:'omit',redirect:'error',
        headers:{'content-type':'application/json',Authorization:'Bearer '+session.access_token},
        body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
      if(!res.ok)throw Error('Unable to verify billing');
      const payload=await res.json();
      await check();
      return payload;
    }
    let busy=false;
    async function open(body){
      if(busy)return;
      busy=true;
      const buttons=[account,...panel.querySelectorAll('button')];
      buttons.forEach(btn=>btn.disabled=true);
      try{
        const reply=await call(body);
        const url=new URL(reply.url);
        const safe=body.action==='portal'?isBillingPortal(url):
          url.origin==='https://checkout.stripe.com'&&/^\/[cg]\/pay\/cs_live_[a-zA-Z0-9]+$/.test(url.pathname);
        if(!safe||url.username||url.password)throw Error('Destination unavailable');
        await check();
        location.assign(url.href);
      }catch{
        if(current!==version)return;
        busy=false;
        buttons.forEach(btn=>btn.disabled=false);
        if(active)account.textContent='Billing unavailable · Retry';
        else copy.textContent='We couldn’t open Stripe. Check your subscription status before trying again.';
      }
    }
    try{
      if(location.origin!==origin)return;
      const info=await call({action:'status'});
      if(info.manage===true){
        account.disabled=false;
        account.textContent='Manage billing';
        account.onclick=()=>open({action:'portal'});
        (active?document.getElementById('mr-top-account-actions'):panel)?.append(account);
      }
      if(info.manage===true&&info.founding===true){
        stop.textContent='Cancel Plus + Family';stop.disabled=false;
        stop.onclick=async()=>{
          if(busy||!window.confirm('Stop monthly renewals? You keep access through the paid month. The founding offer cannot be used again.'))return;
          busy=true;stop.disabled=true;
          try{
            const {endsAt}=await call({action:'stopFounding',confirm:true});
            if(!Number.isSafeInteger(endsAt))throw Error('Missing end date');
            stop.textContent='Ends '+new Date(endsAt*1000).toLocaleDateString()+' · No renewal';
          }catch{
            if(version===current){stop.disabled=false;stop.textContent='Check billing or retry cancellation'}
          }finally{busy=false}
        };
        account.after(stop);
      }
      if(active||info.state==='closed')return;
      if(info.state==='manage'||info.state==='pending'||result==='success'&&info.state!=='new'){
        title.textContent='Check your subscription';
        copy.textContent=info.state==='manage'?'Check your payment method or cancel in Stripe. If you just paid, give us a moment to verify your payment.':
          'We’re waiting for Stripe to confirm your subscription. Check again in a moment.';
        if(result==='success'&&attempts++<4)timer=setTimeout(()=>gate.querySelector('button')?.click(),6000);
        return;
      }
      if(!['new','resume'].includes(info.state))throw Error('Billing unavailable');
      const offered=plans.filter(([plan])=>Array.isArray(info.plans)&&info.plans.includes(plan));
      const choices=offered.filter(([plan])=>info.state==='new'||info.plan===plan);
      if(!choices.length)throw Error('No plan available');
      const basicOnly=offered.length===1&&offered[0][0]==='basic';
      title.textContent=info.state==='resume'?'Finish checkout':basicOnly?'Basic membership':'Choose a monthly plan';
      copy.textContent=(basicOnly?'Organize transactions, budgets, bills, debts and goals. ':'')+
        'Renews monthly until canceled. Applicable tax is shown in Stripe before you pay. You can cancel in Manage billing before renewal.';
      if(choices.some(([p])=>p==='founding')){
        title.textContent=info.state==='resume'?'Finish checkout':'Founding family offer';
        copy.textContent='Plus + Family includes manual budgeting, payoff tools and Family Academy. The first 100 families pay $2.99 a month plus tax for up to 12 payments. Billing stops after one year. Cancel before renewal. '+(choices.length>1?'Basic is separate and renews monthly until canceled. ':'')+'Stripe shows any tax before you pay.';
      }
      for(const [plan,label,cents] of choices){
        const btn=document.createElement('button');
        btn.type='button';
        btn.textContent=(info.state==='resume'?'Resume ':'')+label+' · $'+(cents/100).toFixed(2)+'/month';
        btn.onclick=()=>open({action:'checkout',plan,cents,currency:'usd',interval:'month'});
        panel.append(btn);
      }
      if(offered.length<2||choices.length<2)return;
      const compare=document.createElement('a');
      compare.href=offered.some(([p])=>p==='founding')?'welcome.html#pricing':'index.html#plus';compare.textContent='Compare plans';
      panel.append(compare);
    }catch{
      if(current!==version||active)return;
      copy.textContent='New subscriptions are currently unavailable. If you already paid, check again before starting a new subscription.';
    }
  }
  return {clear,show};
}
