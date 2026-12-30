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
let lastRequest,retryTimer,resendTimer;
const resend=$('#resend'), edit=$('#edit-email');
function updateResend(){
 clearTimeout(resendTimer);
 if(!lastRequest||$('#inbox').hidden)return;
 const seconds=Math.max(0,Math.ceil((lastRequest.retryAt-Date.now())/1000));
 resend.disabled=seconds>0;
 resend.textContent=seconds?'Resend in '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Send another setup email';
 if(seconds)resendTimer=setTimeout(updateResend,1000);
}
// The timer updates the button only. Sending always takes a separate tap.
resend.addEventListener('click',async()=>{
 const previous=lastRequest;
 if(!previous||resend.disabled||$('#inbox').hidden||Date.now()<previous.retryAt)return;
 resend.disabled=edit.disabled=true;
 clearTimeout(resendTimer);
 status.textContent='Requesting another email…';
 try{
  const reply=await call({action:'request',email:previous.email,website:previous.website,adult:previous.adult});
  if(lastRequest!==previous)return;
  if(reply.status==='requested'){
   status.textContent='New email requested. Use the most recent link.';
  }else if(reply.status==='limited'){
   status.textContent='Please wait before trying again. Check spam or contact support.';
  }else throw Error();
 }catch{
  if(lastRequest===previous)status.textContent='We couldn’t confirm the request. Check your inbox before trying again.';
 }finally{
  edit.disabled=false;
  if(lastRequest===previous){
   previous.retryAt=Date.now()+120000;
   updateResend();
  }
 }
});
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
 clearTimeout(resendTimer);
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
 const website=$('#website').value,adult=$('#age').checked;
 const reply=await call({action:'request',email,website,adult});
 if(reply.status==='requested'){
  request.reset();
  show('Check your inbox','Your trial starts when you finish setup.');
  lastRequest={email,website,adult,retryAt:Date.now()+120000};
  const [name,domain]=email.split('@');
  $('#recipient').textContent=name.slice(0,1)+'•••'+(name.length>2?name.slice(-1):'')+'@'+domain;
  $('#inbox').hidden=false;
  updateResend();
  window.scrollTo(0,0);
 }else if(reply.status==='invalid')status.textContent='Check your email address.';
 else if(reply.status==='limited')status.textContent='Too many requests. Please try again later.';
 else if(reply.status==='paused')status.textContent='New trials are paused. Please try again later.';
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
   if(reply.status==='expired')return show('This link has expired','Open the newest email, or request a new link. If you already set a password, use Member sign in.',true);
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
  show(resume?'Finish setup':'Choose your password','Last step before you pick a money goal. No card needed.');
  activate.hidden=false;
  if(resume)$('#credentials').remove();
 }
}else request.hidden=false;

// No campaign, email, setup token, or budget ever goes into a shared URL.
// Only the public, initial sign-up page may offer sharing or request pricing.
if(!pending.size&&!resume){
 const share=$('#share'), feedback=$('#shared');
 // Only a predefined story can be shared. Never copy the current query or fragment.
 const page='https://mymoneyreboot.com/trial.html';
 const swap=$('#swap-example'),payday=$('#payday');
 const intro=$('#intro'),emphasis=intro.querySelector('em');
 const title=intro.firstChild.textContent,ending=emphasis.textContent,defaultLead=$('.lead').textContent;
 function selectStory(usePayday){
  payday.hidden=!usePayday;
  $('.example').hidden=usePayday;
  intro.firstChild.textContent=usePayday?'Which cart ':title;
  emphasis.textContent=usePayday?'fits?':ending;
  $('.lead').textContent=usePayday?'One of you is at the pump. The other is in the checkout line. Tap a grocery total to see what’s left.':defaultLead;
  $('#detail').textContent=usePayday?'Try “Spend less” with your own numbers. No card or automatic charges.':initialDetail;
  swap.textContent=usePayday?'See the soccer example':'Try the grocery example';
  feedback.textContent='';
 }
 swap.hidden=false;
 selectStory(new URLSearchParams(location.search).get('example')==='payday');
 swap.addEventListener('click',()=>{
  selectStory(payday.hidden);
  $('#intro').focus();
  $('#intro').scrollIntoView({block:'start'});
 });
 for(const choice of payday.querySelectorAll('[data-cost]')){
  choice.addEventListener('click',()=>{
   const cost=Number(choice.dataset.cost),left=120-40-cost;
   for(const other of payday.querySelectorAll('[data-cost]'))
    other.setAttribute('aria-pressed',String(other===choice));
   $('#sum').textContent='$120 − $40 − $'+cost;
   $('#left').toggleAttribute('data-short',left<0);
   $('#left').textContent='$'+Math.abs(left)+(left<0?' short':' left');
  });
 }

 $('#send').hidden=false;
 share.addEventListener('click',async()=>{
  feedback.textContent='';
  const url=payday.hidden?page:page+'?example=payday';
  const text=payday.hidden?'Could we fit $65 a month for soccer in the budget? Try this example.':'$120 until Friday. We need $40 for gas. Which grocery cart would you pick?';
  try{
   if(navigator.share){
    await navigator.share({title:'Money Reboot',text,url});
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
 edit.addEventListener('click',()=>{
  if(!lastRequest||$('#inbox').hidden)return;
  clearTimeout(resendTimer);
  show(initialTitle,initialDetail);
  selectStory(!payday.hidden);
  $('#inbox').hidden=true;
  $('#recipient').textContent='';
  request.reset();
  document.body.removeAttribute('data-setup');
  $('#send').hidden=false;
  request.hidden=false;
  $('#email').value=lastRequest.email;
  $('#email').focus();
  $('#email').select();
  offer();
 });
 offer();
 window.addEventListener('pageshow',e=>{if(e.persisted&&!request.hidden)offer()});
}else document.body.setAttribute('data-setup','');
