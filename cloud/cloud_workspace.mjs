/**
 * Money Reboot cloud workspace beta.
 * Financial information is never uploaded on login or page load.
 * The initial cloud document is created ONLY by explicit user action.
 * Changes to an active workspace are in-memory drafts until Save to Cloud.
 */
import { createCloudDocumentStore, emptyCloudDocument } from "./supabase_document_store.mjs";

const app = window.moneyRebootApp;
const $ = selector => document.querySelector(selector);
if (!app?.snapshot || !app?.replaceDocument || !$("#mr-account-menu")) {
  throw new Error("Money Reboot application or account interface is missing");
}
const toolbar = document.createElement("div");
toolbar.id = "mr-cloud-toolbar";
toolbar.hidden = true;
toolbar.innerHTML =
  '<span id="mr-cloud-pill">Local demo</span>' +
  '<button id="mr-cloud-manage" type="button">Private Workspace</button>';
$("#mr-account-menu").after(toolbar);

const dialog = document.createElement("dialog");
dialog.id = "mr-cloud-dialog";
dialog.setAttribute("aria-labelledby","mr-cloud-heading");
dialog.innerHTML =
  '<div class="mr-cloud-content">' +
  '<button id="mr-cloud-close" type="button" aria-label="Close cloud workspace dialog">×</button>' +
  '<div class="mr-cloud-eyebrow">PRIVATE WORKSPACE · EARLY BETA</div>' +
  '<h2 id="mr-cloud-heading">Your Money Reboot workspace</h2>' +
  '<p class="mr-cloud-lead">A separate, account-owned place for fictional financial planning entries. The local demo stays on this device.</p>' +
  '<div id="mr-cloud-state" class="mr-cloud-state" role="status" aria-live="polite">Checking account storage…</div>' +
  '<div id="mr-cloud-create" hidden>' +
  '<h3>Start a private workspace</h3>' +
  '<p>Start blank to keep your demo entries on this browser. Nothing is uploaded until you choose.</p>' +
  '<button id="mr-cloud-start" class="mr-cloud-primary" type="button">Start with a blank workspace</button>' +
  '<div class="mr-cloud-divider">OR</div>' +
  '<label class="mr-cloud-consent"><input id="mr-cloud-consent" type="checkbox"><span>I confirm my current browser entries are <strong>fictional test data</strong>, and I agree to upload a copy to my private workspace.</span></label>' +
  '<button id="mr-cloud-copy" type="button" disabled>Copy fictional browser demo to cloud</button>' +
  '</div>' +
  '<div id="mr-cloud-workspace" hidden>' +
  '<h3>Private workspace controls</h3>' +
  '<p class="mr-cloud-explain">Edits are drafts until you choose Save to Cloud. They never go into this browser’s shared demo storage.</p>' +
  '<div class="mr-cloud-buttons">' +
  '<button id="mr-cloud-save" class="mr-cloud-primary" type="button">Save to Cloud</button>' +
  '<button id="mr-cloud-reload" type="button">Discard draft & reload cloud</button>' +
  '<button id="mr-cloud-local" type="button">Switch to local demo</button>' +
  '</div>' +
  '</div>' +
  '<div id="mr-cloud-saved" hidden>' +
  '<h3>Your private workspace is stored</h3>' +
  '<p>Reopen it from this account. Your current browser demo will be preserved separately.</p>' +
  '<button id="mr-cloud-open" class="mr-cloud-primary" type="button">Open private workspace</button>' +
  '</div>' +
  '<div id="mr-cloud-delete-wrap" hidden><button id="mr-cloud-delete" type="button">Delete private workspace</button></div>' +
  '<p class="mr-cloud-small">Beta limitation: This is not yet approved for real financial information. No bank access or money movement. Keep an exported copy of any demo test work.</p>' +
  '</div>';
document.body.append(dialog);

