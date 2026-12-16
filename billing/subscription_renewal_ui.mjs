// Capability-gated Money Reboot renewal UI. Never grants entitlements or
// mutates a provider directly. The hosted renewal service is still staged.
const ENDPOINT="https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-renewal";
const catalog={basic:699,plus:1199},legacy={basic:999,plus:1499},familyCents=299;
const plan=x=>x==="basic"||x==="plus";
const cents=x=>Number.isSafeInteger(x)&&x>=0&&x<=1000000;
const unix=x=>Number.isSafeInteger(x)&&x>0;
const uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const same=(a,b)=>a?.owner===b?.owner&&a?.token===b?.token;
const label=(p,f)=>({basic:"Basic",plus:"Plus"}[p]||"")+(f?" + Family Pack":"");
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
const date=n=>new Date(n*1000).toLocaleDateString(undefined,{timeZone:"UTC",year:"numeric",month:"short",day:"numeric"});
function currentCapability(status,now){
 if(status?.environment!=="test"||status.renewalReady!==true||status.billingState!=="active"||status.closurePending!==false||status.cancellationScheduled!==false||
 !plan(status.membership)||typeof status.familyMembership!=="boolean"||![catalog[status.membership],legacy[status.membership]].includes(status.renewalBaseMonthlyCents))return null;
 const effectiveAt=Date.parse(status.expiresAt)/1000;
 if(!unix(effectiveAt)||effectiveAt<=now+60)return null;
 const base={plan:status.membership,family:status.familyMembership,baseMonthlyCents:status.renewalBaseMonthlyCents,effectiveAt};
 if(status.renewalState==="available")return {...base,state:"available"};
 if(status.renewalState==="scheduled"){
  const next=status.pendingRenewal;
  if(next?.verified!==true||!plan(next.targetPlan)||typeof next.targetFamily!=="boolean"||next.effectiveAt!==effectiveAt||next.accessAfterPaidRenewal!==true)return null;
  return {...base,state:"scheduled",pending:{targetPlan:next.targetPlan,targetFamily:next.targetFamily,effectiveAt}};
 }
 if(status.renewalState==="review_required")return {...base,state:"review"};
 return null;
}
function verifyQuote(q,cap,target,now){
 const expected=(target.plan===cap.plan?cap.baseMonthlyCents:catalog[target.plan])+(target.family?familyCents:0);
 if(!q||!uuid(q.quoteId)||q.currentPlan!==cap.plan||q.currentFamily!==cap.family||q.targetPlan!==target.plan||q.targetFamily!==target.family||
  q.effectiveAt!==cap.effectiveAt||!unix(q.expiresAt)||q.expiresAt<=now||q.expiresAt>now+300||q.expiresAt>=q.effectiveAt||
  q.subtotalCents!==expected||!cents(q.taxCents)||!cents(q.totalCents)||q.totalCents!==expected+q.taxCents||q.immediateChargeCents!==0||
  q.accessAfterPaidRenewal!==true||!["calculated_sandbox","sandbox_tax_not_collecting"].includes(q.taxStatus))return null;
 return Object.freeze({quoteId:q.quoteId,currentPlan:q.currentPlan,currentFamily:q.currentFamily,targetPlan:q.targetPlan,targetFamily:q.targetFamily,effectiveAt:q.effectiveAt,expiresAt:q.expiresAt,
  subtotalCents:q.subtotalCents,taxCents:q.taxCents,totalCents:q.totalCents,immediateChargeCents:0,taxStatus:q.taxStatus,accessAfterPaidRenewal:true});
}
export function createRenewalPanelController({getIdentity,stillOwner,onChange=()=>{},fetchImpl=globalThis.fetch,clock=()=>Math.floor(Date.now()/1000)}){
 let generation=0,identity=null,capability=null,quote=null,target=null,mode="hidden",message="",timer=null;
 // An ambiguous confirm locks this subscription for this page lifetime. An
 // authoritative subsequent status must explicitly report scheduled/review.
 const submitted=new Set();
 const fingerprint=()=>identity&&capability?JSON.stringify([identity.owner,capability.effectiveAt,capability.plan,capability.family]):null;
 const state=()=>({mode,capability,target,quote,message});
 const publish=()=>onChange(state());
 const clearTimer=()=>{if(timer!==null)clearTimeout(timer);timer=null};
 const clear=()=>{clearTimer();quote=null;target=null};
 const invalidate=()=>{++generation;identity=null;capability=null;clear();mode="hidden";message="";publish()};
 function configure(status,id){
  invalidate();
  if(!id?.owner||!id?.token)return;
  const cap=currentCapability(status,clock());
  if(!cap)return;
  identity={owner:id.owner,token:id.token};capability=cap;
  mode=cap.state==="available"&&submitted.has(fingerprint())?"review":cap.state;
  if(mode==="scheduled")target={plan:cap.pending.targetPlan,family:cap.pending.targetFamily};
  if(mode==="review")message="A previous plan change needs review. Do not submit it again. Contact support or check your billing status.";
  publish();
 }
 async function authorized(current){
  const pinned=identity,live=await getIdentity();
  if(current!==generation||!pinned||!same(pinned,live)||!await stillOwner(pinned.owner,pinned.token)||current!==generation)throw Error("account_changed");
  return pinned;
 }
 async function send(body,current){
  const id=await authorized(current);
  const response=await fetchImpl(ENDPOINT,{method:"POST",headers:{Authorization:"Bearer "+id.token,"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
  const result=await response.json().catch(()=>null);
  if(current!==generation||!await stillOwner(id.owner,id.token)||current!==generation)throw Error("account_changed");
  return {result,status:response.status,ok:response.ok};
 }
 function choose(p,f){
  if(!capability||!["available","quoted","quoting"].includes(mode)||!plan(p)||typeof f!=="boolean")return;
  ++generation;clear();target={plan:p,family:f};mode="available";message="";publish();
 }
 async function requestQuote(){
  if(mode!=="available"||!target||!capability||(target.plan===capability.plan&&target.family===capability.family))return;
  const current=++generation,wanted={...target};mode="quoting";message="";publish();
  try{
   const {result,ok,status}=await send({action:"quote",targetPlan:wanted.plan,targetFamily:wanted.family},current);
   if(current!==generation)return;
   if(!ok||status!==200)throw Error("quote_unavailable");
   const next=verifyQuote(result?.quote,capability,wanted,clock());
   if(!next)throw Error("quote_invalid");
   quote=next;mode="quoted";publish();
   timer=setTimeout(()=>{if(current!==generation||mode!=="quoted")return;quote=null;mode="available";message="This quote expired. Get a fresh renewal price.";publish()},Math.max(0,(quote.expiresAt-clock())*1000));
  }catch(error){
   if(current!==generation)return;
   if(error?.message==="account_changed"){invalidate();return;}
   quote=null;mode="available";message="A verified renewal price isn't available. Nothing was changed. Try getting a new quote later.";publish();
  }
 }
 async function confirm(accepted){
  if(accepted!==true||mode!=="quoted"||!quote||!capability||clock()>=quote.expiresAt)return false;
  const current=++generation,q=quote,key=fingerprint();clearTimer();mode="confirming";message="";submitted.add(key);publish();
  const consent={accepted:true,quoteId:q.quoteId,targetPlan:q.targetPlan,targetFamily:q.targetFamily,effectiveAt:q.effectiveAt,subtotalCents:q.subtotalCents,taxCents:q.taxCents,totalCents:q.totalCents,immediateChargeCents:0};
  try{
   const {result,ok,status}=await send({action:"confirm",consent},current);
   if(current!==generation)return false;
   if(!ok||status!==200||result?.status!=="scheduled"||result.effectiveAt!==q.effectiveAt||result.targetPlan!==q.targetPlan||result.targetFamily!==q.targetFamily||result.immediateChargeCents!==0||result.accessAfterPaidRenewal!==true)throw Error("confirmation_uncertain");
   quote=null;mode="scheduled";message="Your change was scheduled. Your current paid plan stays active until a verified renewal payment.";publish();return true;
  }catch(error){
   if(current!==generation)return false;
   if(error?.message==="account_changed"){invalidate();return false;}
   quote=null;mode="review";message="We could not verify the result of your plan change. Do not submit it again; check your billing status or contact support.";publish();return false;
  }
 }
 return {configure,invalidate,choose,requestQuote,confirm,state};
}
export function mountRenewalPanel({parent,getIdentity,stillOwner,fetchImpl=globalThis.fetch}){
 const wrap=document.createElement("div");wrap.className="mr-renewal-panel";wrap.hidden=true;wrap.setAttribute("role","region");wrap.setAttribute("aria-label","Manage next sandbox renewal");
 const heading=document.createElement("strong");heading.textContent="Manage next renewal";
 const current=document.createElement("p");
 const controls=document.createElement("div");controls.className="mr-renewal-choices";
 const planLabel=document.createElement("label");planLabel.textContent="Plan";
 const select=document.createElement("select");select.setAttribute("aria-label","Next renewal plan");
 for(const [value,text] of [["basic","Basic"],["plus","Plus"]]){const option=document.createElement("option");option.value=value;option.textContent=text;select.append(option);}
 planLabel.append(select);
 const familyLabel=document.createElement("label");familyLabel.className="mr-renewal-family";
 const checkbox=document.createElement("input");checkbox.type="checkbox";familyLabel.append(checkbox,document.createTextNode("Include Family Pack"));
 const preview=document.createElement("button");preview.type="button";preview.textContent="Review renewal price";
 controls.append(planLabel,familyLabel,preview);
 const summary=document.createElement("div");summary.className="mr-renewal-summary";summary.hidden=true;
 const details=document.createElement("dl");const values={};
 for(const [key,name] of [["plan","Next plan"],["date","Effective on paid renewal (UTC)"],["subtotal","Monthly subtotal"],["tax","Estimated sandbox tax"],["total","Estimated monthly total"],["today","Charge today"]]){
  const dt=document.createElement("dt");dt.textContent=name;const dd=document.createElement("dd");values[key]=dd;details.append(dt,dd);
 }
 const tax=document.createElement("p");
 const acceptLabel=document.createElement("label");acceptLabel.className="mr-renewal-family";
 const accept=document.createElement("input");accept.type="checkbox";acceptLabel.append(accept,document.createTextNode("I confirm this plan and amount for the next paid renewal."));
 const confirmButton=document.createElement("button");confirmButton.type="button";confirmButton.textContent="Schedule change";confirmButton.disabled=true;
 summary.append(details,tax,acceptLabel,confirmButton);
 const status=document.createElement("p");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 wrap.append(heading,current,controls,summary,status);parent.append(wrap);
 let lastQuoteId=null;
 const controller=createRenewalPanelController({getIdentity,stillOwner,fetchImpl,onChange({mode,capability,target,quote,message}){
  wrap.hidden=mode==="hidden";
  current.textContent=capability?"Current verified plan: "+label(capability.plan,capability.family)+". Sandbox only.":"";
  const visible=["available","quoting","quoted","confirming"].includes(mode);
  controls.hidden=!visible;summary.hidden=!(mode==="quoted"||mode==="confirming");
  if(capability){select.value=(target?.plan??capability.plan);checkbox.checked=(target?.family??capability.family);}
  select.disabled=mode==="confirming";checkbox.disabled=mode==="confirming";
  preview.disabled=mode!=="available"||!target||target.plan===capability?.plan&&target.family===capability?.family;
  preview.textContent=mode==="quoting"?"Getting verified price…":"Review renewal price";
  if(quote){
   if(lastQuoteId!==quote.quoteId){accept.checked=false;lastQuoteId=quote.quoteId;}
   values.plan.textContent=label(quote.targetPlan,quote.targetFamily);values.date.textContent=date(quote.effectiveAt);
   values.subtotal.textContent=money(quote.subtotalCents);values.tax.textContent=money(quote.taxCents);values.total.textContent=money(quote.totalCents);values.today.textContent=money(0);
   tax.textContent=quote.taxStatus==="sandbox_tax_not_collecting"?"No tax is currently collected in this Sandbox. Live tax may differ.":"Tax is a Sandbox estimate and may change.";
  }else{lastQuoteId=null;accept.checked=false;for(const el of Object.values(values))el.textContent="";tax.textContent="";}
  accept.disabled=mode!=="quoted";confirmButton.disabled=mode!=="quoted"||!accept.checked;
  confirmButton.textContent=mode==="confirming"?"Verifying schedule…":"Schedule change";
  status.textContent=mode==="scheduled"&&capability&&target?"Scheduled: "+label(target.plan,target.family)+", effective "+date(capability.effectiveAt)+" after verified payment. No immediate charge. "+message:message;
 }});
 const change=()=>controller.choose(select.value,checkbox.checked);
 select.addEventListener("change",change);checkbox.addEventListener("change",change);
 preview.addEventListener("click",()=>void controller.requestQuote());
 accept.addEventListener("change",()=>{confirmButton.disabled=controller.state().mode!=="quoted"||!accept.checked});
 confirmButton.addEventListener("click",()=>void controller.confirm(accept.checked));
 return controller;
}
