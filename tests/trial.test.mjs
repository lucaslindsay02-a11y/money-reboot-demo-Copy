import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handler} from '../supabase/functions/money-reboot-trial/handler.mjs';
import {payoff,momentum,goalPayment} from '../beta-assets/plus-math.mjs';
const origin='https://mymoneyreboot.com';
const email='participant@example.org';
function mock(){
 const calls=[],requests=new Map();
 const run=handler({secret:'test',async send(data){calls.push(['send',data])},
  async invite(value){assert.equal(value,email);calls.push(['invite']);return 'a'.repeat(56)},
  async step(op,args){
   if(op==='request'){requests.set(args.hash,args.email);return 'send'}
   if(op==='consume'){const result=requests.get(args.hash);requests.delete(args.hash);return result||'expired'}
   return 'paused';
  }});
 const request=(data,caller=origin)=>{
  const body=JSON.stringify(data);
  return run(new Request('https://example.invalid',{method:'POST',body,headers:{origin:caller,'content-type':'application/json','content-length':String(body.length)}}))
 };
 return {calls,request};
}
test('trial signup sends only to the requested address, requires the matching one-use email token',async()=>{
 const {request,calls}=mock();
 const result=await request({action:'request',email,adult:true});
 assert.deepEqual(await result.json(),{status:'requested'});
 assert.equal(calls.length,1);
 const letter=calls[0][1];assert.equal(letter.to,email);
 const token=letter.text.match(/trial\.html#activate=([0-9a-f]{64})/)[1];
 assert.ok(letter.html.includes(token));
 assert.equal((await request({action:'activate',token:'a'.repeat(64)})).status,400);
 assert.equal((await request({action:'activate',token})).status,200);
 assert.equal((await request({action:'activate',token})).status,400);
 assert.deepEqual(calls[1],['invite']);assert.equal(calls.length,2);
});
test('signup rejects untrusted origins, invalid email, bots and missing adult confirmation',async()=>{
 const {request,calls}=mock();
 const d={email,action:'request',adult:true};
 assert.equal((await request(d,'https://elsewhere.invalid')).status,403);
 assert.equal((await request({...d,email:'x@a\nexample.com'})).status,400);
 assert.equal((await request({...d,adult:false})).status,400);
 await request({...d,website:'spam'});
 assert.equal(calls.length,0);
});
test('debt models use monthly interest and respect all minimums',()=>{
 assert.deepEqual(payoff([{balance:100,apr:12,minimum:10}],101,'rate'),{months:1,interest:1});
 const debts=[{balance:3000,apr:24,minimum:80},{balance:200,apr:0,minimum:20}];
 assert.equal(payoff(debts,99,'rate'),null);
 assert.ok(payoff(debts,200,'rate').interest<payoff(debts,200,'balance').interest);
 assert.equal(debts[0].balance,3000);
 assert.deepEqual(payoff([{balance:2000,apr:24,minimum:5}],10,'balance'),{long:true});
});
test('goal rounds up to cents, empty months have no score',()=>{
 assert.equal(goalPayment({target:100,saved:0},3),33.34);
 assert.equal(goalPayment({target:80,saved:100},3),0);
 assert.equal(goalPayment({target:20,saved:0},0),null);
 assert.deepEqual(momentum({transactions:0,income:0}),[]);
});
