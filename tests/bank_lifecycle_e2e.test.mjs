// CI disposable database only. Never point at Supabase or a real bank.
// Exercises the actual browser controllers, HTTP route, service, vault and SQL
// through PostgreSQL; the Plaid and Supabase Auth network responses are mocked.
import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createPlaidSandbox} from "../supabase/functions/_shared/plaid_sandbox.mjs";
import {createSandboxTokenVault} from "../supabase/functions/_shared/bank_token_vault.mjs";
import {createBankLinkStore} from "../supabase/functions/_shared/bank_link_store.mjs";
import {createSandboxLinkService} from "../supabase/functions/_shared/bank_link_service.mjs";
import {createBankLifecycleStore} from "../supabase/functions/_shared/bank_lifecycle_store.mjs";
import {createBankLifecycleService} from "../supabase/functions/_shared/bank_lifecycle_service.mjs";
import {createBankSandboxStore} from "../supabase/functions/_shared/bank_sandbox_store.mjs";
import {createSandboxSyncService} from "../supabase/functions/_shared/bank_sync_service.mjs";
import {createSandboxLinkHandler,createVerifiedSandboxActor} from "../supabase/functions/_shared/bank_link_http.mjs";
import {createBankLinkClient} from "../docs/staging/bank-link-client.mjs";
import {createBankLifecycleClient} from "../docs/staging/bank-lifecycle-client.mjs";
const owner="00000000-0000-4000-8000-000000000003",session="30000000-0000-4000-8000-000000000003";
const origin="https://money-reboot-demo.onrender.com";
const rpcNames=new Set(["link_reserve","link_ready","link_inspect","link_claim","link_finish","link_review","link_resume","sandbox_read","sandbox_commit","connection_status","connection_current","sync_permit","review_list","review_decide","disconnect_begin","disconnect_finish","disconnect_review"].map(n=>"money_reboot_bank_"+n));
const quote=v=>"'"+String(v).replace(/'/g,"''")+"'";
const arg=v=>v===null?"null":typeof v==="object"?quote(JSON.stringify(v))+"::jsonb":typeof v==="number"&&Number.isSafeInteger(v)?String(v):quote(v);
function sql(command){return execFileSync("sudo",["-u","postgres","psql","-X","-qAt","-v","ON_ERROR_STOP=1","-d","money_reboot_bank_fixture","-c",command],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:15000}).trim();}
test("full fictional bank journey against disposable PostgreSQL", {skip:process.env.RUN_BANK_DB_E2E!=="1"},async()=>{
 // Explicit guard: local CI service only; no connection URI or remote DB argument.
 assert.equal(process.env.CI,"true");
 sql(`insert into auth.users(id) values('${owner}');
 insert into auth.sessions values('${session}','${owner}',null);
 insert into bank_sandbox_private.allowed_owners values('${owner}',true);
 create table public.bank_e2e_manual_fixture(owner_id uuid primary key,plan jsonb not null);
 insert into public.bank_e2e_manual_fixture values('${owner}','{"manualIncome":90000,"manualExpense":10000}');
 revoke all on public.bank_e2e_manual_fixture from public,anon,authenticated,service_role;
 grant usage on schema bank_sandbox_private to service_role;
 grant select,insert,update,delete on bank_sandbox_private.connections,bank_sandbox_private.transactions,bank_sandbox_private.link_intents,bank_sandbox_private.disconnect_receipts to service_role;
 grant execute on all functions in schema bank_sandbox_private to service_role;
 grant execute on function public.money_reboot_bank_link_reserve(uuid,uuid,uuid),public.money_reboot_bank_link_ready(uuid,uuid,uuid,jsonb,timestamptz),public.money_reboot_bank_link_inspect(uuid,uuid,uuid),public.money_reboot_bank_link_claim(uuid,uuid,uuid),public.money_reboot_bank_link_finish(uuid,uuid,uuid,text,jsonb),public.money_reboot_bank_link_review(uuid,uuid,uuid),public.money_reboot_bank_link_resume(uuid,uuid),public.money_reboot_bank_sandbox_read(uuid,uuid,uuid),public.money_reboot_bank_sandbox_commit(uuid,uuid,uuid,bigint,text,text,jsonb),public.money_reboot_bank_connection_status(uuid,uuid,uuid),public.money_reboot_bank_connection_current(uuid,uuid),public.money_reboot_bank_sync_permit(uuid,uuid,uuid),public.money_reboot_bank_review_list(uuid,uuid,uuid,integer,bigint),public.money_reboot_bank_review_decide(uuid,uuid,uuid,uuid,uuid,text),public.money_reboot_bank_disconnect_begin(uuid,uuid,uuid,uuid),public.money_reboot_bank_disconnect_finish(uuid,uuid,uuid,uuid),public.money_reboot_bank_disconnect_review(uuid,uuid,uuid,uuid) to service_role;`);
 const client={rpc:async(name,args)=>{
  assert.ok(rpcNames.has(name));assert.ok(Object.keys(args).every(k=>/^p_[a-z_]+$/.test(k)));
  const invocation=Object.entries(args).map(([k,v])=>k+"=>"+arg(v)).join(",");
  try{const json=sql("set role service_role; select coalesce(to_jsonb(public."+name+"("+invocation+")),'null'::jsonb)::text;");return {data:JSON.parse(json)};}
  catch{return {error:{message:"fixture_rpc_failed"}};}
 }};
 const events=[];const linkToken="link-sandbox-e2e",publicToken="public-sandbox-e2e",accessToken="access-sandbox-e2e";
 let revoked=false;
 const provider=createPlaidSandbox({enabled:true,clientId:"fixture-client",clientSecret:"fixture-secret",fetcher:async(url,init)=>{
  assert.ok(url.startsWith("https://sandbox.plaid.com/"));
  const path=new URL(url).pathname,body=JSON.parse(init.body);events.push(path);
  let result={request_id:"fictional-request"};
  if(path==="/link/token/create"){assert.deepEqual(body.products,["transactions"]);result={...result,link_token:linkToken,hosted_link_url:"https://secure.plaid.com/hl/fictional-e2e",expiration:new Date(Date.now()+240000).toISOString()};}
  else if(path==="/link/token/get"){assert.equal(body.link_token,linkToken);result={...result,link_token:linkToken,link_sessions:[{link_session_id:"fixture",started_at:"2026-12-16T01:00:00Z",finished_at:"2026-12-16T01:01:00Z",results:{item_add_results:[{public_token:publicToken}]}}]};}
  else if(path==="/item/public_token/exchange"){assert.equal(body.public_token,publicToken);result={...result,access_token:accessToken,item_id:"fixture-e2e-item"};}
  else if(path==="/transactions/sync"){assert.equal(revoked,false);assert.equal(body.access_token,accessToken);result={...result,added:[{transaction_id:"fixture-purchase",account_id:"fixture-checking",date:"2026-12-15",name:"Fake Store",amount:12.34,pending:false,iso_currency_code:"USD",personal_finance_category:{primary:"GENERAL_MERCHANDISE"}},{transaction_id:"fixture-pending",account_id:"fixture-checking",date:"2026-12-16",name:"Pending purchase",amount:5,pending:true,iso_currency_code:"USD",personal_finance_category:{primary:"GENERAL_MERCHANDISE"}}],modified:[],removed:[],has_more:false,next_cursor:"synthetic-cursor"};}
  else if(path==="/item/remove"){assert.equal(body.access_token,accessToken);assert.equal(revoked,false);revoked=true;}
  else assert.fail("unexpected fixture provider API");
  return {ok:true,json:async()=>result};
 }});
 const jwt="a."+Buffer.from(JSON.stringify({sub:owner,session_id:session,role:"authenticated",exp:Math.floor(Date.now()/1000)+600})).toString("base64url")+".b";
 const verifyRequest=createVerifiedSandboxActor({supabaseUrl:"https://fixture.supabase.co",publicKey:"fictional-publishable",allowedOwner:owner,fetcher:async url=>({ok:true,json:async()=>url.includes("/auth/v1/user")?{id:owner,role:"authenticated",is_anonymous:false,email_confirmed_at:"2026-12-16"}:url.includes("/rpc/")?true:[]})});
 const vault=await createSandboxTokenVault(crypto.getRandomValues(new Uint8Array(32)));
 const service=createSandboxLinkService({verifyRequest,store:createBankLinkStore(client),vault,provider,enabled:true});
 const syncService=createSandboxSyncService({verifyRequest,store:createBankSandboxStore(client),vault,provider});
 const lifecycle=createBankLifecycleService({verifyRequest,store:createBankLifecycleStore(client),vault,provider,syncService,enabled:true});
 const handler=createSandboxLinkHandler({service,lifecycle,origin,enabled:true});
 const fetcher=async(url,init)=>handler(new Request(url,{...init,headers:{...init.headers,origin}}));
 const getSession=()=>({owner,session,accessToken:jwt});
 const link=createBankLinkClient({getSession,fetcher,enabled:true});
 const review=createBankLifecycleClient({getSession,fetcher,enabled:true,publicKey:"fictional-publishable"});
 const started=await link.start();assert.equal(started.status,"ready");assert.ok(started.hostedUrl);
 assert.equal((await link.check()).status,"connected");
 assert.equal((await review.current()).status,"active");
 const synced=await review.sync();assert.match(synced.notice,/Sync complete/);
 let list=await review.list();assert.equal(list.rows.length,2);const posted=list.rows.find(r=>r.label==="Fake Store");
 assert.equal(posted.cents,1234);assert.equal(posted.decision,"unreviewed");assert.ok(!JSON.stringify(list).includes("fixture-purchase"));
 assert.match((await review.decide(posted.reviewId,"approved")).notice,/Review saved/);
 list=await review.list();assert.equal(list.rows.find(r=>r.reviewId===posted.reviewId).decision,"approved");
 assert.match((await review.decide(list.rows.find(r=>r.pending).reviewId,"approved")).notice,/cannot be approved/);
 assert.equal((await review.disconnect(false)).status,"active");
 assert.equal((await review.disconnect(true)).status,"disconnected");assert.equal(revoked,true);
 const after=await review.current();assert.equal(after.status,"none");assert.equal(after.rows.length,0);
 assert.equal(sql("select count(*) from bank_sandbox_private.connections where owner_id="+quote(owner)), "0");
 assert.equal(sql("select count(*) from bank_sandbox_private.transactions where owner_id="+quote(owner)), "0");
 assert.equal(sql("select plan->>'manualIncome' from public.bank_e2e_manual_fixture where owner_id="+quote(owner)), "90000");
 assert.deepEqual(events,["/link/token/create","/link/token/get","/item/public_token/exchange","/transactions/sync","/item/remove"]);
});
