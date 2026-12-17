import test from "node:test";
import assert from "node:assert/strict";
import {createRenewalRuntime,RENEWAL_ORIGIN} from "../billing/subscription_renewal_runtime.mjs";
const user="f1d9d7d9-9999-4444-aaaa-000000000001";
const dbUrl="postgresql://money_reboot_renewal_worker.abgkkvkcslezrmbqxbht:synthetic-password@aws-0-us-east-1.pooler.supabase.com:6543/postgres";
const env={
 MONEY_REBOOT_RENEWAL_SANDBOX_ENABLED:"true",MONEY_REBOOT_RENEWAL_SANDBOX_USER_ID:user,MONEY_REBOOT_TEST_FAMILY_QA_USER_ID:user,
 MONEY_REBOOT_TEST_FAMILY_ENABLED:"true",MONEY_REBOOT_TEST_FAMILY_WEBHOOK_ENABLED:"true",MONEY_REBOOT_TEST_WEBHOOK_ENABLED:"true",
 SUPABASE_URL:"https://abgkkvkcslezrmbqxbht.supabase.co",SUPABASE_ANON_KEY:"fictional-anon",SUPABASE_SERVICE_ROLE_KEY:"fictional-service",
 MONEY_REBOOT_STRIPE_TEST_KEY:"sk_test_fictional",MONEY_REBOOT_RENEWAL_WORKER_DB_URL:dbUrl,
 SUPABASE_DB_URL:"postgresql://postgres:admin-password@db.abgkkvkcslezrmbqxbht.supabase.co:5432/postgres"
};
function build(override={}){
 const values={...env,...override};let connects=0,queries=0,requests=0;
 const handler=createRenewalRuntime({env:k=>values[k],connect(value){connects++;assert.equal(value,dbUrl);return async()=>{queries++;throw Error("should not query")}},fetchImpl:async()=>{requests++;throw Error("should not fetch")}});
 const req=(origin=RENEWAL_ORIGIN,method="POST")=>new Request("https://fixture.invalid",{method,headers:{origin,"Content-Type":"application/json"},...(method==="POST"?{body:JSON.stringify({action:"quote",targetPlan:"basic",targetFamily:true})}:{})});
 return {handler,req,counts:()=>({connects,queries,requests})};
}
test("disabled or incomplete deployment never initializes DB or provider",async()=>{
 for(const override of [
  {MONEY_REBOOT_RENEWAL_SANDBOX_ENABLED:"false"},{MONEY_REBOOT_RENEWAL_SANDBOX_USER_ID:"invalid"},{MONEY_REBOOT_TEST_FAMILY_QA_USER_ID:"different"},{MONEY_REBOOT_TEST_FAMILY_ENABLED:"false"},{MONEY_REBOOT_TEST_WEBHOOK_ENABLED:"false"},{MONEY_REBOOT_TEST_FAMILY_WEBHOOK_ENABLED:"false"},
  {SUPABASE_URL:"https://other.supabase.co"},{SUPABASE_SERVICE_ROLE_KEY:env.SUPABASE_ANON_KEY},{MONEY_REBOOT_STRIPE_TEST_KEY:"sk_live_never"},{MONEY_REBOOT_RENEWAL_WORKER_DB_URL:undefined},
  {MONEY_REBOOT_RENEWAL_WORKER_DB_URL:env.SUPABASE_DB_URL},{MONEY_REBOOT_RENEWAL_WORKER_DB_URL:dbUrl.replace("money_reboot_renewal_worker","postgres")},{MONEY_REBOOT_RENEWAL_WORKER_DB_URL:dbUrl.replace(".abgkkvkcslezrmbqxbht",".other")},{MONEY_REBOOT_RENEWAL_WORKER_DB_URL:dbUrl.replace("pooler.supabase.com","fake.invalid")},{MONEY_REBOOT_RENEWAL_WORKER_DB_URL:dbUrl.replace("6543","5432")},{MONEY_REBOOT_RENEWAL_WORKER_DB_URL:dbUrl+"?sslmode=disable"}
 ]){
  const f=build(override);const res=await f.handler(f.req());
  assert.equal(res.status,403);assert.deepEqual(await res.json(),{error:"renewal_disabled"});assert.deepEqual(f.counts(),{connects:0,queries:0,requests:0});
 }
});
test("valid config uses only dedicated worker factory and still requires real verified auth",async()=>{
 const f=build();assert.deepEqual(f.counts(),{connects:1,queries:0,requests:0});
 const res=await f.handler(f.req());assert.equal(res.status,403);assert.deepEqual(await res.json(),{error:"renewal_denied"});
 const cors=await f.handler(f.req("https://other.invalid","OPTIONS"));assert.equal(cors.status,403);
 assert.deepEqual(f.counts(),{connects:1,queries:0,requests:0});
});
test("unavailable worker fails closed, with no raw credential in response",async()=>{
 const handler=createRenewalRuntime({env:k=>env[k],connect(){throw Error("connection string "+dbUrl)}});
 const res=await handler(new Request("https://fixture.invalid",{method:"POST",headers:{origin:RENEWAL_ORIGIN}}));
 assert.equal(res.status,403);assert.deepEqual(await res.json(),{error:"renewal_disabled"});
});
test("modern Supabase defaults configure the restricted worker without legacy keys",async()=>{
 const modern={SUPABASE_ANON_KEY:undefined,SUPABASE_SERVICE_ROLE_KEY:undefined,SUPABASE_PUBLISHABLE_KEYS:'{"default":"sb_publishable_fixture"}',SUPABASE_SECRET_KEYS:'{"default":"sb_secret_fixture"}'};
 const f=build(modern);assert.deepEqual(f.counts(),{connects:1,queries:0,requests:0});
 const res=await f.handler(f.req());assert.equal(res.status,403);assert.deepEqual(await res.json(),{error:"renewal_denied"});
 for(const bad of [{SUPABASE_SECRET_KEYS:"{}"},{SUPABASE_PUBLISHABLE_KEYS:'{"default":"sb_secret_wrong"}'}]){
  const g=build({...modern,...bad,SUPABASE_ANON_KEY:"legacy-public",SUPABASE_SERVICE_ROLE_KEY:"legacy-admin"});
  assert.equal((await g.handler(g.req())).status,403);assert.deepEqual(g.counts(),{connects:0,queries:0,requests:0});
 }
});