const stateNode = $("#mr-cloud-state");
const consent = $("#mr-cloud-consent");
let accountId = null;
let store = null;
let ready = false;
let exists = false;
let active = false;
let dirty = false;
let busy = false;
let localSnapshot = null;
let version = 0;
let epoch = 0;
let currentMessage = "";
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
function status(message) {
  currentMessage = message;
  renderState();
}
function renderState() {
  toolbar.hidden = !accountId;
  $("#mr-cloud-manage").disabled = busy;
  if (!accountId) return;
  const pill = $("#mr-cloud-pill");
  pill.textContent = active ? (dirty ? "Cloud draft · Not saved" : "Private cloud · Saved") :
    ready ? (exists ? "Cloud ready · Local demo" : "Cloud not started") : "Checking cloud…";
  pill.classList.toggle("mr-cloud-pill-warning", active && dirty);
  const headline = busy ? "Working with your private workspace…" :
    currentMessage || (active ? dirty ?
      "Unsaved changes. Select Save to Cloud before switching accounts or leaving." :
      "Your private workspace is open. Changes are saved only after you select Save to Cloud." :
      !ready ? "Checking your account storage…" :
      exists ? "Your cloud workspace is saved, but you're viewing the local browser demo." :
      "No cloud workspace yet. Choose how to start; signing in never uploads browser data.");
  stateNode.textContent = headline;
  $("#mr-cloud-create").hidden = !ready || exists || active;
  $("#mr-cloud-workspace").hidden = !active;
  $("#mr-cloud-saved").hidden = !ready || !exists || active;
  $("#mr-cloud-delete-wrap").hidden = !ready || !exists;
  $("#mr-cloud-save").disabled = busy || !dirty;
  $("#mr-cloud-reload").disabled = busy;
  $("#mr-cloud-local").disabled = busy;
  $("#mr-cloud-start").disabled = busy;
  $("#mr-cloud-copy").disabled = busy || !consent.checked;
  $("#mr-cloud-open").disabled = busy;
  $("#mr-cloud-delete").disabled = busy;
}
function updateDemoNotices() {
  if (banner) {
    if (active) {
      banner.innerHTML = '<strong>Private cloud beta · fictional test data only.</strong> ' +
        'Entries are separate from local demo data. Changes are not uploaded until you select Save to Cloud. ' +
        'Do not enter real financial information until security and privacy testing is complete.';
    } else if (demoBannerMarkup !== null) banner.innerHTML = demoBannerMarkup;
  }
  if (footerWarning) {
    footerWarning.textContent = active ?
      "Private cloud draft · Manual save required · No bank connections" : footerWarningText;
  }
  if (quickExpenseNote) quickExpenseNote.textContent = active ?
    "This adds a fictional expense to your private cloud draft. Select Save to Cloud to store it." :
    quickExpenseNoteText;
}
function restoreLocal() {
  if (!active) return;
  const old = localSnapshot;
  active = false;
  dirty = false;
  version = 0;
  localSnapshot = null;
  if (old) app.replaceDocument(old);
  updateDemoNotices();
}
function enterCloud(documentData) {
  const clean = normalized(documentData);
  if (!active) localSnapshot = app.snapshot();
  active = true;
  exists = true;
  dirty = false;
  version = 0;
  app.replaceDocument(clean);
  updateDemoNotices();
  status("Private workspace opened. Edits need a manual Save to Cloud.");
}
function changeIdentity(id) {
  if (id === accountId) return;
  const attempt = ++epoch;
  if (dialog.open) dialog.close();
  restoreLocal();
  accountId = id;
  store = null;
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
    const candidate = createCloudDocumentStore(authClient);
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
      ready=false;store=null;
      status("Unable to check private workspace. Check your connection and reload; no data was uploaded.");
    }
  }
}
async function createWorkspace(copyDemo) {
  if (!ready || !store || exists || active || busy) return;
  if (copyDemo && !consent.checked) return;
  if (copyDemo && !window.confirm("Upload a copy of your fictional browser demo records to the account-owned cloud workspace? Real financial information is not permitted in this beta.")) return;
  const candidate = copyDemo ? normalized(app.snapshot()) : emptyCloudDocument();
  const attempt=epoch;
  busy=true;status("Creating your private workspace…");
  try {
    await store.save(candidate);
    if (attempt!==epoch) return;
    enterCloud(candidate);
    status(copyDemo ? "Fictional demo copied to your private cloud workspace.":"Blank private workspace created. Your local demo is preserved.");
  } catch(_) {
    if (attempt===epoch) status("Could not create workspace. Nothing from this browser was uploaded successfully. Reload and try again.");
  } finally {if (attempt===epoch){busy=false;renderState();}}
}
async function saveCloud() {
  if (!active || !store || busy || !dirty) return;
  const attempt=epoch, editedVersion=version;
  let payload;
  try {payload=normalized(app.snapshot());}
  catch (_) {status("Current data is invalid. Export a backup and correct it before saving.");return;}
  busy=true;status("Saving your private draft to Supabase…");
  try {
    await store.save(payload);
    if (attempt!==epoch) return;
    dirty=version!==editedVersion;
    status(dirty ? "An edit happened during saving. Select Save to Cloud again." :
      "All private workspace changes are saved to your account.");
  } catch (_) {
    if (attempt===epoch) status("Cloud save failed or conflicted with another device. Your unsaved draft is still here. Export a backup before leaving.");
  } finally {if(attempt===epoch){busy=false;renderState();}}
}
async function reloadCloud() {
  if (!active || !store || busy) return;
  if (dirty && !window.confirm("Discard the current unsaved draft and reload the last cloud copy?")) return;
  const attempt=epoch;
  busy=true;status("Reloading account-owned cloud data…");
  try {
    const result=await store.load();
    if (attempt!==epoch) return;
    if (!result.document) throw new Error("Cloud document missing");
    enterCloud(result.document);
    status("Reloaded the last saved cloud workspace.");
  } catch (_) {
    if (attempt===epoch) status("Cloud reload failed. Your current draft is unchanged.");
  } finally {if(attempt===epoch){busy=false;renderState();}}
}
async function openCloud() {
  if (!ready || !store || !exists || active || busy) return;
  const attempt=epoch;
  busy=true;status("Opening private workspace…");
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
  if (!active || busy) return;
  if (dirty && !window.confirm("Your cloud draft has unsaved edits. Switch to local demo and discard those edits?")) return;
  restoreLocal();
  status("Local browser demo restored. Your saved private workspace remains in the cloud.");
}
async function deleteCloud() {
  if (!ready || !store || !exists || busy) return;
  if (!window.confirm("Permanently delete your account-owned cloud workspace? This cannot be undone. Your browser demo remains unchanged.")) return;
  if (dirty && !window.confirm("Your current cloud draft has unsaved changes that will be lost. Delete the cloud workspace anyway?")) return;
  const attempt=epoch;
  busy=true;status("Deleting the account-owned cloud workspace…");
  try {
    await store.removeDocument();
    if(attempt!==epoch)return;
    restoreLocal();
    exists=false;
    status("Private cloud workspace deleted. Your account and local browser demo are unchanged.");
  } catch(_) {
    if(attempt===epoch)status("Could not delete private workspace. Nothing was changed.");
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

window.moneyRebootCloud = {
  isActive: () => active,
  markDirty() {if(!active)return;dirty=true;version++;status("Unsaved changes. Open Private Workspace and select Save to Cloud.");},
  beforeSignOut() {
    if (busy) {window.alert("A cloud operation is in progress. Complete it before signing out.");return false;}
    if (dirty && !window.confirm("Your private workspace has unsaved edits. Sign out and discard those edits?"))return false;
    return true;
  }
};
window.addEventListener("moneyreboot:auth",event=>changeIdentity(event.detail?.userId||null));
if (window.moneyRebootAuthClient) {
  void window.moneyRebootAuthClient.auth.getUser().then(({data,error})=>{
    if (!error && data?.user?.id && !accountId) changeIdentity(data.user.id);
  }).catch(()=>{});
}
