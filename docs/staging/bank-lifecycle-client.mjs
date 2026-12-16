// STAGING UI for allowlisted fictional transactions. No active app import.
// UI receives only internal row IDs and sanitized normalized display fields.
const endpoint="https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-bank-link";
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const cleanRow=r=>r&&uuid(r.reviewId)&&uuid(r.version)&&typeof r.label==="string"&&r.label.length<=120&&
 typeof r.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&
 (r.cents===null||Number.isSafeInteger(r.cents)&&r.cents>=0&&r.currency==="USD")&&typeof r.pending==="boolean"&&
 ["unreviewed","approved","ignored"].includes(r.decision)&&[null,"Income","Expense"].includes(r.type)&&
 ["Housing","Food","Transport","Shopping","Entertainment","Utilities","Other"].includes(r.category)&&
 [null,"pending","non_usd","amount_review","transfer_or_debt_payment","unclassified_or_refund"].includes(r.reason);
export function createBankLifecycleClient({getSession,publicKey,fetcher=globalThis.fetch,enabled=false}){
 let epoch=0,scope=null,connectionId=null,rows=[],revision=null,nextOffset=null,busy=false,status=enabled?"idle":"disabled",notice="";
 function reset(){epoch++;scope=null;connectionId=null;rows=[];revision=null;nextOffset=null;busy=false;status=enabled?"idle":"disabled";notice="";}
 const snapshot=()=>({status,notice,busy,connectionId,rows:rows.map(r=>({...r})),nextOffset});
 async function session(){
  const s=await getSession?.();if(!s||!uuid(s.owner)||!uuid(s.session)||typeof s.accessToken!=="string"||!s.accessToken)throw Error("signin");
  return {...s,scope:s.owner+":"+s.session};
 }
 async function run(action,extra={}){
  if(!enabled||busy)return snapshot();let generation=epoch;
  busy=true;notice="";
  try{
   const s=await session();
   if(scope&&scope!==s.scope){reset();generation=epoch;busy=true;if(action!=="current"){status="idle";return snapshot();}}
   scope=s.scope;
   if(action!=="current"&&!connectionId)return snapshot();
   const body=action==="current"?{action}:{action,connectionId,...extra};
   const headers={"Content-Type":"application/json",Authorization:"Bearer "+s.accessToken};if(publicKey)headers.apikey=publicKey;
   const response=await fetcher(endpoint,{method:"POST",headers,body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000)});
   const data=await response.json();
   const current=await session();if(generation!==epoch)return snapshot();
   if(current.scope!==s.scope){reset();status="idle";notice="Account changed. Reload your bank connections.";return snapshot();}
   if(!response.ok)throw Error(response.status===403?"signin":"request");
   if(action==="current"){
    if(data.status==="none"){connectionId=null;status="none";rows=[];revision=null;nextOffset=null;}
    else if(uuid(data.connectionId)&&["active","disconnecting","review"].includes(data.status)){connectionId=data.connectionId;status=data.status;rows=[];revision=null;nextOffset=null;}
    else throw Error("response");
   }else if(action==="list"){
    if(data.status==="stale"){rows=[];revision=null;nextOffset=null;notice="Transactions changed. Reload the review list.";}
    else if(data.status==="ready"&&Number.isSafeInteger(data.revision)&&Array.isArray(data.rows)&&data.rows.length<=50&&data.rows.every(cleanRow)&&
      (data.nextOffset===null||Number.isSafeInteger(data.nextOffset)&&data.nextOffset===extra.offset+50)){
     // Copy only known display fields; no raw transaction or provider IDs.
     rows=data.rows.map(({reviewId,version,date,label,cents,currency,direction,pending,type,category,reason,decision})=>({reviewId,version,date,label,cents,currency,direction,pending,type,category,reason,decision}));
     revision=data.revision;nextOffset=data.nextOffset;
    }else throw Error("response");
   }else if(action==="sync"){rows=[];revision=null;nextOffset=null;notice=data.synced===true?"Sync complete. Review the latest fictional transactions.":data.status==="throttled"?"Please wait at least 30 seconds before syncing again.":"Sync not confirmed.";}
   else if(action==="decide"){rows=[];revision=null;nextOffset=null;notice=data.status==="saved"?"Review saved. Manual finances were not changed.":"Transaction changed or cannot be approved. Reload to review.";}
   else if(action==="disconnect"){if(!["disconnected","disconnecting","review"].includes(data.status))throw Error("response");status=data.status;rows=[];revision=null;nextOffset=null;notice=status==="disconnected"?"Bank revoked and private imported rows removed. Manual finances unchanged.":"Further syncing stopped. Await confirmed revocation or support review.";}
  }catch(e){
   if(generation===epoch){rows=[];revision=null;nextOffset=null;
    if(e.message==="signin"){reset();status="denied";notice="Sign in to the approved fictional test account.";}
    else{notice="Request not confirmed. Reload current connection before retrying.";status="unavailable";}
   }
  }finally{if(epoch===generation)busy=false;}
  return snapshot();
 }
 return Object.freeze({snapshot,reset,current:()=>run("current"),sync:()=>status==="active"?run("sync"):Promise.resolve(snapshot()),
  list:()=>status==="active"?run("list",{offset:0,revision:null}):Promise.resolve(snapshot()),
  next:()=>status==="active"&&nextOffset!==null?run("list",{offset:nextOffset,revision}):Promise.resolve(snapshot()),
  decide:(reviewId,decision)=>{const r=rows.find(v=>v.reviewId===reviewId);return status==="active"&&r?run("decide",{reviewId,version:r.version,decision}):Promise.resolve(snapshot());},
  disconnect:confirmed=>confirmed===true&&status==="active"?run("disconnect",{confirm:true}):Promise.resolve(snapshot())});
}
export function mountBankLifecyclePanel(root,client){
 const doc=root.ownerDocument,section=doc.createElement("section");
 section.className="mr-bank-review";
 const add=(tag,text,parent=section)=>{const e=doc.createElement(tag);if(text)e.textContent=text;parent.append(e);return e;};
 add("h2","Bank transaction review");
 add("p","Sandbox only. Approved bank entries stay in a separate review ledger. Compare against manually entered finances; these controls do not alter your budget.");
 const notice=add("p","");notice.setAttribute("role","status");notice.setAttribute("aria-live","polite");
 const controls=add("div","");controls.className="mr-bank-controls";
 const button=(label,fn,parent=controls)=>{const b=add("button",label,parent);b.type="button";b.addEventListener("click",fn);return b;};
 function act(fn){const p=fn();render();return p.then(render);}
 const refresh=button("Check connection",()=>act(client.current));
 const sync=button("Sync transactions",()=>act(client.sync));
 const list=button("Review transactions",()=>act(client.list));
 const next=button("Next 50",()=>act(client.next));
 const disconnect=button("Disconnect bank",()=>{confirmation.hidden=false;confirm.focus();});
 const confirmation=add("div","");confirmation.hidden=true;confirmation.setAttribute("role","group");confirmation.setAttribute("aria-label","Confirm disconnect");
 add("p","Disconnecting stops bank syncing and removes private reviewed bank transactions after Plaid confirms revocation. Manually entered records stay unchanged.",confirmation);
 const confirm=button("Confirm disconnect",()=>{confirmation.hidden=true;act(()=>client.disconnect(true));},confirmation);
 button("Keep connection",()=>{confirmation.hidden=true;disconnect.focus();},confirmation);
 const table=add("table","");table.setAttribute("aria-label","Fictional bank transactions");const head=add("thead","",table),hrow=add("tr","",head);
 for(const label of ["Date","Transaction","Amount","Category","Review","Actions"]){const h=add("th",label,hrow);h.scope="col";}
 const tbody=add("tbody","",table);
 const reasonLabels={pending:"Pending",non_usd:"Not USD",amount_review:"Amount needs review",transfer_or_debt_payment:"Transfer / debt payment",unclassified_or_refund:"Needs classification"};
 function amount(r){return r.cents===null?"Not included":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(r.cents/100);}
 function render(){
  const v=client.snapshot(),active=v.status==="active",enabled=v.status!=="disabled";
  notice.textContent=v.notice||({disabled:"Bank review is not available yet.",idle:"Check your test connection.",none:"No connected test bank.",active:"Connected to a fictional test bank.",disconnecting:"Disconnect in progress; syncing blocked.",review:"Manual support review required; syncing blocked.",disconnected:"Test bank disconnected.",denied:"Approved test account required.",unavailable:"Connection status unconfirmed."}[v.status]||"");
  refresh.hidden=!enabled;sync.hidden=list.hidden=disconnect.hidden=!active;next.hidden=!active||v.nextOffset===null;
  for(const b of [refresh,sync,list,next,disconnect,confirm])b.disabled=v.busy;
  if(!active)confirmation.hidden=true;
  tbody.replaceChildren();table.hidden=!active||v.rows.length===0;
  for(const r of v.rows){
   const tr=add("tr","",tbody);add("td",r.date,tr);add("td",r.label,tr);add("td",(r.direction==="inflow"?"+":r.direction==="outflow"?"−":"")+amount(r),tr);add("td",r.category,tr);
   add("td",r.reason?reasonLabels[r.reason]:r.decision==="approved"?"Approved":r.decision==="ignored"?"Ignored":"Needs review",tr);const actions=add("td","",tr);
   if(!r.reason&&r.decision!=="approved"){const b=button("Approve",()=>act(()=>client.decide(r.reviewId,"approved")),actions);b.disabled=v.busy;}
   if(r.decision!=="ignored"){const b=button("Ignore",()=>act(()=>client.decide(r.reviewId,"ignored")),actions);b.disabled=v.busy;}
   if(r.decision!=="unreviewed"){const b=button("Undo",()=>act(()=>client.decide(r.reviewId,"unreviewed")),actions);b.disabled=v.busy;}
  }
 }
 root.append(section);render();return {render,dispose(){client.reset();section.remove();}};
}
