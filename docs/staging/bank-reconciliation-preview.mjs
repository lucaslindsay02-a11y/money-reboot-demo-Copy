// SERVER-ONLY STAGING CONTRACT. No endpoint, database write, network or UI.
// Input snapshots must be read by a trusted owner/session-bound adapter, not
// constructed from browser claims. Preview/intent only: no money totals or
// manual rows change until a future reviewed transactional commit exists.
import {validReviewRow} from "../../supabase/functions/_shared/bank_lifecycle_store.mjs";

const fail=code=>Object.assign(Error(code),{code});
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const manualId=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1;
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const types=new Set(["Income","Expense"]);
const categories=new Set(["Housing","Food","Transport","Shopping","Entertainment","Utilities","Other"]);
const DAY=86400000,WINDOW=3,MAX_CANDIDATES=10,MAX_MANUAL_ROWS=10000,MAX_BANK_ROWS=5000;
const safeText=v=>typeof v==="string"&&v.length>0&&v.length<=500&&!/[\x00-\x1f\x7f]/.test(v);
const normalizedName=v=>v.trim().toLowerCase().replace(/\s+/g," ");
const cents=v=>{
 if(typeof v==="string"){
  if(!/^(?:\d{1,9}(?:\.\d{0,2})?|\.\d{1,2})$/.test(v))return null;
  const [whole="",fraction=""]=v.split(".");
  const n=Number(whole)*100+Number(fraction.padEnd(2,"0"));
  return Number.isSafeInteger(n)&&n>0&&n<=10000000000?n:null;
 }
 if(typeof v!=="number"||!Number.isFinite(v)||v<=0||v>1e8)return null;
 const n=Math.round(v*100);
 return Number.isSafeInteger(n)&&Math.abs(v*100-n)<1e-5?n:null;
};
function canonicalManual(r,index){
 if(!r||!date(r.date)||!safeText(r.name)||!types.has(r.type)||!categories.has(r.category))throw fail("invalid_manual_snapshot");
 if(!manualId(r.manualId))throw fail("manual_identity_upgrade_required");
 const amount=cents(r.amount);
 if(amount===null||amount<=0)throw fail("invalid_manual_snapshot");
 return {manualId:r.manualId,index,date:r.date,name:r.name,type:r.type,category:r.category,cents:amount};
}
function eligible(r){
 return r.decision==="approved"&&!r.pending&&r.reason===null&&r.currency==="USD"&&
  Number.isSafeInteger(r.cents)&&r.cents>0&&types.has(r.type)&&
  r.direction===(r.type==="Income"?"inflow":"outflow");
}
function assertScope(actor,manual,bank){
 if(typeof document!=="undefined"||!actor||!uuid(actor.owner)||!uuid(actor.session)||actor.sandboxAllowed!==true||actor.closing!==false||
  !manual||!bank||manual.owner!==actor.owner||bank.owner!==actor.owner||manual.session!==actor.session||bank.session!==actor.session||
  manual.saved!==true||!revision(manual.revision)||typeof manual.createdAt!=="string"||!Number.isFinite(Date.parse(manual.createdAt))||
  !uuid(bank.connectionId)||bank.state!=="active"||bank.complete!==true||!revision(bank.revision)||
  !Array.isArray(manual.tx)||manual.tx.length>MAX_MANUAL_ROWS||!Array.isArray(bank.rows)||bank.rows.length>MAX_BANK_ROWS)throw fail("reconciliation_unavailable");
}
const key=r=>r.type+"|"+r.cents+"|"+r.date;
function bucket(map,r){
 const k=key(r),b=map.get(k)||{count:0,first:[]};
 b.count++;if(b.first.length<MAX_CANDIDATES)b.first.push(r);
 map.set(k,b);
}
function compareCandidates(map,r,{excludeId=null,manual=false}={}){
 let count=0,found=[];
 for(let offset=-WINDOW;offset<=WINDOW;offset++){
  const d=new Date(Date.parse(r.date)+offset*DAY).toISOString().slice(0,10);
  const b=map.get(r.type+"|"+r.cents+"|"+d);if(!b)continue;
  const sameBucket=excludeId!==null&&offset===0;
  count+=b.count-(sameBucket?1:0);
  for(const c of b.first){
   if(c.reviewId===excludeId)continue;
   const label=manual?c.name:c.label;
   found.push({value:c,daysApart:Math.abs(offset),sameName:normalizedName(label)===normalizedName(r.label)});
  }
 }
 found.sort((a,b)=>a.daysApart-b.daysApart||Number(b.sameName)-Number(a.sameName)||
   (manual?a.value.index-b.value.index:a.value.reviewId.localeCompare(b.value.reviewId)));
 return {count,candidates:found.slice(0,MAX_CANDIDATES).map(({value,daysApart,sameName})=>manual?
  {...value,daysApart,sameName}:{reviewId:value.reviewId,date:value.date,label:value.label,daysApart,sameName})};
}
function build({actor,manual,bank}){
 assertScope(actor,manual,bank);
 const existing=manual.tx.map(canonicalManual),manualMap=new Map(),bankMap=new Map(),seen=new Set(),manualSeen=new Set();
 for(const row of existing){if(manualSeen.has(row.manualId))throw fail("invalid_manual_snapshot");manualSeen.add(row.manualId);bucket(manualMap,row);}
 for(const row of bank.rows){
  if(!validReviewRow(row)||seen.has(row.reviewId))throw fail("invalid_bank_snapshot");
  seen.add(row.reviewId);if(eligible(row))bucket(bankMap,row);
 }
 const rows=bank.rows.map(r=>{
  const valid=eligible(r);
  const base={reviewId:r.reviewId,version:r.version,date:r.date,label:r.label,type:r.type,category:r.category,cents:r.cents,
   status:r.decision==="ignored"?"ignored":valid?"candidate":r.decision==="unreviewed"?"needs_review":"excluded"};
  if(!valid)return {...base,manualCandidateCount:0,manualCandidates:[],bankCandidateCount:0,bankCandidates:[]};
  const m=compareCandidates(manualMap,r,{manual:true}),b=compareCandidates(bankMap,r,{excludeId:r.reviewId});
  return {...base,status:m.count||b.count?"possible_duplicate":"candidate",manualCandidateCount:m.count,manualCandidates:m.candidates,
   bankCandidateCount:b.count,bankCandidates:b.candidates};
 });
 return {documentRevision:manual.revision,documentCreatedAt:manual.createdAt,bankRevision:bank.revision,connectionId:bank.connectionId,
  rows,summary:{approvedCandidates:rows.filter(r=>["candidate","possible_duplicate"].includes(r.status)).length,
   possibleDuplicates:rows.filter(r=>r.status==="possible_duplicate").length,excluded:rows.filter(r=>!["candidate","possible_duplicate"].includes(r.status)).length},
  manualRecordsChanged:false,committed:false};
}
// Review preview never chooses a match or alters a plan, even for exact
// description/date/cents. Time-window matches are suggestions, not proof.
export function buildBankReconciliationPreview(input){return build(input);}

