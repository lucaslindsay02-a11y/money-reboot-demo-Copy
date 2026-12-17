import {mountExpense} from "./expense.mjs";
import {mountOverview} from "./overview.mjs?v=allocation1";
import {mountStart} from "./start.mjs";
import {connect,entries,separate} from './checking.mjs';
const $=s=>document.querySelector(s);
const cloud=window.moneyRebootCloud;
const usd=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD'});
const period=$('#month');
const original=window.moneyRebootBudget;
const monthName=month=>new Date(month+'-01T12:00:00Z').toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
const panel=document.createElement('section');
panel.id='beta-home';
panel.innerHTML='<div><b>Customer beta</b><p role="status"></p><small>Fictional data only · No live banking or payments</small></div><div class="beta-actions"><button id="beta-review"></button><button id="beta-plan"></button></div>';
$('.mr-demo-banner').before(panel);
const review=$('#beta-review'),plan=$('#beta-plan'),notice=panel.querySelector('p');
const modal=document.createElement('dialog');
modal.id='beta-sheet';
modal.setAttribute('aria-labelledby','beta-title');
document.body.append(modal);
const login=$('#mr-account-open');
login.textContent='Log in';
$('#mr-account-tabs [data-mode="signup"]').hidden=true;
$('.mr-account-note').textContent='Invitation only. Open your personal invitation to set a password. Use fictional financial information only.';
if(document.documentElement.dataset.mode==='app'){
 panel.querySelector('b').textContent='Member workspace';
 panel.querySelector('small').textContent='Preview period · Use fictional data only';
 $('.mr-account-note').textContent='Sign in with the account linked to your subscription.';
 $('#mr-family-learning-link')?.remove();
}
const demoKey='mr-beta-sample-month-v1';
function account(){
 if(cloud.isActive())return data.sampleChecking;
 if(data.sampleChecking)return data.sampleChecking;
 if(localStorage.getItem(demoKey)==='disconnected')return null;
 return connect(localStorage.getItem(demoKey)||period.value);
}
if(!localStorage.getItem(demoKey))localStorage.setItem(demoKey,period.value);
window.moneyRebootBudget=(rows,month,limits)=>{
 const bank=account();
 if(!bank||bank.month!==month)return original(rows,month,limits);
 const extra=separate(data.tx,bank);
 const result=original([...rows,...extra],month,limits);
 return {...result,sampleExpenses:extra,bankIncome:0,bankSpending:original(extra,month).spending};
};
const updateStart=mountStart({cloud,period,review,plan,usd});
const refreshOverview=mountOverview({period,usd});
const refreshExpense=mountExpense({cloud,usd,project(record){
 const month=record.date.slice(0,7),bank=account();
 const rows=[...data.tx,record];
 // A manual match can put a previously separate purchase back into review.
 if(bank?.month===month)rows.push(...separate(rows,bank));
 return original(rows,month,data.budget[month]||{});
}});
let previousContext;
function draw(){
 refreshExpense();
 const state=cloud.betaState();
 if(previousContext!==cloud.contextVersion()||state.busy||window.moneyRebootRecoveryPending?.())modal.close();
 previousContext=cloud.contextVersion();
 panel.hidden=!!window.moneyRebootRecoveryPending?.();
 const bank=account(),items=entries(data.tx,bank);
 const remaining=items.filter(r=>!r.decision).length;
 const amount=window.moneyRebootBudget(data.tx,bank?.month||period.value).bankSpending||0;
 panel.classList.toggle("start-pending",!!remaining&&!state.signedIn&&!state.busy);
 const draft=state.dirty||state.needsIdentityUpgrade;
 const local=state.active?(draft?'Unsaved draft':'Saved to your account'):'Browser demo';
 panel.querySelector('b').textContent='Customer beta · '+local;
 notice.textContent=state.busy?'Updating your plan…':state.signedIn&&!state.ready?'Checking your saved plan…':
   state.signedIn&&!state.active&&!state.exists?'Create a private plan with fictional starter entries. Nothing from this browser will be uploaded.':
   !bank?'Connect fictional checking to practice transaction review.':
   remaining?'Match sample purchases or add them to your spending.':
   'Sample checking · '+usd(amount)+' included in '+monthName(bank.month)+' spending.';
 review.hidden=state.signedIn&&!state.active;
 review.disabled=plan.disabled=state.busy||!!(state.signedIn&&!state.ready);
 review.textContent=!bank?'Connect sample bank':remaining?'Review '+remaining+' transaction'+(remaining===1?'':'s'):'View bank review';
 plan.hidden=!state.signedIn||state.active&&!draft;
 updateStart({state,bank,remaining,recovery:panel.hidden});
 plan.textContent=state.active?'Save to Cloud':state.exists?'Open saved plan':'Create sample plan';
 plan.onclick=async()=>{
  if(!state.signedIn)return;
  if(state.active)await cloud.saveDraft();
  else if(state.exists)await cloud.openSaved();
  else {
    await cloud.startSample();
    if(cloud.isActive()&&data.sampleChecking){
      period.value=data.sampleChecking.month;
      period.dispatchEvent(new Event('change'));
      document.querySelector('#nav button[onclick*="all"]')?.click();
    }
  }
  const after=cloud.betaState();
  if(!after.active||after.dirty||after.needsIdentityUpgrade)$('#mr-cloud-manage').click();
 };
}
function apply(bank){
 if(bank)data.sampleChecking=bank;
 else delete data.sampleChecking;
 if(!cloud.isActive())localStorage.setItem(demoKey,bank?bank.month:'disconnected');
 const ok=window.save();
 draw();
 if(!ok)notice.textContent='Browser storage is unavailable. Changes will not survive a refresh.';
}
review.onclick=()=>{
 let bank=account();
 if(!bank){
  if(!period.value){notice.textContent='Select a month before adding sample purchases.';return;}
  bank=connect(period.value);
  apply(bank);
 }
 const selected=entries(data.tx,bank).map(r=>r.decision);
 const before=JSON.stringify([data.tx,bank]);
 modal.innerHTML='<div class="beta-row"><h2 id="beta-title">Sample checking</h2><button id="beta-close">Close</button></div><p>Match an existing expense to avoid counting it twice. Add a new purchase separately, or skip it to leave it out.</p><div id="beta-list"></div><p id="beta-impact" aria-live="polite"></p><div class="beta-row"><button id="beta-remove">Disconnect</button><button id="beta-apply">Apply choices</button></div>';
 const submit=$('#beta-apply');
 const update=()=>{
  const draft={...bank,choices:selected};
  const added=original(separate(data.tx,draft),bank.month).spending;
  $('#beta-impact').textContent='New spending for '+monthName(bank.month)+' · '+usd(added)+(cloud.isActive()?' · Save to Cloud after applying.':'');
  submit.disabled=selected.some(x=>!x);
 };
 entries(data.tx,bank).forEach((item,i)=>{
  const section=document.createElement('fieldset');
  const title=document.createElement('legend');
  title.textContent=item.name+' · '+usd(item.amount);
  const hint=document.createElement('p');
  hint.textContent=item.date+' · '+(item.match?'Possible match with '+item.match.name:item.duplicate?'Multiple possible matches. Check your manual entries.':item.category);
  section.append(title,hint);
  const actions=item.match?[['match','Match existing']]:item.duplicate?[]:[['separate','Add separately']];
  for(const [value,text] of [...actions,['skip','Skip']]){
   const label=document.createElement('label'),radio=document.createElement('input');
   radio.type='radio';radio.name='purchase-'+i;radio.value=value;radio.checked=selected[i]===value;
   radio.onchange=()=>{selected[i]=value;update();};
   label.append(radio,text);section.append(label);
  }
  $('#beta-list').append(section);
 });
 const commit=bankValue=>{
  modal.close();
  if(JSON.stringify([data.tx,account()])!==before){notice.textContent='Plan changed. Review again.';return;}
  apply(bankValue);
 };
 $('#beta-close').onclick=()=>modal.close();
 $('#beta-remove').onclick=()=>{if(confirm('Remove sample bank choices? Your manual transactions will stay.'))commit(null);};
 submit.onclick=()=>commit({...bank,choices:selected});
 update();modal.showModal();
};
cloud.observePlan(draw);
window.addEventListener('moneyreboot:auth',()=>{modal.close();draw();});
modal.addEventListener('close',()=>modal.replaceChildren());
window.addEventListener('pagehide',()=>modal.close());
const render=window.render;
window.render=function(...args){const result=render(...args);refreshOverview();draw();return result;};
window.moneyRebootApp.renderCurrent();
