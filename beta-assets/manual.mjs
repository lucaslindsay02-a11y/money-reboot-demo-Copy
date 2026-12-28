// Invited members use one account-owned ledger. Never start practice checking,
// load a device's demo, or allow an edit before the saved plan is ready.
import {mountOverview} from './overview.mjs?v=allocation1';
import {mountExpense} from './expense.mjs';
export function mountManual(){
  const $=s=>document.querySelector(s);
  const cloud=window.moneyRebootCloud;
  const period=$('#month');
  const usd=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD'});
  const panel=document.createElement('section');
  panel.id='beta-home';
  panel.innerHTML='<div><b></b><p role="status"></p><small>Manual entry only · No bank connections</small></div><div class="beta-actions"><button type="button" id="beta-plan"></button></div>';
  $('.mr-demo-banner').before(panel);
  const plan=$('#beta-plan'),title=panel.querySelector('b'),notice=panel.querySelector('p');
  $('#mr-family-learning-link')?.remove();
  for(const element of document.querySelectorAll('.mr-bottom-tools,#ess-example-bills,.pro-nav-button,#mr-pro-sidebar-card,#pro-command-center,.ess-welcome')){
    element.hidden=true;
    element.inert=true;
  }
  $('main>footer').textContent='Money Reboot · Manual planning only. No money is moved.';
  $('#mr-cloud-manage').textContent="Plan options";
  for(const form of document.querySelectorAll('main form'))form.autocomplete='off';
  $('#mr-top-account-bar').setAttribute('aria-label','Account and saved plan controls');
  const overview=mountOverview({period,usd});
  const expense=mountExpense({cloud,usd,project(record){
    const month=record.date.slice(0,7);
    return window.moneyRebootBudget([...data.tx,record],month,data.budget[month]||{});
  }});
  const main=$('main');
  const controls=[...main.children].filter(el=>el!==panel&&el.id!=='mr-top-account-bar'&&!el.contains(panel));
  function draw(){
    const state=cloud.betaState();
    const editing=state.active&&state.ready&&state.signedIn&&!window.moneyRebootRecoveryPending?.();
    const dirty=state.dirty||state.needsIdentityUpgrade;
    for(const el of controls)el.inert=!editing;
    $('header').inert=!editing;
    main.classList.toggle('member-waiting',!editing);
    const sync=state.sync||{};
    title.textContent=editing?(sync.label||'Manual budget'):'Your personal plan';
    notice.textContent=state.busy?'Updating your plan…':
      !state.ready?$('#mr-cloud-state').textContent||'Checking your account…':
      !state.active?state.exists?'Open the plan saved to this account.':
        'Start with an empty plan. Later edits save automatically. Change this in Plan options. Never enter bank logins or account numbers.':
      sync.problem==='conflict'?'Review your edits before reloading the saved copy.':
      sync.problem==='offline'&&sync.auto?'Keep this page open. We’ll retry when you reconnect.':
      sync.problem?'Keep this page open and retry.':
      sync.pendingAuto?'Your edits will save automatically.':
      dirty?'Select Save to Cloud to keep your edits before leaving.':
      sync.auto?'Plan changes save automatically.':
      'Only entries you record count toward your totals.';
    plan.disabled=state.busy||!state.signedIn||!state.ready;
    plan.hidden=editing&&(!dirty||!!sync.pendingAuto);
    plan.textContent=editing?(sync.problem==='conflict'?'Plan options':sync.problem?'Retry save':'Save to Cloud'):state.exists?'Open saved plan':'Create my plan';
    expense();
  }
  plan.onclick=async()=>{
    const state=cloud.betaState();
    if(state.busy||!state.ready||!state.signedIn)return;
    if(state.sync?.problem==='conflict')return $('#mr-cloud-manage').click();
    if(state.active)await cloud.saveDraft();
    else if(state.exists)await cloud.openSaved();
    else await cloud.startBlank();
    const next=cloud.betaState();
    if(next.signedIn&&!next.sync?.pendingAuto&&(!next.active||next.dirty||next.needsIdentityUpgrade))$('#mr-cloud-manage').click();
  };
  $('#clarity-action-button').addEventListener('click',()=>{
    if($('#clarity-action-button').textContent!=='Add income')return;
    const input=$('#tx [name="type"]');
    input.value='Income';
    input.dispatchEvent(new Event('change',{bubbles:true}));
    $('#tx [name="name"]').focus();
  });
  cloud.observePlan(draw);
  const render=window.render;
  window.render=function(...args){const result=render(...args);overview();draw();return result};
  window.moneyRebootApp.renderCurrent();
}
