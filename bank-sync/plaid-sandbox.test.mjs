import test from "node:test";
import assert from "node:assert/strict";
import {createPlaidSandbox, normalizeTransaction} from "./plaid-sandbox.mjs";

const tx = (id, overrides = {}) => ({
  transaction_id:id, account_id:"account-1", amount:25, iso_currency_code:"USD",
  date:"2026-12-15",pending:false,name:"Example",...overrides
});
const page = (next_cursor, has_more=false, added=[], modified=[], removed=[]) => ({
  next_cursor,has_more,added,modified,removed
});
function fixture(replies) {
  const calls=[];
  const client=createPlaidSandbox({enabled:true,clientId:"fake-id",secret:"fake-secret",
    fetchImpl:async(url,options)=>{
      calls.push({url,body:JSON.parse(options.body)});
      assert.ok(url.startsWith("https://sandbox.plaid.com/"));
      assert.equal(options.redirect,"error");
      const r=replies.shift();
      if(!r) throw Error("unexpected request");
      return {ok:!r.error_code,json:async()=>r};
    }});
  return {client,calls};
}
test("disabled by default and missing credentials fail closed",()=>{
  assert.throws(()=>createPlaidSandbox({clientId:"id",secret:"secret"}),{code:"SANDBOX_DISABLED"});
  assert.throws(()=>createPlaidSandbox({enabled:true}),{code:"SANDBOX_DISABLED"});
});
test("Link uses only verified user id and requests 90 days",async()=>{
  const {client,calls}=fixture([{link_token:"link-sandbox-test",expiration:"soon"}]);
  await assert.rejects(client.createLinkToken(""),{code:"USER_REQUIRED"});
  assert.deepEqual(await client.createLinkToken("owner-1"),{linkToken:"link-sandbox-test",expiration:"soon"});
  assert.equal(calls[0].body.user.client_user_id,"owner-1");
  assert.deepEqual(calls[0].body.products,["transactions"]);
  assert.equal(calls[0].body.transactions.days_requested,90);
});
test("only sandbox public and access tokens accepted",async()=>{
  const {client,calls}=fixture([{access_token:"access-sandbox-test",item_id:"item-1"}]);
  await assert.rejects(client.exchange("public-production-test"),{code:"SANDBOX_TOKEN_REQUIRED"});
  await assert.rejects(client.sync("access-production-test"),{code:"SANDBOX_TOKEN_REQUIRED"});
  await assert.rejects(client.disconnect("access-production-test"),{code:"SANDBOX_TOKEN_REQUIRED"});
  assert.equal(calls.length,0);
  assert.deepEqual(await client.exchange("public-sandbox-test"),{accessToken:"access-sandbox-test",itemId:"item-1"});
});
test("incremental sync folds multiple pages, preserves signed amount and removes pending record",async()=>{
  const {client,calls}=fixture([
    page("c2",true,[tx("pending",{pending:true}),tx("a")]),
    page("c3",false,[tx("posted",{pending_transaction_id:"pending",amount:-25})],[tx("a",{amount:30})],[{transaction_id:"pending"}])
  ]);
  const result=await client.sync("access-sandbox-test","c1");
  assert.equal(result.cursor,"c3");
  assert.deepEqual(calls.map(c=>c.body.cursor),["c1","c2"]);
  assert.deepEqual(result.changes.find(c=>c.id==="pending"),{type:"remove",id:"pending"});
  assert.equal(result.changes.find(c=>c.transaction?.id==="a").transaction.amount,30);
  assert.equal(result.changes.find(c=>c.transaction?.id==="posted").transaction.amount,-25);
});
test("pagination mutation restarts from original cursor without leaking partial changes",async()=>{
  const {client,calls}=fixture([
    page("c2",true,[tx("discard")]),{error_code:"TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"},
    page("c4",false,[tx("retain")])
  ]);
  const result=await client.sync("access-sandbox-test","c1");
  assert.deepEqual(calls.map(c=>c.body.cursor),["c1","c2","c1"]);
  assert.deepEqual(result.changes.map(c=>c.transaction.id),["retain"]);
});
test("stalled cursor and invalid transaction reject complete sync",async()=>{
  const a=fixture([page("c1",true)]);
  await assert.rejects(a.client.sync("access-sandbox-test","c1"),{code:"CURSOR_STALLED"});
  const b=fixture([page("c2",false,[tx("bad",{amount:"100"})])]);
  await assert.rejects(b.client.sync("access-sandbox-test"),{code:"INVALID_TRANSACTION"});
});
test("provider details not exposed on failure",async()=>{
  const {client}=fixture([{error_code:"ITEM_LOGIN_REQUIRED",error_message:"private info"}]);
  await assert.rejects(client.sync("access-sandbox-test"),e=>e.code==="ITEM_LOGIN_REQUIRED"&&!e.message.includes("private info"));
});
test("disconnect calls the item removal endpoint",async()=>{
  const {client,calls}=fixture([{request_id:"fake"}]);
  await client.disconnect("access-sandbox-test");
  assert.equal(calls[0].url,"https://sandbox.plaid.com/item/remove");
});
test("currency, pending and category preserved without treating all inflows as income",()=>{
  const result=normalizeTransaction(tx("p",{amount:-30,pending:true,iso_currency_code:"CAD",personal_finance_category:{primary:"TRANSFER_IN",detailed:"TRANSFER_IN_ACCOUNT_TRANSFER"}}));
  assert.equal(result.amount,-30);assert.equal(result.currency,"CAD");assert.equal(result.pending,true);assert.equal(result.category,"TRANSFER_IN");
});
