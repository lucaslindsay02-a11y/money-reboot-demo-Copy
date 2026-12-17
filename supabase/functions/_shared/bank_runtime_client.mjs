// Server-only allowlisted RPC transport; never accepts user-controlled URL or
// sends a service secret as a bearer JWT with the new Supabase key format.
import {supabaseAdminHeaders} from "./supabase_server_keys.mjs";
export const BANK_PROJECT_URL="https://abgkkvkcslezrmbqxbht.supabase.co";
const rpcNames=new Set(["link_reserve","link_ready","link_inspect","link_claim","link_finish","link_review","link_resume","sandbox_read","sandbox_commit","connection_status","connection_current","sync_permit","review_list","review_decide","disconnect_begin","disconnect_finish","disconnect_review"].map(n=>"money_reboot_bank_"+n));
export function createBankSandboxRpcClient({project,adminKey,fetchImpl=globalThis.fetch}={}){
 if(typeof document!=="undefined"||project!==BANK_PROJECT_URL||typeof fetchImpl!=="function")throw Error("bank_rpc_unavailable");
 const headers={...supabaseAdminHeaders(adminKey),"Content-Type":"application/json"};
 return Object.freeze({async rpc(name,args){
  if(!rpcNames.has(name))return {error:true};
  try{
   const r=await fetchImpl(project+"/rest/v1/rpc/"+name,{method:"POST",headers:{...headers},body:JSON.stringify(args),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
   if(!r.ok)return {error:true};return {data:await r.json()};
  }catch{return {error:true};}
 }});
}
