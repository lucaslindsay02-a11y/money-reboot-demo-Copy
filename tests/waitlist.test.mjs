import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHandler } from "../supabase/functions/money-reboot-waitlist/handler.mjs";

const origin="https://mymoneyreboot.com";
const signup={action:"join",consent:true,email:"TEST@example.org",source:"facebook"};
function fixture(mailer="fake",reject=false){
  const messages=[],operations=[];
  let verified=false;
  const handler=makeHandler({secret:"test",mailer,
    step:async(op,args)=>{
      operations.push({op,args});
      if(op==="check")return verified?"ready":"test";
      if(op==="verified")verified=true;
      return {verified:"ready",reserve:"send",confirm:"confirmed",remove:"removed"}[op];
    },
    send:async msg=>{if(reject)throw Error("unavailable");messages.push(msg)}
  });
  const call=async(data,site=origin)=>{
    const body=JSON.stringify(data);
    const req=new Request(origin,{method:data?"POST":"GET",body,headers:{
      origin:site,"content-type":"application/json","content-length":String(body?.length||0)}});
    return (await (await handler(req)).json()).status;
  };
  return {call,messages,operations};
}
test("no unconsented, invalid, cross-site or unconfigured collection",async()=>{
  const {call,operations,messages}=fixture("");
  assert.equal(await call(),"paused");
  assert.equal(await call({...signup,consent:false}),"invalid");
  assert.equal(await call({...signup,email:"alice@example.org\nbcc:someone@example.org"}),"invalid");
  assert.equal(await call(signup,"https://other.invalid"),"forbidden");
  assert.equal(await call(signup),"paused");
  assert.equal(operations.length+messages.length,0);
  assert.equal(await fixture("fake",true).call(signup),"unavailable");
});
test("probe before send, opaque purpose-bound links, normalized email and allowlisted channel",async()=>{
  const {call,messages,operations}=fixture();
  assert.equal(await call({...signup,source:"sensitive-string"}),"requested");
  assert.equal(messages[0].to,"delivered@resend.dev");
  assert.equal(messages[1].to,"test@example.org");
  assert.equal(operations.at(-1).args.source,"other");
  assert.doesNotMatch(JSON.stringify(operations),/example.org|sensitive-string/);
  const token=messages[1].text.match(/#confirm=(\S+)/)[1];
  assert.equal(await call({action:"remove",token}),"expired");
  assert.equal(await call({action:"confirm",token:token.slice(2)}),"expired");
  assert.equal(await call({action:"confirm",token}),"confirmed");
  assert.equal(operations.at(-1).args.email,"test@example.org");
  assert.equal(await call({action:"remove",token:messages[1].text.match(/#remove=(\S+)/)[1]}),"removed");
});
