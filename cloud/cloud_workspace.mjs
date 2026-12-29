/**
 * Money Reboot cloud workspace beta.
 * Financial information is never uploaded on login or page load.
 * The initial cloud document is created ONLY by explicit user action.
 * Member plans can autosave. Private QA workspaces stay manual.
 */
import { createCloudDocumentStore, emptyCloudDocument, needsManualTransactionIds, prepareManualTransactionIds } from "./supabase_document_store.mjs?v=20261228-autosave1";

const app = window.moneyRebootApp;
const manual = document.documentElement?.dataset?.mode === 'app';
const $ = selector => document.querySelector(selector);
if (!app?.snapshot || !app?.replaceDocument || !$("#mr-account-menu")) {
  throw new Error("Money Reboot application or account interface is missing");
}
const toolbar = document.createElement("div");
toolbar.id = "mr-cloud-toolbar";
toolbar.hidden = true;
toolbar.innerHTML =
  '<span id="mr-cloud-pill">Local demo</span>' +
  '<button id="mr-cloud-manage" type="button" title="Try hypothetical future income, expenses, savings, and debt" aria-label="Future Planner, hypothetical money planning beta">Future Planner</button>';
$("#mr-account-menu").after(toolbar);

const dialog = document.createElement("dialog");
dialog.id = "mr-cloud-dialog";
dialog.setAttribute("aria-labelledby","mr-cloud-heading");
dialog.innerHTML =
  '<div class="mr-cloud-content">' +
  '<button id="mr-cloud-close" type="button" aria-label="Close Future Planner">×</button>' +
  '<div class="mr-cloud-eyebrow">FUTURE PLANNER · CLOUD BETA</div>' +
  '<h2 id="mr-cloud-heading">Future Planner</h2>' +
  '<p class="mr-cloud-lead">Explore possible future income, expenses, savings, and debt with hypothetical numbers. This is a planning sandbox, not real money or a bank account. Your local demo stays on this device.</p>' +
  '<div id="mr-cloud-state" class="mr-cloud-state" role="status" aria-live="polite">Checking account storage…</div>' +
  '<div id="mr-cloud-create" hidden>' +
  '<h3>Create a future plan</h3>' +
  '<p>Start blank to keep your demo entries on this browser. Nothing is uploaded until you choose.</p>' +
  '<button id="mr-cloud-start" class="mr-cloud-primary" type="button">Start a future plan</button>' +
  '<div class="mr-cloud-divider">OR</div>' +
  '<label class="mr-cloud-consent"><input id="mr-cloud-consent" type="checkbox"><span>I confirm my current browser entries are <strong>fictional test data</strong>, and I agree to upload a copy to Future Planner.</span></label>' +
  '<button id="mr-cloud-copy" type="button" disabled>Copy fictional browser demo to cloud</button>' +
  '</div>' +
  '<div id="mr-cloud-workspace" hidden>' +
  '<h3>Future planning controls</h3>' +
  '<p class="mr-cloud-explain">Edits are drafts until you choose Save to Cloud. They never go into this browser’s shared demo storage.</p>' +
  '<div class="mr-cloud-buttons">' +
  '<button id="mr-cloud-save" class="mr-cloud-primary" type="button">Save to Cloud</button>' +
  '<button id="mr-cloud-reload" type="button">Discard draft & reload cloud</button>' +
  '<button id="mr-cloud-restore" type="button">Restore backup into draft (JSON)</button>' +
  '<input id="mr-cloud-restore-file" type="file" accept=".json,application/json" hidden aria-label="Restore fictional plan backup">' +
  '<button id="mr-cloud-local" type="button">Switch to local demo</button>' +
  '</div>' +
  '</div>' +
  '<div id="mr-cloud-saved" hidden>' +
  '<h3>Your saved plan is ready</h3>' +
  '<p>Reopen it from this account. Your current browser demo will be preserved separately.</p>' +
  '<button id="mr-cloud-open" class="mr-cloud-primary" type="button">Open Future Planner</button>' +
  '</div>' +
  '<div id="mr-cloud-delete-wrap" hidden><h3>Saved data</h3>' +
  '<p>Download the last saved account plan or permanently delete it. Downloads exclude unsaved edits and stay on your device. These actions do not delete your login or manage billing.</p>' +
  '<button id="mr-cloud-export" type="button">Download saved plan (JSON)</button>' +
  '<button id="mr-cloud-delete" type="button">Delete saved plan</button></div>' +
  '<p class="mr-cloud-small">Beta limitation: This is not yet approved for real financial information. No bank access or money movement. Keep an exported copy of any demo test work.</p>' +
  '</div>';
