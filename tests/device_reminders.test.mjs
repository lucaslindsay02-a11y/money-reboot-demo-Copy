import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newApplicationKey, wake, processReminders } from '../supabase/functions/money-reboot-reminders/worker.mjs';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const ticket = '0'.repeat(64);
const url = 'https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-reminders';
const endpoint='https://web.push.apple.com/'+'X'.repeat(48);
const request=(body, extras={})=>{
 const data=JSON.stringify(body);
 return new Request(url,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':String(data.length),...extras},body:data});
};
test('standard VAPID authorization, generic empty delivery, no redirects', async()=>{
 const pair=await newApplicationKey();
 const key=await crypto.subtle.importKey('raw',Buffer.from(pair.publicKey,'base64url'),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 for(const origin of ['https://web.push.apple.com/','https://fcm.googleapis.com/fcm/send/','https://updates.push.services.mozilla.com/wpush/v2/']){
   const dest=origin+'test_1234:abc-abc-abc';
   assert.equal(await wake(dest,pair,async(target,options)=>{
     assert.equal(target,dest);assert.equal(options.body.length,0);assert.equal(options.redirect,'error');
     const [token,pub]=options.headers.Authorization.replace('vapid t=','').split(', k=');
     assert.equal(pub,pair.publicKey);
     const [header,body,sig]=token.split('.');
     assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(sig,'base64url'),Buffer.from(header+'.'+body)));
     assert.equal(JSON.parse(Buffer.from(body,'base64url')).aud,new URL(dest).origin);
     return new Response(null,{status:201});
   }),'ok');
 }
 for(const address of [endpoint+'?secret',endpoint+'/x',endpoint.replace('com/','com.example/'),'http://localhost/foo',endpoint.replace('com/','com@localhost/')]){
   let touched=false;await assert.rejects(()=>wake(address,pair,()=>{touched=true}));assert.equal(touched,false);
 }
});
test('only a valid worker request can take a batch, expired deliveries are retired', async()=>{
 let calls=0;
 const deny=async()=>{calls++;return null};
 assert.equal((await processReminders(request({ticket,setup:false},{origin:'https://mymoneyreboot.com'}),deny)).status,403);
 assert.equal((await processReminders(request({ticket:'bad',setup:true}),deny)).status,403);
 assert.equal(calls,0);
 assert.equal((await processReminders(request({ticket,setup:false}),deny)).status,403);
 assert.equal(calls,1);
 let updates=[];
 const rpc=async(op,args)=>{
   if(op==='result')return updates.push(args);
   assert.equal(op,'take');assert.equal(args.ticket,ticket);
   return {...args,jobs:[{endpoint,attempt:'only'}]};
 };
 const reply=await processReminders(request({ticket,setup:true}),rpc,async()=>new Response(null,{status:410}));
 assert.equal(reply.status,204);assert.deepEqual(updates,[{attempt:'only',status:'gone'}]);
 assert.equal(await reply.text(),'');
});
test('worker never displays external payloads or opens arbitrary links',async()=>{
 const handlers={};let opened,display;
 const self={location:{origin:'https://mymoneyreboot.com'},clients:{matchAll:async()=>[],openWindow:async url=>opened=url},
   registration:{showNotification:(title,opts)=>display={title,...opts}},addEventListener:(key,fn)=>handlers[key]=fn};
 vm.runInNewContext(await readFile('app-worker.js','utf8'),{self});
 let pending;const event={waitUntil:p=>{pending=p},data:{text:()=>'$5,000'},notification:{close(){},data:{url:'https://example.org'}}};
 await handlers.push(event);assert.equal(display.title,'Money Reboot');assert.ok(!JSON.stringify(display).includes('$'));
 handlers.notificationclick(event);await pending;assert.equal(opened,'https://mymoneyreboot.com/app.html');
});
