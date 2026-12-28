import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSandbox } from '../supabase/functions/_shared/bank_sandbox_journey.mjs';
import { previewTransactions } from '../supabase/functions/_shared/bank_transaction_sync.mjs';

async function exercise({ failAt, lag, revoked = 'INVALID_ACCESS_TOKEN', empty = false } = {}) {
  let removed = false, first = true;
  const calls = [], keys = [];
  const row = {
    account_id:'sensitive', transaction_id:'sensitive1', pending:false, amount:4.5, iso_currency_code:'USD',
    date:new Date().toISOString().slice(0,10), personal_finance_category:{primary:'FOOD_AND_DRINK'},
    merchant_name:'sensitive'
  };
  const fetcher = async (url, req) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, 'https://sandbox.plaid.com');
    assert.equal(req.redirect,'error');
    calls.push(pathname);
    if (pathname === failAt) throw Error('sensitive');
    const response = obj => Response.json({request_id:'sensitive',...obj});
    switch (pathname) {
      case '/link/token/create': return response({link_token:'link-sandbox-sensitive',
        hosted_link_url:'https://secure.plaid.com/hl/sensitive',expiration:new Date(Date.now()+600000).toISOString()});
      case '/link/token/get': return response({link_token:'link-sandbox-sensitive',link_sessions:[]});
      case '/sandbox/public_token/create': return response({public_token:'public-sandbox-sensitive'});
      case '/item/public_token/exchange': return response({access_token:'access-sandbox-sensitive',item_id:'sensitive'});
      case '/transactions/sync': {
        if (removed) return response({error_code:revoked||'RATE_LIMIT_EXCEEDED'});
        if (lag && first) { first=false;return response({error_code:'PRODUCT_NOT_READY'}); }
        const later=JSON.parse(req.body).cursor==='first';
        return response({added:later||empty?[]:[row,{...row,transaction_id:'sensitive2',pending:true}],
          modified:later?[{...row,amount:9}]:[],removed:[],has_more:false,next_cursor:later?'second':'first'});
      }
      case '/item/remove': removed=true;return response({});
    }
    assert.fail('unexpected request');
  };
  const result = await checkSandbox({read:k=>{keys.push(k);return 'sensitive'}, fetcher, sleep:async()=>{}});
  assert.deepEqual(keys,['MONEY_REBOOT_PLAID_SANDBOX_CLIENT_ID','MONEY_REBOOT_PLAID_SANDBOX_SECRET']);
  assert.doesNotMatch(JSON.stringify(result),/sensitive|token"\s*:|https:|access-sandbox-|public-sandbox-/i);
  return {result,calls};
}
test('Sandbox only. Pending data, modified purchase and replay, then confirmed revocation',async()=>{
  const {result,calls}=await exercise({lag:true});
  assert.equal(result.ok,true);
  assert.deepEqual([result.rows,result.eligible,result.excluded,result.previewRows,result.followupChanges],[2,1,1,1,1]);
  assert.equal(calls.filter(p=>p==='/item/public_token/exchange').length,1);
  assert.deepEqual(calls.slice(-2),['/item/remove','/transactions/sync']);
});
test('Failed link check stops before fixture. Exchange uncertainty requires review',async()=>{
  const {result,calls}=await exercise({failAt:'/link/token/get'});
  assert.equal(result.fixtureRequested,false);
  assert.equal(calls.length,2);
  const lost=await exercise({failAt:'/item/public_token/exchange'});
  assert.equal(lost.result.needsReview,true);
  assert.equal(lost.calls.filter(p=>p==='/item/public_token/exchange').length,1);
});
test('Empty or failed sync still removes. An unrelated error does not prove revocation',async()=>{
  for(const input of [{empty:true},{failAt:'/transactions/sync'}]){
    const {result}=await exercise(input);
    assert.equal(result.ok,false);assert.equal(result.removed,true);
  }
  for (const input of [{revoked:false},{failAt:'/item/remove'}]) {
    const {result}=await exercise(input);
    assert.equal(result.ok,false);assert.equal(result.needsReview,true);
  }
});
test('Read-only preview exposes only approved fields and at most 50 recent, posted rows',()=>{
  const example={date:'2026-12-01',label:'Grocer',cents:829,suggestedType:'Expense',suggestedCategory:'Food',id:'private',accountId:'private'};
  const list=previewTransactions([{...example,reviewReason:'transfer_or_debt_payment'}, {...example,pending:true},
    {...example,date:'2026-11-30'}, {...example,date:'2026-12-31'},example],Date.parse('2026-12-30T12:00:00Z'));
  assert.deepEqual(list,[{date:example.date,label:'Grocer',cents:829,type:'Expense',category:'Food'}]);
  assert.equal(previewTransactions(Array(70).fill(example),Date.parse('2026-12-30T12:00:00Z')).length,50);
});

test('Documented ITEM_NOT_FOUND after confirmed removal proves the fixture is gone', async()=>{
  const {result}=await exercise({revoked:'ITEM_NOT_FOUND'});
  assert.equal(result.ok,true);
  assert.equal(result.revocationCode,'ITEM_NOT_FOUND');
});
