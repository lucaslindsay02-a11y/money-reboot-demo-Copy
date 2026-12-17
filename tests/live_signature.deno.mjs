// Run with deno run --no-lock tests/live_signature.deno.mjs. No permissions.
// Exercise the actual entry point with a synthetic local secret and no network.
import {createHmac} from 'node:crypto';
const secret='whsec_'+crypto.randomUUID().replaceAll('-','');
const cfg={account:'acct_fake',portal:'bpc_fake',basic:{price:'price_1',product:'prod_1'},plus:{price:'price_2',product:'prod_2'}};
const vars={MONEY_REBOOT_LIVE_WEBHOOK_SECRET:secret,
  MONEY_REBOOT_LIVE_STRIPE_KEY:['rk','live',crypto.randomUUID().replaceAll('-','')].join('_'),
  SUPABASE_URL:'https://abgkkvkcslezrmbqxbht.supabase.co',SUPABASE_ANON_KEY:'fake',SUPABASE_SERVICE_ROLE_KEY:'fake'};
Deno.env.get=name=>vars[name];
globalThis.fetch=async url=>{
  if(url!==vars.SUPABASE_URL+'/rest/v1/money_reboot_live_catalog?limit=2')throw Error('Unexpected request');
  return Response.json([{account_id:cfg.account,portal_id:cfg.portal,basic_product:cfg.basic.product,
    basic_price:cfg.basic.price,plus_product:cfg.plus.product,plus_price:cfg.plus.price}]);
};
let handle;
Deno.serve=fn=>{handle=fn};
await import('../supabase/functions/money-reboot-live-billing/index.js');
const body=JSON.stringify({id:'evt_demo',object:'event',livemode:false,type:'invoice.paid'});
const now=Math.floor(Date.now()/1000);
for(const [timestamp,raw,status] of [[now,body,200],[now,body+' ',400],[now-360,body,400],[now+360,body,400]]){
 const digest=createHmac('sha256',secret).update(timestamp+'.'+body).digest('hex');
 const req=new Request('https://test.invalid/webhook',{method:'POST',body:raw,headers:{'stripe-signature':'t='+timestamp+',v1='+digest}});
 const res=await handle(req);
 if(res.status!==status)throw Error('Expected '+status+', got '+res.status);
}
console.log('Stripe SDK signed fixture, altered body, stale and future signatures passed');
