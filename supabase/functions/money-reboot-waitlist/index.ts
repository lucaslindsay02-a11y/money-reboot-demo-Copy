import {makeHandler} from "./handler.mjs";
const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
const mailer=Deno.env.get('WAITLIST_RESEND_API_KEY')||'';
const rpc=Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/mr_waitlist_step';
Deno.serve(makeHandler({secret,mailer,
  async step(op:string,args:Record<string,string>){
    const result=await fetch(rpc,{method:'POST',headers:{apikey:secret,authorization:'Bearer '+secret,'content-type':'application/json'},
      body:JSON.stringify({op,args}),signal:AbortSignal.timeout(6000)});
    if(!result.ok)throw Error('Waitlist storage unavailable');
    return result.json();
  },
  async send(message:Record<string,string>){
    const result=await fetch('https://api.resend.com/emails',{method:'POST',
      headers:{authorization:'Bearer '+mailer,'content-type':'application/json'},
      body:JSON.stringify({from:'Money Reboot <no-reply@notify.mymoneyreboot.com>',...message}),signal:AbortSignal.timeout(8000)});
    if(!result.ok||!(await result.json()).id)throw Error('Delivery not accepted');
  }
}));
