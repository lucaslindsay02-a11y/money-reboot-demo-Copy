// Pure server-side synchronization and preview classification. All rows are
// untrusted provider data; no balances, credentials, locations or raw payloads retained.
const fail=code=>Object.assign(new Error(code),{code});
const id=v=>typeof v==="string"&&v.length>0&&v.length<=256&&!/[\s\x00-\x1f]/.test(v);
const validDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const safeLabel=v=>typeof v==="string"?v.replace(/[\x00-\x1f\x7f]/g,"").trim().slice(0,120):"";
const expenseKinds=new Set(["FOOD_AND_DRINK","TRANSPORTATION","RENT_AND_UTILITIES","ENTERTAINMENT","GENERAL_MERCHANDISE","GENERAL_SERVICES","BANK_FEES","GOVERNMENT_AND_NON_PROFIT","HOME_IMPROVEMENT","MEDICAL","PERSONAL_CARE","TRAVEL"]);
const categories=Object.freeze({FOOD_AND_DRINK:"Food",TRANSPORTATION:"Transport",RENT_AND_UTILITIES:"Utilities",ENTERTAINMENT:"Entertainment",GENERAL_MERCHANDISE:"Shopping"});
export function normalizeTransaction(raw){
 if(!raw||!id(raw.transaction_id)||!id(raw.account_id)||!validDate(raw.date)||typeof raw.pending!=="boolean"||
    typeof raw.amount!=="number"||!Number.isFinite(raw.amount)||Math.abs(raw.amount)>1e8)throw fail("invalid_transaction");
 // USD cents only; other currencies are retained as review-only metadata, never
 // mathematically combined with USD. No floating-point arithmetic downstream.
 const currency=typeof raw.iso_currency_code==="string"&&/^[A-Z]{3}$/.test(raw.iso_currency_code)?raw.iso_currency_code:null;
 const absolute=Math.abs(raw.amount), cents=Math.round(absolute*100);
 const usd=currency==="USD"&&raw.unofficial_currency_code==null;
 const centExact=Math.abs(absolute*100-cents)<1e-5;
 const category=raw.personal_finance_category?.primary;
 const detail=raw.personal_finance_category?.detailed;
 const transfer=category==="TRANSFER_IN"||category==="TRANSFER_OUT"||category==="LOAN_PAYMENTS"||
   (typeof detail==="string"&&/TRANSFER|CREDIT_CARD_PAYMENT/.test(detail));
 const income=category==="INCOME"&&raw.amount<0;
 let reviewReason=null,type=null;
 if(raw.pending)reviewReason="pending";
 else if(!usd)reviewReason="non_usd";
 else if(!centExact||cents===0)reviewReason="amount_review";
 else if(transfer)reviewReason="transfer_or_debt_payment";
 else if(income)type="Income";
 else if(raw.amount>0&&expenseKinds.has(category))type="Expense";
 else reviewReason="unclassified_or_refund";
 const suggestedCategory=detail==="RENT_AND_UTILITIES_RENT"?"Housing":Object.hasOwn(categories,category)?categories[category]:"Other";
 return {id:raw.transaction_id,accountId:raw.account_id,pendingId:id(raw.pending_transaction_id)?raw.pending_transaction_id:null,
  date:raw.date,label:safeLabel(raw.merchant_name)||safeLabel(raw.name)||"Bank transaction",
  cents:usd&&centExact?cents:null,currency,direction:raw.amount>0?"outflow":raw.amount<0?"inflow":"none",pending:raw.pending,suggestedType:type,suggestedCategory,reviewReason};
}
function validatePage(p,cursor){
 if(!p||typeof p.has_more!=="boolean"||typeof p.next_cursor!=="string"||p.next_cursor.length>4096||
  !["added","modified","removed"].every(k=>Array.isArray(p[k])&&p[k].length<=1000))throw fail("invalid_sync_page");
 if((cursor!==""&&p.next_cursor==="")||p.next_cursor==="now"||(p.next_cursor===cursor&&(p.has_more||p.added.length+p.modified.length+p.removed.length>0)))throw fail("cursor_did_not_advance");
 return p;
}
// Whole-page batch, bounded retry from the original committed cursor when the
// provider mutates mid-pagination. No persistence before every page succeeds.
export async function collectTransactionBatch({fetchPage,cursor="",maxPages=60,maxRestarts=2}){
 if(typeof fetchPage!=="function"||typeof cursor!=="string"||cursor.length>4096||cursor==="now"||
    !Number.isInteger(maxPages)||maxPages<1||maxPages>100||!Number.isInteger(maxRestarts)||maxRestarts<0||maxRestarts>3)throw fail("invalid_sync_config");
 for(let retry=0;retry<=maxRestarts;retry++){
  let current=cursor,changes=[],seen=new Set([cursor]);
  try{
   for(let n=0;n<maxPages;n++){
    const p=validatePage(await fetchPage(current),current);
    for(const raw of [...p.added,...p.modified])changes.push({kind:"upsert",row:normalizeTransaction(raw)});
    for(const raw of p.removed){if(!id(raw?.transaction_id))throw fail("invalid_removed_transaction");changes.push({kind:"remove",id:raw.transaction_id});}
    if(changes.length>30000)throw fail("sync_batch_limit");
    if(p.next_cursor!==current&&seen.has(p.next_cursor))throw fail("cursor_cycle");
    current=p.next_cursor;seen.add(current);
    if(!p.has_more)return {fromCursor:cursor,nextCursor:current,changes};
   }
   throw fail("sync_page_limit");
  }catch(e){
   if(e?.code!=="TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"||retry===maxRestarts)throw e;
   // Discard all partial changes. Restart from the original cursor.
  }
 }
}
// The durable store must scope this application to one authenticated owner and
// one Item, enforce compare-and-swap on its committed revision AND cursor, and
// apply removals/upserts/cursor in the same DB transaction. This helper can
// build a complete replacement snapshot for a sandbox fixture.
export function applyTransactionBatch(previous,batch){
 if(!Array.isArray(previous)||!batch||!Array.isArray(batch.changes))throw fail("invalid_batch");
 const map=new Map();
 for(const row of previous){if(!id(row?.id)||map.has(row.id))throw fail("invalid_snapshot");map.set(row.id,structuredClone(row));}
 const pendingIds=new Set();
 for(const c of batch.changes){
  if(c.kind==="remove"&&id(c.id))map.delete(c.id);
  else if(c.kind==="upsert"&&id(c.row?.id)){map.set(c.row.id,structuredClone(c.row));if(!c.row.pending&&c.row.pendingId)pendingIds.add(c.row.pendingId);}
  else throw fail("invalid_change");
 }
 // Pending-to-posted pairing can span pages. Suppress the matching pending
 // row even if the provider's removed entry is delayed.
 for(const pending of pendingIds){if(map.get(pending)?.pending)map.delete(pending);}
 return [...map.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}
// Explicit review is always required. Do not feed provider data directly into
// the existing manual-plan document: transfers, refunds and duplicates may
// otherwise distort the budget. User choices and stable source IDs belong in
// a later separate reconciliation layer, not this read-only sync.
export function summarizeReview(rows){
 const result={eligibleForReview:0,excluded:0,proposedIncomeCents:0,proposedExpenseCents:0};
 for(const r of rows){if(r.reviewReason||!r.suggestedType||!Number.isSafeInteger(r.cents)||r.cents<=0){result.excluded++;continue;}
 result.eligibleForReview++;if(r.suggestedType==="Income")result.proposedIncomeCents+=r.cents;else if(r.suggestedType==="Expense")result.proposedExpenseCents+=r.cents;}
 return result;
}

// Same data minimization rules for the private preview and the Sandbox check.
export function previewTransactions(rows, now = Date.now()) {
  const first = new Date(now - 29 * 86400000).toISOString().slice(0, 10);
  const last = new Date(now).toISOString().slice(0, 10);
  return rows
    .filter(
      (row) =>
        row.date >= first && row.date <= last && !row.pending && !row.reviewReason && row.suggestedType
    )
    .slice(0, 50)
    .map(({ date, label, cents, suggestedType: type, suggestedCategory: category }) => ({
      date,
      label,
      cents,
      type,
      category,
    }));
}
