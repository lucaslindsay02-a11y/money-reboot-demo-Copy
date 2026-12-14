import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const source=readFileSync(new URL("../plus-membership.js",import.meta.url),"utf8");
const next=()=>new Promise(resolve=>setImmediate(resolve));

function build({user=null,row=null,authorized=false,error=null}={}){
  const listeners={};
  const status={textContent:"",id:"",className:"",setAttribute(){}};
  const intro={append(el){this.child=el}};
  const offer={hidden:false,querySelector(selector){return selector===".mr-plus-hero-copy"?intro:null}};
  const doc={
    hidden:false,
    querySelector(sel){return sel==="#pro-command-center"?offer:null},
    createElement(){return status},
    addEventListener(name,fn){listeners["doc:"+name]=fn}
  };
  const counts={getUser:0,fetch:0,rpc:0};
  const chain={
    select(){return this},
    eq(){return this},
    async maybeSingle(){counts.fetch++;return {data:row,error}}
  };
  const client={
    auth:{async getUser(){counts.getUser++;return {data:{user},error}}},
    from(){return chain},
    async rpc(){counts.rpc++;return {data:authorized,error}}
  };
  const win={
    moneyRebootAuthClient:client,
    addEventListener(name,fn){listeners[name]=fn}
  };
  runInNewContext(source,{window:win,document:doc,Date,Number,console});
  return {status,counts,win,listeners,intro};
}

const future=new Date(Date.now()+3600*24*30*1000).toISOString();
const past=new Date(Date.now()-3600*24*1000).toISOString();
const record={plan:"plus",status:"active",verified_at:new Date().toISOString(),current_period_end:future};

test("no logged-in user does not query member rows",async()=>{
 const ctx=build();
 await next();
 assert.match(ctx.status.textContent,/Sign in to check/);
 assert.equal(ctx.counts.fetch,0);
 assert.equal(ctx.counts.rpc,0);
});

test("no membership row stays locked",async()=>{
 const ctx=build({user:{id:"user-a"},row:null,authorized:false});
 await next();
 assert.match(ctx.status.textContent,/not active/);
 assert.equal(ctx.counts.fetch,1);
 assert.equal(ctx.counts.rpc,1);
});

test("server-approved, unexpired membership is displayed informationally",async()=>{
 const ctx=build({user:{id:"user-a"},row:record,authorized:true});
 await next();
 assert.match(ctx.status.textContent,/verified Plus membership record/);
 assert.match(ctx.status.textContent,/tools remain unavailable/);
});

test("client row cannot override server rejection",async()=>{
 const ctx=build({user:{id:"user-a"},row:record,authorized:false});
 await next();
 assert.match(ctx.status.textContent,/not active/);
});

test("expired membership does not count as current",async()=>{
 const ctx=build({user:{id:"user-a"},row:{...record,current_period_end:past},authorized:true});
 await next();
 assert.match(ctx.status.textContent,/not active/);
});

test("database failures fail closed",async()=>{
 const ctx=build({user:{id:"user-a"},error:{message:"unavailable"}});
 await next();
 assert.match(ctx.status.textContent,/Unable to verify/);
});

test("auth-change event rechecks without keeping unlocked state",async()=>{
 const ctx=build({user:{id:"user-a"},row:null,authorized:false});
 await next();
 const before=ctx.counts.getUser;
 ctx.listeners["moneyreboot:auth"]();
 await next();
 assert.equal(ctx.counts.getUser,before+1);
 assert.match(ctx.status.textContent,/not active/);
});

test("missing auth session is a normal signed-out state",async()=>{
 const listeners={};
 const status={textContent:"",setAttribute(){}};
 const intro={append(){}};
 const panel={querySelector:s=>s===".mr-plus-hero-copy"?intro:null};
 const doc={querySelector:s=>s==="#pro-command-center"?panel:null,createElement:()=>status,addEventListener(){}};
 const client={auth:{async getUser(){return {error:{name:"AuthSessionMissingError",message:"Auth session missing"}}}},from(){throw Error("must not query membership")}};
 const win={moneyRebootAuthClient:client,addEventListener(name,fn){listeners[name]=fn}};
 runInNewContext(source,{window:win,document:doc,Date,Number,console});
 await next();
 assert.match(status.textContent,/Sign in to check/);
});
