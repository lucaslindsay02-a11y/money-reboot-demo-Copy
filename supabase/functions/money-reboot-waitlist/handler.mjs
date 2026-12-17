const site='https://mymoneyreboot.com';
const origins=[site,'https://www.mymoneyreboot.com','https://money-reboot-demo.onrender.com'];
const encoder=new TextEncoder();
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
const hash=async s=>encode(await digest(s));
const sources={facebook:'facebook',fb:'facebook',instagram:'instagram',ig:'instagram',direct:'direct'};

export function makeHandler({secret,mailer,step,send}){
  // Domain-separated key for authenticated, opaque email links. No address in a URL or request log.
  const key=digest('mr-waitlist-links-v1:'+secret).then(raw=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']));
  async function seal(action,email){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(action)},await key,encoder.encode(email));
    return encode([...iv,...new Uint8Array(body)]);
  }
  async function open(action,token){
    const bytes=decode(token);
    const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:encoder.encode(action)},await key,bytes.slice(12));
    return new TextDecoder().decode(clear);
  }
  const recipient=email=>hash('mr-waitlist-email:'+secret+':'+email);
  const fingerprint=hash('mr-waitlist-sender:'+mailer);
  async function ready(){
    if(!secret||!mailer)return false;
    const args={key:await fingerprint};
    const status=await step('check',args);
    if(status!=='test')return status==='ready';
    // Only a provider-owned sink receives this probe, once per configured key.
    await send({to:'delivered@resend.dev',subject:'Money Reboot waitlist delivery check',text:'Sender verification. No subscriber data.'});
    return await step('verified',args)==='ready';
  }
  return async function handle(req){
    const origin=req.headers.get('origin');
    const headers={'Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Methods':'POST, GET, OPTIONS','Access-Control-Allow-Headers':'content-type'};
    const reply=(status,code=200)=>Response.json({status},{headers,status:code});
    if(!origins.includes(origin))return reply('forbidden',403);
    headers['Access-Control-Allow-Origin']=origin;
    if(req.method==='OPTIONS')return new Response(null,{headers,status:204});
    try{
      if(req.method==='GET')return reply(await ready()?'ready':'paused');
      if(req.method!=='POST'||req.headers.get('content-type')?.split(';')[0]!=='application/json')return reply('invalid',400);
      const size=Number(req.headers.get('content-length'));
      if(!size||size>2048)return reply('invalid',413);
      const body=await req.json().catch(()=>null);
      if(!body||!secret)return reply('invalid',400);
      const {action,token}=body;
      if(action==='confirm'||action==='remove'){
        if(typeof token!=='string'||!/^[-_A-Za-z0-9]{40,420}$/.test(token))return reply('expired',400);
        let email;
        try{email=await open(action,token)}catch{return reply('expired',400)}
        return reply(await step(action,{email,recipient:await recipient(email),[action]:await hash(token)}));
      }
      if(action!=='join'||body.consent!==true||typeof body.email!=='string')return reply('invalid',400);
      if(body.website)return reply('requested');
      const email=body.email.toLowerCase().trim();
      if(email.length>254||email.split('@')[0].length>64||email.includes('..')||!(/^[a-z0-9_%+'-]+(?:\.[a-z0-9_%+'-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(email)))return reply('invalid',400);
      if(!await ready())return reply('paused',503);
      const source=Object.hasOwn(sources,body.source)?sources[body.source]:'other';
      const ip=req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()||'unknown';
      const confirm=await seal('confirm',email),remove=await seal('remove',email);
      const status=await step('reserve',{key:await fingerprint,recipient:await recipient(email),ip:await hash('mr-waitlist-ip:'+secret+':'+ip),source,
        confirm:await hash(confirm),remove:await hash(remove)});
      if(status==='limited')return reply('limited',429);
      if(status==='duplicate')return reply('requested');
      if(status!=='send')return reply('paused',503);
      const url=site+'/waitlist.html#confirm='+confirm;
      const leave=site+'/waitlist.html#remove='+remove;
      const guide=site+'/payday-checklist.html';
      await send({to:email,subject:'Welcome to Money Reboot — confirm your waitlist spot',
        text:`Confirm your email within 24 hours to get a Money Reboot launch notification.\n${url}\n\nYour free payday checklist\n${guide}\n\nIf you didn't request this, ignore it. Unsubscribe and delete your waitlist entry\n${leave}`,
        html:`<div style="background:#071910;color:#fff;padding:28px;font:17px/1.55 Arial,sans-serif"><div style="max-width:490px;margin:auto"><b style="color:#6af1ac">Money Reboot</b><h1 style="font-size:28px">Welcome to Money Reboot.</h1><p>Confirm your email within 24 hours and we’ll let you know when early access opens.</p><p><a style="display:inline-block;background:#67efae;color:#092317;padding:14px 20px;border-radius:10px;font-weight:bold" href="${url}">Confirm my email</a></p><p>For your next payday, try the <a style="color:#76efb2" href="${guide}">free printable checklist</a>. It’s yours either way.</p><p style="font-size:14px">If you didn’t request this, you can ignore it. We’ll never ask for bank details by email.</p><a style="color:#bbe5cf;font-size:14px" href="${leave}">Unsubscribe and delete my waitlist entry</a></div></div>`});
      return reply('requested');
    }catch{return reply('unavailable',503)}
  }
}