document.body.append(dialog);
if(manual){
  const manage=$("#mr-cloud-manage");
  manage.textContent=manage.title="Saved plan";
  manage.setAttribute("aria-label","Saved plan options");
  $("#mr-cloud-close").setAttribute("aria-label","Close saved plan options");
  $(".mr-cloud-eyebrow").textContent="Money Reboot";
  $("#mr-cloud-heading").textContent="Your saved plan";
  $(".mr-cloud-lead").textContent="Enter amounts manually. Do not enter bank details, card numbers, passwords or identifying information about other people.";
  $("#mr-cloud-create h3").textContent="Start with an empty plan";
  $("#mr-cloud-create p").textContent="Create an empty plan. Later edits save automatically in your account. Change this in Plan options.";
  $("#mr-cloud-start").textContent="Create my plan";
  $("#mr-cloud-workspace h3").textContent="Manage changes";
  $(".mr-cloud-explain").textContent="Wait for Saved before closing. Reloading discards unsaved edits.";
  $(".mr-cloud-explain").insertAdjacentHTML("afterend",
    '<label id="mr-auto-pref"><input type="checkbox" id="mr-auto-save">Save plan changes automatically on this device</label>');
  $("#mr-cloud-saved p").textContent="Continue with the plan saved to your account.";
  $("#mr-cloud-open").textContent="Open saved plan";
  $(".mr-cloud-small").textContent="Your plan is separate from your membership. Deleting it does not stop billing.";
  for(const sel of [".mr-cloud-divider",".mr-cloud-consent","#mr-cloud-copy","#mr-cloud-local","#mr-cloud-restore"]){
    const el=$(sel);el.hidden=true;el.inert=true;
  }
}

const stateNode = $("#mr-cloud-state");
const consent = $("#mr-cloud-consent");
let accountId = null;
let store = null;
let ready = false;
let exists = false;
let active = false;
let dirty = false;
let needsIdentityUpgrade = false;
let busy = false;
let localSnapshot = null;
let version = 0;
let epoch = 0;
let contextVersion = 0;
let restoreIntent = null;
let currentMessage = "";
let auto=false, undecided=false, writing=false, problem="", pending=null;
let savedEdits=0;
function cancelPending(){
  if(pending!==null) clearTimeout(pending);
  pending=null;
}
function resetSaving(){
  cancelPending();
  auto=undecided=writing=false;
  problem="";
  savedEdits=0;
}
// The sole local preference is a mode, scoped to one account and document.
// A recreated plan never inherits consent from an earlier document.
function preferenceKey(){return "mr-autosave-v1:"+accountId+":"+store.getCreatedAt();}
function setAuto(value){
  auto=value;
  undecided=false;
  cancelPending();
  try{localStorage.setItem(preferenceKey(),auto?"on":"off");}catch{}
}
function loadPreference(created){
  if(!manual)return;
  resetSaving();
  if(created){setAuto(true);return;}
  let choice;
  try{choice=localStorage.getItem(preferenceKey());}catch{}
  // Existing customers were promised manual storage. Require a choice
  // before the first automatic update of any pre-rollout plan.
  undecided=choice!=="off" && choice!=="on" && Date.parse(store.getCreatedAt())<Date.UTC(2026,11,29);
  auto=!undecided && choice!=="off";
}
function unlocked(){
  return !document.documentElement?.hasAttribute?.("data-locked")&&!window.moneyRebootRecoveryPending?.();
}
function canSchedule(){
  return manual&&auto&&active&&dirty&&ready&&exists&&accountId&&store&&!busy&&!problem&&unlocked();
}
function queueSave(){
  if(!canSchedule()||pending!==null)return;
  const owner=accountId, context=contextVersion, attempt=epoch;
  pending=setTimeout(()=>{
    pending=null;
    if(attempt===epoch&&owner===accountId&&context===contextVersion&&canSchedule())void saveCloud();
  },550);
}
function syncState(){
  if(!manual||!active)return {auto:false};
  const pendingAuto=auto&&dirty&&!problem;
  const label=problem==="conflict"?"Plan changed elsewhere":problem==="offline"?"Offline · Not saved":
    problem?"Couldn’t save":writing?"Saving…":pendingAuto?"Saving soon…":
    dirty||needsIdentityUpgrade?"Unsaved changes":auto?"Saved":"Manual save";
  return {auto,writing,problem,pendingAuto,label,savedEdits};
}
if(manual){
  $("#mr-auto-save").onchange=e=>{
    if(!active||busy||!unlocked())return;
    setAuto(e.target.checked);
    status(auto?"Autosave is on. Wait for Saved before leaving.":"Autosave is off. Use Save to Cloud after editing.");
  };
  // Flush submitted edits when switching apps. A suspended browser can still
  // interrupt the request, so never report Saved before the server responds.
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden&&canSchedule())void saveCloud();
  });
  window.addEventListener("online",()=>{
    if(problem==="offline"&&auto&&dirty&&active&&unlocked()){
      problem="";status("Back online. Saving your edits…");
    }
  });
  new MutationObserver(()=>{if(unlocked())queueSave();else cancelPending();})
    .observe(document.documentElement,{attributes:true,attributeFilter:["data-locked"]});
}
const banner = $(".mr-demo-banner");
const demoBannerMarkup = banner?.innerHTML || null;
const footerWarning = $("#mr-data-warning");
const footerWarningText = footerWarning?.textContent || "";
const quickExpenseNote = $("#mr5-expense-dialog .mr5-form-note");
const quickExpenseNoteText = quickExpenseNote?.textContent || "";

