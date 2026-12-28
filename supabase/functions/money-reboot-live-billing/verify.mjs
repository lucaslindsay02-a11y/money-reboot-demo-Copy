// No caller-controlled Stripe arguments. This operation has no customer or
// checkout side effects. Never return account objects or raw provider errors.
import {priceMatches,webhookUrl,eventVersion,events} from './checkout.mjs';

async function result(read){
  try{return (await read())===true?'ok':'mismatch'}
  catch(e){
    if(e?.statusCode===403)return 'permission';
    if(e?.statusCode===401)return 'authentication';
    if(e?.statusCode===404)return 'missing';
    return 'unavailable';
  }
}

export async function verifyKey(stripe,c){
  const merchant=await result(async()=>(await stripe.accounts.retrieve(null)).id===c.account);
  if(merchant!=='ok')return {merchant};
  // Only ask for data from the first minute of 1970. Stripe didn't exist
  // then. This checks scope access without fetching any customer records.
  const empty=resource=>async()=>{
    const page=await resource.list({created:{lt:60},limit:1});
    return page.data?.length===0&&page.has_more===false;
  };
  const price=tier=>async()=>{
    const p=await stripe.prices.retrieve(c[tier].price,{expand:['product']});
    return priceMatches(p,c,tier)&&p.active===true&&p.product?.livemode===true&&p.product.active===true;
  };
  const checks={
    basic:price('basic'),plus:price('plus'),...(c.founding?.price?{founding:price('founding')}:{}),
    portal:async()=>{
      const p=await stripe.billingPortal.configurations.retrieve(c.portal);
      return p.livemode===true&&p.id===c.portal&&p.active===true;
    },
    webhook:async()=>{
      const w=await stripe.webhookEndpoints.retrieve(c.endpoint);
      return w.id===c.endpoint&&w.livemode===true&&w.url===webhookUrl&&w.api_version===eventVersion&&
        [...events].every(type=>w.enabled_events.includes(type));
    },
    taxSettings:async()=>(await stripe.tax.settings.retrieve()).livemode===true,
    taxRegistrations:async()=>Array.isArray((await stripe.tax.registrations.list({limit:1})).data),
    checkout:empty(stripe.checkout.sessions),subscriptions:empty(stripe.subscriptions),
    invoices:empty(stripe.invoicePayments),charges:empty(stripe.charges),disputes:empty(stripe.disputes),
    warnings:empty(stripe.radar.earlyFraudWarnings)
  };
  const out={merchant};
  const names=Object.keys(checks);
  for(let i=0;i<names.length;i+=3){
    await Promise.all(names.slice(i,i+3).map(async name=>{out[name]=await result(checks[name])}));
  }
  return out;
}
