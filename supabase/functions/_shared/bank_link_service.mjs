// STAGING ONLY. Trusted request verifier and transactional Link intent store
// injected by the future Edge Function. Never accept browser public tokens,
// owner/session fields, provider options, URLs or raw bank credentials.
import {isHostedSandboxUrl} from "./plaid_sandbox.mjs";
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const fail=code=>Object.assign(new Error(code),{code});
export function createSandboxLinkService({verifyRequest,store,vault,provider,enabled=false}){
 if(typeof document!=="undefined"||enabled!==true||typeof verifyRequest!=="function"||!store?.resume||!store?.reserve||!store?.ready||!store?.inspect||!store?.claim||!store?.finish||!store?.review||!vault?.sealLink||!vault?.openLink||!vault?.seal||!provider?.createHostedLink||!provider?.getHostedResult||!provider?.exchange)throw fail("link_disabled");
 async function actor(request){
  const a=await verifyRequest(request);
  if(!uuid(a?.owner)||!uuid(a?.session)||a.sandboxAllowed!==true||a.closing!==false)throw fail("sandbox_access_denied");
  return {owner:a.owner.toLowerCase(),session:a.session.toLowerCase()};
 }
 async function unchanged(request,a){const b=await actor(request);if(a.owner!==b.owner||a.session!==b.session)throw fail("session_changed");}
 async function start(request){
  const a=await actor(request),intentId=crypto.randomUUID(),binding={...a,intentId};
  if(await store.reserve(binding)!==true)throw fail("link_unavailable");
  const link=await provider.createHostedLink(a.owner);
  if(!isHostedSandboxUrl(link.hostedUrl))throw fail("invalid_link");
  const sealed=await vault.sealLink({owner:a.owner,connection:intentId,linkToken:link.linkToken});
  await unchanged(request,a);
  if(await store.ready({...binding,sealed,expiresAt:link.expiresAt})!==true)throw fail("link_unavailable");
  await unchanged(request,a);
  // The hosted URL is the sole Link capability intentionally sent to the
  // initiating browser. No raw link token, provider access token, or IDs.
  return {intentId,hostedUrl:link.hostedUrl,expiresAt:link.expiresAt};
 }
 async function complete(request,intentId){
  if(!uuid(intentId))throw fail("unknown_intent");
  const a=await actor(request),binding={...a,intentId:intentId.toLowerCase()};
  const record=await store.inspect(binding);
  if(!record)throw fail("unknown_intent");
  if(record.state==="connected")return {status:"connected",connectionId:binding.intentId};
  if(["exchanging","review","reserved","throttled","abandoned"].includes(record.state))return {status:record.state};
  if(record.state!=="ready")throw fail("invalid_intent");
  const linkToken=await vault.openLink({owner:a.owner,connection:binding.intentId,sealed:record.sealed});
  let completion;
  try{completion=await provider.getHostedResult(linkToken);}catch(e){
   if(e?.code==="ambiguous_link_result"){await store.review(binding);return {status:"review"};}
   throw fail("link_check_unavailable");
  }
  if(completion.status==="pending")return {status:"pending"};
  if(completion.status!=="completed"){await store.review(binding);return {status:"review"};}
  await unchanged(request,a);
  if(await store.claim(binding)!==true)return {status:"exchanging"};
  // The database claim is durable before calling Plaid. Never automatically
  // retry exchange, even on timeouts. Finish can quarantine a known encrypted
  // result if the owner has closed/revoked their session.
  try{
   const result=await provider.exchange(completion.publicToken);
   const sealed=await vault.seal({owner:a.owner,connection:binding.intentId,accessToken:result.accessToken});
   const finishArgs={...binding,itemId:result.itemId,sealed};
   // Two attempts to persist the exact same encrypted outcome, never a second
   // provider exchange. A lost response can conceal a committed transaction;
   // the second database CAS then returns conflict rather than creating a new
   // Item. Inspect the exact bound intent before reporting success.
   let status;
   for(let attempt=0;attempt<2;attempt++){
    try{status=await store.finish(finishArgs);break;}catch{/* transient DB transport */}
   }
   if(status==="conflict"||status===undefined){
    try{const row=await store.inspect(binding);if(row?.state==="connected")status="connected";else if(row?.state==="review")status="review";}catch{/* retain durable hold */}
   }
   if(status!=="connected"){
    if(status!=="review")try{await store.review(binding);}catch{/* durable exchanging hold */}
    return {status:"review"};
   }
   await unchanged(request,a);
   return {status:"connected",connectionId:binding.intentId};
  }catch{
   // A lost DB response may conceal a committed result. Review only changes an
   // exchanging/ready intent, never a connected one. No blind item removal.
   try{await store.review(binding);}catch{}
   return {status:"review"};
  }
 }
 async function resume(request){const a=await actor(request);const row=await store.resume(a);await unchanged(request,a);return row?{intentId:row.intentId,status:row.state}:{status:"idle"};}
 return Object.freeze({start,complete,resume});
}