// A proposed intent is valid only on a fresh complete snapshot that matches
// the exact plan generation and bank ledger revision that the user reviewed.
// Still no persistence: an eventual private commit must recheck the verified
// actor/session, both revisions, row version, stable manual IDs and decisions.
export function prepareBankReconciliationIntent({actor,manual,bank,request}){
 const preview=build({actor,manual,bank});
 const keys=["connectionId","documentRevision","documentCreatedAt","bankRevision","choices"];
 if(!request||Object.keys(request).length!==keys.length||!keys.every(k=>Object.hasOwn(request,k))||
  request.connectionId!==preview.connectionId||request.documentRevision!==preview.documentRevision||
  request.documentCreatedAt!==preview.documentCreatedAt||request.bankRevision!==preview.bankRevision||
  !Array.isArray(request.choices)||request.choices.length===0||request.choices.length>100)throw fail("stale_reconciliation_preview");
 const byId=new Map(preview.rows.map(r=>[r.reviewId,r])),chosen=new Set(),manualTargets=new Set(),intents=[];
 let income=0,expense=0;
 for(const c of request.choices){
  if(!c||!uuid(c.reviewId)||!uuid(c.version)||chosen.has(c.reviewId))throw fail("invalid_reconciliation_choice");
  const r=byId.get(c.reviewId);
  if(!r||r.version!==c.version||!["candidate","possible_duplicate"].includes(r.status))throw fail("stale_reconciliation_row");
  chosen.add(c.reviewId);
  const fields=Object.keys(c).sort().join(",");
  const base={reviewId:r.reviewId,version:r.version};
  if(c.action==="link_existing"){
   if(fields!=="action,manualId,reviewId,version"||!manualId(c.manualId)||manualTargets.has(c.manualId))throw fail("invalid_manual_link");
   const target=r.manualCandidates.find(x=>x.manualId===c.manualId);
   if(!target)throw fail("invalid_manual_link");
   manualTargets.add(c.manualId);
   // Bind the exact existing row identity and content to the saved plan
   // generation. Array positions are only for display, never persistence.
   const {daysApart,sameName,index,...manualTarget}=target;
   intents.push({...base,action:"link_existing",manualTarget});
  }else if(c.action==="include_separate"){
   if(fields!=="acknowledgePotentialDuplicate,action,reviewId,version"||
    typeof c.acknowledgePotentialDuplicate!=="boolean"||(r.status==="possible_duplicate"&&!c.acknowledgePotentialDuplicate))throw fail("duplicate_review_required");
   if(r.type==="Income")income+=r.cents;else expense+=r.cents;
   intents.push({...base,action:"include_separate",acknowledgePotentialDuplicate:c.acknowledgePotentialDuplicate});
  }else if(c.action==="skip"){
   if(fields!=="action,reviewId,version")throw fail("invalid_reconciliation_choice");
   intents.push({...base,action:"skip"});
  }else throw fail("invalid_reconciliation_choice");
 }
 // Separate hypothetical increment, NOT a balance or a change to the budget.
 return {connectionId:preview.connectionId,documentRevision:preview.documentRevision,documentCreatedAt:preview.documentCreatedAt,
  bankRevision:preview.bankRevision,intents,proposedAdditionalIncomeCents:income,proposedAdditionalExpenseCents:expense,
  manualRecordsChanged:false,committed:false,requiresTransactionalCommit:true};
}
