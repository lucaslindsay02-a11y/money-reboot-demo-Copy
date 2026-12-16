// Temporary, service-role-only sandbox smoke diagnostic. No consumer route.
// Supabase gateway JWT required; exact legacy service-role key additionally
// required. Do not log or return any token, provider row, header or error body.
import {createPlaidSandbox} from "../_shared/plaid_sandbox.mjs";
import {runSandboxSmoke} from "../_shared/bank_sandbox_smoke.mjs";
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function exactSecret(a,b){
 if(typeof a!=="string"||typeof b!=="string"||!b||a.length!==b.length)return false;
 let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}
Deno.serve(async request=>{
 if(request.method!=="POST")return json(405,{error:"method_not_allowed"});
 const admin=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!exactSecret(request.headers.get("authorization"),"Bearer "+admin)||!admin)return json(403,{error:"admin_only"});
 const body=await request.json().catch(()=>null);
 if(!body||Object.keys(body).length!==1||body.action!=="run-fictional-smoke")return json(400,{error:"invalid_action"});
 try{
  const provider=createPlaidSandbox({clientId:Deno.env.get("MONEY_REBOOT_PLAID_SANDBOX_CLIENT_ID"),clientSecret:Deno.env.get("MONEY_REBOOT_PLAID_SANDBOX_SECRET"),enabled:true});
  const result=await runSandboxSmoke(provider);
  return json(result.ok?200:502,result);
 }catch{return json(503,{error:"sandbox_not_ready"});}
});
