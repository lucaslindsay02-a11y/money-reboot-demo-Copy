import test from "node:test";
import assert from "node:assert/strict";
import {buildBankReconciliationPreview,prepareBankReconciliationIntent} from "../docs/staging/bank-reconciliation-preview.mjs";
const uid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const owner=uid(1),session=uid(2),connectionId=uid(3);
const tx=(patch={})=>({date:"2026-12-14",name:"Corner store",type:"Expense",category:"Food",amount:"12.34",...patch});
const bankRow=(n,patch={})=>({reviewId:uid(n+100),version:uid(n+200),date:"2026-12-14",label:"Corner store",cents:1234,currency:"USD",
 direction:"outflow",pending:false,type:"Expense",category:"Food",reason:null,decision:"approved",...patch});
const source=(txs=[],rows=[])=>({
 actor:{owner,session,sandboxAllowed:true,closing:false},
 manual:{owner,session,saved:true,revision:14,createdAt:"2026-12-01T00:00:00Z",tx:txs.map((r,i)=>({manualId:uid(1000+i),...r}))},
 bank:{owner,session,connectionId,state:"active",complete:true,revision:21,rows}
});
const choice=(r,extras)=>({reviewId:r.reviewId,version:r.version,...extras});
const intent=(s,choices,change={})=>prepareBankReconciliationIntent({...s,request:{connectionId:s.bank.connectionId,documentRevision:s.manual.revision,
 documentCreatedAt:s.manual.createdAt,bankRevision:s.bank.revision,choices,...change}});
test("exact match and nearby equal-cents manual entries are suggestions only; data unchanged",()=>{
 const s=source([tx(),tx({date:"2026-12-17",name:"Groceries",category:"Shopping",amount:12.34}),
  tx({date:"2026-12-18"}),tx({amount:12.35}),tx({type:"Income"}),tx({date:"2026-12-14",name:" Other "})],[bankRow(1)]);
 const before=structuredClone(s),p=buildBankReconciliationPreview(s),r=p.rows[0];
 assert.equal(r.status,"possible_duplicate");assert.equal(r.manualCandidateCount,3);
 assert.deepEqual(r.manualCandidates.map(c=>[c.index,c.daysApart,c.sameName]),[[0,0,true],[5,0,false],[1,3,false]]);
 assert.deepEqual(p.summary,{approvedCandidates:1,possibleDuplicates:1,excluded:0});
 assert.equal(p.manualRecordsChanged,false);assert.equal(p.committed,false);assert.deepEqual(s,before);
});
test("explicit link to existing candidate adds no budget amount and is anchored to saved document and exact row version",()=>{
 const s=source([tx()],[bankRow(1)]),r=s.bank.rows[0],before=structuredClone(s);
 const p=intent(s,[choice(r,{action:"link_existing",manualId:uid(1000)})]);
 assert.deepEqual(p.intents[0],{reviewId:r.reviewId,version:r.version,action:"link_existing",manualTarget:{manualId:uid(1000),date:"2026-12-14",name:"Corner store",type:"Expense",category:"Food",cents:1234}});
 assert.equal(p.proposedAdditionalExpenseCents,0);assert.equal(p.requiresTransactionalCommit,true);
 assert.equal(p.committed,false);assert.deepEqual(s,before);
});
test("same-value bank rows are possible duplicates even without a manual match; user must explicitly acknowledge separate entries",()=>{
 const a=bankRow(1),b=bankRow(2,{label:"Other store",date:"2026-12-15"}),c=bankRow(3,{cents:1235});
 const s=source([],[a,b,c]),p=buildBankReconciliationPreview(s);
 assert.deepEqual(p.rows.map(r=>[r.status,r.bankCandidateCount]),[["possible_duplicate",1],["possible_duplicate",1],["candidate",0]]);
 assert.equal(p.rows[0].bankCandidates[0].reviewId,b.reviewId);
 assert.throws(()=>intent(s,[choice(a,{action:"include_separate",acknowledgePotentialDuplicate:false})]),{code:"duplicate_review_required"});
 const result=intent(s,[choice(a,{action:"include_separate",acknowledgePotentialDuplicate:true}),choice(b,{action:"skip"}),choice(c,{action:"include_separate",acknowledgePotentialDuplicate:false})]);
 assert.equal(result.proposedAdditionalExpenseCents,2469);assert.equal(result.proposedAdditionalIncomeCents,0);assert.equal(result.committed,false);
});
test("one manual transaction cannot be linked to two bank rows or reused by duplicate choices",()=>{
 const a=bankRow(1),b=bankRow(2),s=source([tx()],[a,b]);
 assert.throws(()=>intent(s,[choice(a,{action:"link_existing",manualId:uid(1000)}),choice(b,{action:"link_existing",manualId:uid(1000)})]),{code:"invalid_manual_link"});
 assert.throws(()=>intent(s,[choice(a,{action:"skip"}),choice(a,{action:"skip"})]),{code:"invalid_reconciliation_choice"});
 assert.throws(()=>intent(s,[choice(a,{action:"link_existing",manualId:uid(1005)})]),{code:"invalid_manual_link"});
});
test("unreviewed, ignored, pending, foreign-currency, debt/transfer and inconsistent direction never become importable",()=>{
 const rows=[bankRow(1,{decision:"unreviewed"}),bankRow(2,{decision:"ignored"}),
  bankRow(3,{pending:true,reason:"pending"}),bankRow(4,{currency:"CAD",cents:null,reason:"non_usd",type:null}),
  bankRow(5,{reason:"transfer_or_debt_payment",type:null}),bankRow(6,{direction:"inflow"}),bankRow(7,{cents:0,reason:"amount_review",type:null}),
  bankRow(8,{type:"Income",direction:"inflow",label:"Paycheck",cents:5678})];
 const s=source([],rows),p=buildBankReconciliationPreview(s);
 assert.deepEqual(p.rows.map(r=>r.status),["needs_review","ignored","excluded","excluded","excluded","excluded","excluded","candidate"]);
 for(const r of rows.slice(0,-1))assert.throws(()=>intent(s,[choice(r,{action:"include_separate",acknowledgePotentialDuplicate:true})]),{code:"stale_reconciliation_row"});
 const p2=intent(s,[choice(rows.at(-1),{action:"include_separate",acknowledgePotentialDuplicate:false})]);
 assert.equal(p2.proposedAdditionalIncomeCents,5678);assert.equal(p2.proposedAdditionalExpenseCents,0);
});
test("stale snapshot, removed or modified row, cross-owner, session and closure are denied",()=>{
 const r=bankRow(1),s=source([],[r]),pick=[choice(r,{action:"skip"})];
 for(const change of [{documentRevision:13},{bankRevision:22},{connectionId:uid(4)},{documentCreatedAt:"2026-12-02T00:00:00Z"},{untrustedOwner:owner}]){
  assert.throws(()=>intent(s,pick,change),{code:"stale_reconciliation_preview"});
 }
 assert.throws(()=>intent(source([],[{...r,version:uid(999)}]),pick),{code:"stale_reconciliation_row"});
 assert.throws(()=>intent(source([],[]),pick),{code:"stale_reconciliation_row"});
 for(const next of [
  {...s,actor:{...s.actor,closing:true}},{...s,actor:{...s.actor,sandboxAllowed:false}},
  {...s,manual:{...s.manual,owner:uid(8)}},{...s,bank:{...s.bank,owner:uid(8)}},
  {...s,manual:{...s.manual,session:uid(8)}},{...s,bank:{...s.bank,session:uid(8)}},
  {...s,manual:{...s.manual,saved:false}},{...s,bank:{...s.bank,complete:false}},{...s,bank:{...s.bank,state:"disconnecting"}}
 ])assert.throws(()=>buildBankReconciliationPreview(next),{code:"reconciliation_unavailable"});
});
test("bad manual amounts and malformed bank rows fail closed rather than hide possible duplicates",()=>{
 for(const amount of ["12.345","1e2","-1","NaN","0",0,NaN,Infinity,1.001]){
  assert.throws(()=>buildBankReconciliationPreview(source([tx({amount})],[bankRow(1)])),{code:"invalid_manual_snapshot"});
 }
 for(const patch of [{date:"2026-02-30"},{providerToken:"forbidden"},{currency:"USD",cents:1.23},{label:"bad\u0001"}]){
  assert.throws(()=>buildBankReconciliationPreview(source([],[bankRow(1,patch)])),{code:"invalid_bank_snapshot"});
 }
 assert.throws(()=>buildBankReconciliationPreview(source([],[bankRow(1),bankRow(1)])),{code:"invalid_bank_snapshot"});
 const s=source([tx({amount:".01"}),tx({amount:0.01})],[bankRow(1,{cents:1})]);
 assert.equal(buildBankReconciliationPreview(s).rows[0].manualCandidateCount,2);
});
test("candidate output is capped while full ambiguity count stays accurate; no raw account or provider fields",()=>{
 const rows=Array.from({length:30},(_,i)=>bankRow(i+1));
 const p=buildBankReconciliationPreview(source(Array.from({length:25},()=>tx()),rows));
 assert.equal(p.rows[0].manualCandidateCount,25);assert.equal(p.rows[0].bankCandidateCount,29);
 assert.equal(p.rows[0].manualCandidates.length,10);assert.equal(p.rows[0].bankCandidates.length,9);
 assert.equal(JSON.stringify(p).includes("provider"),false);
 assert.equal(JSON.stringify(p).includes(session),false);
 assert.equal(JSON.stringify(p).includes(owner),false);
});

