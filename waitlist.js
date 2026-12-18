(()=>{
  const endpoint='https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-waitlist';
  const $=s=>document.querySelector(s);
  const form=$('form'),action=$('#act'),notice=$('#notice'),again=$('#again');
  // A second email link may open in the same browser tab.
  window.addEventListener('hashchange',()=>{if(location.hash)location.reload()});
  const params=new URLSearchParams(location.hash.slice(1));
  const op=params.has('remove')?'remove':params.has('confirm')?'confirm':null;
  const token=params.get(op);
  if(location.hash)history.replaceState(null,'',location.pathname);
  let busy=false;
  function show(title,copy){
    $('#headline').textContent=title;
    $('#intro').textContent=copy;
    form.hidden=action.hidden=again.hidden=true;
    notice.textContent='';
  }
  async function request(payload){
    const response=await fetch(endpoint,{method:payload?'POST':'GET',
      headers:payload?{'Content-Type':'application/json'}:{},body:payload?JSON.stringify(payload):undefined,
      credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(18000)});
    const {status}=await response.json();
    if(!response.ok&&!['invalid','expired','limited','paused'].includes(status))throw Error();
    return status;
  }
  function paused(){
    show('A plan for your next paycheck.','Waitlist signups are paused. You can still view the fictional tour or use the free printable worksheet.');
  }
  async function submit(payload){
    if(busy)return;
    busy=true;notice.textContent='';
    action.disabled=$('form button').disabled=true;
    try{
      switch(await request(payload)){
        case 'requested':
          form.reset();
          show('Check your inbox.','Use the link in the Money Reboot email within 24 hours. If you requested one recently, check that message and your junk folder. Allow 10 minutes before requesting another.');
          again.hidden=false;break;
        case 'confirmed':
          show('You’re on the list.','We’ll email you when early access opens. Keep your welcome email to unsubscribe or delete your entry.');break;
        case 'removed':
          show('You’re off the list.','Your waitlist entry has been deleted. This leaves any beta account unchanged.');break;
        case 'expired':
          show('This link is no longer valid.','Request another email to confirm or remove your waitlist entry.');again.hidden=false;break;
        case 'paused': paused();break;
        case 'invalid': notice.textContent='Check the email address and consent box.';break;
        case 'limited': notice.textContent='Too many requests. Please try again later.';break;
        default: throw Error();
      }
    }catch{notice.textContent='We couldn’t verify that request. Please try again.'}
    finally{busy=false;action.disabled=$('form button').disabled=false}
  }
  if(op){
    $('#trial-invite').hidden=true;
    if(op==='confirm')show('Confirm your spot.','Join the Money Reboot waitlist to hear when early access opens.');
    else show('Leave the waitlist?','This deletes your waitlist entry and stops early access emails. Your beta account stays unchanged.');
    action.textContent=op==='remove'?'Unsubscribe and delete my entry':'Confirm my email';
    action.hidden=false;
    action.onclick=()=>submit({action:op,token});
  }else{
    // Preserve the script-free printable guide. Only accept its same-site channel tag.
    let previous=null;
    try{if(document.referrer)previous=new URL(document.referrer)}catch{/* Ignore malformed referrers. */}
    const guide=previous?.origin===location.origin && previous.pathname==='/payday-checklist.html';
    const src=(new URLSearchParams(location.search).get('utm_source')||
      (guide && previous.searchParams.get('utm_source'))||'direct').toLowerCase();
    const source=['instagram','ig','facebook','fb','direct'].includes(src)?src:'other';
    // Resending a confirmation must preserve its allowlisted acquisition channel.
    // Never carry arbitrary campaign strings, email addresses, or link capabilities.
    if(source!=='direct')again.href='waitlist.html?utm_source='+encodeURIComponent(source);
    form.onsubmit=e=>{
      e.preventDefault();
      submit({action:'join',email:$('#email').value,consent:$('#consent').checked,website:$('#website').value,source});
    };
    request().then(status=>{
      if(status!=='ready')return paused();
      $('#intro').textContent='Join the free waitlist for one email when paid plans open. No card or bank login needed.';
      form.hidden=false;
    }).catch(paused);
  }
})();
