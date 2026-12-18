/* Money Reboot account beta: identity only; never uploads demo financial data. */
(() => {
"use strict";
const URL = "https://abgkkvkcslezrmbqxbht.supabase.co";
const KEY = "sb_publishable_S2CfoBSG7_9rk4n4CmGbNw_Y98b38FK";
const $ = selector => document.querySelector(selector);
// New passwords use a minimum suitable for single-factor sign-in. Never
// apply this new-account rule to an existing account's sign-in password.
const NEW_PASSWORD_MIN=15, PASSWORD_MAX=128;
// Account controls live in the content area's top-right utility bar, not the left navigation.
const utilityBar=document.createElement("div");
utilityBar.id="mr-top-account-bar";
utilityBar.setAttribute("role","group");
utilityBar.setAttribute("aria-label","Account and Future Planner controls");
const utilityActions=document.createElement("div");
utilityActions.id="mr-top-account-actions";
utilityBar.append(utilityActions);
const main=$("main");
if (!main) return;
main.prepend(utilityBar);
const container=document.createElement("div");
container.id="mr-account-menu";
container.innerHTML='<button id="mr-account-open" type="button">Log In / Sign Up</button><span id="mr-account-email" hidden></span><button id="mr-account-logout" type="button" hidden>Log Out</button>';
utilityActions.append(container);
// Separate parent-operated family education preview. Deliberately uses no
// account linkage, child profiles, storage, real banking, or paid access.
const familyPreview=document.createElement("a");
familyPreview.id="mr-family-learning-link";
familyPreview.href="family-learning.html";
familyPreview.textContent="Family learning · Preview";
familyPreview.setAttribute("aria-label","Open parent-operated fictional money learning preview");
utilityActions.prepend(familyPreview);
const dialog=document.createElement("dialog");
dialog.id="mr-account-dialog";
dialog.setAttribute("aria-labelledby","mr-account-title");
dialog.innerHTML='<div class="mr-account-card">'
+'<button id="mr-account-close" type="button" aria-label="Close account window">×</button>'
+'<div class="mr-account-symbol" aria-hidden="true">◈</div><small class="mr-account-kicker">MONEY REBOOT · ACCOUNT BETA</small>'
+'<h2 id="mr-account-title">Welcome back.</h2><p id="mr-account-description">Sign in to your account.</p>'
+'<div id="mr-account-tabs"><button data-mode="login" type="button">Log In</button><button data-mode="signup" type="button">Create Account</button></div>'
+'<form id="mr-account-form" novalidate><label for="mr-account-input-email">Email address</label><input type="email" id="mr-account-input-email" autocomplete="email" maxlength="254" required placeholder="you@example.com">'
+'<label for="mr-account-input-password" id="mr-account-password-label">Password</label><div id="mr-account-password-wrap"><input type="password" id="mr-account-input-password" autocomplete="current-password" minlength="1" maxlength="128" required placeholder="Enter your password"><button type="button" id="mr-account-toggle">Show</button></div>'
+'<p id="mr-account-password-hint" class="mr-account-password-hint" hidden>Use at least 15 characters. A unique passphrase or password manager works well.</p>'
+'<label for="mr-account-confirm" id="mr-account-confirm-label" hidden>Confirm password</label><input type="password" id="mr-account-confirm" autocomplete="new-password" minlength="15" maxlength="128" placeholder="Repeat password" hidden>'
+'<button type="submit" id="mr-account-submit" class="mr-account-primary">Log In</button>'
+'<button type="button" id="mr-account-forgot">Forgot password?</button><button type="button" id="mr-account-back" hidden>Back to Log In</button>'
+'<p role="status" aria-live="polite" id="mr-account-message"></p></form>'
+'<div class="mr-account-note"><strong>Private account beta:</strong> Signup and recovery emails are currently limited to approved testers. You can explore the public demo without an account. Use fictional financial information only, including in the private workspace. <a href="preview-privacy.html">Read the beta data and privacy notice.</a></div>'
+'</div>';
document.body.append(dialog);
const email=$("#mr-account-input-email"),password=$("#mr-account-input-password"),confirmation=$("#mr-account-confirm"),
submit=$("#mr-account-submit"),message=$("#mr-account-message");
const openBtn=$("#mr-account-open"),logoutBtn=$("#mr-account-logout"),emailDisplay=$("#mr-account-email");
let client=null,mode="login",busy=false,ready=false,lastAuthUserId=null,authVersion=0;
const RECOVERY_KEY="money-reboot-password-recovery-v1";
const RECOVERY_BINDING_KEY="money-reboot-recovery-binding-v2";
function sessionBinding(session){
 try{
  const token=session?.access_token;
  const payload=JSON.parse(atob(token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));
  // JWT claims here are only a consistency check, never authorization.
  // getUser(token) separately verifies identity against Supabase.
  if(typeof payload.session_id!=="string"||!payload.session_id||payload.sub!==session?.user?.id)return null;
  return {owner:session.user.id,session:payload.session_id};
 }catch{return null;}
}
function sameBinding(a,b){return !!a&&!!b&&a.owner===b.owner&&a.session===b.session;}
function readBinding(){try{return JSON.parse(sessionStorage.getItem(RECOVERY_BINDING_KEY)||"null");}catch{return null;}}
let recoveryBinding=readBinding();
function bindRecovery(session){
 recoveryBinding=sessionBinding(session);
 try{if(recoveryBinding)sessionStorage.setItem(RECOVERY_BINDING_KEY,JSON.stringify(recoveryBinding));else sessionStorage.removeItem(RECOVERY_BINDING_KEY);}catch{}
}
function clearBinding(){recoveryBinding=null;try{sessionStorage.removeItem(RECOVERY_BINDING_KEY);}catch{}}
const recoveryInUrl=new URLSearchParams(window.location.hash.slice(1)).get("type")==="recovery";
function storedRecovery(){try{return localStorage.getItem(RECOVERY_KEY)==="pending";}catch{return false;}}
let recoveryPending=recoveryInUrl||storedRecovery();
window.moneyRebootRecoveryPending=()=>recoveryPending||storedRecovery();
function markRecovery(value){
  recoveryPending=value;
  if(!value)clearBinding();
  try{if(value)localStorage.setItem(RECOVERY_KEY,"pending");else localStorage.removeItem(RECOVERY_KEY);}catch{}
}
function accountBlocked(){return window.moneyRebootRecoveryPending();}
if(recoveryInUrl)clearBinding();
if(recoveryPending)markRecovery(true);else clearBinding();
const meta={
login:["Welcome back.","Sign in to your account.","Log In"],
signup:["Create your account.","Invited beta testers can use their approved email address.","Create Account"],
forgot:["Reset your password.","Request a recovery link for your account.","Send Reset Link"],
recovery:["Set a new password.","Enter your new password below.","Update Password"]
};
function showMessage(value,isError=false){message.textContent=value;message.classList.toggle("mr-account-error",isError);}
function clearSensitiveFields(){
password.value="";confirmation.value="";password.type="password";
$("#mr-account-toggle").textContent="Show";
$("#mr-account-toggle").setAttribute("aria-pressed","false");
}
function setMode(next){
if(busy)return;
if(next==="signup"&&document.documentElement?.hasAttribute("data-customer-beta"))return;
if(accountBlocked()&&next!=="recovery")return;
if(next!==mode)clearSensitiveFields();
mode=next;
$("#mr-account-title").textContent=meta[mode][0];$("#mr-account-description").textContent=meta[mode][1];
submit.textContent=meta[mode][2];$("#mr-account-tabs").hidden=mode==="forgot"||mode==="recovery";
$("#mr-account-tabs").querySelectorAll("[data-mode]").forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.mode===mode)));
const needsPassword=mode!=="forgot",needsConfirm=mode==="signup"||mode==="recovery";
$("#mr-account-password-wrap").hidden=!needsPassword;$("#mr-account-password-label").hidden=!needsPassword;
password.required=needsPassword;password.autocomplete=mode==="login"?"current-password":"new-password";
password.minLength=needsConfirm?NEW_PASSWORD_MIN:1;
password.placeholder=needsConfirm?"At least "+NEW_PASSWORD_MIN+" characters":"Enter your password";
$("#mr-account-password-hint").hidden=!needsConfirm;
password.setAttribute("aria-describedby",needsConfirm?"mr-account-password-hint":"");
confirmation.hidden=!needsConfirm;$("#mr-account-confirm-label").hidden=!needsConfirm;confirmation.required=needsConfirm;
email.hidden=mode==="recovery";$("#mr-account-input-email").previousElementSibling.hidden=mode==="recovery";
email.required=mode!=="recovery";$("#mr-account-forgot").hidden=mode!=="login";$("#mr-account-back").hidden=mode==="login"||mode==="signup";
$("#mr-account-back").textContent=mode==="recovery"?"Cancel password reset":"Back to Log In";
showMessage("");
}
function show(next="login"){if(accountBlocked())next="recovery";setMode(next);if(!dialog.open)dialog.showModal();(next==="recovery"?password:email).focus();}
function hide(){if(busy)return;clearSensitiveFields();if(dialog.open)dialog.close();}
async function cancelRecovery(){
if(busy||!client)return;
setBusy(true);
try{
  const ended=await client.auth.signOut({scope:"local"});
  if(ended?.error)throw ended.error;
  markRecovery(false);setBusy(false);userChanged(null);setMode("login");hide();
}catch(_){showMessage("Could not end the recovery session. Please retry before leaving account recovery.",true);}
finally{setBusy(false);}
}
// Password changes must be sent using the exact verified JWT, rather than
// a mutable SDK session that another browser tab could replace.
async function verifiedRecovery(expected){
 const version=authVersion;
 const saved=await client.auth.getSession();
 const session=saved?.data?.session;
 if(saved?.error||!accountBlocked()||!sameBinding(expected,recoveryBinding)||!sameBinding(expected,sessionBinding(session)))
  throw Error("Recovery session changed");
 const token=session.access_token;
 const verified=await client.auth.getUser(token);
 if(verified?.error||verified?.data?.user?.id!==expected.owner||
    authVersion!==version||!accountBlocked()||!sameBinding(expected,recoveryBinding))
  throw Error("Recovery session changed");
 const current=await client.auth.getSession();
 if(current?.error||current?.data?.session?.access_token!==token||
    !sameBinding(expected,sessionBinding(current?.data?.session))||authVersion!==version)
  throw Error("Recovery session changed");
 return token;
}
async function updateRecoveryPassword(secret,expected){
 const token=await verifiedRecovery(expected);
 const response=await fetch(URL+"/auth/v1/user",{
  method:"PUT",headers:{"apikey":KEY,"Authorization":"Bearer "+token,"Content-Type":"application/json"},
  body:JSON.stringify({password:secret}),cache:"no-store"
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok)throw {code:data?.error_code||data?.code,message:data?.msg||data?.message||"Password update failed"};
 if(data?.id!==expected.owner)throw Error("Password update could not be confirmed");
 // Never sign out a new account because an old request finished late.
 const current=await client.auth.getSession();
 if(current?.error||!sameBinding(expected,sessionBinding(current?.data?.session))||
    !sameBinding(expected,recoveryBinding))throw Error("Password was changed, but your recovery session could not be signed out");
}
function closeRequested(){if(accountBlocked()){void cancelRecovery();return;}hide();}
function userChanged(user){
if(accountBlocked())user=null;
const id=user?.id||null;
const changed=id!==lastAuthUserId;
lastAuthUserId=id;
if(changed||accountBlocked())window.dispatchEvent(new CustomEvent("moneyreboot:auth",{detail:{userId:id}}));
const authenticated=!!user?.id;openBtn.hidden=authenticated;logoutBtn.hidden=!authenticated;
emailDisplay.hidden=!authenticated;emailDisplay.textContent=authenticated?String(user.email||""):"";emailDisplay.title=authenticated?String(user.email||""):"";
if(authenticated&&dialog.open&&mode!=="recovery")hide();
}
$("#mr-account-close").addEventListener("click",closeRequested);
dialog.addEventListener("click",e=>{if(e.target===dialog)closeRequested();});
dialog.addEventListener("cancel",e=>{e.preventDefault();closeRequested();});
dialog.addEventListener("close",clearSensitiveFields);
openBtn.addEventListener("click",()=>show());
$("#mr-account-tabs").addEventListener("click",e=>{const b=e.target.closest("button[data-mode]");if(b)setMode(b.dataset.mode);});
$("#mr-account-forgot").addEventListener("click",()=>setMode("forgot"));
$("#mr-account-back").addEventListener("click",()=>{if(accountBlocked())void cancelRecovery();else setMode("login");});
$("#mr-account-toggle").addEventListener("click",()=>{
const visible=password.type==="text";password.type=visible?"password":"text";
$("#mr-account-toggle").textContent=visible?"Show":"Hide";
$("#mr-account-toggle").setAttribute("aria-pressed",String(!visible));
});
function setBusy(value){busy=value;submit.disabled=value||!ready;email.disabled=value;password.disabled=value;confirmation.disabled=value;submit.textContent=value?"Working…":meta[mode][2];}
$("#mr-account-form").addEventListener("submit",async e=>{
e.preventDefault();if(busy)return;
if(accountBlocked()&&mode!=="recovery"){show("recovery");return;}
if(!client){showMessage("Account service isn't ready. Reload the page.",true);return;}
const address=email.value.trim(),secret=password.value;
if(mode!=="recovery"&&!email.checkValidity()){showMessage("Enter a valid email address.",true);email.focus();return;}
if(mode==="login"&&(!secret||secret.length>PASSWORD_MAX)){showMessage("Enter your password.",true);password.focus();return;}
if((mode==="signup"||mode==="recovery")&&([...secret].length<NEW_PASSWORD_MIN||secret.length>PASSWORD_MAX)){
 showMessage("Use a password with at least "+NEW_PASSWORD_MIN+" characters (up to "+PASSWORD_MAX+").",true);password.focus();return;
}
if((mode==="signup"||mode==="recovery")&&secret!==confirmation.value){showMessage("Passwords don't match.",true);confirmation.focus();return;}
setBusy(true);
try{
let result;const redirect=window.location.origin+(document.documentElement?.hasAttribute("data-customer-beta")?"/":window.location.pathname);
if(mode==="login")result=await client.auth.signInWithPassword({email:address,password:secret});
else if(mode==="signup")result=await client.auth.signUp({email:address,password:secret,options:{emailRedirectTo:redirect}});
else if(mode==="forgot")result=await client.auth.resetPasswordForEmail(address,{redirectTo:redirect});
else {const expected=recoveryBinding;await updateRecoveryPassword(secret,expected);result={};}
if(result?.error)throw result.error;
if(mode==="login"){userChanged(result?.data?.user);showMessage("Signed in.");}
else if(mode==="signup"){
clearSensitiveFields();
if(result?.data?.session)userChanged(result.data.user);
showMessage(result?.data?.session?"Account created. Financial tracking is still demo-only.":"If your beta email is approved, check your inbox for a confirmation link before logging in.");
}else if(mode==="forgot")showMessage("If you have an account, check your inbox for a recovery link.");
else{
clearSensitiveFields();
const ended=await client.auth.signOut();
if(ended?.error)throw Error("Password was changed, but your recovery session could not be signed out. Please use Log Out and try signing in again.");
markRecovery(false);
setBusy(false);
setMode("login");
userChanged(null);
showMessage("Password updated successfully. Sign in with your new password.");
if(document.documentElement?.dataset?.mode==="beta"){
 const member=document.createElement("a");
 member.href="https://mymoneyreboot.com/app.html";
 member.textContent="Trial and paid member sign in";
 member.style.display="block";
 member.style.color="inherit";
 message.append(member);
}
}
}catch(error){
const detail=String(error?.message||"Request failed");
const code=String(error?.code||"");
const explanation=code==="email_address_not_authorized"||/email address not authorized/i.test(detail)
  ?"Account emails are limited to approved testers during this beta. You can still explore the demo without an account."
  :code==="over_email_send_rate_limit"||/email rate limit|rate limit exceeded/i.test(detail)
  ?"Too many account emails were requested. Please wait before trying again."
   :code==="invalid_credentials"||/invalid login credentials/i.test(detail)
  ?"That email and password didn’t work. Check them and try again."
  :code==="email_not_confirmed"||/email not confirmed/i.test(detail)
  ?"Confirm your beta account using the link in your email, then log in."
  :code==="weak_password"||/password should be|weak password/i.test(detail)
  ?"Choose a stronger, unique password and try again."
  :code==="over_request_rate_limit"
  ?"Too many requests. Wait a moment before trying again."
  :code==="otp_expired"
  ?"That recovery link has expired. Request a new one."
  :/Recovery session changed/i.test(detail)
  ?"This tab no longer has the verified recovery session. Cancel the reset and request a new link."
  :/Password update could not be confirmed/i.test(detail)
  ?"We could not confirm the password update. Cancel the reset and sign in, or request a new recovery link."
  :/failed to fetch|network error|load failed/i.test(detail)
  ?"We couldn’t reach the account service. Check your connection and try again."
  :/password was changed, but your recovery session could not be signed out/i.test(detail)
  ?"Your password changed, but the recovery session could not be ended. Select Cancel password reset to end the session before signing in again."
  :"We couldn’t complete that account request. Try again later or continue exploring the demo.";
showMessage(explanation,true);
}finally{setBusy(false);if((mode==="login"||mode==="signup")&&openBtn.hidden&&dialog.open)hide();}
});
logoutBtn.addEventListener("click",async()=>{
if(!client||busy)return;
if(window.moneyRebootCloud?.beforeSignOut && !window.moneyRebootCloud.beforeSignOut())return;
logoutBtn.disabled=true;
try{const r=await client.auth.signOut();if(r.error)throw r.error;userChanged(null);}
catch(e){show("login");showMessage("Could not log out: "+String(e?.message||"Try again."),true);}
finally{logoutBtn.disabled=false;}
});
async function initialize(){
try{
if(!window.supabase?.createClient)throw Error("Auth library failed to load.");
client=window.supabase.createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"implicit",storageKey:"money-reboot-auth-v1"}});
window.moneyRebootAuthClient=client;
ready=true;submit.disabled=false;
client.auth.onAuthStateChange((event,session)=>{
  authVersion++;
  if(event==="PASSWORD_RECOVERY"){bindRecovery(session);markRecovery(true);}
  if(event==="SIGNED_OUT")markRecovery(false);
  if(event==="INITIAL_SESSION"&&!session?.user&&accountBlocked()){
    markRecovery(false);
    if(!busy){show("forgot");showMessage("That recovery session is unavailable or expired. Request a new link.",true);}
  }
  userChanged(session?.user||null);
  if(accountBlocked()&&session?.user&&!busy)show("recovery");
});
const attempt=authVersion;
const r=await client.auth.getSession();
if(r.error)throw r.error;
if(attempt===authVersion){
  const user=r.data?.session?.user||null;
  if(!user&&accountBlocked()){markRecovery(false);show("forgot");showMessage("That recovery session is unavailable or expired. Request a new link.",true);}
  else if(user&&accountBlocked())show("recovery");
  userChanged(user);
}
}catch(error){ready=false;openBtn.textContent="Account unavailable";openBtn.disabled=true;console.warn("Money Reboot account service unavailable:",error?.message||"unknown");}
}
window.addEventListener("storage",event=>{
  if(event.key!==RECOVERY_KEY)return;
  // Clearing the marker in another tab does not authenticate this tab.
  // Wait for Supabase's signed-out event (or a reload with no session).
  if(storedRecovery()){authVersion++;recoveryPending=true;userChanged(null);if(!busy)show("recovery");}
});
initialize();
})();