test("oversized or partial snapshots are not silently truncated for reconciliation",()=>{
 assert.throws(()=>buildBankReconciliationPreview(source(Array.from({length:10001},()=>tx()),[])),{code:"reconciliation_unavailable"});
 assert.throws(()=>buildBankReconciliationPreview(source([],Array.from({length:5001},(_,i)=>bankRow(i+1)))),{code:"reconciliation_unavailable"});
});


test("legacy missing identities and duplicate stable IDs cannot create a bank reconciliation intent",()=>{
 const r=bankRow(1),s=source([tx(),tx()],[r]);
 delete s.manual.tx[0].manualId;
 assert.throws(()=>buildBankReconciliationPreview(s),{code:"manual_identity_upgrade_required"});
 const duplicate=source([tx(),tx({manualId:uid(1000)})],[r]);
 assert.throws(()=>buildBankReconciliationPreview(duplicate),{code:"invalid_manual_snapshot"});
 const valid=source([tx(),tx({name:"Different grocery store"})],[r]),p=buildBankReconciliationPreview(valid);
 const target=p.rows[0].manualCandidates[1];
 const result=intent(valid,[choice(r,{action:"link_existing",manualId:target.manualId})]);
 assert.equal(result.intents[0].manualTarget.manualId,target.manualId);
 assert.equal(Object.hasOwn(result.intents[0].manualTarget,"index"),false);
 assert.throws(()=>intent(valid,[choice(r,{action:"link_existing",manualIndex:target.index})]),{code:"invalid_manual_link"});
});
