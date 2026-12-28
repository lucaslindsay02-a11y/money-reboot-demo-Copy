// A standalone, fixed example. Never open the editor, ledger, or account storage.
(()=>{
  const fragment=new URLSearchParams(location.hash.slice(1));
  if(fragment.has('access_token')||fragment.get('type')==='recovery'||fragment.has('error_code')){
    location.replace('beta.html'+location.hash);
    return;
  }
  const $=s=>document.querySelector(s);
  const cash=n=>'$'+n.toLocaleString('en-US');
  const row=(title,detail,value,positive=false)=>`<div class="row"><div><b>${title}</b><span>${detail}</span></div><strong class="${positive?'positive':''}">${value}</strong></div>`;
  const meter=(label,spent,limit,caption)=>`<div class="meter"><div class="line"><span>${label}</span><span>${cash(spent)} / ${cash(limit)}</span></div><div class="track"><i style="width:${100*spent/limit}%;background:${!caption&&spent/limit>.9?'#ffd18e':'var(--mint)'}"></i></div><div class="sub">${caption||cash(limit-spent)+' left'}</div></div>`;
  const link=(page,label)=>`<a class="link" href="#${page}">${label} →</a>`;
  const box=(title,content)=>`<section class="panel"><h2>${title}</h2>${content}</section>`;
  const duo=(a,b)=>`<div class="grid">${a+b}</div>`;
  const hero=(label,value,detail)=>`<section class="hero"><small>${label}</small><b>${value}</b><p>${detail}</p></section>`;
  const detail=(title,text)=>`<details><summary>${title}</summary><p>${text}</p></details>`;
  const activity=row('Groceries','Dec 14 · Food','−$420')+row('Internet','Dec 10 · Utilities','−$80')+row('Car payment','Dec 6 · Transport','−$380')+row('Rent','Dec 1 · Housing','−$1,450');
  const sample=[['Housing',1450,1500],['Transport',380,500],['Food',420,600],['Utilities',80,180]];
  const limits=sample.slice(0,3).map(([name,spent,limit])=>meter(name,spent,limit)).join('');
  const screens=[
    ['overview','Overview','Monthly overview','Click through a sample month. Editing and saving are off in this demo.',
      `<section class="hero"><div class="pair"><div><small>Remaining this month</small><b>$2,870</b></div><div>Income<strong>$5,200</strong></div><div>Spending<strong>$2,330</strong></div></div><div class="track"><i style="width:44.81%"></i></div><div class="line"><span>45% of income spent</span><span>55% remaining</span></div></section>`+
      duo(box('Budget progress',limits+link('budget','See the full budget')),box('Recent transactions',activity+link('transactions','See all transactions')))],
    ['transactions','Transactions','Where the money went','These are sample entries. In Basic, you’ll enter purchases by hand. See how the $420 grocery expense fits into a $600 food budget.',
      box('December activity',activity+row('Paycheck','Dec 1 · Income','+$5,200',true)+link('budget','See the $180 left for food'))],
    ['review','Bank review','One purchase, one entry','Planned for Plus. This fictional match shows how a future bank connection could work. Bank connections are off.',
      hero('Groceries · Dec 14','$420','The purchase was already in the ledger. Matching the bank record kept December spending at $2,330.')+
      duo(box('Bank statement',row('Green Market','Dec 14 · Checking','−$420')+detail('How matching works','A matching date and amount point to an existing expense. A customer can review the suggestion before accepting.')),box('Manual entry',row('Groceries','Dec 14 · Food','−$420')+link('budget','See the food budget')))],
    ['budget','Budgets','Monthly limits','Compare what you planned with what you’ve spent so far.',
      duo(box('How income is split','<div class="income-shares"></div>'),box('Spending vs. limits',limits+meter(...sample[3])+link('bills','See upcoming bills')))],
    ['bills','Bills','Bills and subscriptions','Scheduled payments appear separately until the expense is recorded.',
      duo(box('Already paid',row('Rent','Dec 1','$1,450')+row('Car payment','Dec 6','$380')+row('Internet','Dec 10','$80')),box('Coming up',row('Electricity','Dec 21 · Estimated','$93')+row('Streaming','Dec 28 · Monthly','$12')+row('Music','Dec 30 · Monthly','$16')+detail('A year of subscriptions','The two monthly subscriptions add up to $336 over twelve months.')))],
    ['paycheck','Paycheck','A plan for payday','Here’s a separate example for a household taking home $1,500 per check.',
      hero('Left to plan','$200','13.3% of this paycheck is still unallocated.')+
      duo(box('One paycheck',row('Take-home pay','Payday','$1,500',true)+row('Bills','56.7% of this paycheck','−$850')+row('Essentials','23.3% for food and fuel','−$350')+row('Savings','6.7% set aside','−$100')),box('Before the next payday',detail('What if groceries cost $40 more?','That leaves $160 unallocated instead of $200.')+detail('What if payday moves?','Check which bills fall between deposits and reserve enough for the extra days.')+link('goals','Explore savings goals')))],
    ['goals','Goals & debt','Progress over time','Savings and debt balances are shown separately from monthly spending.',
      duo(box('Savings goals',meter('Emergency fund',3200,4000,'$800 to go')+meter('Travel',1000,2000,'$1,000 to go')+row('Total saved','Across two goals','$4,200',true)),box('Debt payoff',row('Starting balance','Car loan','$6,000')+row('Principal repaid','To date','$3,700')+row('Remaining balance','Car loan','$2,300')+detail('Why principal matters','A payment can include both principal and interest. Only the principal portion reduces the loan balance.')))],
    ['academy','Academy','Family learning','A sample lesson from the parent-guided Money Reboot Academy.',
      hero('The $20 decision','$20','A child has $20, wants a $12 book and is saving for a $30 game. What could they do?')+
      duo(box('Compare two choices',detail('Buy the book today','The book costs $12, leaving $8 for the game. Another $22 would cover it.')+detail('Save all $20','Only $10 more is needed for the game. The book can wait.')),box('Talk it through','<p>Which would you rather have this weekend? What would change if you could borrow the book from the library?</p>'+link('plus','Explore membership options')))],
    ['plus','Membership','Membership options','Try Plus and Family for 14 days without a card. Sign in after your trial to see available plans.',
      duo(box('Basic · $6.99/month','<p>Enter your own transactions, set budgets and track bills, debts and savings goals. Basic uses manual entry.</p><p>Renews monthly plus applicable tax until canceled.</p><a class="link" href="terms.html">Read subscription terms →</a>'),box('Plus + Family · $2.99/month','<p>The first 100 paying families get payoff comparisons, forecasts and Family Academy together. Bank access is off.</p><p>Plus applicable tax. Cancel before renewal. Billing stops after 12 monthly payments.</p><a class="link" href="#review">Explore a sample match →</a>'))+
      '<p>The trial includes Family Academy. Starting a trial doesn’t reserve a spot in the founding offer.</p>'+link('academy','See a sample Academy lesson')]
  ];
  const nav=$('#screens');
  nav.innerHTML=screens.map(([id,label],i)=>`<a href="#${id}"><span aria-hidden="true">0${i+1}</span>${label}</a>`).join('');
  function render(){
    const route=location.hash.slice(1)||new URLSearchParams(location.search).get('preview');
    const i=Math.max(0,screens.findIndex(([id])=>id===route));
    const [,,heading,guide,content]=screens[i];
    document.title=heading+' | Money Reboot demo';
    $('h1').textContent=heading;
    $('#guide').textContent=guide;
    $('#content').innerHTML=content;
    if($('.income-shares'))window.moneyRebootShares.paint($('.income-shares'),5200,sample.map(([category,,limit])=>({category,limit})));
    Array.from(nav.children).forEach((a,j)=>j===i?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
    nav.children[i].scrollIntoView({block:'nearest',inline:'nearest'});
    $('#count').textContent=(i+1)+' of '+screens.length;
    $('#previous').href=i?'#'+screens[i-1][0]:'welcome.html';
    $('#previous').textContent=i?'← Previous':'← Home';
    $('#next').href=i===screens.length-1?'#overview':'#'+screens[i+1][0];
    $('#next').textContent=i===screens.length-1?'Overview ↺':'Next screen →';
    window.scrollTo(0,0);
  }
  window.addEventListener('hashchange',()=>{render();$('h1').focus({preventScroll:true})});
  render();
})();
