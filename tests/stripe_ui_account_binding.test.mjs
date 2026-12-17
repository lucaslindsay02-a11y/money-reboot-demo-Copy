import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const renewalSource=readFileSync(new URL("../billing/subscription_renewal_ui.mjs",import.meta.url),"utf8").replace(/^export /gm,"");
const source=renewalSource+"\n"+readFileSync(new URL("../billing/stripe_beta_ui.js",import.meta.url),"utf8").replace(/^import .*?;\n/,"");
const validStatus={environment:"test",checkoutReady:true,pricingVersion:"launch_2026_12",monthlyCents:{basic:699,plus:1199},canStartCheckout:true,canOpenPortal:true,billingState:"ended",membership:"none"};
const json=value=>new Response(JSON.stringify(value),{status:200});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
function fixture(status=validStatus){
 const buttons=[],events={},calls=[],locations=[],inputs=[],labels=[];
 let owner="user-a",verifyHook=null,requestHook=null,tokenFails=false,recoveryPending=false,tokenSuffix="";
 const el=tag=>({tag,hidden:false,disabled:false,children:[],listeners:{},setAttribute(){},append(...items){this.children.push(...items);},addEventListener(name,callback){this.listeners[name]=callback;}});
 const target=el("target"),unavailable=el("unavailable");target.querySelector=()=>unavailable;
 const client={auth:{
  getSession:async()=>({data:{session:owner?{access_token:"token-"+owner+tokenSuffix,user:{id:owner}}:null}}),
  getUser:async(token)=>{
   if(verifyHook)return verifyHook(token);
   return {data:{user:{id:tokenFails?"unexpected":token.slice(6).split(":")[0],is_anonymous:false,email_confirmed_at:"2026-12-16T12:00:00Z"}}};
  }
 }};
 const window={moneyRebootRecoveryPending:()=>recoveryPending,moneyRebootAuthClient:client,addEventListener(name,callback){events[name]=callback;},location:{search:"",assign:url=>locations.push(url)}};
 runInNewContext(source,{
  document:{createTextNode(text){return {textContent:text}},querySelector(q){return q==="#pro-command-center .mr-plus-price"?target:null;},createElement(tag){const item=el(tag);if(tag==="button")buttons.push(item);if(tag==="input")inputs.push(item);if(tag==="label")labels.push(item);return item;}},
  window,URL,URLSearchParams,AbortSignal,
  fetch:async(_url,options)=>{
   const request=JSON.parse(options.body);calls.push({request,token:options.headers.Authorization});
   if(requestHook)return requestHook(request,options);
   return json(request.action==="status"?status:{environment:"test",url:request.action==="portal"?"https://billing.stripe.com/p/session/test":"https://checkout.stripe.com/c/pay/cs_test_mock"});
  }
 });
 return {buttons:buttons.slice(0,3),calls,locations,events,inputs,labels,notice:()=>target.children[0].children[3].textContent,renewal:()=>target.children[0].children.find(c=>c.className==="mr-renewal-panel"),
  setOwner:(user,notify=true)=>{owner=user;if(notify)events["moneyreboot:auth"]();},
  rotateToken:()=>{tokenSuffix=":new";},setRecovery:value=>{recoveryPending=value;events["moneyreboot:auth"]();},
  failToken:()=>{tokenFails=true;},onVerify:fn=>{verifyHook=fn;},onRequest:fn=>{requestHook=fn;},
  checkout:()=>buttons[0].listeners.click(),portal:()=>buttons[2].listeners.click(),resume:()=>buttons[3].listeners.click(),resumeButton:buttons[3],recheck:()=>buttons[4].listeners.click(),refreshButton:buttons[4]};
}

