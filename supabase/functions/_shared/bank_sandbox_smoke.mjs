// Admin-only fictional smoke. No real user, bank data, persistence or public
// access. Provider Item is removed after retrieval, even on sync error.
import {collectTransactionBatch,applyTransactionBatch,summarizeReview} from "./bank_transaction_sync.mjs";
export async function runSandboxSmoke(provider,{sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 let stage="link",accessToken=null,itemCreated=false,creationAttempted=false,removed=false,review=null,count=0,linkCreated=false,reason=null;
 try{
  await provider.createLink("00000000-0000-4000-8000-000000000001");linkCreated=true;
  stage="fixture";creationAttempted=true;const token=await provider.createFixtureToken();itemCreated=true;
  stage="exchange";const linked=await provider.exchange(token);accessToken=linked.accessToken;
  stage="sync";
  for(let attempt=0;attempt<4;attempt++){
   const batch=await collectTransactionBatch({fetchPage:c=>provider.syncPage(accessToken,c)});
   const rows=applyTransactionBatch([],batch);count=rows.length;
   if(count){review=summarizeReview(rows);break;}
   if(attempt<3)await sleep(1000*(attempt+1));
  }
  if(!count)reason="transactions_not_ready";
 }catch(e){reason=["provider_unreachable","provider_request_failed","provider_invalid_response","PRODUCT_NOT_READY","ITEM_LOGIN_REQUIRED","TRANSACTIONS_SYNC_ITEM_LIMIT_EXCEEDED","invalid_transaction","invalid_sync_page"].includes(e?.code)?e.code:"qa_failed";}
 finally{
  if(accessToken){try{removed=(await provider.disconnect(accessToken))?.revoked===true;}catch{removed=false;}}
 }
 return {ok:linkCreated&&count>0&&removed,stage:reason?stage:count>0?(removed?"complete":"cleanup"):"sync",reason,linkCreated,itemCreated,transactionCount:count,review,cleanupConfirmed:removed,cleanupNeedsReview:creationAttempted&&!removed};
}
