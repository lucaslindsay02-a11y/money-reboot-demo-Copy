import Stripe from 'npm:stripe@23.3.0';
import {handler} from './handler.mjs';
import {database} from './store.mjs';
const env=name=>Deno.env.get(name);
Deno.serve(handler({env,hasRoom:()=>database(env).hasRoom(),consume:ticket=>database(env).consume(ticket),catalog:()=>database(env).catalog(),setup(c){
  const stripe=new Stripe(c.key,{apiVersion:'2026-11-18.endive',
    httpClient:Stripe.createFetchHttpClient(),timeout:10000,maxNetworkRetries:1});
  return {stripe,db:database(env),parseEvent:(bytes,signature)=>
    stripe.webhooks.constructEventAsync(bytes,signature,c.secret,300,Stripe.createSubtleCryptoProvider())};
}}));
