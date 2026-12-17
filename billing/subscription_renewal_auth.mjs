// Staged Supabase adapters. Never use user_metadata for authorization.
// Auth /user + existing current-session RPC validate the exact access token.
// The service key is used only to read the trusted membership and closure state.
import {supabaseAdminHeaders} from "../supabase/functions/_shared/supabase_server_keys.mjs";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const fail=()=>Object.assign(Error("renewal_auth_unavailable"),{code:"renewal_auth_unavailable"});
function decodeClaims(token){
 try{const parts=token.split(".");if(parts.length!==3||parts[1].length>8192)return null;const p=parts[1].replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p.padEnd(Math.ceil(p.length/4)*4,"=")),c=>c.charCodeAt(0))));}catch{return null;}
}
export function createRenewalSupabaseAdapters({url,publicKey,adminKey,enabled=false,fetchImpl=globalThis.fetch,clock=()=>Math.floor(Date.now()/1000)}={}){
 if(enabled!==true||typeof document!=="undefined"||typeof url!=="string"||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||typeof publicKey!=="string"||!publicKey||typeof adminKey!=="string"||!adminKey||publicKey===adminKey||typeof fetchImpl!=="function")throw fail();
 const adminHeaders=supabaseAdminHeaders(adminKey);
 const api=async(path,headers,body)=>{
  try{const res=await fetchImpl(url+path,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",...headers},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
   if(!res.ok){if(res.status===401||res.status===403)return null;throw fail();}return await res.json();
  }catch{throw fail();}
 };
 const authenticate=async(req)=>{
  const authorization=req.headers.get("authorization")??"";
  if(!/^Bearer \S+$/.test(authorization)||authorization.length>12000)return null;
  const access=authorization.slice(7),claims=decodeClaims(access);
  if(!uuid(claims?.sub)||!uuid(claims?.session_id)||claims.role!=="authenticated"||claims.is_anonymous===true||!Number.isSafeInteger(claims.exp)||claims.exp<=clock())return null;
  const authHeaders={"apikey":publicKey,Authorization:authorization};
  const user=await api("/auth/v1/user",authHeaders);
  if(user?.id!==claims.sub||user.role!=="authenticated"||user.is_anonymous!==false||typeof user.email_confirmed_at!=="string"||!Number.isFinite(Date.parse(user.email_confirmed_at)))return null;
  if(await api("/rest/v1/rpc/money_reboot_has_current_session",authHeaders,{})!==true)return null;
  return {userId:user.id,sessionId:claims.session_id,emailConfirmed:true,currentSession:true,anonymous:false};
 };
 const membershipStore=Object.freeze({
  async getCurrent(userId,sessionId){
   if(!uuid(userId)||!uuid(sessionId))throw fail();
   const where="&user_id=eq."+encodeURIComponent(userId)+"&limit=2";
   const [rows,closure]=await Promise.all([
    api("/rest/v1/money_reboot_memberships?select=user_id,plan,status,billing_mode,current_period_end,verified_at,stripe_customer_id,stripe_subscription_id"+where,adminHeaders),
    api("/rest/v1/money_reboot_deletion_requests?select=user_id,status"+where,adminHeaders)
   ]);
   if(!Array.isArray(rows)||rows.length>1||!Array.isArray(closure)||closure.length>1||[...rows,...closure].some(r=>r.user_id!==userId))throw fail();
   return rows.length===1?{...rows[0],pending_closure:closure.length!==0}:null;
  }
 });
 return Object.freeze({authenticate,membershipStore});
}