test("verified current user may start only the matching sandbox checkout",async()=>{
 const f=fixture();await settle();
 assert.deepEqual(f.buttons.map(b=>b.hidden),[false,false,false]);
 f.checkout();await settle();
 assert.deepEqual(f.calls.at(-1),{request:{action:"checkout",plan:"basic",pricingVersion:"launch_2026_12",expectedCents:699},token:"Bearer token-user-a"});
 assert.deepEqual(f.locations,["https://checkout.stripe.com/c/pay/cs_test_mock"]);
});
test("logout while checkout is in flight hides controls immediately and never redirects",async()=>{
 const f=fixture();await settle();
 const later=deferred();f.onRequest(request=>request.action==="status"?json(validStatus):later.promise);
 f.checkout();await settle();assert.equal(f.calls.at(-1).request.action,"checkout");
 f.setOwner(null);
 assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
 later.resolve(json({environment:"test",url:"https://checkout.stripe.com/c/pay/cs_test_old"}));
 await settle();assert.deepEqual(f.locations,[]);assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
});
test("old checkout and old status response cannot affect a new owner's controls",async()=>{
 const f=fixture();await settle();
 const late=deferred(),latePortal=deferred();
 f.onRequest((request,options)=>options.headers.Authorization==="Bearer token-user-a"&&request.action==="portal"?latePortal.promise:
  options.headers.Authorization==="Bearer token-user-a"&&request.action==="status"?late.promise:
  json({...validStatus,canStartCheckout:false,canOpenPortal:true,billingState:"payment_recovery"}));
 f.portal();await settle();
 f.setOwner("user-b");
 assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
 await settle();assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,false]);
 latePortal.resolve(json({environment:"test",url:"https://billing.stripe.com/p/session/old"}));
 await settle();
 assert.deepEqual(f.locations,[]);assert.match(f.notice(),/payment attention/);
 assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,false]);
 // Also race an old status request against an auth event.
 f.setOwner("user-a");await settle();f.setOwner("user-b");await settle();
 late.resolve(json(validStatus));await settle();
 assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,false]);
});
test("silent account switch before click never sends a checkout request",async()=>{
 const f=fixture();await settle();f.setOwner("user-b",false);f.checkout();await settle();
 assert.equal(f.calls.filter(x=>x.request.action==="checkout").length,0);
 assert.deepEqual(f.locations,[]);assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
});
test("an auth event during getUser invalidates authorization before dispatch",async()=>{
 const f=fixture();await settle();const wait=deferred();
 f.onVerify(token=>token==="token-user-a"?wait.promise:Promise.resolve({data:{user:{id:"user-b",is_anonymous:false,email_confirmed_at:"2026-12-16T12:00:00Z"}}}));
 f.checkout();await settle();f.setOwner("user-b");await settle();
 wait.resolve({data:{user:{id:"user-a",is_anonymous:false,email_confirmed_at:"2026-12-16T12:00:00Z"}}});await settle();
 assert.equal(f.calls.filter(x=>x.request.action==="checkout").length,0);
 assert.equal(f.calls.at(-1).token,"Bearer token-user-b");assert.deepEqual(f.locations,[]);
});
test("mismatched verified token owner is rejected and navigation requires the expected Stripe host",async()=>{
 const f=fixture();await settle();f.failToken();f.events.pageshow();await settle();
 assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
 for(const url of ["https://billing.stripe.com/p/session/wrong","https://checkout.stripe.com.evil.invalid/c/pay/mock","https://username@checkout.stripe.com/c/pay/mock","http://checkout.stripe.com/c/pay/mock"]){
  const g=fixture();await settle();
  g.onRequest(()=>json({environment:"test",url}));
  g.checkout();await settle();assert.deepEqual(g.locations,[]);assert.match(g.notice(),/Unexpected checkout destination/);
 }
});

test("recovery session immediately removes billing controls and blocks new checkout",async()=>{
 const f=fixture();await settle();
 const before=f.calls.length;
 f.setRecovery(true);await settle();
 assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
 f.checkout();await settle();
 assert.equal(f.calls.length,before);
 assert.deepEqual(f.locations,[]);
});

