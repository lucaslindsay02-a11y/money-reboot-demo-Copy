// No persisted session, automatic exchange, analytics or external scripts.
const params=new URLSearchParams(location.hash.slice(1));
history.replaceState(null,'',location.pathname);
const hash=params.get('invite');
const form=document.querySelector('form');
const notice=document.querySelector('#notice');
const [email,password,confirmation,button]=form.elements;
if(params.size===1&&/^[a-f0-9]{40,128}$/i.test(hash||'')&&window.supabase){
 const {auth}=window.supabase.createClient('https://abgkkvkcslezrmbqxbht.supabase.co',
  'sb_publishable_S2CfoBSG7_9rk4n4CmGbNw_Y98b38FK',
  {auth:{storageKey:'mr-activation',detectSessionInUrl:false,persistSession:false,autoRefreshToken:false}});
 form.hidden=false;notice.textContent='';
 let verified;
 form.onsubmit=async event=>{
  event.preventDefault();
  if(button.disabled)return;
  const secret=password.value;
  if([...secret].length<15||secret!==confirmation.value){notice.textContent='Use matching passwords of at least 15 characters.';return;}
  button.disabled=true;notice.textContent='Checking invitation…';
  try{
   if(!verified){
    const {data,error}=await auth.verifyOtp({type:'invite',token_hash:hash});
    if(error||!data?.session||!data.user?.email)throw Error();
    verified=data.user;
   }
   if(verified.email.toLowerCase()!==email.value.trim().toLowerCase()){
    notice.textContent='Use the email address that received this invitation.';return;
   }
   const result=await auth.updateUser({password:secret});
   if(result.error||result.data?.user?.id!==verified.id){
    notice.textContent='Could not set your password. Try another unique passphrase before leaving this page.';return;
   }
   await auth.signOut({scope:'local'}).catch(()=>{});
   form.reset();form.hidden=true;
   notice.textContent='Account ready. Open the beta and log in with your new password.';
  }catch{notice.textContent='Could not activate this invitation. Retry or request a fresh invitation.';}
  finally{button.disabled=false;}
 };
}
