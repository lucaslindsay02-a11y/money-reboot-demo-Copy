import {handler} from './handler.mjs';
const project=Deno.env.get('SUPABASE_URL');
const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const mailer=Deno.env.get('WAITLIST_RESEND_API_KEY');
const post=(url,headers,body)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},
 body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)});
const auth={apikey:secret,authorization:'Bearer '+secret};
Deno.serve(handler({secret:mailer&&project&&secret,
 async step(op,args){
  const r=await post(project+'/rest/v1/rpc/mr_trial_mail',auth,{op,args});
  if(!r.ok)throw Error();
  return r.json();
 },
 async invite(email){
  const r=await post(project+'/auth/v1/admin/generate_link',auth,{type:'invite',email});
  const result=await r.json();
  if(!r.ok){
   if(['email_exists','user_already_exists'].includes(result.error_code))return null;
   throw Error();
  }
  if(result.email?.toLowerCase()!==email||result.email_confirmed_at||result.verification_type!=='invite')throw Error();
  return result.hashed_token;
 },
 async send(message){
  const r=await post('https://api.resend.com/emails',{authorization:'Bearer '+mailer},
   {from:'Money Reboot <no-reply@notify.mymoneyreboot.com>',...message});
  if(!r.ok||!(await r.json()).id)throw Error();
 }
}));
