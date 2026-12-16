import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../auth.js",import.meta.url),"utf8");
const tick = () => new Promise(resolve=>setImmediate(resolve));
function fixture({recovery=true,stored=false,bound=false}={}){
 const elements=new Map(),events={},authEvents=[],storage=new Map(), tabStorage=new Map();
 const el=()=>({hidden:false,open:false,value:"",type:"password",textContent:"",disabled:false,listeners:{},
  classList:{toggle(){}},setAttribute(){},append(){},prepend(){},focus(){},checkValidity(){return true;},
  querySelectorAll(){return[];},previousElementSibling:{hidden:false},addEventListener(k,v){this.listeners[k]=v;},
  showModal(){this.open=true;},close(){this.open=false;this.listeners.close?.();}});
 const get=q=>{if(!elements.has(q))elements.set(q,el());return elements.get(q);};
 let listener,signoutFails=false,updates=0,signouts=0,switchDuringVerify=false,switchDuringUpdate=false,lastToken=null;
 const makeSession=(owner="synthetic-user",sid="synthetic-session")=>({user:{id:owner,email:"test@example.invalid"},access_token:"header."+Buffer.from(JSON.stringify({sub:owner,session_id:sid})).toString("base64url")+".sig"});
 let session=makeSession();
 function swap(owner="different-user",sid="different-session",notify=true){session=makeSession(owner,sid);if(notify)listener("SIGNED_IN",session);}
 if(bound)tabStorage.set("money-reboot-recovery-binding-v2",JSON.stringify({owner:"synthetic-user",session:"synthetic-session"}));
 if(stored)storage.set("money-reboot-password-recovery-v1","pending");
 const auth={
  onAuthStateChange(fn){listener=fn;queueMicrotask(()=>fn(recovery?"PASSWORD_RECOVERY":"INITIAL_SESSION",session));},
  async getSession(){return {data:{session}};},
  async signOut(){signouts++;if(signoutFails)return {error:{message:"fictional failure"}};session=null;listener("SIGNED_OUT",null);return {};},
  async getUser(token){const user=token===session?.access_token?session.user:null;if(switchDuringVerify)swap();return {data:{user}};}
 };
 const window={location:{hash:recovery?"#type=recovery":"",origin:"https://example.invalid",pathname:"/"},
  supabase:{createClient:()=>({auth})},addEventListener(name,fn){events[name]=fn;},dispatchEvent(e){authEvents.push(e.detail.userId);}};
 const document={querySelector:get,createElement:el,body:el()};
 // auth.js builds its DOM programmatically; map the assigned id to the fake dialog.
 document.createElement=()=>{const node=el();Object.defineProperty(node,"id",{set(id){elements.set("#"+id,node);}});return node;};
 runInNewContext(source,{window,document,URLSearchParams,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  sessionStorage:{getItem:k=>tabStorage.get(k)??null,setItem:(k,v)=>tabStorage.set(k,v),removeItem:k=>tabStorage.delete(k)},
  atob,fetch:async(url,options)=>{
   assert.match(url,/\/auth\/v1\/user$/);assert.equal(options.method,"PUT");
   const token=options.headers.Authorization.slice(7);lastToken=token;
   const owner=JSON.parse(Buffer.from(token.split(".")[1],"base64url").toString()).sub;
   updates++;if(switchDuringUpdate)swap();return {ok:true,json:async()=>({id:owner})};
  },
  CustomEvent:class{constructor(_name,options){this.detail=options.detail;}},console});
 return {window,get,authEvents,flags:()=>({signouts,updates}),setFail:value=>{signoutFails=value;},swap,verifySwitch:()=>{switchDuringVerify=true;},updateSwitch:()=>{switchDuringUpdate=true;},lastToken:()=>lastToken,
  click:q=>get(q).listeners.click(),submit:()=>get("#mr-account-form").listeners.submit({preventDefault(){}})};
}
test("recovery remains isolated even if cancellation fails, then cancellation signs out",async()=>{
 const f=fixture();await tick();
 assert.equal(f.window.moneyRebootRecoveryPending(),true);
 assert.equal(f.get("#mr-account-title").textContent,"Set a new password.");
 assert.equal(f.get("#mr-account-email").hidden,true);
 assert.ok(f.authEvents.every(id=>id===null));
 f.setFail(true);f.click("#mr-account-close");await tick();
 assert.equal(f.window.moneyRebootRecoveryPending(),true);
 assert.equal(f.get("#mr-account-dialog").open,true);
 assert.match(f.get("#mr-account-message").textContent,/Could not end/);
 f.setFail(false);f.click("#mr-account-back");await tick();
 assert.equal(f.window.moneyRebootRecoveryPending(),false);
 assert.equal(f.get("#mr-account-dialog").open,false);
 assert.deepEqual(f.flags(),{signouts:2,updates:0});
});
test("successful recovery resets password and ends session before allowing login",async()=>{
 const f=fixture();await tick();
 f.get("#mr-account-input-password").value="fictional-password";
 f.get("#mr-account-confirm").value="fictional-password";
 await f.submit();
 assert.deepEqual(f.flags(),{signouts:1,updates:1});
 assert.equal(f.window.moneyRebootRecoveryPending(),false);
 assert.equal(f.get("#mr-account-title").textContent,"Welcome back.");
 assert.match(f.get("#mr-account-message").textContent,/Password updated successfully/);
 assert.ok(f.authEvents.every(id=>id===null));
});
test("persisted recovery marker keeps a restored session isolated",async()=>{
 const f=fixture({recovery:false,stored:true,bound:true});await tick();
 assert.equal(f.window.moneyRebootRecoveryPending(),true);
 assert.equal(f.get("#mr-account-title").textContent,"Set a new password.");
 assert.ok(f.authEvents.every(id=>id===null));
});
test("ordinary restored account still publishes its normal identity",async()=>{
 const f=fixture({recovery:false});await tick();
 assert.equal(f.window.moneyRebootRecoveryPending(),false);
 assert.equal(f.get("#mr-account-email").hidden,false);
 assert.equal(f.authEvents.at(-1),"synthetic-user");
});

