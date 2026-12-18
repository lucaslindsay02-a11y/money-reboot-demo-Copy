const origin='https://mymoneyreboot.com';
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const hash=async value=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
export function handler({step,send,invite,secret}){
 return async req=>{
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'content-type',
   'access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store','referrer-policy':'no-referrer'};
  const reply=(status,code=200,extra={})=>Response.json({status,...extra},{status:code,headers});
  if(req.headers.get('origin')!==origin)return reply('forbidden',403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  try{
   if(!secret)return reply('paused',503);
   if(req.method==='GET')return reply(await step('ready',{}));
   if(req.method!=='POST'||req.headers.get('content-type')?.split(';')[0]!=='application/json')return reply('invalid',400);
   const size=Number(req.headers.get('content-length'));
   if(!(size>0&&size<=1200))return reply('invalid',413);
   const body=await req.json().catch(()=>null);
   if(body?.action==='activate'){
    // Only an unused email capability can reach the Auth admin invitation API.
    if(typeof body.token!=='string'||!/^[0-9a-f]{64}$/.test(body.token))return reply('expired',400);
    const email=await step('consume',{hash:await hash(body.token)});
    if(typeof email!=='string'||!email.includes('@'))return reply('expired',400);
    const verification=await invite(email);
    if(!verification)return reply('existing');
    if(!/^[a-f0-9]{40,128}$/i.test(verification))throw Error();
    return reply('verify',200,{verification});
   }
   if(body?.action!=='request'||body.adult!==true||typeof body.email!=='string')return reply('invalid',400);
   if(body.website)return reply('requested');
   const email=body.email.toLowerCase().trim();
   if(email.length>254||email.split('@')[0].length>64||!/^[a-z0-9_%+'-]+(?:\.[a-z0-9_%+'-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(email))return reply('invalid',400);
   const token=hex(crypto.getRandomValues(new Uint8Array(32)));
   const ip=req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()||'unknown';
   const reserved=await step('request',{email,hash:await hash(token),recipient:await hash(secret+':trial-email:'+email),network:await hash(secret+':trial-net:'+ip)});
   if(reserved==='duplicate')return reply('requested');
   if(reserved==='limited')return reply('limited',429);
   if(reserved!=='send')return reply('paused',503);
   const url=origin+'/trial.html#activate='+token;
   await send({to:email,subject:'Start your free Money Reboot trial',text:'Use this private link within 30 minutes to set your password and start your Plus + Family trial. No card required. You will only pay if you choose a subscription.\n\n'+url+'\n\nIf you didn’t request this, ignore this email. Never share your link or password.',
    html:'<div style="max-width:500px;margin:auto;background:#0d211a;color:#effff7;padding:32px;font:16px/1.55 Arial,sans-serif"><b style="color:#69efac">Money Reboot</b><h1 style="font-size:26px">Your free trial is ready</h1><p>Set a password to try Plus and Family for at least 14 days. No card required. You’ll only pay if you choose a subscription.</p><p><a style="display:inline-block;padding:14px 20px;border-radius:9px;background:#69efac;color:#07140f;text-decoration:none;font-weight:bold" href="'+url+'">Set up my account</a></p><p>This link is private and expires in 30 minutes. If you didn’t request it, you can ignore this message. Never share your link or password.</p></div>'});
   return reply('requested');
  }catch{return reply('unavailable',503)}
 };
}
