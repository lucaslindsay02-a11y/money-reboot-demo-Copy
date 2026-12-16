import test from "node:test";
import assert from "node:assert/strict";
import {createPlaidSandbox} from "../supabase/functions/_shared/plaid_sandbox.mjs";
import {normalizeTransaction,collectTransactionBatch,applyTransactionBatch,summarizeReview} from "../supabase/functions/_shared/bank_transaction_sync.mjs";
const owner="00000000-0000-4000-8000-000000000001";
const tx=(id,over={})=>({transaction_id:id,account_id:"checking",date:"2026-12-15",amount:12.34,pending:false,iso_currency_code:"USD",unofficial_currency_code:null,merchant_name:"Example Store",personal_finance_category:{primary:"GENERAL_MERCHANDISE",detailed:"GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE"},...over});
const page=(next,added=[],modified=[],removed=[],more=false)=>({next_cursor:next,added,modified,removed,has_more:more,request_id:"test-request"});
const error=code=>Object.assign(Error(code),{code});
test("sandbox adapter is disabled unless explicitly configured",()=>{assert.throws(()=>createPlaidSandbox({clientId:"fixture",clientSecret:"fixture"}),{code:"sandbox_not_configured"});});
test("only the fixed sandbox origin and read-only transaction product are used",async()=>{
 const calls=[];const adapter=createPlaidSandbox({clientId:"fixture-id",clientSecret:"fixture-secret",enabled:true,fetcher:async(url,options)=>{
 calls.push({url,...options,body:JSON.parse(options.body)});
 const result=url.endsWith("/link/token/create")?{link_token:"link-sandbox-fake",expiration:new Date(Date.now()+60000).toISOString()}:url.endsWith("/exchange")?{access_token:"access-sandbox-fake",item_id:"fake-item"}:url.endsWith("/sync")?page("first"):{};return {ok:true,json:async()=>({...result,request_id:"fake-request"})};
 }});
 await assert.rejects(adapter.createLink("someone@example.invalid"),{code:"verified_owner_required"});
 assert.equal((await adapter.createLink(owner)).linkToken,"link-sandbox-fake");
 assert.deepEqual(calls[0].body.products,["transactions"]);assert.equal(calls[0].body.user.client_user_id,owner);assert.equal(calls[0].body.transactions.days_requested,90);
 assert.deepEqual(await adapter.exchange("public-sandbox-fake"),{accessToken:"access-sandbox-fake",itemId:"fake-item"});
 await adapter.syncPage("access-sandbox-fake","");assert.equal(calls[2].body.count,500);
 assert.deepEqual(await adapter.disconnect("access-sandbox-fake"),{revoked:true});
 for(const call of calls){assert.ok(call.url.startsWith("https://sandbox.plaid.com/"));assert.equal(call.redirect,"error");assert.equal(call.headers["PLAID-SECRET"],"fixture-secret");}
 await assert.rejects(adapter.exchange("public-production-fake"),{code:"sandbox_token_required"});
 await assert.rejects(adapter.syncPage("access-production-fake",""),{code:"sandbox_token_required"});
 await assert.rejects(adapter.syncPage("access-sandbox-fake","now"),{code:"invalid_cursor"});
 assert.equal(calls.length,4);
});
test("provider errors never expose tokens or messages",async()=>{
 const adapter=createPlaidSandbox({clientId:"id",clientSecret:"secret",enabled:true,fetcher:async()=>({ok:false,json:async()=>({error_code:"INVALID_ACCESS_TOKEN",error_message:"access-sandbox-private",request_id:"req"})})});
 await assert.rejects(adapter.syncPage("access-sandbox-fake"),{message:"INVALID_ACCESS_TOKEN",code:"INVALID_ACCESS_TOKEN"});
});
test("unknown provider errors are redacted",async()=>{
 const adapter=createPlaidSandbox({clientId:"id",clientSecret:"secret",enabled:true,fetcher:async()=>({ok:false,json:async()=>({error_code:"private-data",error_message:"secret"})})});
 await assert.rejects(adapter.syncPage("access-sandbox-fake"),{code:"provider_request_failed"});
});
test("disconnect succeeds only after confirmed provider response",async()=>{
 const adapter=createPlaidSandbox({clientId:"id",clientSecret:"secret",enabled:true,fetcher:async()=>{throw Error("secret");}});
 await assert.rejects(adapter.disconnect("access-sandbox-fake"),{code:"provider_unreachable"});
});
test("normalize USD purchases as expense cents, stripping extra sensitive fields",()=>{
 const r=normalizeTransaction(tx("one",{location:{address:"private"},access_token:"no",merchant_name:"Example\nStore"}));
 assert.equal(r.cents,1234);assert.equal(r.suggestedType,"Expense");assert.equal(r.suggestedCategory,"Shopping");assert.equal(r.direction,"outflow");assert.equal(r.label,"ExampleStore");assert.equal(r.location,undefined);assert.equal(r.access_token,undefined);
});
test("income must have matching category and direction",()=>{
 const payroll=normalizeTransaction(tx("pay",{amount:-1000,personal_finance_category:{primary:"INCOME"}}));assert.equal(payroll.suggestedType,"Income");assert.equal(payroll.direction,"inflow");assert.equal(payroll.cents,100000);
 for(const raw of [tx("refund",{amount:-12.34}),tx("unknown",{amount:4,personal_finance_category:{primary:"UNKNOWN"}}),tx("positive-income",{amount:4,personal_finance_category:{primary:"INCOME"}})])assert.equal(normalizeTransaction(raw).suggestedType,null);
});
test("pending, transfers, credit card repayments, non-USD and unusual amounts stay out of proposed totals",()=>{
 const rows=[tx("pending",{pending:true}),tx("transfer",{personal_finance_category:{primary:"TRANSFER_OUT"}}),tx("card",{amount:-100,personal_finance_category:{primary:"LOAN_PAYMENTS",detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"}}),tx("eur",{iso_currency_code:"EUR"}),tx("usd-fraction",{amount:0.015}),tx("zero",{amount:0})].map(normalizeTransaction);
 assert.deepEqual(summarizeReview(rows),{eligibleForReview:0,excluded:6,proposedIncomeCents:0,proposedExpenseCents:0});
 assert.equal(rows[3].cents,null);
});
test("invalid dates, amounts and IDs fail the entire batch",()=>{
 for(const raw of [tx("bad",{date:"2026-02-31"}),tx("bad",{amount:Infinity}),tx("",{}),tx("bad",{pending:"false"})])assert.throws(()=>normalizeTransaction(raw),{code:"invalid_transaction"});
});
test("pagination collects all pages without applying intermediate changes",async()=>{
 const seen=[];const batch=await collectTransactionBatch({cursor:"saved",fetchPage:async c=>{seen.push(c);return c==="saved"?page("next",[tx("one")],[],[],true):page("final",[tx("two")]);}});
 assert.deepEqual(seen,["saved","next"]);assert.equal(batch.nextCursor,"final");assert.equal(batch.changes.length,2);
});
test("mutation restarts from original cursor and discards old page",async()=>{
 const seen=[];let attempts=0;
 const batch=await collectTransactionBatch({cursor:"saved",fetchPage:async c=>{seen.push(c);if(c==="saved"){attempts++;return attempts===1?page("stale",[tx("discard")],[],[],true):page("fresh",[tx("keep")],[],[],true);}if(c==="stale")throw error("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION");return page("end",[tx("keep2")]);}});
 assert.deepEqual(seen,["saved","stale","saved","fresh"]);assert.deepEqual(batch.changes.map(c=>c.row.id),["keep","keep2"]);
});
test("ordinary errors never retry or commit partially",async()=>{
 let calls=0;await assert.rejects(collectTransactionBatch({fetchPage:async()=>{calls++;if(calls===1)return page("first",[tx("partial")],[],[],true);throw error("ITEM_LOGIN_REQUIRED");}}),{code:"ITEM_LOGIN_REQUIRED"});assert.equal(calls,2);
});
test("restarts bounded and invalid cursor loops fail closed",async()=>{
 let calls=0;await assert.rejects(collectTransactionBatch({maxRestarts:1,fetchPage:async()=>{calls++;throw error("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION");}}),{code:"TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"});assert.equal(calls,2);
 await assert.rejects(collectTransactionBatch({cursor:"saved",fetchPage:async()=>page("saved",[tx("one")],[],[],true)}),{code:"cursor_did_not_advance"});
 await assert.rejects(collectTransactionBatch({cursor:"saved",fetchPage:async c=>c==="saved"?page("next",[],[],[],true):page("saved")}),{code:"cursor_cycle"});
});
test("new-item initial not-ready response leaves empty cursor",async()=>{
 assert.deepEqual(await collectTransactionBatch({fetchPage:async()=>page("")}),{fromCursor:"",nextCursor:"",changes:[]});
});
test("duplicate replay and corrected amounts are idempotent",async()=>{
 const first=await collectTransactionBatch({fetchPage:async()=>page("a",[tx("one")])});const initial=applyTransactionBatch([],first);
 assert.deepEqual(applyTransactionBatch(initial,first),initial);
 const second=await collectTransactionBatch({cursor:"a",fetchPage:async()=>page("b",[],[tx("one",{amount:20})])});
 assert.equal(applyTransactionBatch(initial,second)[0].cents,2000);assert.equal(initial[0].cents,1234);
});
test("pending-to-posted transition across pages does not double count",async()=>{
 const before=[normalizeTransaction(tx("pending",{pending:true}))];
 const batch=await collectTransactionBatch({cursor:"old",fetchPage:async c=>c==="old"?page("middle",[tx("posted",{pending_transaction_id:"pending"})],[],[],true):page("last",[],[],[{transaction_id:"pending"}])});
 const rows=applyTransactionBatch(before,batch);assert.equal(rows.length,1);assert.equal(rows[0].id,"posted");assert.equal(summarizeReview(rows).proposedExpenseCents,1234);
});
test("removed transaction disappears, pending pair also suppressed before delayed removal",async()=>{
 const before=[normalizeTransaction(tx("pending",{pending:true})),normalizeTransaction(tx("removed"))];
 const batch=await collectTransactionBatch({fetchPage:async()=>page("done",[tx("posted",{pending_transaction_id:"pending"})],[],[{transaction_id:"removed"}])});
 assert.deepEqual(applyTransactionBatch(before,batch).map(x=>x.id),["posted"]);
});
test("invalid pages cannot yield a partial batch",async()=>{
 await assert.rejects(collectTransactionBatch({fetchPage:async()=>({...page("a"),removed:[{}]})}),{code:"invalid_removed_transaction"});
 await assert.rejects(collectTransactionBatch({maxPages:1,fetchPage:async()=>page("a",[],[],[],true)}),{code:"sync_page_limit"});
});

import {createSandboxTokenVault} from "../supabase/functions/_shared/bank_token_vault.mjs";
import {createSandboxSyncService} from "../supabase/functions/_shared/bank_sync_service.mjs";
const ownerB="00000000-0000-4000-8000-000000000002",connection="10000000-0000-4000-8000-000000000001",otherConnection="10000000-0000-4000-8000-000000000002",session="20000000-0000-4000-8000-000000000001";
test("encrypted access token is randomized and bound to exact owner and connection",async()=>{
 const vault=await createSandboxTokenVault(crypto.getRandomValues(new Uint8Array(32)));
 const input={owner,connection,accessToken:"access-sandbox-fictional"};
 const sealed=await vault.seal(input),different=await vault.seal(input);
 assert.notEqual(sealed.iv,different.iv);assert.notEqual(sealed.ciphertext,different.ciphertext);assert.ok(!JSON.stringify(sealed).includes(input.accessToken));
 assert.equal(await vault.open({owner,connection,sealed}),input.accessToken);
 await assert.rejects(vault.open({owner:ownerB,connection,sealed}),{code:"token_unavailable"});
 await assert.rejects(vault.open({owner,connection:otherConnection,sealed}),{code:"token_unavailable"});
 const tampered={...sealed,ciphertext:(sealed.ciphertext[0]==="A"?"B":"A")+sealed.ciphertext.slice(1)};
 await assert.rejects(vault.open({owner,connection,sealed:tampered}),{code:"token_unavailable"});
 await assert.rejects(vault.seal({...input,accessToken:"access-production-test"}),{code:"sandbox_token_required"});
 await assert.rejects(createSandboxTokenVault(new Uint8Array(16)),{code:"vault_not_configured"});
});
function fixtureService({verify,read,commit,fetchPage}={}){
 const calls={read:0,open:0,fetch:0,commit:0},actor={owner,session,sandboxAllowed:true,closing:false};
 const row={owner,connectionId:connection,mode:"sandbox",state:"active",revision:1,cursor:"old",transactions:[],sealed:{fictional:true}};
 const service=createSandboxSyncService({
 verifyRequest:verify||(()=>actor),
 store:{async isActive(){return true},async readActive(args){calls.read++;assert.equal(args.owner,owner);return read?read(args):row;},
 async commitSync(args){calls.commit++;assert.equal(args.owner,owner);assert.equal(args.session,session);assert.equal(args.expectedRevision,1);assert.equal(args.expectedCursor,"old");assert.equal(args.nextCursor,"new");return commit?commit(args):{committed:true};}},
 vault:{async open(){calls.open++;return "access-sandbox-fictional"}},
 provider:{async syncPage(token,cursor){calls.fetch++;assert.equal(token,"access-sandbox-fictional");return fetchPage?fetchPage(cursor):page("new",[tx("newtx")]);}}
 });
 return {service,calls,actor,row};
}
test("service denies unapproved or closing owner before storage or provider",async()=>{
 for(const actor of [{owner,session,sandboxAllowed:false,closing:false},{owner,session,sandboxAllowed:true,closing:true}]){
 const {service,calls}=fixtureService({verify:()=>actor});await assert.rejects(service.sync({},connection),{code:"sandbox_access_denied"});assert.equal(calls.read,0);assert.equal(calls.fetch,0);
 }
});
test("service rejects a wrong-owner or non-sandbox row before decrypt",async()=>{
 for(const override of [{owner:ownerB},{mode:"live"},{state:"disconnecting"}]){
 const {service,calls}=fixtureService({read:()=>({owner,connectionId:connection,mode:"sandbox",state:"active",revision:1,cursor:"old",transactions:[],...override})});
 await assert.rejects(service.sync({},connection),{code:"unknown_connection"});assert.equal(calls.open,0);
 }
});
test("session switch during sync prevents commit",async()=>{
 let n=0;const {service,calls}=fixtureService({verify:()=>({owner:++n===1?owner:ownerB,session,sandboxAllowed:true,closing:false})});
 await assert.rejects(service.sync({},connection),{code:"session_changed"});assert.equal(calls.commit,0);
});
test("provider failure and compare-and-swap conflict do not retry or report success",async()=>{
 const first=fixtureService({fetchPage:()=>{throw error("ITEM_LOGIN_REQUIRED")}});await assert.rejects(first.service.sync({},connection),{code:"ITEM_LOGIN_REQUIRED"});assert.equal(first.calls.commit,0);
 const second=fixtureService({commit:()=>({committed:false})});await assert.rejects(second.service.sync({},connection),{code:"sync_conflict"});assert.equal(second.calls.commit,1);assert.equal(second.calls.fetch,1);
});
test("successful sync returns aggregate review only and atomically passes complete rows",async()=>{
 const {service,calls}=fixtureService({commit:args=>{assert.equal(args.transactions.length,1);assert.equal(args.transactions[0].id,"newtx");return {committed:true};}});
 const r=await service.sync({},connection);assert.deepEqual(r,{synced:true,review:{eligibleForReview:1,excluded:0,proposedIncomeCents:0,proposedExpenseCents:1234}});assert.equal(calls.commit,1);assert.ok(!JSON.stringify(r).includes("newtx"));
});

