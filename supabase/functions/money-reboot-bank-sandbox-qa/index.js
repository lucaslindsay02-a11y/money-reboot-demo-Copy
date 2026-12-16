// Temporary QA-only Plaid Sandbox diagnostic. This is NOT a consumer bank
// connection route. No credentials, raw rows, provider IDs or tokens returned.
import {createPlaidSandbox} from "../_shared/plaid_sandbox.mjs";
import {runSandboxSmoke} from "../_shared/bank_sandbox_smoke.mjs";
const origin="https://money-reboot-demo.onrender.com";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Vary":"Origin","Cache-Control":"no-store"};
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json",...cors}});
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
async function authorized(request){
 const bearer=request.headers.get("authorization")||"";
 const qa=Deno.env.get("MONEY_REBOOT_TEST_FAMILY_QA_USER_ID")||"";
 const url=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_ANON_KEY")||"";
 if(!uuid(qa)||!/^Bearer\s+\S+$/.test(bearer)||!url||!key)return false;
 const headers={apikey:key,Authorization:bearer,"Content-Type":"application/json"};
 const user=await fetch(url+"/auth/v1/user",{headers});
 if(!user.ok)return false;
 const u=await user.json();
 if(u?.id!==qa||u.is_anonymous!==false||u.role!=="authenticated"||!Number.isFinite(Date.parse(u.email_confirmed_at)))return false;
 const session=await fetch(url+"/rest/v1/rpc/money_reboot_has_current_session",{method:"POST",headers,body:"{}"});
 if(!session.ok||await session.json()!==true)return false;
 const closure=await fetch(url+"/rest/v1/money_reboot_deletion_requests?select=status&user_id=eq."+encodeURIComponent(qa),{headers});
 if(!closure.ok)return false;
 const rows=await closure.json();
 return Array.isArray(rows)&&rows.length===0;
}
Deno.serve(async request=>{
 if(request.headers.get("origin")!==origin)return json(403,{error:"qa_only"});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(request.method!=="POST")return json(405,{error:"method_not_allowed"});
 try{
  if(!await authorized(request))return json(403,{error:"qa_only"});
  const body=await request.json().catch(()=>null);
  if(!body||Object.keys(body).length!==1||body.action!=="run-fictional-smoke")return json(400,{error:"invalid_action"});
  const provider=createPlaidSandbox({clientId:Deno.env.get("MONEY_REBOOT_PLAID_SANDBOX_CLIENT_ID"),clientSecret:Deno.env.get("MONEY_REBOOT_PLAID_SANDBOX_SECRET"),enabled:true});
  const result=await runSandboxSmoke(provider);
  if(!await authorized(request))return json(403,{error:"qa_session_changed"});
  return json(result.ok?200:502,result);
 }catch{return json(503,{error:"sandbox_not_ready"});}
});
