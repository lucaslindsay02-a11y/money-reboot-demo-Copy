// STAGING service-only RPC transport. Only safe review fields exit the adapter;
// allowlisted server actor verified independently of the browser request.
const fail=code=>Object.assign(Error(code),{code});
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const statusSet=new Set(["active","disconnecting","review","disconnected"]);
const fields=["reviewId","version","date","label","cents","currency","direction","pending","type","category","reason","decision"];
const reasons=new Set([null,"pending","non_usd","amount_review","transfer_or_debt_payment","unclassified_or_refund"]);
const decisions=new Set(["unreviewed","approved","ignored"]);
const categories=new Set(["Housing","Food","Transport","Shopping","Entertainment","Utilities","Other"]);
export function validReviewRow(r){
 return !!r&&Object.keys(r).length===fields.length&&fields.every(k=>Object.hasOwn(r,k))&&uuid(r.reviewId)&&uuid(r.version)&&
 typeof r.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&Number.isFinite(Date.parse(r.date))&&new Date(r.date).toISOString().slice(0,10)===r.date&&
 typeof r.label==="string"&&r.label.length<=120&&(!/[\x00-\x1f\x7f]/.test(r.label))&&
 (r.cents===null||Number.isSafeInteger(r.cents)&&r.cents>=0&&r.cents<=10000000000&&r.currency==="USD")&&
 (r.currency===null||typeof r.currency==="string"&&/^[A-Z]{3}$/.test(r.currency))&&["inflow","outflow","none"].includes(r.direction)&&typeof r.pending==="boolean"&&
 [null,"Income","Expense"].includes(r.type)&&categories.has(r.category)&&reasons.has(r.reason)&&decisions.has(r.decision);
}
export function createBankLifecycleStore(client){
 if(typeof document!=="undefined"||typeof client?.rpc!=="function")throw fail("lifecycle_not_configured");
 function binding(x,withConn=true){
  if(!uuid(x.owner)||!uuid(x.session)||(withConn&&!uuid(x.connectionId)))throw fail("invalid_lifecycle_binding");
  return {p_owner:x.owner,p_session:x.session,...(withConn?{p_connection:x.connectionId}:{})};
 }
 async function rpc(name,args){
  let r;try{r=await client.rpc("money_reboot_bank_"+name,args);}catch{throw fail("bank_storage_unavailable");}
  if(!r||r.error||!Object.hasOwn(r,"data"))throw fail("bank_storage_unavailable");return r.data;
 }
 async function bool(name,args){const v=await rpc(name,args);if(typeof v!=="boolean")throw fail("invalid_lifecycle_response");return v;}
 function claim(x){if(!uuid(x.claimId))throw fail("invalid_lifecycle_binding");return {...binding(x),p_claim:x.claimId};}
 return Object.freeze({
  permitSync:x=>bool("sync_permit",binding(x)),
  current:async x=>{const r=await rpc("connection_current",binding(x,false));if(r===null)return null;if(!uuid(r?.connectionId)||!statusSet.has(r.status)||r.status==="disconnected")throw fail("invalid_lifecycle_response");return {connectionId:r.connectionId,status:r.status};},
  status:async x=>{const r=await rpc("connection_status",binding(x));if(r!==null&&!statusSet.has(r))throw fail("invalid_lifecycle_response");return r;},
  list:async x=>{const r=await rpc("review_list",{...binding(x),p_offset:x.offset,p_revision:x.revision});
   if(r===null)return null;if(r.status==="stale")return {status:"stale"};
   if(r.status!=="ready"||!Number.isSafeInteger(r.revision)||r.revision<1||!Array.isArray(r.rows)||r.rows.length>50||!r.rows.every(validReviewRow)||
      (r.nextOffset!==null&&(!Number.isSafeInteger(r.nextOffset)||r.nextOffset!==x.offset+50||r.nextOffset>30000)))throw fail("invalid_lifecycle_response");
   return {status:"ready",revision:r.revision,rows:r.rows.map(v=>Object.fromEntries(fields.map(k=>[k,v[k]]))),nextOffset:r.nextOffset};},
  decide:x=>{if(!uuid(x.reviewId)||!uuid(x.version)||!decisions.has(x.decision))throw fail("invalid_lifecycle_binding");return bool("review_decide",{...binding(x),p_review:x.reviewId,p_version:x.version,p_decision:x.decision});},
  begin:async x=>{const r=await rpc("disconnect_begin",claim(x));if(r===null)return null;
   if(r.status==="claimed"){if(!r.sealed||typeof r.sealed!=="object")throw fail("invalid_lifecycle_response");return {status:"claimed",sealed:r.sealed};}
   if(!["disconnecting","review","disconnected"].includes(r.status))throw fail("invalid_lifecycle_response");return {status:r.status};},
  finish:x=>bool("disconnect_finish",claim(x)),
  review:x=>bool("disconnect_review",claim(x))
 });
}
