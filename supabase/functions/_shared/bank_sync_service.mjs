// Staging-only service orchestration: no route or live datastore. Caller must
// supply trusted server auth and a durable owner-scoped transactional store.
// The store's commit must atomically verify current session/closure state,
// owner, connection state, revision and cursor and apply rows plus new cursor.
// A CAS conflict is never blindly retried. No provider data or tokens logged.
import {collectTransactionBatch,applyTransactionBatch,summarizeReview} from "./bank_transaction_sync.mjs";
const fail=code=>Object.assign(new Error(code),{code});
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function createSandboxSyncService({verifyRequest,store,vault,provider}){
 if(typeof verifyRequest!=="function"||!store?.isActive||!store?.readActive||!store?.commitSync||!vault?.open||!provider?.syncPage)throw fail("service_not_configured");
 async function authorize(request){
  const actor=await verifyRequest(request);
  // verifyRequest MUST derive owner/session from the bearer, use current-session
  // server check and enforce the sandbox allowlist, not accept a browser flag.
  if(!uuid(actor?.owner)||!uuid(actor?.session)||actor.sandboxAllowed!==true||actor.closing!==false)throw fail("sandbox_access_denied");
  return actor;
 }
 async function sync(request,connectionId){
  if(!uuid(connectionId))throw fail("unknown_connection");
  const actor=await authorize(request),{owner,session}=actor;
  const row=await store.readActive({owner,session,connectionId});
  if(!row||row.owner!==owner||row.connectionId!==connectionId||row.mode!=="sandbox"||row.state!=="active"||!Number.isSafeInteger(row.revision)||row.revision<1||typeof row.cursor!=="string"||!Array.isArray(row.transactions))throw fail("unknown_connection");
  const accessToken=await vault.open({owner,connection:connectionId,sealed:row.sealed});
  const batch=await collectTransactionBatch({cursor:row.cursor,fetchPage:async cursor=>{const current=await authorize(request);if(current.owner!==owner||current.session!==session)throw fail("session_changed");if(await store.isActive({owner,session,connectionId})!==true)throw fail("connection_inactive");return provider.syncPage(accessToken,cursor);}});
  const after=await authorize(request);
  if(after.owner!==owner||after.session!==session)throw fail("session_changed");
  const rows=applyTransactionBatch(row.transactions,batch);
  // Explicit owner/session and revision are consistency guards only; the store
  // must recheck them and write rows/cursor in a single transaction.
  const result=await store.commitSync({owner,session,connectionId,expectedRevision:row.revision,expectedCursor:row.cursor,nextCursor:batch.nextCursor,transactions:rows});
  if(result?.committed!==true)throw fail("sync_conflict");
  const final=await authorize(request);
  if(final.owner!==owner||final.session!==session)throw fail("session_changed");
  // No provider IDs, tokens, cursor or raw data in the success response.
  return {synced:true,review:summarizeReview(rows)};
 }
 return Object.freeze({sync});
}