test("silent token change during same-account checkout blocks stale redirect",async()=>{
 const f=fixture();await settle();const reply=deferred();f.onRequest(()=>reply.promise);
 f.checkout();await settle();f.rotateToken();reply.resolve(json({environment:"test",url:"https://checkout.stripe.com/c/pay/cs_test_old"}));await settle();
 assert.deepEqual(f.locations,[]);assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
});
test("unconfirmed email cannot enable billing controls",async()=>{
 const f=fixture();await settle();f.onVerify(()=>Promise.resolve({data:{user:{id:"user-a",is_anonymous:false,email_confirmed_at:null}}}));
 f.events.pageshow();await settle();assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
});

test("optional Family selection is available only with exact server readiness and pricing",async()=>{
 const f=fixture({...validStatus,familyCheckoutReady:true,familyMonthlyCents:299});await settle();
 assert.equal(f.labels[0].hidden,false);f.inputs[0].checked=true;f.inputs[0].listeners.change();
 assert.equal(f.buttons[0].textContent,"Test Basic + Family — $9.98/mo");
 assert.equal(f.buttons[1].textContent,"Test Plus + Family — $14.98/mo");
 f.checkout();await settle();assert.deepEqual(f.calls.at(-1).request,{action:"checkout",plan:"basic",pricingVersion:"launch_2026_12",expectedCents:998,familyPack:true});
 for(const status of [{familyCheckoutReady:false,familyMonthlyCents:299},{familyCheckoutReady:true,familyMonthlyCents:399}]){
  const g=fixture({...validStatus,...status});await settle();assert.equal(g.labels[0].hidden,true);g.inputs[0].checked=true;g.checkout();await settle();assert.equal(g.calls.at(-1).request.expectedCents,699);assert.equal(g.calls.at(-1).request.familyPack,undefined);
 }
});

test("existing Family member sees paid term and scheduled cancellation without checkout controls",async()=>{
 const status={...validStatus,billingState:"active",membership:"plus",familyMembership:true,expiresAt:"2099-12-16T12:00:00Z",cancellationScheduled:true,canStartCheckout:false};
 const f=fixture(status);await settle();
 assert.match(f.notice(),/Plus \+ Family Pack/);
 assert.match(f.notice(),/Current paid term ends/);
 assert.match(f.notice(),/Cancellation is scheduled/);
 assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,false]);
 assert.equal(f.labels[0].hidden,true);
 f.setOwner(null);await settle();assert.doesNotMatch(f.notice(),/Family Pack|Current paid term/);
});
test("unknown Family state does not present an entitlement and setup secrets stay out of customer notices",async()=>{
 const active={...validStatus,billingState:"active",membership:"basic",canStartCheckout:false};
 const f=fixture({...active,familyMembership:null});await settle();assert.doesNotMatch(f.notice(),/Family Pack/);
 const g=fixture({...active,familyMembership:false});await settle();assert.match(g.notice(),/Family Pack is not currently verified/);
 const h=fixture({...active,checkoutReady:false,checkoutSetupIssue:"test_key_missing"});await settle();
 assert.match(h.notice(),/temporarily unavailable/);assert.doesNotMatch(h.notice(),/secret|key|Supabase/i);
});

test("renewal UI is hidden from every existing status until explicit endpoint capability is provided",async()=>{
 const f=fixture({...validStatus,billingState:"active",membership:"plus",familyMembership:true,expiresAt:"2099-12-16T12:00:00Z",closurePending:false,cancellationScheduled:false,canStartCheckout:false});
 await settle();assert.equal(f.renewal().hidden,true);
 assert.equal(f.calls.length,1);
 f.setOwner(null);await settle();assert.equal(f.renewal().hidden,true);
});
test("verified renewal capability renders plan controls and clears them on sign-out",async()=>{
 const f=fixture({...validStatus,billingState:"active",membership:"plus",familyMembership:true,expiresAt:"2099-12-16T12:00:00Z",closurePending:false,cancellationScheduled:false,canStartCheckout:false,renewalReady:true,renewalState:"available",renewalBaseMonthlyCents:1199});
 await settle();assert.equal(f.renewal().hidden,false);
 assert.equal(f.calls.length,1);
 f.setOwner(null);await settle();assert.equal(f.renewal().hidden,true);
});

