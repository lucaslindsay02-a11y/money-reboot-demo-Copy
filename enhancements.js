
(() => {
  'use strict';
  const $q = (selector, root = document) => root.querySelector(selector);
  const $all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const monthEl = $q('#month');
  const main = $q('main');
  const heading = $q('main > h1');
  const periodRow = $q('main > p.muted');
  if (!main || !monthEl || !window.render || !window.view) return;

  const pages = {
    all: [document.documentElement.hasAttribute('data-customer-beta')?'Monthly overview':'Your money. In focus.', 'A clear snapshot of your money, one month at a time.'],
    transactions: ['Transactions', 'Find, add, and edit the activity behind your numbers.'],
    budgets: ['Monthly budgets', 'Plan your spending before it happens.'],
    goals: ['Savings goals', 'Make progress toward what matters.'],
    debts: ['Debt tracker', 'Keep balances and interest rates organized.'],
    subs: ['Subscriptions', 'See the recurring charges that add up.'],
    flow: ['Spending analysis', 'See where your money goes each month.'],
    worth: ['Net worth', 'Track what you own against what you owe.'],
    payoff: ['Debt payoff planner', 'Compare payment strategies before you commit.'],
    insights: ['Money insights', 'Understand patterns from your recorded demo entries.']
  };
  let activePage = 'all';
  let toastTimer = null;
  let editing = null;

  const banner = document.createElement('div');
  banner.className = 'mr-demo-banner';
  banner.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" style="color:var(--mr-theme-picked,#40efa4)" stroke-width="2" aria-hidden="true"><path d="M12 2 4 6v6c0 5 3.4 8.3 8 10 4.6-1.7 8-5 8-10V6l-8-4Z"/><path d="m9 12 2 2 4-4"/></svg><div><strong>Demo mode · sample data only.</strong> Your entries are saved only in this browser, without accounts, encryption, or bank connections. Please do not enter real financial information.</div>';
  main.insertBefore(banner, main.firstChild);

  const overview = document.createElement('div');
  overview.className = 'mr-overview overview-only';
  overview.innerHTML = `
    <div class="mr-hero">
      <div><div class="mr-eyebrow">Your monthly command center</div><h2>Stay ahead of your money.</h2><p>Start with the big picture. Dive deeper only when you need to.</p></div>
      <div class="mr-hero-actions"><button type="button" class="mr-btn mr-btn-primary" id="mr-add">＋ Add transaction</button><button type="button" class="mr-btn" id="mr-budget">Set a budget</button></div>
    </div>`;
  $q('#metrics').before(overview);

  const dashboard = document.createElement('div');
  dashboard.className = 'mr-subgrid overview-only';
  dashboard.innerHTML = `<section class="mr-panel"><h3>Your monthly check-in</h3><p class="mr-hint">Useful signals from your sample entries</p><div id="mr-health"></div></section>
    <section class="mr-panel"><h3>Six-month cash flow</h3><p class="mr-hint">Compare income and spending over time</p><div id="mr-history" role="img" aria-label="Six-month income and expense chart"></div><div class="mr-chart-key"><span><i></i> Income</span><span class="expense"><i></i> Spending</span></div></section>
    <section class="mr-panel"><h3>Recent transactions</h3><p class="mr-hint">Latest entries in the selected month</p><div id="mr-recent"></div><button type="button" class="mr-btn" id="mr-see-tx" style="margin-top:16px">View all transactions</button></section>
    <section class="mr-panel"><h3>Your savings momentum</h3><p class="mr-hint">Track progress toward each goal</p><div id="mr-savings"></div><button type="button" class="mr-btn" id="mr-see-goals" style="margin-top:16px">Open savings goals</button></section>`;
  $q('.split').before(dashboard);

  const pager = document.createElement('span');
  pager.className = 'mr-pager';
  pager.innerHTML = '<button type="button" id="mr-prev" aria-label="Previous month">‹</button><button type="button" id="mr-next" aria-label="Next month">›</button>';
  monthEl.after(pager);
  monthEl.setAttribute('aria-label', 'Financial month');
  const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  function shiftMonth(offset) {
    const [y, m] = monthEl.value.split('-').map(Number);
    const d = new Date(y, m - 1 + offset, 1);
    monthEl.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    // A real change event keeps Pro, Monthly Review, Bills and Savings views in sync.
    // The month input's existing onchange handler performs the main render.
    monthEl.dispatchEvent(new Event('change', { bubbles:true }));
  }
  $q('#mr-prev').addEventListener('click', () => shiftMonth(-1));
  $q('#mr-next').addEventListener('click', () => shiftMonth(1));
  monthEl.addEventListener('change', syncEntryDate);
  function syncEntryDate() {
    const date = $q('#tx [name="date"]');
    if (!date) return;
    const now = localToday();
    if (!date.value || !date.value.startsWith(monthEl.value)) date.value = now.startsWith(monthEl.value) ? now : `${monthEl.value}-01`;
  }

  window.view = function (id, btn) {
    if (!pages[id]) id = 'all';
    activePage = id;
    heading.textContent = pages[id][0];
    if (periodRow.firstChild?.nodeType === Node.TEXT_NODE) periodRow.firstChild.textContent = `${pages[id][1]} `;
    $all('#nav button').forEach(b => {
      const selected = b === btn || (!btn && b.getAttribute('onclick')?.includes(`'${id}'`));
      b.classList.toggle('active', selected);
      b.setAttribute('aria-current', selected ? 'page' : 'false');
    });
    $all('.split > section').forEach(s => {
      const shouldShow = id === 'all' ? !!$q('#flow', s) : !!$q(`#${id}`, s);
      s.classList.toggle('hidden', !shouldShow);
    });
    $q('.split').classList.toggle('focused', id !== 'all');
    $q('#metrics').classList.toggle('hidden', id !== 'all');
    $all('.overview-only').forEach(el => el.classList.toggle('hidden', id !== 'all'));
    if (id !== 'all') $q('.split > section:not(.hidden)')?.scrollIntoView({block:'nearest',behavior:'auto'});
    if (id === 'transactions') applyTransactionFilter();
  };
  function openPage(id) {
    const btn = $all('#nav button').find(b => b.getAttribute('onclick')?.includes(`'${id}'`));
    window.view(id,btn);
    window.scrollTo({top:0,behavior:'smooth'});
  }
  $q('#mr-add').addEventListener('click', () => { openPage('transactions'); $q('#tx [name="name"]')?.focus(); });
  $q('#mr-budget').addEventListener('click', () => { openPage('budgets'); $q('#budget [name="amount"]')?.focus(); });
  $q('#mr-see-tx').addEventListener('click', () => openPage('transactions'));
  $q('#mr-see-goals').addEventListener('click', () => openPage('goals'));

  const txTools = document.createElement('div');
  txTools.className = 'mr-inline-tools';
  txTools.innerHTML = '<input id="mr-tx-search" type="search" placeholder="Search transactions or categories…" aria-label="Search transactions"><select id="mr-tx-filter" aria-label="Transaction type"><option value="all">All types</option><option value="Expense">Expenses only</option><option value="Income">Income only</option></select><small id="mr-tx-count" aria-live="polite"></small>';
  $q('#transactions').closest('div').before(txTools);
  $q('#mr-tx-search').addEventListener('input', applyTransactionFilter);
  $q('#mr-tx-filter').addEventListener('change', applyTransactionFilter);

  const editor = document.createElement('dialog');
  editor.id = 'mr-editor';
  editor.innerHTML = `<form id="mr-edit-form" method="dialog"><h2>Edit transaction</h2>
    <label for="mr-edit-date">Date</label><input id="mr-edit-date" type="date" min="1900-01-01" max="2200-12-31" required>
    <label for="mr-edit-name">Description</label><input id="mr-edit-name" type="text" pattern=".*\\S.*" title="Enter a description." maxlength="160" required>
    <label for="mr-edit-amount">Amount ($)</label><input id="mr-edit-amount" type="number" max="1000000000000" min="0.01" step="0.01" required>
    <label for="mr-edit-type">Type</label><select id="mr-edit-type"><option>Expense</option><option>Income</option></select>
    <label for="mr-edit-category">Category</label><select id="mr-edit-category"><option>Housing</option><option>Food</option><option>Transport</option><option>Shopping</option><option>Entertainment</option><option>Utilities</option><option>Other</option></select>
    <div class="mr-dialog-actions"><button type="button" id="mr-cancel-edit">Cancel</button><button type="submit">Save changes</button></div></form>`;
  main.append(editor);
  $q('#mr-cancel-edit').addEventListener('click', () => editor.close());
  $q('#mr-edit-form').addEventListener('submit', e => {
    e.preventDefault();
    if (!editor.open || !editing) return;
    // Keep the exact row even for legacy transactions without IDs. A replaced
    // document may belong to a different account, so never match across loads.
    const index = data.tx.indexOf(editing.row);
    if (index === -1 || JSON.stringify(editing.row) !== editing.original) {
      editor.close();
      toast('Edit canceled. The transaction or plan changed. Review the list and try again.');
      return;
    }
    const date = $q('#mr-edit-date').value;
    const previous = {...editing.row};
    const updated = {
      ...previous, date,
      name: $q('#mr-edit-name').value.trim(),
      amount: Number($q('#mr-edit-amount').value),
      type: $q('#mr-edit-type').value,
      category: $q('#mr-edit-category').value
    };
    data.tx[index] = updated;
    editor.close();
    const editedMonth = date.slice(0,7);
    if (editedMonth !== monthEl.value) monthEl.value = editedMonth;
    const savedRow = JSON.stringify(updated);
    if (save()) toast('Transaction updated', () => {
      const current = data.tx.indexOf(updated);
      if (current === -1 || JSON.stringify(updated) !== savedRow) {
        toast('Cannot undo. The transaction has changed or was removed.');
        return;
      }
      data.tx[current] = previous;
      if (monthEl.value === editedMonth) monthEl.value = previous.date.slice(0,7);
      if (save()) toast('Transaction edit undone');
    });
  });
  editor.addEventListener('close', () => {
    if (!editor.open) {
      editing = null;
      $q('#mr-edit-form').reset();
    }
  });
  function editTransaction(t) {
    if (!data.tx.includes(t)) return;
    editing = {row: t, original: JSON.stringify(t)};
    $q('#mr-edit-date').value = t.date;
    $q('#mr-edit-name').value = t.name;
    $q('#mr-edit-amount').value = t.amount;
    $q('#mr-edit-type').value = t.type;
    $q('#mr-edit-category').value = t.category;
    editor.showModal();
    $q('#mr-edit-name').focus();
  }
  // The manual editor must only receive records from data.tx. Sample rows
  // are projected from the same decisions used to compute monthly spending.
  let sampleExpenses = [];
  function applyTransactionFilter() {
    const month = monthEl.value;
    const query = ($q('#mr-tx-search')?.value || '').trim().toLowerCase();
    const type = $q('#mr-tx-filter')?.value || 'all';
    const matchingMonth = data.tx.filter(t=>String(t.date).startsWith(month));
    const rows = $all('#transactions tr:not([data-sample-expense])');
    const matches = record => (type === 'all' || record.type === type) &&
      [record.name,record.category,record.date].some(s=>String(s).toLowerCase().includes(query));
    let count = 0;
    rows.forEach((row,i) => {
      const record = matchingMonth[i]; if (!record) return;
      const match = matches(record);
      row.hidden = !match; if (match) count++;
      if (!$q('.mr-edit-tx',row)) {
        const btn = document.createElement('button'); btn.type = 'button'; btn.className='mr-edit-tx'; btn.textContent = 'Edit'; btn.setAttribute('aria-label',`Edit ${record.name}`);
        btn.addEventListener('click',()=>editTransaction(record));
        row.lastElementChild?.prepend(btn);
      }
    });
    $all('#transactions tr[data-sample-expense]').forEach((row,i)=>{
      row.hidden = !matches(sampleExpenses[i]);
      if (!row.hidden) count++;
    });
    if ($q('#mr-tx-count')) $q('#mr-tx-count').textContent = `${count} of ${matchingMonth.length + sampleExpenses.length} shown`;
  }

  function monthOffset(key, offset) {
    const [year, month] = key.split('-').map(Number);
    const d = new Date(year, month - 1 + offset, 1);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  }
  function updateDashboard() {
    const m = monthEl.value;
    const totals = window.moneyRebootBudget(data.tx,m);
    const {income, spending:spend, categories:spentByCat} = totals;
    sampleExpenses = totals.sampleExpenses || [];
    for (const item of sampleExpenses) {
      const row = $q('#transactions').insertRow();
      row.dataset.sampleExpense = '';
      row.insertCell().innerHTML = `${esc(item.name)}<br><small>${esc(item.date)} · ${esc(item.category)} · Sample checking</small>`;
      row.insertCell().textContent = '-' + money(item.amount);
      const review = document.createElement('button');
      review.type = 'button';
      review.textContent = 'Review';
      review.setAttribute('aria-label', 'Review ' + item.name);
      review.onclick = () => $q('#beta-review')?.click();
      row.insertCell().append(review);
    }
    const limits = data.budget[m]||{};
    const over = Object.entries(limits).filter(([cat,limit])=>(spentByCat[cat]||0)>Number(limit));
    const alerts = [];
    if (income===0 && spend===0) alerts.push({kind:'',title:'Build your first monthly snapshot',desc:'Add sample income and expenses to see useful insights.'});
    else {
      if (income>0 && spend>income) alerts.push({kind:'warning',title:'Spending is higher than income',desc:`You recorded ${money(spend-income)} more spending than income this month.`});
      else if (income>0) alerts.push({kind:'',title:`${money(income-spend)} left after spending`,desc:`You've recorded ${Math.round(spend/income*100)}% of this month's income as expenses.`});
      else alerts.push({kind:'warning',title:'Add an income entry',desc:'Spending is tracked, but no income is recorded for this month.'});
    }
    if (over.length) alerts.push({kind:'warning',title:`${over.length} budget ${over.length===1?'category is':'categories are'} over limit`,desc:over.map(([cat,limit])=>`${cat}: ${money(spentByCat[cat]-limit)} over`).join(' · ')});
    else if (Object.keys(limits).length) alerts.push({kind:'',title:'Budget check: looking good',desc:`All ${Object.keys(limits).length} tracked categories are within their set limits.`});
    else alerts.push({kind:'',title:'Give your spending some guardrails',desc:'Set category budgets to spot overspending before it surprises you.'});
    if(data.sub.length) alerts.push({kind:'',title:`${money(sum(data.sub,'amount')*12)} per year in subscriptions`,desc:'This is the annualized cost of your tracked monthly subscriptions.'});
    $q('#mr-health').innerHTML=alerts.slice(0,4).map(a=>`<div class="mr-alert ${a.kind}"><b>${esc(a.title)}</b>${esc(a.desc)}</div>`).join('');
    const months = Array.from({length:6},(_,i)=>monthOffset(m,i-5));
    const values = months.map(key=>{
      const {income:inc, spending:exp} = window.moneyRebootBudget(data.tx,key);
      return {key,inc,exp};
    });
    const max = Math.max(1,...values.flatMap(v=>[v.inc,v.exp]));
    const labels = months.map(key=>new Date(Number(key.slice(0,4)),Number(key.slice(5,7))-1,1).toLocaleString('en-US',{month:'short'}));
    $q('#mr-history').setAttribute('aria-label',`Income and spending from ${months[0]} to ${months[5]}`);
    $q('#mr-history').innerHTML=`<div class="mr-month-bars">${values.map((v,i)=>`<div class="mr-month-bar" title="${esc(v.key)}: Income ${money(v.inc)}, Spending ${money(v.exp)}"><div class="mr-barpair"><div class="mr-column" style="height:${Math.max(3,(v.inc/max)*100)}%"></div><div class="mr-column expense" style="height:${Math.max(3,(v.exp/max)*100)}%"></div></div><span class="mr-month-label">${labels[i]}</span></div>`).join('')}</div>`;
    const recent=data.tx.filter(t=>String(t.date).startsWith(m)).concat(sampleExpenses).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4);
    $q('#mr-recent').innerHTML=recent.length?recent.map(t=>`<div class="mr-recent-row"><div><b>${esc(t.name)}</b><br><span>${esc(t.date)} · ${esc(t.category)}${sampleExpenses.includes(t)?' · Sample checking':''}</span></div><strong class="${t.type==='Income'?'green':'danger'}">${t.type==='Income'?'+':'−'}${money(t.amount)}</strong></div>`).join(''):'<div class="mr-empty">No entries this month yet. Use “Add transaction” to get started.</div>';
    const goals=data.goal.slice(0,4);
    $q('#mr-savings').innerHTML=goals.length?goals.map(g=>`<div style="margin:12px 0"><div class="mr-recent-row" style="padding:4px 0;border:0"><b>${esc(g.name)}</b><span>${money(g.saved)} / ${money(g.target)}</span></div>${bar(Number(g.saved)/Math.max(Number(g.target),.01)*100)}</div>`).join(''):'<div class="mr-empty">No savings goals yet. Add a sample goal to track your progress.</div>';
  }

  const v3Render = window.render;
  window.render = function () {
    v3Render();
    updateDashboard();
    applyTransactionFilter();
  };

  function restoreItem(category, index, value) {
    if(!Array.isArray(data[category])) return;
    data[category].splice(index,0,value);
    save();
    toast('Restored successfully');
  }
  window.remove = function(category,index) {
    if(!Array.isArray(data[category])||!data[category][index]) return;
    const removed = data[category].splice(index,1)[0];
    save();
    toast('Item removed',()=>restoreItem(category,index,removed));
  };
  window.removeAsset = function(index) { window.remove('assets',index); };

  const toastBox=document.createElement('div');
  toastBox.id='mr-toast'; toastBox.setAttribute('role','status');toastBox.setAttribute('aria-live','polite');
  document.body.append(toastBox);
  function toast(message,undo) {
    if(toastTimer) clearTimeout(toastTimer);
    toastBox.replaceChildren();
    const textNode=document.createElement('span');textNode.textContent=message;toastBox.append(textNode);
    if (undo) {
      const plan = data;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Undo';
      btn.addEventListener('click', () => {
        if (plan !== data) return toast('Cannot undo. The plan has changed.');
        undo();
      }, {once: true});
      toastBox.append(btn);
    }
    toastBox.classList.add('visible');
    toastTimer=setTimeout(() => {
      toastBox.classList.remove('visible');
      toastBox.replaceChildren();
    }, 8500);
  }

  const bottomTools = document.createElement('div');
  bottomTools.className='mr-bottom-tools';
  const exportBackup=$q('main > button[onclick="exportData()"]');
  const exportCsv=$q('main > button[onclick="exportCSV()"]');
  if(exportBackup) bottomTools.append(exportBackup);
  if(exportCsv) bottomTools.append(exportCsv);
  const importBtn=document.createElement('button'); importBtn.type='button'; importBtn.textContent='Restore demo backup (JSON)';
  const input=document.createElement('input'); input.type='file'; input.accept='.json,application/json'; input.hidden=true; input.setAttribute('aria-label','Restore JSON backup');
  bottomTools.append(importBtn,input);
  const demoButton=$q('header > button[onclick="demo()"]');
  const resetButton=$q('header > button[onclick="clearData()"]');
  if(demoButton)bottomTools.append(demoButton);
  if(resetButton)bottomTools.append(resetButton);
  const warning=document.createElement('span');warning.id='mr-data-warning';warning.textContent='Local browser storage only · Demo information is not synced or encrypted.';bottomTools.append(warning);
  $q('main > footer').before(bottomTools);
  let demoImportIntent=null;
  importBtn.addEventListener('click',()=>{
    if(window.moneyRebootCloud?.isActive()||window.moneyRebootRecoveryPending?.()){window.alert('Switch to Local Demo before importing a JSON backup.');return;}
    demoImportIntent={context:window.moneyRebootCloud?.contextVersion(),snapshot:JSON.stringify(data)};
    input.click();
  });
  input.addEventListener('change',async()=>{
    if(window.moneyRebootCloud?.isActive()){window.alert('Switch to Local Demo before importing a JSON backup. Cloud drafts require an explicit Save to Cloud.');input.value='';return;}
    const file=input.files?.[0], intent=demoImportIntent; demoImportIntent=null; input.value='';
    if(!file||!intent)return;
    const stillCurrent=()=>!window.moneyRebootCloud?.isActive()&&!window.moneyRebootRecoveryPending?.()&&intent.context===window.moneyRebootCloud?.contextVersion()&&intent.snapshot===JSON.stringify(data);
    try {
      if(file.size>2*1024*1024) throw Error('Backup exceeds 2 MB');
      const payload=JSON.parse(await file.text());
      const sanitized=validateBackup(payload);
      if(!stillCurrent())throw Error('The demo or account changed while reading the backup. Choose the file again.');
      if(!window.confirm('Replace all current browser demo entries with this backup? This cannot be undone unless you exported a backup. Do not import real financial information.'))return;
      if(!stillCurrent())return;
      data=sanitized;if(save())toast('Demo backup restored');else toast('Backup opened for this session only. Browser storage failed; export a copy.');
    } catch(err){window.alert(`Could not restore the backup: ${err.message}`);} finally {input.value='';}
  });
  function validateBackup(raw) {
    if(!raw||typeof raw!=='object'||Array.isArray(raw)) throw Error('Invalid backup format');
    const categories=['Housing','Food','Transport','Shopping','Entertainment','Utilities','Other'];
    const arr=(key)=>{const a=raw[key];if(!Array.isArray(a)||a.length>5000)throw Error(`Invalid ${key} entries`);return a;};
    const str=(value,max=160)=>{if(typeof value!=='string'||!value.trim()||value.length>max)throw Error('Invalid text field');return value.trim();};
    const amt=(value)=>{const n=Number(value);if((typeof value!=='number'&&typeof value!=='string')||String(value).trim()===''||!Number.isFinite(n)||n<0||n>1e12)throw Error('Invalid amount');return n;};
    const date=(value)=>{if(typeof value!=='string'||!/^(\d{4})-(\d{2})-(\d{2})$/.test(value))throw Error('Invalid date');const [year,month,day]=value.split('-').map(Number);const daysInMonth=new Date(year,month,0).getDate();if(year<1900||year>2200||month<1||month>12||day<1||day>daysInMonth)throw Error('Invalid calendar date');return value;};
    const manualIds=new Set();
    const tx=arr('tx').map(t=>{
      if(!t||typeof t!=='object'||Array.isArray(t))throw Error('Invalid transaction');
      const row={date:date(t.date),name:str(t.name),type:['Income','Expense'].includes(t.type)?t.type:(()=>{throw Error('Invalid transaction type')})(),category:categories.includes(t.category)?t.category:'Other',amount:amt(t.amount)};
      // Keep known opaque manual row identity on saved plan load/export.
      // Old backups have no ID; never assign one during validation or render.
      if(Object.hasOwn(t,'manualId')){
        if(typeof t.manualId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(t.manualId)||manualIds.has(t.manualId))throw Error('Invalid or duplicate manual transaction ID');
        manualIds.add(t.manualId);row.manualId=t.manualId;
      }
      return row;
    });
    const goal=arr('goal').map(g=>({name:str(g.name),target:amt(g.target),saved:amt(g.saved)}));
    const debt=arr('debt').map(d=>{const apr=amt(d.apr);if(apr>100)throw Error('Debt APR cannot exceed 100%');return {name:str(d.name),balance:amt(d.balance),apr};});
    const sub=arr('sub').map(s=>({name:str(s.name),amount:amt(s.amount)}));
    const assets=(raw.assets===undefined?[]:arr('assets')).map(a=>({name:str(a.name),amount:amt(a.amount)}));
    if(!raw.budget||typeof raw.budget!=='object'||Array.isArray(raw.budget))throw Error('Invalid budgets');
    const budget={};
    for(const [m,cats] of Object.entries(raw.budget)){
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)||!cats||typeof cats!=='object'||Array.isArray(cats))throw Error('Invalid budget month');
      budget[m]={};for(const [cat,value] of Object.entries(cats)){if(!categories.includes(cat))continue;budget[m][cat]=amt(value);}
    }
    // Preserve and validate bill-calendar entries when restoring demo backups.
    if(Array.isArray(raw.bills)&&raw.bills.length>500)throw Error('Too many bills');
    const bills=Array.isArray(raw.bills)?raw.bills.map((b,i)=>{
      if(!b||typeof b!=='object')throw Error('Invalid bill entry');
      const recurrence=b.recurrence==='once'?'once':b.recurrence==='monthly'?'monthly':(()=>{throw Error('Invalid bill recurrence')})();
      const id=typeof b.id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(b.id)?b.id:'imported-'+i;
      const day=Number(b.day);
      if(recurrence==='monthly'&&(!Number.isInteger(day)||day<1||day>31))throw Error('Invalid bill due day');
      return {id,name:str(b.name,80),amount:amt(b.amount),recurrence,day:recurrence==='monthly'?day:1,date:recurrence==='once'?date(b.date):null};
    }):raw.bills===undefined?[]:(()=>{throw Error('Invalid bills format')})();
    const billPaid=Object.create(null);
    if(raw.billPaid!==undefined){
      if(!raw.billPaid||typeof raw.billPaid!=='object'||Array.isArray(raw.billPaid))throw Error('Invalid paid-bill history');
      if(Object.keys(raw.billPaid).length>12000)throw Error('Too many paid-bill entries');
      for(const [key,value] of Object.entries(raw.billPaid)){
        if(/^[a-zA-Z0-9_-]{1,100}@\d{4}-\d{2}$/.test(key)&&typeof value==='boolean')billPaid[key]=value;
      }
    }

    // Preserve monthly check-in completion safely during backup restore.
    const review=Object.create(null);
    if(raw.review!==undefined){
      if(!raw.review||typeof raw.review!=='object'||Array.isArray(raw.review))throw Error('Invalid monthly reviews');
      if(Object.keys(raw.review).length>1200)throw Error('Too many monthly reviews');
      for(const [month,flags] of Object.entries(raw.review)){
        if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!flags||typeof flags!=='object'||Array.isArray(flags))throw Error('Invalid monthly review');
        review[month]={};
        for(const key of ['spending','bills','savings']){
          if(flags[key]!==undefined){
            if(typeof flags[key]!=='boolean')throw Error('Invalid review checkbox');
            review[month][key]=flags[key];
          }
        }
      }
    }

    // Preserve validated paycheck plans in backups. These are manual plans,
    // not transactions or executable transfers.
    const paycheckPlans=raw.paycheckPlans===undefined?[]:(()=>{
      if(!Array.isArray(raw.paycheckPlans)||raw.paycheckPlans.length>100)throw Error('Invalid paycheck plans');
      return raw.paycheckPlans.map(plan=>{
        if(!plan||typeof plan!=='object')throw Error('Invalid paycheck plan');
        const from=date(plan.from),to=date(plan.to);
        const days=(Date.UTC(+to.slice(0,4),+to.slice(5,7)-1,+to.slice(8))-
          Date.UTC(+from.slice(0,4),+from.slice(5,7)-1,+from.slice(8)))/86400000;
        if(!(days>0&&days<=62))throw Error('Invalid paycheck date range');
        const pay=amt(plan.pay),spend=amt(plan.spend),savings=amt(plan.savings),debtAmount=amt(plan.debt);
        if(pay<=0||pay>100000000||[spend,savings,debtAmount].some(v=>v>100000000))throw Error('Invalid paycheck amounts');
        return {id:from+'@'+to,from,to,pay,spend,savings,debt:debtAmount};
      });
    })();
    const plan={tx,goal,debt,sub,assets,budget,bills,billPaid,review,paycheckPlans};
    // Synthetic checking decisions only. Never accept provider IDs or amounts.
    if(raw.sampleChecking!==undefined){
      const bank=raw.sampleChecking;
      if(!bank||typeof bank!=="object"||Array.isArray(bank)||!Array.isArray(bank.choices)||bank.choices.length!==3)
        throw Error("Invalid sample checking");
      const month=date(bank.month+"-01").slice(0,7);
      const choices=bank.choices.map(c=>{
        if(["skip","separate","match",null].includes(c))return c;
        throw Error("Invalid sample choice");
      });
      plan.sampleChecking={month,choices};
    }
    return plan;


  }

  window.moneyRebootValidateBackup=validateBackup;

  $all('section form input,section form select').forEach(el=>{
    if(!el.getAttribute('aria-label')&&!el.labels?.length){el.setAttribute('aria-label',el.getAttribute('placeholder')||el.name||el.type);}
  });
  $q('#tx [name="type"]')?.addEventListener('change',e=>{if(e.target.value==='Income')$q('#tx [name="category"]').value='Other';});
  $q('#tx')?.addEventListener('submit',()=>setTimeout(syncEntryDate,0));
  syncEntryDate();
  window.render();
  window.view('all', $q('#nav button'));
})();
