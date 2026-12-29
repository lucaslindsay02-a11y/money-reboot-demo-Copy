import {mountCoach} from './coach-view.mjs';
import {watch,localDate} from './coach-timing.mjs';
import {summarizeRebootData} from '../reboot-ai-core.mjs';
import {payoff,goalPayment,momentum} from './plus-math.mjs';
import {connect,entries,separate} from './checking.mjs';
const usd=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD'});
const node=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
const button=(text,action)=>{const e=node('button',text);e.type='button';e.onclick=action;return e};
const money=(title,initial='',step='0.01')=>{
 const label=node('label',title),el=document.createElement('input');
 label.append(el);el.type='number';el.step=step;el.value=initial;el.min='0';el.max='100000000';el.inputMode='decimal';el.autocomplete='off';
 return [label,el];
};
const fieldValue=input=>input.value!==''&&input.validity.valid?input.valueAsNumber:NaN;
const pair=(title,text)=>{
 const block=node('div','');block.className='plus-pair';block.append(node('span',title),node('b',text));return block;
};
function projection(section,s){
 const [a,change]=money('Monthly change in take-home pay ($)',0);
 const [b,cost]=money('Monthly change in spending ($)',0);
 const [c,duration]=money('Number of months',6,'1');
 change.min=String(-s.income);cost.min=String(-s.spending);duration.min='1';duration.max='120';
 const result=node('div','');result.className='plus-result';result.setAttribute('role','status');
 const draw=()=>{
  const income=fieldValue(change),expense=fieldValue(cost),months=fieldValue(duration);
  const net=s.net+income-expense;
  if(!Number.isFinite(net*months)){result.textContent='Check the changes and enter 1 to 120 whole months. Income and spending must stay at or above zero.';return}
  result.replaceChildren(pair('This month',usd(s.net)),pair('New monthly difference',usd(net)),pair('Over '+months+' months',usd(net*months)),pair('Change from today’s plan',usd((income-expense)*months)));
 };
 section.append(node('p','What if you spent $60 less on takeout? Enter −60 for spending. Negative changes reduce a total.'),a,b,c,result,
  node('p','This repeats the selected month’s income and expenses. It assumes no further changes, interest or returns. Nothing here changes your plan.'));
 for(const el of [change,cost,duration])el.oninput=draw;
 draw();
}
function debt(section,s){
 const debts=s.debts.filter(d=>Number(d.balance)>0);
 if(!debts.length){section.append(node('p','Add a debt balance and APR in your plan, then come back to compare two ways to pay it off.'));return}
 section.append(node('p','Enter each monthly minimum, then the total you can pay each month, including minimums.'));
 const mins=debts.map(d=>{
  const [wrap,input]=money((d.name||'Debt')+' · '+usd(Number(d.balance))+' at '+Number(d.apr||0)+'% APR');
  section.append(wrap);return input;
 });
 const [wrap,budget]=money('Total payment each month ($)');
 const out=node('div','');out.className='plus-result';out.setAttribute('role','status');
 const recalc=()=>{
  const rows=debts.map((d,i)=>({...d,apr:d.apr||0,minimum:fieldValue(mins[i])}));
  const a=payoff(rows,fieldValue(budget),'rate'),b=payoff(rows,fieldValue(budget),'balance');
  if(!a||!b){out.textContent='Enter the minimums and a payment that covers them.';return}
  const describe=v=>v.long?'Beyond 50 years':v.months+' mo · '+usd(v.interest)+' interest';
  out.replaceChildren(pair('Highest APR first',describe(a)),pair('Smallest balance first',describe(b)));
  if(!a.long&&!b.long)out.append(node('p',a.interest===b.interest?'Both approaches cost the same in this estimate.':(a.interest<b.interest?'Highest APR':'Smallest balance')+' first saves '+usd(Math.abs(a.interest-b.interest))+' in interest.'));
 };
 for(const input of [...mins,budget])input.oninput=()=>out.replaceChildren();
 section.append(wrap,button('Compare payoff dates',recalc),out,node('p','Estimates use fixed APR divided by 12, fixed minimums, monthly payments and no new charges. Blank APRs count as zero. Extra payments roll to the next debt.'));
}
function goals(section,s){
 if(!s.goals.length){section.append(node('p','Create a goal in your plan to see how much to set aside each month.'));return}
 const [wrap,months]=money('Months to reach your goals',12,'1');months.max='600';months.min='1';
 const out=node('div','');out.className='plus-result';
 const draw=()=>{
  out.replaceChildren();let total=0;
  for(const goal of s.goals){
   const pay=goalPayment(goal,fieldValue(months));
   if(pay===null){out.textContent='Choose 1 to 600 whole months and check your goal amounts.';return}
   total+=pay;out.append(pair(goal.name||'Goal',pay?usd(pay)+'/mo':'Reached'));
  }
  out.append(pair('Total each month',usd(total)),pair('Income less spending and goals',usd(s.net-total)));
 };
 months.oninput=draw;
 section.append(wrap,out,node('p','Assumes equal monthly deposits without interest. If savings are already counted as expenses, this comparison counts them twice.'));draw();
}
function insights(section,s,doc){
 const checks=momentum(s);
 section.append(node('h3','Money Momentum'),node('p',checks.length?'Your planning checklist · '+checks.filter(c=>c[1]).length+' of 4 complete':'Record income to start your monthly checklist.'));
 for(const [label,done] of checks)section.append(pair(label,done?'Yes':'Not yet'));
 mountCoach(section,s,doc);
}
function bank(section){
 const sample=connect('2026-12');
 const manual=[{type:'Expense',date:'2026-12-01',amount:420}];
 const out=node('div','');
 const draw=()=>{
  out.replaceChildren();
  for(const [i,row] of entries(manual,sample).entries()){
   const line=node('div','');line.className='plus-practice';
   line.append(pair(row.name,usd(row.amount)),node('p',row.match?'Same day and amount as the groceries you entered.':'No manual match in this example.'));
   const choice=row.match?'match':'separate';
   line.append(button(row.decision===choice?'Undo':row.match?'Match to existing purchase':'Include in practice budget',()=>{sample.choices[i]=row.decision===choice?null:choice;draw()}),
    button(row.decision==='exclude'?'Undo skip':'Skip',()=>{sample.choices[i]=row.decision==='exclude'?null:'exclude';draw()}));
   if(row.decision)line.append(node('small',row.decision==='match'?'Matched once':row.decision==='exclude'?'Skipped':'Included'));
   out.append(line);
  }
  const added=separate(manual,sample).reduce((n,v)=>n+Math.round(v.amount*100),0);
  out.append(pair('Practice spending',usd((42000+added)/100)));
  if(sample.choices.every(Boolean)){
   const explain=button('Check the sample budget',()=>{
    const room=50000-42000-added;
    const sign=room<0?' over':' left';
    const count=sample.choices.filter(x=>x==='match').length;
    const skipped=sample.choices.filter(x=>x==='exclude').length;
    const receipt=node('div','');receipt.className='coach-card'+(room<0?' caution':'');
    receipt.setAttribute('role','status');
    receipt.append(node('small','Reboot AI · Fictional example'),
      node('h3',usd(Math.abs(room)/100)+sign+' of $500'),
      node('p',count?'The matching groceries count once.':'The groceries already in the sample plan still count.'),
      pair('Manual groceries','$420.00'),pair('New purchases',usd(added/100)),
      node('p',skipped?skipped+' skipped. Your saved plan is unchanged.':'Only the sample budget is used.'));
    explain.replaceWith(receipt);receipt.tabIndex=-1;receipt.focus();
   });
   out.append(explain);
  }
 };
 section.append(node('p','Fictional statement only. You entered $420 for groceries. Match it to the statement so it counts once. Practice choices disappear when you leave and never change your plan.'),out);draw();
}
// No Plaid SDK, institution data or credentials enter this dialog. A fresh
// practice statement is isolated from the member's real plan and calculator.
function founderBanks(section,ready,checkCash){
 const box=node('div','');box.className='founder-bank';
 const view=()=>{
  box.replaceChildren(node('small','Founding family · Plus + Family'),
   node('h3','Live bank linking is off'),
   node('p','No account is connected. Enter purchases by hand. Never type a bank login or an account number here.'));
  const privateEntry=document.querySelector('a.bank-entry:not(.bank-ended)');
  if(privateEntry && privateEntry.getAttribute('href')==='/bank.html'){
   box.replaceChildren(node('small','Private test · One approved operator'),
    node('h3',privateEntry.querySelector('strong')?.textContent || 'Private bank review'),
    node('p','Your bank preview is separate from the budget and Reboot AI.'),
    button('Open private bank review',()=>location.assign('/bank.html')));
  }
  const cash=button('Check cash until payday',checkCash);
  cash.disabled=!ready;
  box.append(cash,node('p',ready?'Use the cash available today and your unpaid bills. Reboot AI clears this calculation when you close it.':'Open your plan to check how far your cash will go before payday.'));
  const practice=button('Try a sample connection',()=>{
   const sample=node('div','');
   box.replaceChildren(node('small','Practice only · Fictional checking'),button('Disconnect sample',()=>{view();box.querySelector('button:last-of-type').focus()}),sample);
   bank(sample);
   section.scrollTop=0;box.querySelector('button').focus();
  });
  box.append(practice,node('p','Practice matching purchases with a fictional statement. Nothing gets added to your plan.'));
 };
 view();section.append(box);
}
export function mountTools(tier){
 const panel=document.getElementById('beta-home');
 const trial=tier==='trial';
 const info=node('div','');info.id='trial-info';
 const modal=document.createElement('dialog');modal.id='plus-sheet';modal.setAttribute('aria-labelledby','plus-title');
 document.body.append(modal);
 let planVersion;
 modal.onclose=()=>{if(!modal.open)modal.replaceChildren()};
 document.getElementById('month').addEventListener('change',()=>modal.close());
 window.addEventListener('pagehide',()=>modal.close());
 const open=(name,render,needsPlan)=>{
  const state=window.moneyRebootCloud.betaState();
  if(document.documentElement.hasAttribute('data-locked')||!state.signedIn||window.moneyRebootRecoveryPending?.()||needsPlan&&(!state.active||!state.ready||(state.busy&&!state.sync?.writing)))return;
  planVersion=window.moneyRebootCloud.contextVersion();
  const title=node('h2',name);title.id='plus-title';
  const head=node('div','');head.className='plus-row';
  head.append(title,button('Close',()=>modal.close()));modal.replaceChildren(head);
  if(needsPlan){
   const doc=window.moneyRebootApp.snapshot();
   const month=document.getElementById('month').value;
   if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)){
    modal.append(node('p','Choose a month in your plan first.'));
    modal.showModal();
    return;
   }
   modal.append(node('small','Selected month · '+month));
   render(modal,summarizeRebootData(doc,month),doc);
  }else render(modal);
  modal.showModal();modal.scrollTop=0;
 };
 const labels=[['Reboot AI',mountCoach],['Guided insights',insights],['What if?',projection],['Debt payoff',debt],['Goal planner',goals]];
 const links=node('div','');links.className='plus-row';
 const controls=labels.map(([name,render])=>button(name,()=>open(name,render,true)));
 controls[0].className='coach-launch';
 const alert=button('',()=>open('Reboot AI',(dialog,s,doc)=>mountCoach(dialog,s,doc,'Upcoming bills'),true));
 alert.className='coach-alert';alert.hidden=true;
 const banking=tier==='founding'
  ?button('Bank connections',()=>open('Bank connections',section=>{
   founderBanks(section,!controls[0].disabled,()=>{
    open('Reboot AI',(sheet,s,doc)=>mountCoach(sheet,s,doc,'Until payday'),true);
   });
  },false))
  :button('Practice bank review',()=>open('Practice bank review',bank,false));
 links.append(...controls,banking);
 if(trial||tier==='founding'){
  const family=node('a','Family Academy →');
  family.href='family-learning.html?access=trial';family.rel='noopener noreferrer';family.target='_blank';family.id='family-trial';
  links.append(family);
 }
 const note=node('p','');const label=node('b',trial?'Plus + Family · Free trial':tier==='founding'?'Plus + Family · Founding family':'Money Reboot Plus');
 const hint=node('small','Create or open your plan for insights, forecasts and payoff tools.');
 info.append(label,note,links,hint,alert);panel.append(info);
 function refresh(){
  const state=window.moneyRebootCloud.betaState();
  const ready=state.ready&&state.active&&state.signedIn&&(!state.busy||state.sync?.writing)&&!window.moneyRebootRecoveryPending?.();
  controls.forEach(b=>b.disabled=!ready);hint.hidden=ready;
  if(modal.open&&(!ready||window.moneyRebootCloud.contextVersion()!==planVersion))modal.close();
  const due=ready?watch(window.moneyRebootApp.snapshot(),localDate()):null;
  alert.hidden=!due?.count;
  alert.textContent=due?.count?due.title+' →':'';
 }
 window.moneyRebootCloud.observePlan(refresh);refresh();
 return grant=>{
  if(!trial)return;
  const date=new Date(grant.ends_at).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  note.textContent=grant.state==='extended'?'Your free access has been extended until checkout opens. Save your changes before leaving. No automatic charge.':
   'Free until '+date+(grant.checkout_open?'':', or longer if checkout is still closed')+'. Save changes before the trial ends. No automatic charge.';
 };
}