function normalized(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid financial workspace");
  const result = {...emptyCloudDocument(),...JSON.parse(JSON.stringify(value))};
  for (const key of ["tx","goal","debt","sub","assets","bills","paycheckPlans"]) {
    if (!Array.isArray(result[key])) throw new Error("Invalid document collection: "+key);
  }
  for (const key of ["budget","billPaid","review"]) {
    if (!result[key] || Array.isArray(result[key]) || typeof result[key] !== "object") {
      throw new Error("Invalid document collection: "+key);
    }
  }
  return result;
}
// The database constrains the top-level shape; the UI must also reject
// malformed nested records before putting them into a renderer. Reuse the
// same canonical validation that protects explicit backup restoration.
function validatedPlan(value) {
  const complete=normalized(value);
  // A beta plan must never be silently mixed into a member's manual ledger.
  if(manual&&Object.hasOwn(complete,"sampleChecking"))throw Error("Practice plan unavailable");
  if(typeof window.moneyRebootValidateBackup!=="function")throw Error("Plan validation unavailable");
  return normalized(window.moneyRebootValidateBackup(complete));
}
function status(message) {
  currentMessage = message;
  renderState();
}
const planListeners=new Set();
function savedPlan(){
  if(!accountId||!active||!ready||!exists||busy||dirty||needsIdentityUpgrade||
     window.moneyRebootRecoveryPending?.())return null;
  return {owner:accountId,revision:store.getRevision(),createdAt:store.getCreatedAt(),contextVersion};
}
function renderState() {
  if(manual){
    $("#mr-auto-save").checked=auto;
    $("#mr-auto-save").disabled=busy||!active;
    queueSave();
  }
  for(const listener of planListeners)listener(savedPlan());
  toolbar.hidden = !accountId;
  $("#mr-cloud-manage").disabled = busy;
  if (!accountId) return;
  const pill = $("#mr-cloud-pill");
  pill.textContent = manual ? (active ? syncState().label : ready?"Manual entry":"Checking plan…") : active ? (dirty ? "Cloud draft · Not saved" : "Future Planner · Saved") :
    ready ? (exists ? "Cloud ready · Local demo" : "Cloud not started") : "Checking cloud…";
  pill.classList.toggle("mr-cloud-pill-warning", active && dirty);
  const headline = currentMessage || (manual ? (active ? dirty?auto?"Waiting to save changes…":"Select Save to Cloud to keep your changes.":"Your plan is saved.":
    !ready?"Checking your account…":exists?"Your plan is ready to open.":"You have no saved plan yet.") : "") || (busy ? "Working on your saved plan…" : "") || (active ? dirty ?
      "Unsaved changes. Select Save to Cloud before switching accounts or leaving." :
      "Future Planner is open. Changes are saved only after you select Save to Cloud." :
      !ready ? "Checking your account storage…" :
      exists ? "Your saved plan is ready, but you're viewing the local browser demo." :
      "No saved plan yet. Choose how to start; signing in never uploads browser data.");
  stateNode.textContent = headline;
  $("#mr-cloud-create").hidden = !ready || exists || active;
  $("#mr-cloud-workspace").hidden = !active;
  $("#mr-cloud-saved").hidden = !ready || !exists || active;
  $("#mr-cloud-delete-wrap").hidden = !ready || !exists;
  $("#mr-cloud-save").disabled = busy || (!dirty && !needsIdentityUpgrade);
  $("#mr-cloud-reload").disabled = busy;
  $("#mr-cloud-local").disabled = busy;
  $("#mr-cloud-restore").disabled = busy || !active;
  $("#mr-cloud-start").disabled = busy;
  $("#mr-cloud-copy").disabled = busy || !consent.checked;
  $("#mr-cloud-open").disabled = busy;
  $("#mr-cloud-delete").disabled = busy;
  $("#mr-cloud-export").disabled = busy;
}
function updateDemoNotices() {
  if(manual){
    if(footerWarning)footerWarning.textContent="Manual entry only · No bank connection";
    if(quickExpenseNote)quickExpenseNote.textContent=auto?"Changes save automatically.":"Select Save to Cloud to keep changes in your account.";
    return;
  }
  if (banner) {
    if (active) {
      banner.innerHTML = '<strong>Future Planner beta · fictional test data only.</strong> ' +
        'Entries are separate from local demo data. Changes are not uploaded until you select Save to Cloud. ' +
        'Do not enter real financial information until security and privacy testing is complete.';
    } else if (demoBannerMarkup !== null) banner.innerHTML = demoBannerMarkup;
  }
  if (footerWarning) {
    footerWarning.textContent = active ?
      "Future plan draft · Manual save required · No bank connections" : footerWarningText;
  }
  if (quickExpenseNote) quickExpenseNote.textContent = active ?
    "This adds a fictional expense to your planning draft. Select Save to Cloud to store it." :
    quickExpenseNoteText;
}
function restoreLocal() {
  if (!active) return;
  resetSaving();
  contextVersion++;restoreIntent=null;
  const old = localSnapshot;
  active = false;
  dirty = false;
  needsIdentityUpgrade = false;
  version = 0;
  localSnapshot = null;
  if (old) app.replaceDocument(old);
  updateDemoNotices();
}
function enterCloud(documentData, created=false) {
  contextVersion++;restoreIntent=null;
  let clean = validatedPlan(documentData);
  const identityUpgrade=needsManualTransactionIds(clean);
  // Materialize legacy row IDs in memory before the editor takes references.
  // This does not mark the plan dirty or write anything on load.
  if(manual&&identityUpgrade)clean=prepareManualTransactionIds(clean).document;
  const prior = app.snapshot(), wasActive = active;
  // replaceDocument mutates the app before rendering. Restore the previous
  // snapshot if a renderer rejects even a validated document.
  active = true;
  try { app.replaceDocument(clean); }
  catch (error) { active=wasActive;app.replaceDocument(prior);throw error; }
  if (!wasActive) localSnapshot = prior;
  exists = true;
  dirty = false;
  needsIdentityUpgrade=identityUpgrade;
  loadPreference(created);
  version = 0;
  updateDemoNotices();
  status(identityUpgrade?"Older saved plan. Select Save to Cloud to prepare transaction matching; amounts will not change.":manual?auto?"Autosave is on.":"Choose automatic saving in Plan options.":"Future Planner opened. Edits need a manual Save to Cloud.");
}
function changeIdentity(id) {
  if(window.moneyRebootRecoveryPending?.())id=null;
  if (id === accountId) return;
  const attempt = ++epoch;
  contextVersion++;restoreIntent=null;
  if (dialog.open) dialog.close();
  restoreLocal();
  accountId = id;
  store?.dispose();
  store = null;
  busy = false;
  ready = false;
  exists = false;
  currentMessage = "";
  consent.checked = false;
  renderState();
  if (!id) return;
  void loadForAccount(id,attempt);
}
async function loadForAccount(id,attempt) {
  const authClient = window.moneyRebootAuthClient;
  if (!authClient) { if (epoch===attempt) status("Account service not ready. Reload this page."); return; }
  try {
    const candidate = createCloudDocumentStore(authClient,id);
    store = candidate;
    const result = await candidate.load();
    if (epoch !== attempt || accountId !== id) return;
    store = candidate;
    ready = true;
    exists = !!result.document;
    currentMessage = "";
    if (result.document) enterCloud(result.document);
    else renderState();
  } catch (_) {
    if (epoch===attempt && accountId===id) {
      ready=false;store?.dispose();store=null;
      status("Unable to check your saved plan. Check your connection and reload; no data was uploaded.");
    }
  }
}
async function createWorkspace(copyDemo, sample=false, firstPlan=null) {
  if ((manual && (copyDemo || sample)) || !ready || !store || exists || active || busy) return;
  if (copyDemo && !consent.checked) return;
  if (copyDemo && !window.confirm("Upload a copy of your fictional browser demo records to Future Planner? Real financial information is not permitted in this beta.")) return;
  let candidate;
  try { candidate = copyDemo ? prepareManualTransactionIds(validatedPlan(app.snapshot()),{rekey:true}).document : emptyCloudDocument(); }
  catch (_) {status("The browser demo contains invalid entries. Export a backup or correct them before copying.");return;}
  if(sample){
    const month=new Date().toISOString().slice(0,7);
    candidate.tx=[{manualId:crypto.randomUUID(),name:"Paycheck",date:month+"-01",amount:3200,type:"Income",category:"Other"},
      {manualId:crypto.randomUUID(),name:"Groceries",date:month+"-01",amount:420,type:"Expense",category:"Food"}];
    candidate.budget[month]={Food:600,Transport:150};
    candidate.sampleChecking={month,choices:[null,null,null]};
  }
  // First-run setup is a single insert. Never use the browser demo, seed
  // a blank document first or let a stale dialog update another plan.
  if(firstPlan){
    if(!manual || copyDemo || sample || !accountId || store.getRevision()!==null ||
       firstPlan.context!==contextVersion || document.documentElement.hasAttribute("data-locked") ||
       window.moneyRebootRecoveryPending?.())return false;
    const {month,tx,limits}=firstPlan;
    if(month!==$("#month").value || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
       !Array.isArray(tx) || tx.length>2 || !limits || Object.keys(limits).length>1)return false;
    try {
      if(firstPlan.starter){
        // Exactly one explicit starter in an existing document collection.
        const {kind,entry}=firstPlan.starter;
        if(tx.length || Object.keys(limits).length || !['goal','debt','bills'].includes(kind) ||
           !entry || typeof entry!=='object' || Array.isArray(entry))return false;
        candidate[kind]=[entry];
      }
      candidate.tx=tx;
      if(Object.keys(limits).length)candidate.budget[month]=limits;
      candidate=prepareManualTransactionIds(validatedPlan(candidate),{rekey:true}).document;
    }catch(_){return false;}
  }
  const attempt=epoch;
  busy=true;status("Creating your saved plan…");
  try {
    await store.save(candidate);
    if (attempt!==epoch) return;
    enterCloud(candidate,true);
    if(firstPlan){status("Your first plan is saved.");return true;}
    status(manual?"Your empty plan is ready.":sample?"Fictional starter plan saved.":copyDemo ? "Fictional demo copied to Future Planner.":"Blank saved plan created. Your local demo is preserved.");
  } catch(_) {
    if (attempt===epoch) status("Could not confirm workspace creation. Reload to check whether it was saved before trying again.");
  } finally {if (attempt===epoch){busy=false;renderState();}}
}
async function saveCloud() {
  if (!active || !store || busy || (!dirty&&!needsIdentityUpgrade)) return;
  if(manual&&!unlocked())return;
  cancelPending();
  if(manual && navigator.onLine===false){
    problem="offline";
    status("Offline. Keep this page open. "+(auto?"We’ll retry when you reconnect.":"Retry when connected."));return;
  }
  const attempt=epoch, context=contextVersion;
  let payload;
  try {
    const original=app.snapshot();
    const prepared=prepareManualTransactionIds(validatedPlan(original));
    payload=prepared.document;
    if(prepared.changed){
      if(manual)throw Error("Unidentified plan entry");
      // Reserve new IDs in the live draft before asynchronous save. Later
      // edits keep them, and a failed/ambiguous save cannot mint new IDs on
      // retry. Do not overwrite or normalize any of the draft's money fields.
      const identified={...original,tx:original.tx.map((row,i)=>({...row,manualId:payload.tx[i].manualId}))};
      try{app.replaceDocument(identified);}catch(error){app.replaceDocument(original);throw error;}
      dirty=true;version++;
    }
  } catch (_) {if(manual)problem="invalid";status("Current data cannot be prepared safely. Export a backup and correct it before saving.");return;}
  const editedVersion=version;
  writing=true;problem="";
  busy=true;status("Saving your changes…");
  try {
    await store.save(payload,()=>attempt===epoch&&context===contextVersion&&(!manual||unlocked()));
    if (attempt!==epoch) return;
    needsIdentityUpgrade=false;
    dirty=version!==editedVersion;
    if(!dirty)savedEdits++;
    status(dirty ? auto?"Saving newer edits…":"An edit happened during saving. Select Save to Cloud again." :
      "Changes saved to your account.");
  } catch (error) {
    if(attempt!==epoch)return;
    if(manual){
      problem=error?.code==="PLAN_CHANGED"?"conflict":navigator.onLine===false?"offline":"retry";
      status(problem==="conflict"?"Your saved copy changed. Your edits are still here. Review them before discarding and reloading.":
        "Save unconfirmed. Your edits are still here. Stay on this page and retry when connected.");
    }else status("Cloud save failed or conflicted with another device. Your unsaved draft is still here. Export a backup before leaving.");
  } finally {if(attempt===epoch){writing=false;busy=false;renderState();}}
}
async function reloadCloud() {
  if (!active || !store || busy) return;
  if (dirty && !window.confirm("Discard the current unsaved draft and reload the last cloud copy?")) return;
  const attempt=epoch, editedVersion=version, owner=accountId, priorStore=store;
  let reader=null;
  busy=true;status("Reloading account-owned cloud data…");
  try {
    // Do not update the active store's optimistic revision until the new
    // document is validated and applied. A failed reload must not allow
    // an old draft to overwrite a newer remote revision.
    reader=createCloudDocumentStore(window.moneyRebootAuthClient,owner);
    const result=await reader.load();
    if (attempt!==epoch||owner!==accountId||priorStore!==store) return;
    if (editedVersion!==version) {
      status("You edited the draft while loading. Your changes are still here; reload again when ready.");
      return;
    }
    if (!result.document) throw new Error("Cloud document missing");
    store=reader;
    try{enterCloud(result.document);}catch(error){store=priorStore;throw error;}
    reader=null;priorStore.dispose();
    status(needsIdentityUpgrade?"Reloaded your older plan. Select Save to Cloud to prepare transaction matching; amounts will not change.":"Reloaded your last saved plan.");
  } catch (_) {
    if (attempt===epoch) status("Cloud reload failed. Your current draft is unchanged.");
  } finally {reader?.dispose();if(attempt===epoch){busy=false;renderState();}}
}
async function openCloud() {
  if (!ready || !store || !exists || active || busy) return;
  const attempt=epoch;
  busy=true;status("Opening Future Planner…");
  try {
    const result=await store.load();
    if (attempt!==epoch) return;
    if (!result.document) throw new Error("Cloud document missing");
    enterCloud(result.document);
  } catch (_) {
    if(attempt===epoch)status("Could not open workspace; local demo has not been changed.");
  } finally{if(attempt===epoch){busy=false;renderState();}}
}
function leaveCloud() {
  if(manual)return;
  if (!active || busy) return;
  if (dirty && !window.confirm("Your cloud draft has unsaved edits. Switch to local demo and discard those edits?")) return;
  restoreLocal();
  status("Local browser demo restored. Your saved plan remains in the cloud.");
}
async function exportCloud() {
  if (!ready || !store || !exists || busy || !accountId || window.moneyRebootRecoveryPending?.()) return;
  const attempt=epoch, owner=accountId, authClient=window.moneyRebootAuthClient;
  let reader=null;
  busy=true;status("Retrieving the last saved account plan…");
  try {
    // A new reader deliberately does not advance the draft's revision. A
    // backup of a newer remote copy must not make an old draft safe to overwrite.
    reader=createCloudDocumentStore(authClient,owner);
    const result=await reader.load();
    if(attempt!==epoch||owner!==accountId||window.moneyRebootRecoveryPending?.())return;
    if(!result.document)throw new Error("Saved plan not found");
    const data=normalized(result.document);
    // The backup contains only known financial collections, not the auth
    // session, account identifier, token, or unknown top-level properties.
    const backup={};
    for(const key of Object.keys(emptyCloudDocument()))backup[key]=data[key];
    const blob=new Blob([JSON.stringify(backup,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    try{link.href=url;link.download="money-reboot-saved-plan.json";link.click();}
    finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
    status("Download started for your last saved plan. Your current draft is unchanged.");
  } catch(_) {
    if(attempt===epoch)status("Could not download the saved plan. Your draft and cloud data are unchanged.");
  } finally {
    reader?.dispose();
    if(attempt===epoch){busy=false;renderState();}
  }
}
function chooseBackup() {
  if(manual)return;
  if(!active||!ready||!store||busy||!accountId||window.moneyRebootRecoveryPending?.())return;
  restoreIntent={epoch,owner:accountId,version,contextVersion};
  $("#mr-cloud-restore-file").click();
}
async function restoreBackup(event) {
  const input=event.target, file=input.files?.[0], intent=restoreIntent;
  restoreIntent=null;input.value="";
  if(!file||!intent)return;
  const current=()=>active&&ready&&store&&intent.epoch===epoch&&intent.owner===accountId&&
    intent.contextVersion===contextVersion&&intent.version===version&&!window.moneyRebootRecoveryPending?.();
  if(!current()||busy)return;
  busy=true;status("Checking your backup on this device…");
  try {
    if(file.size>2*1024*1024)throw Error("Backup exceeds 2 MB");
    const raw=JSON.parse(await file.text());
    if(!current())return;
    if(typeof window.moneyRebootValidateBackup!=="function")throw Error("Backup validation is unavailable");
    const clean=normalized(window.moneyRebootValidateBackup(raw));
    if(!window.confirm("Replace your current fictional Future Planner draft with this backup? This discards unsaved edits. Nothing is uploaded until you select Save to Cloud. Do not import real financial information.")){
      status("Backup restore canceled. Your draft and saved copy are unchanged.");return;
    }
    if(!current())return;
    // A backup can originate from a different account, older document or
    // arbitrary edited file. Never reuse transaction identities from it.
    const prior=app.snapshot();
    const excluded=prior.tx.filter(r=>Object.hasOwn(r,"manualId")).map(r=>r.manualId);
    const restored=prepareManualTransactionIds(clean,{rekey:true,exclude:excluded}).document;
    try{app.replaceDocument(restored);}catch(error){app.replaceDocument(prior);throw error;}
    dirty=true;version++;
    status("Backup restored into your private draft. Select Save to Cloud to replace the saved copy.");
  } catch(_) {
    if(intent.epoch===epoch&&intent.contextVersion===contextVersion)status("Backup restore failed. Check that it is a valid Money Reboot JSON backup under 2 MB. Your draft and saved copy are unchanged.");
  } finally {
    if(intent.epoch===epoch&&intent.contextVersion===contextVersion){busy=false;renderState();}
  }
}
async function deleteCloud() {
  if (!ready || !store || !exists || busy) return;
  if (!window.confirm(manual?"Permanently delete the saved plan? Your membership will stay active.":"Permanently delete your saved Future Planner plan? This cannot be undone. Your browser demo remains unchanged.")) return;
  if (dirty && !window.confirm("Your current draft has unsaved changes that will be lost. Delete the saved plan anyway?")) return;
  const attempt=epoch;
  busy=true;status("Deleting your saved plan…");
  try {
    await store.removeDocument();
    if(attempt!==epoch)return;
    restoreLocal();
    exists=false;
    status(manual?"Saved plan deleted. Your membership remains active.":"Saved plan deleted. Your account and local browser demo are unchanged.");
  } catch(_) {
    if(attempt===epoch)status("Could not delete saved plan. It may have changed on another device. Whether it was deleted could not be confirmed. Reload before trying again.");
  } finally{if(attempt===epoch){busy=false;renderState();}}
}
$("#mr-cloud-manage").addEventListener("click",()=>{if(!dialog.open)dialog.showModal();renderState();});
$("#mr-cloud-close").addEventListener("click",()=>dialog.close());
dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close();});
$("#mr-cloud-start").addEventListener("click",()=>{void createWorkspace(false);});
$("#mr-cloud-copy").addEventListener("click",()=>{void createWorkspace(true);});
consent.addEventListener("change",renderState);
$("#mr-cloud-save").addEventListener("click",()=>{void saveCloud();});
$("#mr-cloud-reload").addEventListener("click",()=>{void reloadCloud();});
$("#mr-cloud-local").addEventListener("click",leaveCloud);
$("#mr-cloud-open").addEventListener("click",()=>{void openCloud();});
$("#mr-cloud-delete").addEventListener("click",()=>{void deleteCloud();});
$("#mr-cloud-restore").addEventListener("click",chooseBackup);
$("#mr-cloud-restore-file").addEventListener("change",event=>{void restoreBackup(event);});
$("#mr-cloud-export").addEventListener("click",()=>{void exportCloud();});

window.moneyRebootCloud = {
  savedPlan,
  betaState:()=>({ready,active,exists,busy,dirty,needsIdentityUpgrade,signedIn:!!accountId,sync:syncState()}),
  startBlank:()=>createWorkspace(false),
  supportsStarter:true,
  startGuided:initial=>initial ? createWorkspace(false,false,initial) : false,
  startSample:()=>createWorkspace(false,true),
  saveDraft:saveCloud,
  openSaved:openCloud,
  observePlan(listener){
    planListeners.add(listener);
    listener(savedPlan());
    return ()=>planListeners.delete(listener);
  },
  isActive: () => active,
  contextVersion: () => contextVersion,
  openPrivacyTools(expectedOwner) {
    if(!expectedOwner||expectedOwner!==accountId||!ready||busy||window.moneyRebootRecoveryPending?.())return false;
    if(!dialog.open)dialog.showModal();
    renderState();
    return true;
  },
  markDirty() {
    if(!active)return;
    dirty=true;version++;
    // The transaction editor and Undo retain live row references. Assign IDs
    // at submission, never replace the document under an open edit on a timer.
    if(manual){
      try{
        if(needsManualTransactionIds(data)){
          const {document:identified}=prepareManualTransactionIds(validatedPlan(app.snapshot()));
          data.tx.forEach((row,i)=>{if(!Object.hasOwn(row,"manualId"))row.manualId=identified.tx[i].manualId;});
        }
      }catch{
        problem="invalid";
        status("This change could not be prepared. Check the entry and retry.");
        return;
      }
    }
    if(undecided&&unlocked()){
      setAuto(window.confirm("Save this edit and future plan changes automatically to your Money Reboot account on this device? Choose Cancel for manual saving. You can switch in Plan options."));
    }
    cancelPending();
    if(problem==="invalid")problem="";
    if(problem||writing)renderState();
    else status(auto?"Waiting to save changes…":"Unsaved changes. Select Save to Cloud.");
  },
  beforeSignOut() {
    if (busy) {window.alert("A cloud operation is in progress. Complete it before signing out.");return false;}
    if (dirty && !window.confirm("You have unsaved edits. Sign out and discard those edits?"))return false;
    return true;
  }
};
// Protect manually edited cloud drafts from accidental tab close or refresh.
// Browsers show their standard confirmation wording; this never auto-uploads.
window.addEventListener("beforeunload",event=>{
  if (!active || !dirty) return;
  event.preventDefault();
  event.returnValue = "";
});
// The initial identity read can finish after a newer auth event. Do not
// resurrect the old session or keep a restored history page's private data.
async function reconcileIdentity() {
  const attempt=epoch;
  try {
    const client=window.moneyRebootAuthClient;
    if(!client?.auth?.getSession)return;
    const {data,error}=await client.auth.getSession();
    if(attempt!==epoch)return;
    changeIdentity(error?null:data?.session?.user?.id||null);
  }catch{if(attempt===epoch)changeIdentity(null);}
}
window.addEventListener("moneyreboot:auth",event=>{
  const next=event.detail?.userId||null;
  if(next===accountId){if(!next)epoch++;return;}
  changeIdentity(next);
});
window.addEventListener("pagehide",event=>{if(event.persisted){if(accountId===null)epoch++;else changeIdentity(null);}});
window.addEventListener("pageshow",event=>{if(event.persisted)void reconcileIdentity();});
void reconcileIdentity();
