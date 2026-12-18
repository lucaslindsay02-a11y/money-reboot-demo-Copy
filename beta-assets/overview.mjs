// Compose the existing customer views so navigation, edits and cloud reloads
// all continue to use the same ledger and event handlers.
export function mountOverview({period,usd}) {
  const $=s=>document.querySelector(s);
  const metrics=$('#metrics'), focus=$('#clarity-focus');
  const more=document.createElement('details');
  more.id='month-more';
  more.className='overview-only';
  more.innerHTML=`<summary>More details <span>Goals, debts, bills and trends</span></summary>
    <div id="other-figures" class="grid"></div>`;
  const panels=$('.mr-subgrid'), recent=$('#mr-recent').closest('section');
  const pair=document.createElement('div');
  pair.id='month-activity';
  pair.className='overview-only';
  pair.innerHTML=`<section class="mr-panel">
    <h3>Budget progress</h3><p class="mr-hint">Spending against your monthly limits</p>
    <div id="month-limits"></div>
    <button type="button" class="mr-btn">View budgets</button>
  </section>`;
  pair.querySelector('button').onclick=()=>$('#mr-budget').click();
  pair.append(recent);
  const explanation=$('.clarity-explain');
  explanation.querySelector('div').innerHTML=`
    <p>Monthly cash flow is income minus expenses for the selected month. It can differ from your bank balance.</p>
    <p>${document.documentElement.dataset.mode==='app'?'Spending includes the expenses you record for this month. There is no automatic bank import.':'Spending includes manual expenses and sample purchases added separately. A matched purchase counts once. A skipped purchase adds nothing.'}</p>
    <p>Budgets are limits. Bills, subscriptions and savings goals are tracked separately until you record a transaction.</p>`;
  explanation.querySelector('div').prepend($('.clarity-readout'));
  more.append($('#clarity-bills'),panels,explanation);
  const actions=$('.mr-hero');
  actions.classList.add('overview-only');
  actions.firstElementChild.remove();
  focus.after(actions,pair,more);
  const extra=$('#other-figures');
  const limits=$('#month-limits');
  const meter=document.createElement('div');
  meter.id='month-meter';
  meter.innerHTML='<div><i></i></div><span></span>';
  const meterText=meter.querySelector('span');
  const fill=meter.querySelector('i');
  const hint=$('#clarity-focus .clarity-eyebrow');
  hint.textContent='Up next';
  recent.querySelector('.mr-hint').textContent='Last four entries for the selected month';

  const budget=$('#budget');
  budget.insertAdjacentHTML('afterend','<output id="budget-share-preview" aria-live="polite"></output><h3>How income is split</h3><div class="income-shares" id="budget-allocation"></div><h3>Spending vs. limits</h3>');
  const preview=$('#budget-share-preview');
  const input=budget.elements.amount;
  input.setAttribute('aria-describedby',preview.id);
  let recorded=0;
  function updatePreview(){
    const value=input.valueAsNumber;
    preview.textContent=recorded && input.validity.valid && Number.isFinite(value)
      ?budget.elements.category.value+' would use '+window.moneyRebootShares.share(Math.round(value*100),Math.round(recorded*100))+' of this month’s income.'
      :'';
  }
  budget.addEventListener('input',updatePreview);
  budget.addEventListener('reset',()=>queueMicrotask(updatePreview));
  return function refresh(){
    const month=period.value;
    const {income,spending,remaining,budgets,bankSpending}=window.moneyRebootBudget(data.tx,month,data.budget[month]||{});
    recorded=income;
    window.moneyRebootShares.paint($('#budget-allocation'),income,budgets);
    updatePreview();
    const cards=[...metrics.querySelectorAll('.card')];
    if(cards.length>3)extra.replaceChildren(...cards.slice(3));
    const balance=cards[2];
    balance.querySelector('small').textContent=remaining<0?'Monthly shortfall':remaining===0&&income?'Breaking even':'Remaining this month';
    balance.querySelector('.clarity-card-helper').textContent='Income minus spending';
    metrics.classList.toggle('month-negative',remaining<0);
    const ratio=income?spending/income:0;
    const percentage=Math.round(ratio*100);
    fill.style.width=Math.min(100,income?ratio*100:spending?100:0)+'%';
    meterText.textContent=!income?(spending?'No income recorded':'No entries yet'):
      remaining<0?usd(-remaining)+' over income':
      remaining===0?'All income spent':spending&&percentage===0?'Under 1% spent':percentage===100?'Almost 100% spent':percentage+'% of income spent';
    metrics.append(meter);
    if(bankSpending)$('#clarity-transaction-count').textContent='Includes reviewed sample purchases.';
    const rows=budgets.filter(row=>row.limit!==null);
    rows.sort((a,b)=>Math.min(0,a.remaining)-Math.min(0,b.remaining)||
      (b.limit?b.spent/b.limit:0)-(a.limit?a.spent/a.limit:0));
    limits.replaceChildren();
    for(const row of rows.slice(0,3)){
      const line=document.createElement('div');
      line.innerHTML='<div><b></b><span></span></div><div class="budget-track"><i></i></div><small></small>';
      line.querySelector('b').textContent=row.category;
      line.querySelector('span').textContent=usd(row.spent)+' / '+usd(row.limit);
      line.querySelector('small').textContent=usd(Math.abs(row.remaining))+(row.remaining<0?' over limit':' left');
      const fraction=row.limit?row.spent/row.limit:row.spent?1:0;
      line.querySelector('i').style.width=Math.min(100,fraction*100)+'%';
      line.className=row.remaining<0?'limit-over':fraction>=.8?'limit-near':'';
      limits.append(line);
    }
    if(!rows.length)limits.textContent='Set a category limit to track how much you have left.';
    pair.querySelector('button').textContent=rows.length?'View all budgets':'Set a budget';
  };
}
