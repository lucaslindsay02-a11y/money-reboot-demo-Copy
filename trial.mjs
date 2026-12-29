const base='https://abgkkvkcslezrmbqxbht.supabase.co';
const $=selector=>document.querySelector(selector);
const pending=new URLSearchParams(location.hash.slice(1));
const token=pending.get('activate');
const resume=location.search==='?resume';
if(location.hash||resume)history.replaceState(null,'',location.pathname);
// An email app may reuse the tab where the customer requested the link.
// Start a fresh form so the new link cannot inherit the first one's consent.
window.addEventListener('hashchange',()=>{
 if(!location.hash)return;
 activate.reset();
 location.reload();
});
const request=$('#request'),activate=$('#activate'),status=$('#status');
const reveal=$('#reveal');
const hint=$('#hint'),match=$('#match'),hintText=hint.textContent;
const initialTitle=$('#heading').textContent,initialDetail=$('#detail').textContent;
let lastRequest,retryTimer;
function stopRetryHint(){
 clearTimeout(retryTimer);
 if(status.dataset.retry){
  delete status.dataset.retry;
  status.textContent='';
 }
}
request.addEventListener('input',stopRetryHint);
function passwordHints(){
 if(!$('#pass'))return;
 const value=$('#pass').value,repeat=$('#confirm').value,needed=15-[...value].length;
 hint.textContent=!value?hintText:needed>0?
  'Add '+needed+' more character'+(needed===1?'':'s')+'.':'✓ At least 15 characters';
 hint.classList.toggle('complete',needed<=0);
 const same=value===repeat;
 match.textContent=!repeat?'':same?'✓ Passwords match':'Passwords don’t match yet.';
 match.classList.toggle('complete',same);
}
activate.addEventListener('input',passwordHints);
function clearRecipient(){
 stopRetryHint();
 lastRequest=null;
 $('#recipient').textContent='';
 $('#inbox').hidden=true;
}
function setVisibility(visible){
 if(reveal)reveal.checked=visible;
 for(const field of activate.querySelectorAll('#credentials input[autocomplete="new-password"]'))
  field.type=visible?'text':'password';
}
reveal?.addEventListener('change',()=>setVisibility(reveal.checked));
document.addEventListener('visibilitychange',()=>{if(document.hidden)setVisibility(false)});
window.addEventListener('pagehide',()=>{
 setVisibility(false);
 activate.reset();
 passwordHints();
 request.reset();
 if(!$('#inbox').hidden)$('#again').hidden=false;
 clearRecipient();
});
const publicKey='sb_publishable_S2CfoBSG7_9rk4n4CmGbNw_Y98b38FK';
const client=window.supabase.createClient(base,publicKey,
 {auth:{storageKey:'money-reboot-auth-v1',detectSessionInUrl:false}});
