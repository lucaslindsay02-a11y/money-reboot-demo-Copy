// STAGING frontend controller. Not imported by the public app. The future
// host passes its signed-in Supabase session getter and explicit QA enablement.
// Never persist capabilities, bank credentials or provider transaction data.
const endpoint="https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-bank-link";
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const validUrl=v=>{try{const u=new URL(v);return u.origin==="https://secure.plaid.com"&&!u.username&&!u.password&&/^\/hl\/[A-Za-z0-9_-]{8,250}$/.test(u.pathname)&&!u.search&&!u.hash;}catch{return false;}};
const allowed=new Set(["idle","reserved","ready","pending","throttled","exchanging","review","connected","abandoned"]);
export function createBankLinkClient({getSession,publicKey,fetcher=globalThis.fetch,enabled=false}){
 let epoch=0,scope=null,intentId=null,hostedUrl=null,expiresAt=0,busy=false,status=enabled?"idle":"disabled";
 function clear(){scope=null;intentId=null;hostedUrl=null;expiresAt=0;status=enabled?"idle":"disabled";}
 function reset(){epoch++;busy=false;clear();}
 function snapshot(){if(hostedUrl&&Date.now()>=expiresAt){hostedUrl=null;status="review";}return {status,busy,intentId,hostedUrl,expiresAt:hostedUrl?expiresAt:null};}
 async function readSession(){
  const s=await getSession?.();
  if(typeof s?.accessToken!=="string"||!uuid(s.owner)||!uuid(s.session))throw Error("sign_in_required");
  return {...s,scope:s.owner+":"+s.session};
 }
 async function call(action){
  if(!enabled)return snapshot();
  if(busy)return snapshot();
  const generation=epoch;busy=true;
  try{
   const s=await readSession();if(generation!==epoch)return snapshot();if(scope&&scope!==s.scope)clear();scope=s.scope;
   if(action==="complete"&&!intentId)return snapshot();
   const body=action==="complete"?{action,intentId}:{action};
   const r=await fetcher(endpoint,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+s.accessToken,...(publicKey?{apikey:publicKey}:{})},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
   const after=await readSession();if(generation!==epoch)return snapshot();if(after.scope!==s.scope){clear();throw Error("session_changed");}
   if(!r.ok)throw Error(r.status===409?"intent_exists":r.status===403?"sandbox_denied":"request_failed");
   const data=await r.json();if(generation!==epoch)return snapshot();
   if(action==="start"){
    const time=Date.parse(data.expiresAt);
    if(!uuid(data.intentId)||!validUrl(data.hostedUrl)||!Number.isFinite(time)||time<=Date.now()||time>Date.now()+660000)throw Error("invalid_response");
    intentId=data.intentId;hostedUrl=data.hostedUrl;expiresAt=time;status="ready";
   }else{
    if(!allowed.has(data.status))throw Error("invalid_response");
    if(action==="resume"&&data.status!=="idle"&&!uuid(data.intentId))throw Error("invalid_response");
    if(action==="resume"){intentId=data.intentId??null;hostedUrl=null;expiresAt=0;}
    status=data.status;
    if(["connected","review","abandoned","exchanging"].includes(status))hostedUrl=null;
   }
  }catch(e){
   if(generation!==epoch)return snapshot();
   if(e.message==="session_changed"||e.message==="sign_in_required"){clear();status="sign_in_required";}
   else if(e.message==="intent_exists")status="resume_required";
   else if(e.message==="sandbox_denied"){clear();status="denied";}
   else status="unavailable";
  }finally{if(generation===epoch)busy=false;}
  return snapshot();
 }
 return Object.freeze({start:()=>call("start"),check:()=>call("complete"),resume:()=>call("resume"),reset,snapshot});
}
// UI is deliberately compact: actual hosted Link opens in another tab,
// returning to Money Reboot requires clicking Check connection. No custom
// bank-login forms, fictitious success, or promise to import funds.
export function mountBankLinkPanel(root,client){
 const doc=root.ownerDocument,section=doc.createElement("section");section.className="mr-bank-connect";
 const heading=doc.createElement("h2");heading.textContent="Bank connections";
 const description=doc.createElement("p");description.textContent="Connect a fictional bank through Plaid Sandbox to test read-only transaction retrieval. No real credentials or payments.";
 const status=doc.createElement("p");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 const start=doc.createElement("button");start.type="button";start.textContent="Create secure test connection";
 const link=doc.createElement("a");link.textContent="Open Plaid Sandbox";link.target="_blank";link.rel="noopener noreferrer";link.referrerPolicy="no-referrer";
 const check=doc.createElement("button");check.type="button";check.textContent="Check connection";
 const resume=doc.createElement("button");resume.type="button";resume.textContent="Recover current session";
 const messages={disabled:"Bank connections are not yet available.",idle:"No test connection.",ready:"Open Plaid in a separate tab and return here after finishing.",pending:"Plaid has not confirmed the connection yet.",throttled:"Please wait five seconds before checking again.",reserved:"A connection is being prepared. Recover the current session before trying again.",exchanging:"Connection completion is being processed. Do not start another connection.",review:"The test needs manual review. Do not start another connection.",connected:"Fictional connection verified. Transaction import is not enabled by this panel.",abandoned:"This test was not completed.",sign_in_required:"Sign in to the approved test account.",denied:"This account cannot access bank Sandbox.",resume_required:"A test connection already exists. Recover the current session.",unavailable:"Could not confirm the connection. Recover the current session before retrying."};
 function render(){
  const v=client.snapshot();status.textContent=messages[v.status]||"Check connection status.";
  start.hidden=!["idle","abandoned"].includes(v.status);start.disabled=v.busy;
  check.hidden=!v.intentId||!["ready","pending","throttled","exchanging","unavailable"].includes(v.status);check.disabled=v.busy;
  resume.hidden=["disabled","connected","denied"].includes(v.status);resume.disabled=v.busy;
  link.hidden=!v.hostedUrl; if(v.hostedUrl)link.href=v.hostedUrl;else link.removeAttribute("href");
 }
 async function act(fn){const p=fn();render();await p;render();}
 start.addEventListener("click",()=>act(client.start));check.addEventListener("click",()=>act(client.check));resume.addEventListener("click",()=>act(client.resume));
 section.append(heading,description,status,start,link,check,resume);root.append(section);render();
 return {render,dispose(){client.reset();section.remove();}};
}
