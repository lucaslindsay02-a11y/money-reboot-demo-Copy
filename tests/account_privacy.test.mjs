import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const source=readFileSync(new URL("../account-privacy.js",import.meta.url),"utf8");
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const nodes=new Map(),events={},rows=new Map(),calls=[];
 let owner="a",recovery=false,fail=false,wait=null;const opened=[];
 const create=()=>{const node={open:false,hidden:false,disabled:false,listeners:{},textContent:"",setAttribute(){},append(){},addEventListener(k,v){this.listeners[k]=v;},showModal(){this.open=true;},close(){this.open=false;}};
 Object.defineProperty(node,"id",{set(id){nodes.set("#"+id,node);}});
 Object.defineProperty(node,"innerHTML",{set(html){for(const match of html.matchAll(/id="([^"]+)"/g)){const child=create();child.id=match[1];}}});
 return node;};
 const get=id=>nodes.get("#"+id);
 create().id="mr-account-menu";
 function builder(){
  let action="load",id,condition={},header;
  const q={select(){return q;},insert(body){action="request";id=body.user_id;return q;},delete(){action="cancel";return q;},
   eq(k,v){condition[k]=v;return q;},setHeader(k,v){header=v;return q;},async maybeSingle(){
    id??=condition.user_id;calls.push({action,id,header,condition});
    let data=rows.get(id)||null;
    if(fail)return {error:{message:"synthetic failure"}};
    if(action==="request"){data={user_id:id,status:"pending",requested_at:"2026-12-16T00:00:00Z"};rows.set(id,data);}
    if(action==="cancel"){if(data?.status!=="pending"||data.requested_at!==condition.requested_at)data=null;else rows.delete(id);}
    if(wait){const release=wait;wait=null;await release;}
    return {data};
   }};return q;
 }
 const client={auth:{async getSession(){return {data:{session:owner?{user:{id:owner},access_token:"token-"+owner}:null}};},
  async getUser(token){return {data:{user:{id:token.slice(6),email_confirmed_at:"2026-12-16T00:00:00Z",is_anonymous:false}}};}},from:builder};
 const window={moneyRebootCloud:{openPrivacyTools(id){opened.push(id);return id===owner;}},moneyRebootAuthClient:client,moneyRebootRecoveryPending:()=>recovery,confirm:()=>true,addEventListener(k,fn){events[k]=fn;}};
 runInNewContext(source,{window,document:{querySelector:s=>nodes.get(s),createElement:create,body:{append(){}}}});
 return {get,calls,rows,opened,click:id=>get(id).listeners.click(),setOwner(v){owner=v;events["moneyreboot:auth"]({detail:{userId:v}});},
  setRecovery(v){recovery=v;events["moneyreboot:auth"]({detail:{userId:owner}});},setFail(v){fail=v;},delay(){let release;wait=new Promise(r=>release=r);return release;}};
}
test("customer can request and cancel own pending account closure without deletion",async()=>{
 const h=fixture();await settle();h.click("mr-account-privacy-open");await settle();
 assert.equal(h.get("mr-privacy-request").hidden,false);
 h.click("mr-privacy-request");await settle();
 assert.equal(h.rows.get("a").status,"pending");assert.match(h.get("mr-privacy-state").textContent,/pending manual review/);
 assert.equal(h.calls.at(-1).header,"Bearer token-a");
 h.click("mr-privacy-cancel");await settle();
 assert.equal(h.rows.size,0);assert.match(h.get("mr-privacy-state").textContent,/No account closure/);
});
test("processing request cannot be cancelled and uncertain response requires refresh",async()=>{
 const h=fixture();await settle();h.rows.set("a",{user_id:"a",status:"processing",requested_at:"2026-12-16T00:00:00Z"});
 h.click("mr-account-privacy-open");await settle();
 assert.equal(h.get("mr-privacy-cancel").hidden,true);
 assert.equal(h.get("mr-privacy-request").hidden,true);
 assert.match(h.get("mr-privacy-state").textContent,/being processed/);
 h.setFail(true);h.click("mr-privacy-refresh");await settle();
 assert.match(h.get("mr-privacy-state").textContent,/Refresh before/);
});
test("account switch or recovery hides closure UI and suppresses a delayed response",async()=>{
 const h=fixture();await settle();h.rows.set("a",{user_id:"a",status:"pending",requested_at:"2026-12-16T00:00:00Z"});
 const release=h.delay();h.click("mr-account-privacy-open");await settle();h.setOwner("b");release();await settle();
 assert.equal(h.get("mr-account-privacy").open,false);
 h.click("mr-account-privacy-open");await settle();
 assert.match(h.get("mr-privacy-state").textContent,/No account closure/);
 h.setRecovery(true);
 assert.equal(h.get("mr-account-privacy-open").hidden,true);
 assert.equal(h.get("mr-account-privacy").open,false);
});

test("privacy tools opens the verified same-account planner without changing data",async()=>{
 const h=fixture();await settle();h.click("mr-account-privacy-open");await settle();
 h.click("mr-privacy-plan-tools");await settle();
 assert.deepEqual(h.opened,["a"]);assert.equal(h.get("mr-account-privacy").open,false);assert.equal(h.rows.size,0);
 h.setRecovery(true);h.click("mr-privacy-plan-tools");await settle();assert.deepEqual(h.opened,["a"]);
});