function enterPassword(f){f.get("#mr-account-input-password").value="fictional-password";f.get("#mr-account-confirm").value="fictional-password";}
test("cross-tab switch before reset never changes the other account",async()=>{
 const f=fixture();await tick();f.swap();enterPassword(f);await f.submit();
 assert.deepEqual(f.flags(),{signouts:0,updates:0});
 assert.match(f.get("#mr-account-message").textContent,/no longer has the verified recovery session/);
 assert.equal(f.window.moneyRebootRecoveryPending(),true);
});
test("silent same-user session replacement or change during verification refuses password update",async()=>{
 for(const change of [f=>f.swap("synthetic-user","new-session",false),f=>f.verifySwitch()]){
  const f=fixture();await tick();change(f);enterPassword(f);await f.submit();
  assert.equal(f.flags().updates,0);assert.equal(f.window.moneyRebootRecoveryPending(),true);
 }
});
test("late reset response uses original bearer and never signs out replacement account",async()=>{
 const f=fixture();await tick();f.updateSwitch();enterPassword(f);await f.submit();
 assert.equal(f.flags().updates,1);assert.equal(f.flags().signouts,0);
 const payload=JSON.parse(Buffer.from(f.lastToken().split(".")[1],"base64url").toString());
 assert.equal(payload.sub,"synthetic-user");assert.equal(payload.session_id,"synthetic-session");
 assert.equal(f.window.moneyRebootRecoveryPending(),true);
 assert.ok(f.authEvents.every(id=>id===null));
});
test("legacy pending marker without tab-local proof cannot update a password",async()=>{
 const f=fixture({recovery:false,stored:true});await tick();enterPassword(f);await f.submit();
 assert.equal(f.flags().updates,0);assert.equal(f.window.moneyRebootRecoveryPending(),true);
});
