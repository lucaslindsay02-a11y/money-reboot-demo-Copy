import {verifyCompletedRenewal} from "./subscription_renewal_completion.mjs";
// Staged authenticated Sandbox HTTP handler; not hosted or enabled.
// The only browser inputs are target plan/family or exact public consent.
// Dependencies must be created server-side, including the QA-only allowlist,
// proper provider key, session validation and a private DB adapter.
import {loadVerifiedRenewalContext} from "./subscription_renewal_evidence.mjs";
import {buildRenewalPreviewRequest,issueRenewalQuote,publicRenewalQuote} from "./subscription_renewal_quote.mjs";
import {readRenewalStatus} from "./subscription_renewal_status.mjs";
import {paidSubscriptionSnapshot,scheduleConfirmedRenewal} from "./subscription_renewal_scheduler.mjs";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const MAX_BODY=4096;
async function body(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")??"")||!req.body)throw Error("invalid");
 const length=req.headers.get("content-length");if(length&&(!/^\d+$/.test(length)||Number(length)>MAX_BODY))throw Error("invalid");
 const reader=req.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let size=0,text="";
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BODY){await reader.cancel();throw Error("invalid");}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();return JSON.parse(text);}
 finally{reader.releaseLock();}
}
export function createSandboxRenewalHandler({enabled=false,origin,qaUserId,authenticate,provider,membershipStore,store,clock=()=>Math.floor(Date.now()/1000),randomId=()=>crypto.randomUUID()}={}){
 const allowedOrigin=typeof origin==="string"&&/^https:\/\/[A-Za-z0-9.-]+$/.test(origin)?origin:null;
 const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Vary":"Origin",...(allowedOrigin?{"Access-Control-Allow-Origin":allowedOrigin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info"}:{})};
 const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers});
 return async req=>{
  if(!allowedOrigin||req.headers.get("origin")!==allowedOrigin)return reply(403,{error:"renewal_denied"});
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return reply(405,{error:"renewal_method_not_allowed"});
  if(enabled!==true||!uuid(qaUserId)||typeof authenticate!=="function"||!provider||!membershipStore||!store||typeof document!=="undefined")return reply(403,{error:"renewal_disabled"});
  let input;try{input=await body(req);}catch{return reply(400,{error:"renewal_invalid_request"});}
  const isQuote=exact(input,["action","targetPlan","targetFamily"])&&input.action==="quote"&&["basic","plus"].includes(input.targetPlan)&&typeof input.targetFamily==="boolean";
  const isConfirm=exact(input,["action","consent"])&&input.action==="confirm"&&exact(input.consent,["accepted","quoteId","targetPlan","targetFamily","effectiveAt","subtotalCents","taxCents","totalCents","immediateChargeCents"])&&uuid(input.consent.quoteId);
  const isStatus=exact(input,["action"])&&input.action==="status";
  if(!isQuote&&!isConfirm&&!isStatus)return reply(400,{error:"renewal_invalid_request"});
  let auth;try{auth=await authenticate(req);}catch{return reply(503,{error:"renewal_auth_unavailable"});}
  if(auth?.userId!==qaUserId||!uuid(auth.sessionId)||auth.currentSession!==true||auth.emailConfirmed!==true||auth.anonymous!==false)return reply(403,{error:"renewal_denied"});
  const key=quoteId=>({quoteId,userId:auth.userId,sessionId:auth.sessionId});
  const load=async target=>{
   const current=await authenticate(req);
   if(current?.userId!==auth.userId||current?.sessionId!==auth.sessionId||current.currentSession!==true||current.emailConfirmed!==true||current.anonymous!==false)throw Object.assign(Error("renewal_auth_required"),{code:"renewal_auth_required"});
   return loadVerifiedRenewalContext({auth:current,target,provider,membershipStore,clock});
  };
  try{
   if(isStatus)return reply(200,await readRenewalStatus({auth,reauthenticate:()=>authenticate(req),provider,membershipStore,store,clock}));
   if(isQuote){
    const context=await load({plan:input.targetPlan,family:input.targetFamily});
    const pv=await provider.preview(buildRenewalPreviewRequest(context));
    const record=issueRenewalQuote({context,preview:pv,quoteId:randomId()});
    // Detect unsupported subscription settings before storing a quote or
    // asking the fictional customer for confirmation.
    paidSubscriptionSnapshot(context.subscription,record.proposal);
    const receipt=await store.readReceipt({userId:auth.userId,sessionId:auth.sessionId,subscriptionId:context.subscriptionId,effectiveAt:record.proposal.effectiveAt});
    if(receipt?.eligible!==true)return reply(409,{error:"renewal_quote_unavailable"});
    if(receipt.claim!==null){
     const proof=await verifyCompletedRenewal({claim:receipt.claim,context,provider});
     const fresh=await load({plan:input.targetPlan,family:input.targetFamily});
     if(JSON.stringify(paidSubscriptionSnapshot(fresh.subscription,record.proposal))!==JSON.stringify(paidSubscriptionSnapshot(context.subscription,record.proposal))||fresh.verifiedMembership.periodEnd!==proof.periodEnd||await store.completePrior({userId:auth.userId,sessionId:auth.sessionId,subscriptionId:context.subscriptionId,proof})!==true)return reply(409,{error:"renewal_quote_unavailable"});
    }
    if(await store.saveQuote(record)!==true)return reply(409,{error:"renewal_quote_unavailable"});
    return reply(200,{quote:publicRenewalQuote(record)});
   }
   const record=await store.loadQuote(key(input.consent.quoteId));
   if(!record||record.ownerId!==auth.userId||record.sessionId!==auth.sessionId||record.quoteId!==input.consent.quoteId||record.quote?.expiresAt<=clock())return reply(409,{error:"renewal_quote_refresh_required"});
   const target={plan:record.proposal.targetPlan,family:record.proposal.targetFamily};
   return reply(200,await scheduleConfirmedRenewal({enabled:true,record,consent:input.consent,store,provider,loadFreshContext:()=>load(target)}));
  }catch(e){
   const codes=new Set(["renewal_requires_reconciliation","renewal_claim_unavailable","renewal_quote_refresh_required","renewal_membership_review_required","renewal_payment_review_required","preview_requires_review","unsupported_subscription_configuration"]);
   const error=codes.has(e?.code)?e.code:"renewal_unavailable";
   return reply(error==="renewal_requires_reconciliation"?202:409,{error});
  }
 };
}