function show(title,copy,retry=false){
 document.body.setAttribute('data-setup','');
 $('#send').hidden=$('#offer').hidden=true;
 $('#standard').hidden=false;
 setVisibility(false);
 activate.reset();
 passwordHints();
 $('#heading').textContent=title;
 $('#detail').textContent=copy;
 $('#again').hidden=!retry;
 request.hidden=activate.hidden=true;
 status.textContent='';
 $('#heading').focus({preventScroll:true});
}
async function call(body){
 const r=await fetch(base+'/functions/v1/money-reboot-trial',{
  method:'POST',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
  headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(22000)});
 return r.json();
}
function submit(form,action){
 let busy=false;
 form.onsubmit=async e=>{
  e.preventDefault();
  if(busy||form.hidden||!form.reportValidity())return;
  const button=form.querySelector('button');
  busy=button.disabled=true;
  status.textContent='One moment…';
  try{await action()}catch{
   status.textContent='We couldn’t finish. Check your connection and try again, or request a new link.';
   $('#again').hidden=false;
  }finally{busy=button.disabled=false}
 };
}
submit(request,async()=>{
 stopRetryHint();
 const email=$('#email').value.trim();
 // The service silently deduplicates for two minutes. Allow a typo correction immediately.
 if(lastRequest?.email.toLowerCase()===email.toLowerCase()){
  const seconds=Math.ceil((lastRequest.retryAt-Date.now())/1000);
  if(seconds>0){
   status.dataset.retry='true';
   status.textContent='Check your inbox first. Allow two minutes between requests for this address.';
   retryTimer=setTimeout(()=>{
    if(!request.hidden)status.textContent='You can now request a new link.';
   },seconds*1000);
   return;
  }
 }
 const reply=await call({action:'request',email,website:$('#website').value,adult:$('#age').checked});
 if(reply.status==='requested'){
  request.reset();
  show('Check your inbox','Your trial starts when you finish setup.');
  lastRequest={email,retryAt:Date.now()+120000};
  const [name,domain]=email.split('@');
  $('#recipient').textContent=name.slice(0,1)+'•••'+(name.length>2?name.slice(-1):'')+'@'+domain;
  $('#inbox').hidden=false;
  window.scrollTo(0,0);
 }else if(reply.status==='invalid')status.textContent='Check your email address.';
 else if(reply.status==='limited')status.textContent='Too many requests. Please try again later.';
 else throw Error();
});
let bound;
submit(activate,async()=>{
 if(!$('#agree').checked)return;
 if(!resume){
  const password=$('#pass').value;
  passwordHints();
  if([...password].length<15||password!==$('#confirm').value){
   status.textContent='Use matching passwords of 15 characters or more.';
   $([...password].length<15?'#pass':'#confirm').focus();
   return;
  }
  if(!bound){
   if((await client.auth.getSession()).data.session)return show('Already signed in','Sign out of the other account, then reopen the email link.');
   const reply=await call({action:'activate',token});
   if(reply.status==='existing')return show('You have an account','Open Member sign in to log in or reset your password.');
   if(reply.status==='expired')return show('This link has expired','Request a fresh setup email. Each link works once.',true);
   if(reply.status!=='verify'||!reply.verification)throw Error();
   const verify=await client.auth.verifyOtp({type:'invite',token_hash:reply.verification});
   if(verify.error||!verify.data?.session||!verify.data.user?.email_confirmed_at)throw Error();
   bound=verify.data.user.id;
  }
  const session=(await client.auth.getSession()).data.session;
  if(!session||session.user.id!==bound)throw Error();
  const result=await fetch(base+'/auth/v1/user',{method:'PUT',credentials:'omit',redirect:'error',cache:'no-store',
    headers:{'content-type':'application/json',apikey:publicKey,Authorization:'Bearer '+session.access_token},
    body:JSON.stringify({password}),signal:AbortSignal.timeout(15000)});
  if(!result.ok||(await result.json()).id!==bound){status.textContent='Could not save this password. Try another unique passphrase or use Forgot password from Member sign in.';return}
  $('#pass').value=$('#confirm').value='';
  passwordHints();
 }
 const {data,error}=await client.rpc('mr_start_trial',{terms:'trial-2026-12-17'});
 if(error||!['trial','extended'].includes(data?.state))return show('Check your account','Open Member sign in to check your access. If needed, contact support.');
 location.replace('app.html');
});
if(pending.size||resume){
 if(!resume&&(pending.size!==1||!/^[a-f0-9]{64}$/.test(token||'')))show('Invalid setup link','Request a new email to continue.',true);
 else{
  show(resume?'Finish setup':'Choose your password','Your trial starts when you confirm below. No card required.');
  activate.hidden=false;
  if(resume)$('#credentials').remove();
 }
}else request.hidden=false;

// No campaign, email, setup token, or budget ever goes into a shared URL.
// Only the public, initial sign-up page may offer sharing or request pricing.
if(!pending.size&&!resume){
 const share=$('#share'), feedback=$('#shared');
 const url='https://mymoneyreboot.com/trial.html';
 $('#send').hidden=false;
 share.addEventListener('click',async()=>{
  feedback.textContent='';
  try{
   if(navigator.share){
    await navigator.share({title:'Money Reboot',text:'Could we fit $65 a month for soccer in the budget? Try this example.',url});
   }else{
    await navigator.clipboard.writeText(url);
    feedback.textContent='Link copied';
   }
  }catch(e){
   if(e?.name!=='AbortError')feedback.textContent=url;
  }
 });
 async function offer(){
  $('#offer').hidden=true;
  $('#standard').hidden=false;
  try{
   const res=await fetch(base+'/functions/v1/money-reboot-live-billing/offer',{
    credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6500)
   });
   if(!res.ok||(await res.json()).foundingAvailable!==true||request.hidden)return;
   $('#standard').hidden=true;
   $('#offer').hidden=false;
  }catch{/* The trial is independent of the paid offer. */}
 }
 $('#edit-email').addEventListener('click',()=>{
  if(!lastRequest||$('#inbox').hidden)return;
  show(initialTitle,initialDetail);
  $('#inbox').hidden=true;
  $('#recipient').textContent='';
  request.reset();
  request.hidden=false;
  $('#email').value=lastRequest.email;
  $('#email').focus();
  $('#email').select();
  offer();
 });
 offer();
 window.addEventListener('pageshow',e=>{if(e.persisted&&!request.hidden)offer()});
}else document.body.setAttribute('data-setup','');
