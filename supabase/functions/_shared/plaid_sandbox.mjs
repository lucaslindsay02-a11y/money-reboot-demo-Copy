import { awaitingFirstSession } from './plaid_link_status.mjs';
// Server-only Plaid Sandbox adapter. No live endpoint, payment product or
// credentials in source. Not mounted as a public endpoint.
const BASE="https://sandbox.plaid.com";
const id=v=>typeof v==="string"&&v.length>0&&v.length<=256&&!/[\s\x00-\x1f]/.test(v);
const secret=v=>typeof v==="string"&&v.length>0&&v.length<=512&&!/[\r\n]/.test(v);
const token=(v,prefix)=>id(v)&&v.startsWith(prefix);
const error=code=>Object.assign(new Error(code),{code});
const allowedErrors=new Set(["TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION","ITEM_LOGIN_REQUIRED","PRODUCT_NOT_READY","RATE_LIMIT_EXCEEDED","TRANSACTIONS_SYNC_ITEM_LIMIT_EXCEEDED","INVALID_ACCESS_TOKEN","ITEM_NOT_FOUND"]);
export function isHostedSandboxUrl(value){
 if(typeof value!=="string"||value.length>1024||/[\s\x00-\x1f]/.test(value))return false;
 try{const u=new URL(value);return u.origin==="https://secure.plaid.com"&&!u.username&&!u.password&&/^\/hl\/[A-Za-z0-9_-]{8,250}$/.test(u.pathname)&&!u.search&&!u.hash;}catch{return false;}
}
export function createPlaidSandbox({clientId,clientSecret,fetcher=globalThis.fetch,enabled=false}={}){
 if(typeof document!=="undefined"||enabled!==true||!secret(clientId)||!secret(clientSecret)||typeof fetcher!=="function")throw error("sandbox_not_configured");
 async function post(path,payload){
  let response;
  try{
   response=await fetcher(BASE+path,{method:"POST",redirect:"error",cache:"no-store",
      headers:{"Content-Type":"application/json","PLAID-CLIENT-ID":clientId,"PLAID-SECRET":clientSecret,"Plaid-Version":"2020-09-14"},
      body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  }catch{throw error("provider_unreachable");}
  let data;
  try{data=await response.json();}catch{throw error("provider_invalid_response");}
  if(!data||typeof data!=="object"||Array.isArray(data))throw error("provider_invalid_response");
  if(!response.ok||data.error_code)throw error(allowedErrors.has(data.error_code)?data.error_code:"provider_request_failed");
  if(!id(data.request_id))throw error("provider_invalid_response");
  return data;
 }
 async function createLink(verifiedOwner){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(verifiedOwner??""))throw error("verified_owner_required");
  const r=await post("/link/token/create",{user:{client_user_id:verifiedOwner},client_name:"Money Reboot Sandbox",language:"en",country_codes:["US"],products:["transactions"],transactions:{days_requested:90}});
  if(!token(r.link_token,"link-sandbox-")||!Number.isFinite(Date.parse(r.expiration))||Date.parse(r.expiration)<=Date.now())throw error("provider_invalid_response");
  return {linkToken:r.link_token,expiresAt:r.expiration};
 }
 // Hosted Link keeps the completion token between Plaid and this backend.
 // The URL is a short-lived bearer capability; return it only to the initiating
 // current session. Do not log, persist in the browser, or accept a caller URL.
 async function createHostedLink(verifiedOwner){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(verifiedOwner??""))throw error("verified_owner_required");
  const r=await post("/link/token/create",{user:{client_user_id:verifiedOwner},client_name:"Money Reboot Sandbox",language:"en",country_codes:["US"],products:["transactions"],transactions:{days_requested:90},hosted_link:{url_lifetime_seconds:600}});
  const expires=Date.parse(r.expiration), now=Date.now();
  if(!token(r.link_token,"link-sandbox-")||!Number.isFinite(expires)||expires<=now||expires>now+660000||!isHostedSandboxUrl(r.hosted_link_url))throw error("provider_invalid_response");
  return {linkToken:r.link_token,expiresAt:r.expiration,hostedUrl:r.hosted_link_url};
 }
 async function getHostedResult(linkToken){
  if(!token(linkToken,"link-sandbox-"))throw error("sandbox_token_required");
  const r=await post("/link/token/get",{link_token:linkToken});
  if(awaitingFirstSession(r,linkToken))return {status:"pending"};
  if(r.link_token!==linkToken||!Array.isArray(r.link_sessions))throw error("provider_invalid_response");
  if(!r.link_sessions.length)return {status:"pending"};
  // Single-Item, single-session only. Ambiguity requires operator review,
  // never select the first of multiple public tokens or accept a browser token.
  if(r.link_sessions.length!==1)throw error("ambiguous_link_result");
  const s=r.link_sessions[0];
  if(!id(s?.link_session_id)||!Number.isFinite(Date.parse(s.started_at)))throw error("provider_invalid_response");
  if(!s.finished_at)return {status:"pending"};
  if(!Number.isFinite(Date.parse(s.finished_at))||Date.parse(s.finished_at)<Date.parse(s.started_at))throw error("provider_invalid_response");
  const results=s.results?.item_add_results;
  if(results==null&&!s.on_success)return {status:"not_completed"};
  if(!Array.isArray(results)||results.length!==1||!token(results[0]?.public_token,"public-sandbox-"))throw error("ambiguous_link_result");
  if(s.on_success?.public_token&&s.on_success.public_token!==results[0].public_token)throw error("ambiguous_link_result");
  return {status:"completed",publicToken:results[0].public_token};
 }
 // Server only. Caller must verify a current, matching user and one-time link
 // intent before exchange and atomically store the token encrypted. Never return
 // this result to the browser or keep it in logs.
 async function exchange(publicToken){
  if(!token(publicToken,"public-sandbox-"))throw error("sandbox_token_required");
  const r=await post("/item/public_token/exchange",{public_token:publicToken});
  if(!token(r.access_token,"access-sandbox-")||!id(r.item_id))throw error("provider_invalid_response");
  return {accessToken:r.access_token,itemId:r.item_id};
 }
 // Diagnostic only: hard-coded fictional Sandbox institution, no caller PII.
 async function createFixtureToken(){
  const r=await post("/sandbox/public_token/create",{institution_id:"ins_109508",initial_products:["transactions"],options:{override_username:"user_good",override_password:"pass_good"}});
  if(!token(r.public_token,"public-sandbox-"))throw error("provider_invalid_response");
  return r.public_token;
 }
 async function syncPage(accessToken,cursor=""){
  if(!token(accessToken,"access-sandbox-"))throw error("sandbox_token_required");
  if(typeof cursor!=="string"||cursor.length>4096||cursor==="now")throw error("invalid_cursor");
  return post("/transactions/sync",{access_token:accessToken,cursor,count:500,options:{personal_finance_category_version:"v2"}});
 }
 // Revoke provider access before local token erasure. Uncertain outcomes must
 // be reconciled; no automatic retry on caller's behalf.
 async function disconnect(accessToken){
  if(!token(accessToken,"access-sandbox-"))throw error("sandbox_token_required");
  await post("/item/remove",{access_token:accessToken});
  return {revoked:true};
 }
 return Object.freeze({createLink,createHostedLink,getHostedResult,exchange,createFixtureToken,syncPage,disconnect});
}

