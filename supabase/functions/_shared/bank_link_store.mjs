// Service-only staged RPC adapter; no retries, no server credentials in source.
const fail=code=>Object.assign(Error(code),{code});
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function bind(x){
 if(!uuid(x.owner)||!uuid(x.session)||!uuid(x.intentId))throw fail("invalid_link_binding");
 return {p_owner:x.owner,p_session:x.session,p_intent:x.intentId};
}
export function createBankLinkStore(client){
 if(typeof document!=="undefined"||typeof client?.rpc!=="function")throw fail("link_storage_not_configured");
 async function call(action,x,extra={}){
  const args={...bind(x),...extra};let r;
  try{r=await client.rpc("money_reboot_bank_link_"+action,args);}catch{throw fail("link_storage_unavailable");}
  if(!r||r.error||!Object.hasOwn(r,"data"))throw fail("link_storage_unavailable");
  return r.data;
 }
 async function bool(action,x,extra){const v=await call(action,x,extra);if(typeof v!=="boolean")throw fail("invalid_link_storage_response");return v;}
 return Object.freeze({
  resume:async x=>{
   if(!uuid(x.owner)||!uuid(x.session))throw fail("invalid_link_binding");
   let r;try{r=await client.rpc("money_reboot_bank_link_resume",{p_owner:x.owner,p_session:x.session});}catch{throw fail("link_storage_unavailable");}
   if(!r||r.error||!Object.hasOwn(r,"data"))throw fail("link_storage_unavailable");
   const v=r.data;if(v===null)return null;
   if(!uuid(v?.intentId)||!["reserved","ready","exchanging","review","connected"].includes(v.state))throw fail("invalid_link_storage_response");
   return {intentId:v.intentId,state:v.state};
  },
  reserve:x=>bool("reserve",x),
  ready:x=>bool("ready",x,{p_sealed:x.sealed,p_expires:x.expiresAt}),
  inspect:async x=>{const r=await call("inspect",x);if(r===null)return null;if(!["ready","reserved","exchanging","connected","review","abandoned","throttled"].includes(r?.state)||(r.state==="ready"&&!r.sealed))throw fail("invalid_link_storage_response");return r.state==="ready"?{state:r.state,sealed:r.sealed}:{state:r.state};},
  claim:x=>bool("claim",x),
  finish:async x=>{const v=await call("finish",x,{p_item:x.itemId,p_sealed:x.sealed});if(!["connected","review","conflict"].includes(v))throw fail("invalid_link_storage_response");return v;},
  review:x=>bool("review",x)
 });
}
