/* Account closure requests for the private beta.
 * This does not erase accounts, cancel billing, or unlock production data.
 * All requests are owner-scoped and protected by database RLS. */
(()=>{
"use strict";
const menu=document.querySelector("#mr-account-menu");
if(!menu)return;
const button=document.createElement("button");
button.id="mr-account-privacy-open";button.type="button";button.textContent="Data & privacy";button.hidden=true;
menu.append(button);
const dialog=document.createElement("dialog");dialog.id="mr-account-privacy";dialog.setAttribute("aria-labelledby","mr-privacy-title");
dialog.innerHTML='<div class="mr-account-card"><button id="mr-privacy-close" type="button" aria-label="Close data and privacy window">×</button>'+
 '<h2 id="mr-privacy-title">Data & privacy</h2><p>Download, restore or delete your saved fictional plan. Your local demo is separate.</p><button id="mr-privacy-plan-tools" type="button">Open saved plan tools</button>'+
 '<h3>Request account closure</h3><p>A closure request is recorded for manual review. It does not immediately delete your account, erase backups, or cancel a subscription. Billing and identity must be verified before closure. New subscription checkout is paused while a request is pending. You can still manage existing billing.</p>'+
 '<p id="mr-privacy-state" role="status" aria-live="polite"></p>'+
 '<button id="mr-privacy-request" class="mr-account-primary" type="button" hidden>Request account deletion</button>'+
 '<button id="mr-privacy-cancel" type="button" hidden>Cancel pending request</button>'+
 '<button id="mr-privacy-refresh" type="button">Refresh request status</button></div>';
if(document.documentElement?.dataset?.mode==="app"){
  dialog.querySelector("#mr-privacy-title+p").textContent="Download or delete your saved plan while your membership is active.";
  const help=document.createElement("p");
  help.innerHTML='For help after access ends, email <a href="mailto:support@mymoneyreboot.com">support@mymoneyreboot.com</a>. Never send account numbers or card details.';
  const policies=document.createElement("p");
  policies.innerHTML='<a href="terms.html" target="_blank" rel="noopener noreferrer">Subscription terms</a> <a href="privacy.html" target="_blank" rel="noopener noreferrer">Member privacy</a>';
  dialog.querySelector(".mr-account-card").append(help,policies);
}
document.body.append(dialog);
const $=id=>document.querySelector("#"+id);
const state=$("mr-privacy-state"),requestButton=$("mr-privacy-request"),cancelButton=$("mr-privacy-cancel"),refreshButton=$("mr-privacy-refresh");
let owner=null,sequence=0,busy=false,known=false,row=null;
const recovering=()=>Boolean(window.moneyRebootRecoveryPending?.());
function render(message){
 state.textContent=message??(!known?"Check your request status.":!row?"No account closure request.":row.status==="pending"?"Your closure request is pending manual review. Your account remains active.":"Your request is being processed. Cancellation is unavailable; account closure is not confirmed.");
 requestButton.hidden=busy||!known||!!row||!owner||recovering();
 cancelButton.hidden=busy||!known||row?.status!=="pending"||!owner||recovering();
 refreshButton.disabled=busy;
 $("mr-privacy-plan-tools").disabled=busy||!owner||recovering();
}
function changeIdentity(next){
 next=recovering()?null:next;
 if(next===owner)return;
 sequence++;owner=next;known=false;row=null;busy=false;
 button.hidden=!owner;
 if(dialog.open)dialog.close();
 render();
}
function assertCurrent(id,attempt){
 if(sequence!==attempt||owner!==id||recovering())throw Error("Account changed");
}
async function authorize(id,attempt){
 assertCurrent(id,attempt);
 const client=window.moneyRebootAuthClient;
 if(!client?.auth?.getSession||!client?.auth?.getUser)throw Error("Authentication unavailable");
 const first=await client.auth.getSession();assertCurrent(id,attempt);
 const token=first.data?.session?.access_token;
 if(first.error||!token||first.data?.session?.user?.id!==id)throw Error("Session unavailable");
 const verified=await client.auth.getUser(token);assertCurrent(id,attempt);
 if(verified.error||verified.data?.user?.id!==id||verified.data?.user?.is_anonymous===true||!verified.data?.user?.email_confirmed_at)throw Error("Verified account required");
 const latest=await client.auth.getSession();assertCurrent(id,attempt);
 if(latest.error||latest.data?.session?.user?.id!==id||latest.data?.session?.access_token!==token)throw Error("Session changed");
 return {client,token};
}
async function operate(action){
 if(busy||!owner||recovering())return;
 if(action==="request"&&(!known||row||!window.confirm("Request permanent account closure for manual review? This does not cancel billing or delete your data immediately.")))return;
 if(action==="cancel"&&(!known||row?.status!=="pending"||!window.confirm("Cancel your pending account closure request?")))return;
 const id=owner,attempt=++sequence,prior=row;
 busy=true;render(action==="load"?"Checking your request…":action==="request"?"Recording your request…":"Cancelling your request…");
 try{
  const {client,token}=await authorize(id,attempt);
  const table=client.from("money_reboot_deletion_requests"),fields="user_id,status,requested_at";
  const query=action==="request"?table.insert({user_id:id}).select(fields):
   action==="cancel"?table.delete().eq("user_id",id).eq("status","pending").eq("requested_at",prior.requested_at).select(fields):
   table.select(fields).eq("user_id",id);
  if(typeof query.setHeader!=="function")throw Error("Account binding unavailable");
  const response=await query.setHeader("Authorization","Bearer "+token).maybeSingle();
  await authorize(id,attempt);
  if(response.error)throw Error("Request could not be confirmed");
  const found=response.data;
  if(found&&(found.user_id!==id||!["pending","processing"].includes(found.status)||!Number.isFinite(Date.parse(found.requested_at))))throw Error("Invalid request response");
  if(action==="request"&&found?.status!=="pending")throw Error("Request could not be confirmed");
  if(action==="cancel"&&(!found||found.requested_at!==prior.requested_at||found.status!=="pending"))throw Error("Request changed");
  row=action==="cancel"?null:found||null;known=true;
  if(action!=="load")window.dispatchEvent?.(new Event("moneyreboot:closure"));
 }catch(_){
  if(sequence===attempt){known=false;row=null;render("Could not verify the request. Refresh before taking another action.");}
 }finally{
  if(sequence===attempt){busy=false;render(known?undefined:"Could not verify the request. Refresh before taking another action.");}
 }
}
button.addEventListener("click",()=>{if(!owner||recovering())return;dialog.showModal();void operate("load");});
$("mr-privacy-close").addEventListener("click",()=>dialog.close());
refreshButton.addEventListener("click",()=>{void operate("load");});
$("mr-privacy-plan-tools").addEventListener("click",async()=>{
 if(busy||!owner||recovering())return;
 const id=owner,attempt=++sequence;
 busy=true;render("Verifying your account before opening saved plan tools…");
 try{
  await authorize(id,attempt);assertCurrent(id,attempt);
  if(window.moneyRebootCloud?.openPrivacyTools?.(id)!==true)throw Error("Plan tools unavailable");
  dialog.close();
 }catch{if(sequence===attempt)render("Could not open your saved plan tools. Refresh and try again.");}
 finally{if(sequence===attempt){busy=false;render(state.textContent);}}
});
requestButton.addEventListener("click",()=>{void operate("request");});
cancelButton.addEventListener("click",()=>{void operate("cancel");});
window.addEventListener("moneyreboot:auth",e=>changeIdentity(e.detail?.userId||null));
async function reconcile(){
 const attempt=sequence;
 try{
  const answer=await window.moneyRebootAuthClient?.auth?.getSession?.();
  if(attempt===sequence)changeIdentity(answer?.error?null:answer?.data?.session?.user?.id||null);
 }catch{if(attempt===sequence)changeIdentity(null);}
}
window.addEventListener("pagehide",event=>{if(event.persisted)changeIdentity(null);});
window.addEventListener("pageshow",event=>{if(event.persisted)void reconcile();});
void reconcile();render();
})();
