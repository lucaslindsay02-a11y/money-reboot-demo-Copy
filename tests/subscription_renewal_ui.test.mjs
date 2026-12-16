import test from "node:test";
import assert from "node:assert/strict";
import {createRenewalPanelController} from "../billing/subscription_renewal_ui.mjs";
const owner="e0b1de8a-1111-4444-aaaa-000000000001",other="e0b1de8a-1111-4444-aaaa-000000000002",quoteId="e0b1de8a-1111-4444-aaaa-000000000003";
const now=1800000000,effectiveAt=now+86400;
const status={environment:"test",renewalReady:true,renewalState:"available",billingState:"active",membership:"plus",familyMembership:true,renewalBaseMonthlyCents:1199,closurePending:false,cancellationScheduled:false,expiresAt:new Date(effectiveAt*1000).toISOString()};
const quote={quoteId,currentPlan:"plus",currentFamily:true,targetPlan:"basic",targetFamily:true,effectiveAt,expiresAt:now+120,subtotalCents:998,taxCents:0,totalCents:998,immediateChargeCents:0,taxStatus:"sandbox_tax_not_collecting",accessAfterPaidRenewal:true};
const scheduled={status:"scheduled",effectiveAt,targetPlan:"basic",targetFamily:true,immediateChargeCents:0,accessAfterPaidRenewal:true};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
function harness({responses=[json({quote}),json(scheduled)],initial=status}={}){
 let identity={owner,token:"test-session-token"},time=now;const requests=[];
 const controller=createRenewalPanelController({getIdentity:async()=>identity,stillOwner:async(o,t)=>o===identity?.owner&&t===identity?.token,clock:()=>time,fetchImpl:async(url,options)=>{requests.push({url,headers:options.headers,body:JSON.parse(options.body)});const next=responses.shift();if(typeof next==="function")return await next();if(next instanceof Error)throw next;if(!next)throw Error("Unexpected request");return next;}});
 controller.configure(initial,identity);
 return {controller,requests,setIdentity:i=>identity=i,setTime:t=>time=t,configure:s=>controller.configure(s,identity),cleanup:()=>controller.invalidate()};
}
test("requires explicit active sandbox eligibility and no pending closure, cancellation, or missing data",()=>{
 for(const override of [{renewalReady:undefined},{renewalReady:false},{environment:"live"},{billingState:"payment_recovery"},{closurePending:true},{closurePending:undefined},{cancellationScheduled:true},{cancellationScheduled:undefined},{membership:"free"},{familyMembership:undefined},{renewalBaseMonthlyCents:0},{renewalState:"unknown"},{expiresAt:"invalid"}]){
  const h=harness({initial:{...status,...override}});assert.equal(h.controller.state().mode,"hidden");assert.equal(h.requests.length,0);h.cleanup();
 }
});
test("requires verified pending receipt before displaying scheduled change",()=>{
 const h=harness({initial:{...status,renewalState:"scheduled",pendingRenewal:{verified:false,targetPlan:"basic",targetFamily:true,effectiveAt,accessAfterPaidRenewal:true}}});
 assert.equal(h.controller.state().mode,"hidden");
 h.configure({...status,renewalState:"scheduled",pendingRenewal:{verified:true,targetPlan:"basic",targetFamily:true,effectiveAt,accessAfterPaidRenewal:true}});
 assert.equal(h.controller.state().mode,"scheduled");assert.deepEqual(h.controller.state().target,{plan:"basic",family:true});assert.equal(h.requests.length,0);h.cleanup();
});
test("quote, explicit acceptance, exact consent, no immediate access or duplicate confirm",async()=>{
 const h=harness();
 h.controller.choose("plus",true);await h.controller.requestQuote();assert.equal(h.requests.length,0);
 h.controller.choose("basic",true);await h.controller.requestQuote();assert.equal(h.controller.state().mode,"quoted");
 assert.equal(await h.controller.confirm(false),false);assert.equal(h.requests.length,1);
 assert.equal(await h.controller.confirm(true),true);assert.equal(h.controller.state().mode,"scheduled");
 assert.equal(await h.controller.confirm(true),false);assert.equal(h.requests.length,2);
 assert.equal(h.requests[0].url,"https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-renewal");
 assert.deepEqual(h.requests[0].body,{action:"quote",targetPlan:"basic",targetFamily:true});
 assert.equal(h.requests[0].headers.Authorization,"Bearer test-session-token");
 assert.deepEqual(h.requests[1].body,{action:"confirm",consent:{accepted:true,quoteId,targetPlan:"basic",targetFamily:true,effectiveAt,subtotalCents:998,taxCents:0,totalCents:998,immediateChargeCents:0}});
 assert.equal(h.controller.state().capability.plan,"plus"); // scheduled is not entitlement
 h.cleanup();
});
test("invalid amount, stale quote, plan, tax, or charge cannot be confirmed",async()=>{
 for(const override of [{subtotalCents:1199,totalCents:1199},{taxCents:-1},{totalCents:1000},{targetPlan:"plus"},{targetFamily:false},{immediateChargeCents:1},{expiresAt:now-1},{expiresAt:now+301},{effectiveAt:effectiveAt+1},{taxStatus:"unknown"},{accessAfterPaidRenewal:false},{quoteId:"invalid"}]){
  const h=harness({responses:[json({quote:{...quote,...override}})]});
  h.controller.choose("basic",true);await h.controller.requestQuote();assert.equal(h.controller.state().mode,"available");assert.equal(await h.controller.confirm(true),false);assert.equal(h.requests.length,1);h.cleanup();
 }
});
test("same-tier legacy price is retained; expired quote is blocked",async()=>{
 const legacyQuote={...quote,currentPlan:"plus",targetPlan:"plus",targetFamily:false,subtotalCents:1499,totalCents:1499};
 const h=harness({initial:{...status,renewalBaseMonthlyCents:1499},responses:[json({quote:legacyQuote})]});
 h.controller.choose("plus",false);await h.controller.requestQuote();assert.equal(h.controller.state().mode,"quoted");
 h.setTime(now+121);assert.equal(await h.controller.confirm(true),false);assert.equal(h.requests.length,1);h.cleanup();
});
test("account switch and session refresh during quote never publish old account data",async()=>{
 for(const next of [{owner:other,token:"other-token"},{owner,token:"refreshed-token"},null]){
  let release,start;const entered=new Promise(r=>{start=r});
  const h=harness({responses:[()=>{start();return new Promise(r=>{release=r})}]});
  h.controller.choose("basic",true);const pending=h.controller.requestQuote();await entered;h.setIdentity(next);release(json({quote}));await pending;
  assert.equal(h.controller.state().mode,"hidden");assert.equal(h.controller.state().quote,null);assert.equal(await h.controller.confirm(true),false);h.cleanup();
 }
});
test("changing selection while quote is loading ignores stale response",async()=>{
 let release,start;const entered=new Promise(r=>{start=r});const h=harness({responses:[()=>{start();return new Promise(r=>{release=r})}]});
 h.controller.choose("basic",true);const pending=h.controller.requestQuote();await entered;
 h.controller.choose("basic",false);release(json({quote}));await pending;
 assert.equal(h.controller.state().mode,"available");assert.deepEqual(h.controller.state().target,{plan:"basic",family:false});assert.equal(h.controller.state().quote,null);h.cleanup();
});
test("ambiguous provider response is locked; status refresh cannot re-submit",async()=>{
 for(const response of [json({error:"renewal_requires_reconciliation"},202),new Error("Network"),json({...scheduled,immediateChargeCents:100})]){
  const h=harness({responses:[json({quote}),response]});
  h.controller.choose("basic",true);await h.controller.requestQuote();assert.equal(await h.controller.confirm(true),false);assert.equal(h.controller.state().mode,"review");
  h.configure(status);assert.equal(h.controller.state().mode,"review");h.controller.choose("basic",false);await h.controller.requestQuote();assert.equal(h.requests.length,2);h.cleanup();
 }
});
test("sign-out during confirm discards result and keeps original page-session claim locked",async()=>{
 let release,start;const entered=new Promise(r=>{start=r});const h=harness({responses:[json({quote}),()=>{start();return new Promise(r=>{release=r})}]});
 h.controller.choose("basic",true);await h.controller.requestQuote();const pending=h.controller.confirm(true);await entered;h.setIdentity(null);h.controller.invalidate();release(json(scheduled));await pending;
 assert.equal(h.controller.state().mode,"hidden");h.setIdentity({owner,token:"new-token"});h.configure(status);assert.equal(h.controller.state().mode,"review");assert.equal(h.requests.length,2);h.cleanup();
});
