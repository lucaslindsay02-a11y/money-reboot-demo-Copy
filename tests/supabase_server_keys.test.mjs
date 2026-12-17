import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {selectSupabaseServerKeys,supabaseAdminHeaders} from "../supabase/functions/_shared/supabase_server_keys.mjs";
import {BANK_PROJECT_URL,createBankSandboxRpcClient} from "../supabase/functions/_shared/bank_runtime_client.mjs";
const modern={SUPABASE_PUBLISHABLE_KEYS:'{"default":"sb_publishable_fixture"}',SUPABASE_SECRET_KEYS:'{"default":"sb_secret_fixture"}'};
const legacy={SUPABASE_ANON_KEY:"legacy-public-fixture",SUPABASE_SERVICE_ROLE_KEY:"legacy-admin-fixture"};
const select=values=>selectSupabaseServerKeys(name=>values[name]);
test("modern default keys win, absent dictionaries alone permit legacy compatibility",()=>{
 assert.deepEqual(select({...legacy,...modern}),{publicKey:"sb_publishable_fixture",adminKey:"sb_secret_fixture"});
 assert.deepEqual(select(modern),select({...legacy,...modern}));
 assert.deepEqual(select(legacy),{publicKey:legacy.SUPABASE_ANON_KEY,adminKey:legacy.SUPABASE_SERVICE_ROLE_KEY});
 assert.deepEqual(supabaseAdminHeaders("sb_secret_fixture"),{apikey:"sb_secret_fixture"});
 assert.deepEqual(supabaseAdminHeaders(legacy.SUPABASE_SERVICE_ROLE_KEY),{apikey:legacy.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+legacy.SUPABASE_SERVICE_ROLE_KEY});
});
test("malformed present dictionaries and wrong-role secrets fail closed",()=>{
 for(const raw of ["","not-json","null","[]","{}",'{"default":null}','{"default":"sb_secret_"}','{"default":"sb_publishable_wrong"}','{"default":"sb_secret_bad space"}']){
  assert.equal(select({...legacy,...modern,SUPABASE_SECRET_KEYS:raw}),null);
 }
 assert.equal(select({...legacy,...modern,SUPABASE_PUBLISHABLE_KEYS:'{"default":"sb_secret_wrong"}'}),null);
 assert.equal(select({...legacy,SUPABASE_SERVICE_ROLE_KEY:legacy.SUPABASE_ANON_KEY}),null);
 assert.equal(select({...legacy,SUPABASE_ANON_KEY:"sb_secret_wrong"}),null);
 assert.throws(()=>supabaseAdminHeaders("sb_publishable_wrong"),/server_key_unavailable/);
});
test("bank privileged transport uses project-bound, redacted, allowlisted calls only",async()=>{
 const calls=[];let failure=false;
 const fetchImpl=async(url,init)=>{calls.push({url,init});if(failure)throw Error("private provider detail");return {ok:true,json:async()=>({eligible:false})};};
 const client=createBankSandboxRpcClient({project:BANK_PROJECT_URL,adminKey:"sb_secret_fixture",fetchImpl});
 assert.deepEqual(await client.rpc("unapproved_rpc",{}),{error:true});assert.equal(calls.length,0);
 assert.throws(()=>createBankSandboxRpcClient({project:"https://other.supabase.co",adminKey:"sb_secret_fixture",fetchImpl}),/bank_rpc_unavailable/);
 assert.deepEqual(await client.rpc("money_reboot_bank_sync_permit",{fixture:true}),{data:{eligible:false}});
 assert.equal(calls[0].url,BANK_PROJECT_URL+"/rest/v1/rpc/money_reboot_bank_sync_permit");
 assert.deepEqual(calls[0].init.headers,{apikey:"sb_secret_fixture","Content-Type":"application/json"});
 assert.equal(calls[0].init.redirect,"error");assert.equal(calls[0].init.cache,"no-store");
 failure=true;assert.deepEqual(await client.rpc("money_reboot_bank_sync_permit",{}),{error:true});
});
test("retired bank diagnostic is disabled in both source entrypoints",async()=>{
 const js=await readFile(new URL("../supabase/functions/money-reboot-bank-sandbox-qa/index.js",import.meta.url),"utf8");
 const ts=await readFile(new URL("../supabase/functions/money-reboot-bank-sandbox-qa/index.ts",import.meta.url),"utf8");
 assert.equal(js,ts);assert.match(js,/qa_disabled/);assert.doesNotMatch(js,/fetch\(|Deno\.env|import\s/);
});