test("ambiguous renewal status shows guidance and preserves portal without exposing plan changes",async()=>{
 const f=fixture({...validStatus,billingState:"active",membership:"plus",familyMembership:true,expiresAt:"2099-12-16T12:00:00Z",closurePending:false,cancellationScheduled:false,canStartCheckout:false,renewalReady:false,renewalReviewRequired:true});
 await settle();assert.equal(f.renewal().hidden,true);assert.match(f.notice(),/Do not submit another plan change/);
 assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,false]);f.setOwner(null);await settle();assert.doesNotMatch(f.notice(),/plan-change status/i);
});


const pendingStatus={...validStatus,billingState:"checkout_open",closurePending:false,canStartCheckout:false,canOpenPortal:false,canResumeCheckout:true,pendingCheckout:{plan:"basic",familyPack:true,monthlyCents:998,expiresAt:Math.floor(Date.now()/1000)+1800}};
test("unfinished checkout shows only the authorized resume action and exact monthly quote",async()=>{
 const f=fixture(pendingStatus);await settle();
 assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
 assert.equal(f.resumeButton.hidden,false);assert.match(f.resumeButton.textContent,/Basic \+ Family Pack — \$9\.98\/mo/);
 f.resume();await settle();
 assert.deepEqual(f.calls.at(-1).request,{action:"resume",plan:"basic",pricingVersion:"launch_2026_12",expectedCents:998,familyPack:true,expiresAt:pendingStatus.pendingCheckout.expiresAt});
 assert.deepEqual(f.locations,["https://checkout.stripe.com/c/pay/cs_test_mock"]);
});
test("pending verification and malformed resume quotes never show a replacement purchase",async()=>{
 for(const status of [{...pendingStatus,billingState:"sync_pending"},{...pendingStatus,billingState:"checkout_pending"},
  {...pendingStatus,pendingCheckout:{...pendingStatus.pendingCheckout,monthlyCents:999}},
  {...pendingStatus,pendingCheckout:{...pendingStatus.pendingCheckout,expiresAt:1}},
  {...pendingStatus,closurePending:true}]) {
  const f=fixture(status);await settle();assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);
  assert.equal(f.resumeButton.hidden,true);f.resume();await settle();assert.equal(f.calls.length,1);
 }
});
test("lost checkout response hides purchase controls and recheck is read-only",async()=>{
 const f=fixture();await settle();
 f.onRequest(request=>{if(request.action==="checkout")throw Error("provider_secret_should_not_be_displayed");return json({...pendingStatus,billingState:"sync_pending",canResumeCheckout:false});});
 f.checkout();await settle();assert.deepEqual(f.buttons.map(b=>b.hidden),[true,true,true]);assert.match(f.notice(),/Refresh billing status/);assert.doesNotMatch(f.notice(),/provider_secret/);
 f.checkout();await settle();assert.equal(f.calls.filter(c=>c.request.action==="checkout").length,1);
 f.recheck();await settle();assert.equal(f.calls.at(-1).request.action,"status");assert.match(f.notice(),/Do not start another subscription/);
});
test("resume response from previous account never navigates",async()=>{
 const f=fixture(pendingStatus);await settle();const later=deferred();
 f.onRequest(request=>request.action==="resume"?later.promise:json({...validStatus,canStartCheckout:false,canOpenPortal:false,billingState:"review_required"}));
 f.resume();await settle();f.setOwner("user-b");
 later.resolve(json({environment:"test",url:"https://checkout.stripe.com/c/pay/cs_test_old"}));await settle();
 assert.equal(f.resumeButton.hidden,true);assert.deepEqual(f.locations,[]);
});

test("billing refresh is visible only after verified sign-in",async()=>{
 const f=fixture();await settle();assert.equal(f.refreshButton.hidden,false);
 f.setOwner(null);await settle();assert.equal(f.refreshButton.hidden,true);
});
