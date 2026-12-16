// Server-only Plaid Sandbox adapter. No live endpoint, payment product or
// credentials in source. Not mounted as a public endpoint.
const BASE="https://sandbox.plaid.com";
const id=v=>typeof v==="string"&&v.length>0&&v.length<=256&&!/[\s\x00-\x1f]/.test(v);
const secret=v=>typeof v==="string"&&v.length>0&&v.length<=512&&!/[\r\n]/.test(v);
const token=(v,prefix)=>id(v)&&v.startsWith(prefix);
const error=code=>Object.assign(new Error(code),{code});
const allowedErrors=new Set(["TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION","ITEM_LOGIN_REQUIRED","PRODUCT_NOT_READY","RATE_LIMIT_EXCEEDED","TRANSACTIONS_SYNC_ITEM_LIMIT_EXCEEDED","INVALID_ACCESS_TOKEN"]);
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
 return Object.freeze({createLink,exchange,createFixtureToken,syncPage,disconnect});
}
