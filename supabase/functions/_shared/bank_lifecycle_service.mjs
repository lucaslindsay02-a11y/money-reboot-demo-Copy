// STAGING: all users must be verified, allowlisted fictional QA actors.
// A successful provider removal is required before local erasure. Unknown
// results are held for operator review; never retry a provider operation.
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const fail=code=>Object.assign(Error(code),{code});
export function createBankLifecycleService({verifyRequest,store,vault,provider,syncService,enabled=false}){
 if(typeof document!=="undefined"||enabled!==true||typeof verifyRequest!=="function"||!store?.permitSync||!store?.status||!store?.current||!store?.list||!store?.decide||!store?.begin||!store?.finish||!store?.review||!vault?.open||!provider?.disconnect||!syncService?.sync)throw fail("lifecycle_disabled");
 async function actor(request){const a=await verifyRequest(request);if(!uuid(a?.owner)||!uuid(a?.session)||a.sandboxAllowed!==true||a.closing!==false)throw fail("sandbox_access_denied");return {owner:a.owner.toLowerCase(),session:a.session.toLowerCase()};}
 async function unchanged(request,a){const v=await actor(request);if(v.owner!==a.owner||v.session!==a.session)throw fail("session_changed");}
 async function bound(request,connectionId){if(!uuid(connectionId))throw fail("unknown_connection");return {...await actor(request),connectionId:connectionId.toLowerCase()};}
 async function current(request){const a=await actor(request);const row=await store.current(a);await unchanged(request,a);return row||{status:"none"};}
 async function status(request,connectionId){const a=await bound(request,connectionId);const v=await store.status(a);await unchanged(request,a);if(v===null)throw fail("unknown_connection");return {status:v};}
 async function sync(request,connectionId){const a=await bound(request,connectionId);if(await store.status(a)!=="active")throw fail("unknown_connection");if(await store.permitSync(a)!==true)return {status:"throttled"};const v=await syncService.sync(request,a.connectionId);await unchanged(request,a);return v;}
 async function list(request,connectionId,offset=0,revision=null){
  if(!Number.isSafeInteger(offset)||offset<0||offset>30000||(revision!==null&&(!Number.isSafeInteger(revision)||revision<1))||(offset>0&&revision===null))throw fail("invalid_page");
  const a=await bound(request,connectionId),row=await store.list({...a,offset,revision});await unchanged(request,a);if(row===null)throw fail("unknown_connection");return row;
 }
 async function decide(request,{connectionId,reviewId,version,decision}){
  if(!uuid(reviewId)||!uuid(version)||!["approved","ignored","unreviewed"].includes(decision))throw fail("invalid_decision");
  const a=await bound(request,connectionId),ok=await store.decide({...a,reviewId,version,decision});await unchanged(request,a);return {status:ok?"saved":"stale"};
 }
 async function disconnect(request,connectionId){
  const a=await bound(request,connectionId),claim={...a,claimId:crypto.randomUUID()};
  const row=await store.begin(claim);if(!row)throw fail("unknown_connection");
  if(row.status!=="claimed"){await unchanged(request,a);return {status:row.status};}
  // Even if the session changes after the durable claim, trusted service must
  // complete revocation or quarantine. Never return bank data to stale session.
  let revoked=false;
  try{
   const accessToken=await vault.open({owner:a.owner,connection:a.connectionId,sealed:row.sealed});
   revoked=(await provider.disconnect(accessToken))?.revoked===true;
  }catch{/* hold */}
  if(revoked){
   // Local finalization is idempotent and has no provider call. Retry one
   // transport-uncertain commit with exactly the same internal claim.
   for(let i=0;i<2;i++){
    try{if(await store.finish(claim)===true){await unchanged(request,a);return {status:"disconnected"};}}
    catch(e){if(["sandbox_access_denied","session_changed"].includes(e?.code))throw e;}
   }
  }
  try{await store.review(claim);}catch{/* durable disconnecting state remains */}
  await unchanged(request,a);
  return {status:"review"};
 }
 return Object.freeze({current,status,sync,list,decide,disconnect});
}
