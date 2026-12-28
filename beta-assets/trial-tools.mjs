import {summarizeRebootData,answerRebootQuestion} from '../reboot-ai-core.mjs';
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
 section.append(node('h3','Reboot AI · guided preview'),node('p','Ask about this month’s numbers. Answers use local calculations in this browser. No chat service receives your data.'));
 const input=document.createElement('input'),answer=node('p','');
 input.type='text';input.maxLength=320;input.autocomplete='off';input.placeholder='What if I earn $100 more per month?';input.setAttribute('aria-label','Question about this month');
 answer.setAttribute('role','status');answer.className='plus-result';
 const ask=question=>{
  const output=answerRebootQuestion(question,doc,s.month);
  answer.textContent=output.replace(/\bsample |\bfictional /gi,'').replace('Debt freedom planner','Debt payoff tool');
 };
 const suggestions=node('div','');suggestions.className='plus-row';
 for(const q of ['Where do I spend most?','Am I over budget?','My subscriptions','My goals'])suggestions.append(button(q,()=>ask(q)));
 input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();ask(input.value)}};
 section.append(suggestions,input,button('Ask about my plan',()=>ask(input.value)),answer);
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
  out.append(pair('Practice spending',usd(420+separate(manual,sample).reduce((n,v)=>n+v.amount,0))));
 };
 section.append(node('p','Fictional statement only. You entered $420 for groceries. Match it to the statement so it counts once. Practice choices disappear when you leave and never change your plan.'),out);draw();
}
export function mountTools(tier){
 const panel=document.getElementById('beta-home');
 const trial=tier==='trial';
 const info=node('div','');info.id='trial-info';
 const modal=document.createElement('dialog');modal.id='plus-sheet';modal.setAttribute('aria-labelledby','plus-title');
 document.body.append(modal);
 modal.onclose=()=>modal.replaceChildren();
 const open=(name,render,needsPlan)=>{
  const state=window.moneyRebootCloud.betaState();
  if(document.documentElement.hasAttribute('data-locked')||needsPlan&&(!state.active||!state.ready))return;
  const title=node('h2',name);title.id='plus-title';
  const head=node('div','');head.className='plus-row';
  head.append(title,button('Close',()=>modal.close()));modal.replaceChildren(head);
  if(needsPlan){
   const doc=window.moneyRebootApp.snapshot();
   const month=document.getElementById('month').value;
   modal.append(node('small','Selected month · '+month));
   render(modal,summarizeRebootData(doc,month),doc);
  }else render(modal);
  modal.showModal();modal.scrollTop=0;
 };
 const labels=[['Guided insights',insights],['What if?',projection],['Debt payoff',debt],['Goal planner',goals]];
 const links=node('div','');links.className='plus-row';
 const controls=labels.map(([name,render])=>button(name,()=>open(name,render,true)));
 links.append(...controls,button('Practice bank review',()=>open('Practice bank review',bank,false)));
 if(trial||tier==='founding'){
  const family=node('a','Family Academy →');
  family.href='family-learning.html?access=trial';family.rel='noopener noreferrer';family.target='_blank';family.id='family-trial';
  links.append(family);
 }
 const note=node('p','');const label=node('b',trial?'Plus + Family · Free trial':tier==='founding'?'Plus + Family · Founding family':'Money Reboot Plus');
 const hint=node('small','Create or open your plan for insights, forecasts and payoff tools.');
 info.append(label,note,links,hint);panel.append(info);
 function refresh(){
  const state=window.moneyRebootCloud.betaState();
  const ready=state.ready&&state.active&&state.signedIn&&!window.moneyRebootRecoveryPending?.();
  controls.forEach(b=>b.disabled=!ready);hint.hidden=ready;
  if(!ready&&modal.open)modal.close();
 }
 window.moneyRebootCloud.observePlan(refresh);refresh();
 return grant=>{
  if(!trial)return;
  const date=new Date(grant.ends_at).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  note.textContent=grant.state==='extended'?'Your free access has been extended until checkout opens. Save your changes before leaving. No automatic charge.':
   'Free until '+date+(grant.checkout_open?'':', or longer if checkout is still closed')+'. Save changes before the trial ends. No automatic charge.';
 };
}
