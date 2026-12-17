// Hosted with an explicit build-time interlock. Do not deploy enabled. Never use SUPABASE_DB_URL or the
// project's administrator role for customer-originated renewal requests.
import postgres from "npm:postgres@3.4.7";
import {createRenewalRuntime} from "../../../billing/subscription_renewal_runtime.mjs";
const permittedSql=new Set([
 "select money_reboot_private.complete_renewal_claim($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::timestamptz,$8::timestamptz,$9::timestamptz) as value",
 "select money_reboot_private.read_renewal_claim_receipt($1::uuid,$2::uuid,$3::text,$4::timestamptz) as value",
 "select money_reboot_private.store_renewal_quote($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::timestamptz,$7::timestamptz,$8::jsonb) as value",
 "select money_reboot_private.load_renewal_quote($1::uuid,$2::uuid,$3::uuid) as value",
 "select money_reboot_private.reserve_renewal_claim($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::timestamptz,$7::timestamptz,$8::jsonb) as value",
 "select money_reboot_private.begin_renewal_provider_call($1::uuid,$2::uuid,$3::uuid) as value",
 "select money_reboot_private.record_renewal_schedule_created($1::uuid,$2::uuid,$3::uuid,$4::text) as value",
 "select money_reboot_private.begin_renewal_schedule_update($1::uuid,$2::uuid,$3::uuid,$4::text) as value",
 "select money_reboot_private.finish_renewal_provider_call($1::uuid,$2::uuid,$3::uuid,$4::text,$5::boolean) as value",
]);
// Keep false until the dedicated worker login and QA allowlist are provisioned
// and the authorized account integration is ready for an isolated test.
const HOSTED_QA_BUILD_ENABLED=false;
const handler=createRenewalRuntime({
 env:(name:string)=>name==="MONEY_REBOOT_RENEWAL_SANDBOX_ENABLED"&&!HOSTED_QA_BUILD_ENABLED?"false":Deno.env.get(name),
 connect:(workerUrl:string)=>{
  // One connection at most per warm instance. Transaction-mode pooler
  // does not support prepared statements. SSL must verify the certificate.
  const sql=postgres(workerUrl,{max:1,prepare:false,ssl:{rejectUnauthorized:true},connect_timeout:5,idle_timeout:10,max_lifetime:60});
  return async (statement:string,params:unknown[])=>{
   if(!permittedSql.has(statement)||!Array.isArray(params)||params.length>9)throw Error("renewal_query_denied");
   return await sql.begin(async tx=>{
    // Verify the actual DB session identity, not just the URL's username.
    const role=await tx`select current_user as name`;
    if(role.length!==1||role[0].name!=="money_reboot_renewal_worker")throw Error("renewal_role_denied");
    const rows=await tx.unsafe(statement,params as any[]);
    return {rows:Array.from(rows)};
   });
  };
 },
});
Deno.serve(handler);
