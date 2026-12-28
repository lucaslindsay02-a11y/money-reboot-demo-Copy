import {verifyKey} from './verify.mjs';
import {credentialStatus,amounts,checkout,config,ensure,inspect,offers,stopRenewal,origin,portal,preflight} from './checkout.mjs';
import {reconcile} from './reconcile.mjs';

const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type,apikey',
 'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Vary':'Origin'};
const reply=(status,data)=>Response.json(data,{status,headers:{...cors,'Cache-Control':'no-store'}});
const unavailable=()=>reply(503,{error:'Billing unavailable'});
async function bounded(req,max){
  ensure(req.body&&Number(req.headers.get('content-length')||0)<=max);
  const reader=req.body.getReader(),chunks=[];
  let size=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>max){await reader.cancel();throw Error('Oversize')}
    chunks.push(value);
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  return bytes;
}
export function handler({env,setup,catalog,consume,hasRoom=async()=>false}){
  // No per-user state is cached. Bound unauthenticated probes to one catalog
  // read per worker per minute. The independent sales switch is never cached.
  let settings,refreshAfter=0;
  // A boolean for the public trial page. No Stripe or account requests, no
  // reservations. The authenticated checkout still checks capacity independently.
  let room=Promise.resolve(false),roomRefresh=0;
  async function offerAvailable(){
    const c=config(env,await readSettings());
    if(!c?.sales||!c.plans.includes('founding'))return false;
    if(Date.now()>=roomRefresh){
      roomRefresh=Date.now()+20000;
      room=Promise.resolve().then(()=>hasRoom()).then(v=>v===true).catch(()=>false);
    }
    return room;
  }
  async function readSettings(){
    if(!settings||Date.now()>=refreshAfter){
      refreshAfter=Date.now()+60000;
      settings=Promise.resolve().then(catalog).catch(()=>null);
    }
    return settings;
  }
 return async req=>{
  const path=new URL(req.url).pathname;
  if(path.endsWith('/offer')){
    if(req.method!=='GET')return reply(405,{});
    if(req.headers.get('origin')!==origin)return reply(403,{});
    return reply(200,{foundingAvailable:await offerAvailable()});
  }
  if(path.endsWith('/verify-key')){
    const ticket=req.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/i)?.[1];
    if(req.method!=='POST'||!ticket||req.headers.has('origin'))return reply(403,{});
    try{
      if(await consume(ticket)!==true)return reply(403,{});
      const status=credentialStatus(env);
      const c=config(env,await readSettings());
      if(!c)return reply(200,{...status,configured:false});
      const checks=await verifyKey(setup(c).stripe,c);
      return reply(200,{...status,configured:true,checks});
    }catch{return unavailable()}
  }
  const webhook=path.endsWith('/webhook');
  if(req.method==='OPTIONS'&&!webhook)return new Response(null,{status:204,headers:cors});
  if(req.method!=='POST'&&!(req.method==='GET'&&!webhook))return reply(405,{});
  if(webhook&&!req.headers.has('stripe-signature'))return reply(400,{});
  if(!webhook&&req.method==='POST'&&req.headers.get('origin')!==origin)return reply(403,{});
  const c=config(env,await readSettings());
  if(req.method==='GET')return reply(200,{configured:!!c,salesConfigured:c?.sales===true});
  if(!c)return unavailable();
  try{
    const {db,stripe,parseEvent}=setup(c);
    if(webhook){
      let event;
      try{
        event=await parseEvent(await bounded(req,1024*1024),req.headers.get('stripe-signature'));
        ensure(Math.abs(Date.now()/1000-Number(req.headers.get('stripe-signature').match(/(?:^|,\s*)t=(\d+)/)?.[1]))<=300);
      }catch{return reply(400,{error:'Invalid webhook'})}
      await reconcile({stripe,db,c},event);
      return reply(200,{received:true});
    }
    const auth=req.headers.get('authorization')||'';
    let user;
    try{user=await db.authenticate(auth)}catch{return reply(401,{})}
    let body;
    try{body=JSON.parse(new TextDecoder().decode(await bounded(req,1024)))}catch{return reply(400,{})}
    const row=await db.load(user.id);
    const verify=async()=>{
      const current=await db.authenticate(auth);
      ensure(current.id===user.id&&current.email===user.email);
      if(body?.action==='checkout'){
        ensure(!await db.blocked(user.id,auth));
        // Only a verified, sale-ready service may end the prelaunch extension.
        await db.launch();
        const trial=await db.trial(auth);
        ensure(!trial||trial.state==='ended');
      }
    };
    const ctx={stripe,db,c,user,row,verify};
    if(body?.action==='stopFounding'&&body.confirm===true&&Object.keys(body).length===2)
      return reply(200,await stopRenewal(ctx));
    if(body?.action==='portal')return reply(200,await portal(ctx));
    if(body?.action==='status'){
      const manage=!!(row?.customer_id&&row?.subscription_id);
      if(manage&&row.plan==='founding'&&(await inspect(stripe,row,c)).state==='manage')
        return reply(200,{state:'manage',manage,founding:true});
      if(!c.sales||await db.blocked(user.id,auth))return reply(200,{state:'closed',manage});
      try{
        await preflight(stripe,c);
        const {state,plan}=await inspect(stripe,row,c);
        await verify();
        await db.launch();
        const trial=await db.trial(auth);
        if(trial&&trial.state!=='ended')return reply(200,{state:'closed',manage});
        if(state==='resume'&&!c.plans.includes(plan))return reply(200,{state:'closed',manage});
        return reply(200,{state,plan,manage,plans:await offers(ctx,state)});
      }catch{return reply(200,{state:'unavailable',manage})}
    }
    if(body?.action!=='checkout'||!Object.hasOwn(amounts,body.plan)||typeof body.plan!=='string'||
      body.cents!==amounts[body.plan]||body.currency!=='usd'||body.interval!=='month'||
      Object.keys(body).sort().join(',')!=='action,cents,currency,interval,plan')return reply(400,{});
    if(!c.sales||!c.plans.includes(body.plan)||await db.blocked(user.id,auth))return reply(403,{});
    const trial=await db.trial(auth);
    if(trial&&trial.state!=='ended')return reply(403,{});
    return reply(200,await checkout({...ctx,plan:body.plan}));
  }catch{
    // No keys, authorization headers, customer details or hosted URLs in logs.
    console.error(webhook?'Live subscription reconciliation failed':'Live billing operation failed');
    return unavailable();
  }
 };
}
