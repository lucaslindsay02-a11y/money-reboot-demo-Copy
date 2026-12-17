import {amounts,checkout,config,ensure,inspect,origin,portal,preflight} from './checkout.mjs';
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
export function handler({env,setup,catalog}){
  // No per-user state is cached. Bound unauthenticated probes to one catalog
  // read per worker per minute. The independent sales switch is never cached.
  let settings,refreshAfter=0;
  async function readSettings(){
    if(!settings||Date.now()>=refreshAfter){
      refreshAfter=Date.now()+60000;
      settings=Promise.resolve().then(catalog).catch(()=>null);
    }
    return settings;
  }
 return async req=>{
  const webhook=new URL(req.url).pathname.endsWith('/webhook');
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
      if(body?.action==='checkout')ensure(!await db.blocked(user.id,auth));
    };
    const ctx={stripe,db,c,user,row,verify};
    if(body?.action==='portal')return reply(200,await portal(ctx));
    if(body?.action==='status'){
      const manage=!!(row?.customer_id&&row?.subscription_id);
      if(!c.sales||await db.blocked(user.id,auth))return reply(200,{state:'closed',manage});
      try{
        await preflight(stripe,c);
        const {state,plan}=await inspect(stripe,row,c);
        await verify();
        return reply(200,{state,plan,manage});
      }catch{return reply(200,{state:'unavailable',manage})}
    }
    if(body?.action!=='checkout'||!Object.hasOwn(amounts,body.plan)||typeof body.plan!=='string'||
      body.cents!==amounts[body.plan]||body.currency!=='usd'||body.interval!=='month'||
      Object.keys(body).sort().join(',')!=='action,cents,currency,interval,plan')return reply(400,{});
    if(!c.sales||await db.blocked(user.id,auth))return reply(403,{});
    return reply(200,await checkout({...ctx,plan:body.plan}));
  }catch{
    // No keys, authorization headers, customer details or hosted URLs in logs.
    console.error(webhook?'Live subscription reconciliation failed':'Live billing operation failed');
    return unavailable();
  }
 };
}
