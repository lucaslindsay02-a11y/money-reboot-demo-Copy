
(() => {
  "use strict";
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));
  if (!$("#nav") || !$("#metrics") || !window.view || !window.render) return;

  const proTab = document.createElement("button");
  proTab.type = "button";
  proTab.className = "pro-nav-button";
  proTab.innerHTML = '<span aria-hidden="true">✦</span> Money Reboot Plus <span class="pro-nav-pill">Plus</span>';
  proTab.setAttribute("aria-label", "Money Reboot Plus preview");
  $("#nav").insertBefore(proTab, $("#nav button:nth-child(2)") || null);

  const panel = document.createElement("div");
  panel.id = "pro-command-center";
  panel.className = "pro-root";
  panel.hidden = true;
  panel.innerHTML = `
    <div class="pro-intro">
      <div class="pro-intro-copy">
        <div class="pro-overline">✦ PREMIUM PLANNING WORKSPACE <span class="pro-preview">LIVE DEMO PREVIEW</span></div>
        <h2>Make your next money move with confidence.</h2>
        <p>Explore planning tools and the new guided Reboot AI preview using fictional financial entries. Billing is not active.</p>
      </div>
      <div class="pro-price"><div>REBOOT PLUS</div><strong>$13.99<span>/month</span></strong><small>Planned price · $4 above Standard</small><em>No payment or signup active</em></div>
    </div>

    <div class="pro-metric-row">
      <div class="pro-metric"><small>Monthly income estimate</small><strong id="pro-income">—</strong><span>From recorded demo transactions</span></div>
      <div class="pro-metric"><small>Monthly spending estimate</small><strong id="pro-expense">—</strong><span>From recorded demo transactions</span></div>
      <div class="pro-metric"><small>Estimated monthly difference</small><strong id="pro-difference">—</strong><span>Income minus tracked spending</span></div>
      <div class="pro-metric"><small>Momentum score</small><strong id="pro-score-mini">—</strong><span>Our own planning index, not credit</span></div>
    </div>

    <div class="pro-layout">
      <section class="pro-panel pro-wide" aria-labelledby="pro-forecast-title">
        <div class="pro-panel-head"><div><div class="pro-eyebrow">01 / FORWARD THINKING</div><h3 id="pro-forecast-title">Future balance predictor</h3><p>Estimate how cash might change if your recent income and spending patterns continue.</p></div><span class="pro-tag">Forecast</span></div>
        <div class="pro-controls pro-forecast-controls">
          <label>Hypothetical starting cash <div class="pro-input-dollar"><span>$</span><input id="pro-start" type="number" min="0" max="1000000000" step="50" value="2000"></div></label>
          <label>Forecast period <select id="pro-horizon"><option value="30">Next 30 days</option><option value="60">Next 60 days</option><option value="90" selected>Next 90 days</option></select></label>
        </div>
        <div class="pro-forecast-result">
          <div><small>Estimated ending cash</small><strong id="pro-ending">—</strong><p id="pro-ending-note">Based on your sample entries.</p></div>
          <div><small>Estimated change</small><strong id="pro-net-change">—</strong><p>During the selected forecast period</p></div>
        </div>
        <div class="pro-graph-wrap"><svg id="pro-forecast-graph" viewBox="0 0 600 176" role="img" aria-label="Estimated cash over the forecast period"><path d="M12 130 L588 130" stroke="#345745" stroke-width="1" fill="none"/></svg></div>
        <div class="pro-graph-labels"><span>Starting cash</span><span id="pro-graph-end-label">90 days</span></div>
        <p class="pro-disclaimer" id="pro-forecast-note">Illustrative, not a bank balance. Does not predict exact bill dates, variable charges, or bank transactions.</p>
      </section>


      <section class="pro-panel" aria-labelledby="pro-what-title">
        <div class="pro-panel-head"><div><div class="pro-eyebrow">02 / MAKE A PLAN</div><h3 id="pro-what-title">What if I changed one thing?</h3><p>Pick a real-life situation and see what it could mean for your budget.</p></div><span class="pro-tag">Try an example</span></div>
        <div class="pro-examples" role="group" aria-label="Example changes to your budget">
          <button class="pro-example" type="button" data-mode="earn" data-amount="500">💵 Earn $500 more</button>
          <button class="pro-example" type="button" data-mode="cut" data-amount="150">✂️ Cut spending by $150</button>
          <button class="pro-example" type="button" data-mode="bill" data-amount="400">🚗 Add a $400 car payment</button>
        </div>
        <div class="pro-scenario-form">
          <label for="pro-scenario-type">1. What if I…?
            <select id="pro-scenario-type">
              <option value="earn">Earned more money each month</option>
              <option value="cut">Spent less money each month</option>
              <option value="bill">Added a new monthly expense</option>
              <option value="lose">Earned less money each month</option>
            </select>
          </label>
          <label for="pro-scenario-amount">2. By how much per month?
            <div class="pro-input-dollar"><span>$</span><input id="pro-scenario-amount" type="number" inputmode="decimal" min="0" max="1000000" step="25" value="500"></div>
          </label>
          <label for="pro-scenario-months">3. For how long?
            <select id="pro-scenario-months"><option value="3">3 months</option><option value="6">6 months</option><option value="12" selected>12 months</option></select>
          </label>
        </div>
        <div class="pro-calculation">
          <div class="pro-calc-title">Your starting point <span>From your sample transactions</span></div>
          <p id="pro-scenario-baseline">Calculating sample income and spending…</p>
        </div>
        <div class="pro-scenario-grid">
          <div><small>Money left each month now</small><strong id="pro-scenario-before">—</strong></div>
          <div class="pro-scenario-after"><small>Money left each month after the change</small><strong id="pro-scenario-after">—</strong></div>
        </div>
        <div class="pro-outcome"><span id="pro-impact-label">Difference over 12 months</span><strong id="pro-annual-impact">—</strong></div>
        <div class="pro-scenario-story" id="pro-scenario-explanation" aria-live="polite">Choose an example to see what changes.</div>
        <p class="pro-disclaimer">Illustration only. Assumes the same change happens every month, without taxes, interest, inflation, extra bills, or other financial changes. This does not move money or predict an actual bank balance.</p>
      </section>

      <section class="pro-panel" aria-labelledby="pro-momentum-title">
        <div class="pro-panel-head"><div><div class="pro-eyebrow">03 / BUILD GOOD HABITS</div><h3 id="pro-momentum-title">Money Momentum Score</h3><p>A transparent planning score you can actually understand.</p></div><span class="pro-tag">Wellness</span></div>
        <div class="pro-score-layout"><div id="pro-score-ring" class="pro-score-ring"><div><strong id="pro-score-value">—</strong><small>of 100</small></div></div><div class="pro-score-summary"><strong id="pro-score-caption">Add sample entries to begin</strong><p>Four equally weighted factors, each up to 25 points.</p></div></div>
        <div id="pro-score-factors" class="pro-factor-list"></div>
        <p class="pro-disclaimer">Educational demonstration only. This is a custom money-management score, not a credit score or financial qualification.</p>
      </section>

      <section class="pro-panel pro-wide" aria-labelledby="pro-debt-title">
        <div class="pro-panel-head"><div><div class="pro-eyebrow">04 / GET OUT OF DEBT FASTER</div><h3 id="pro-debt-title">Debt freedom planner</h3><p>Compare highest-interest-first (avalanche) with smallest-balance-first (snowball).</p></div><span class="pro-tag">Payoff strategy</span></div>
        <div class="pro-controls pro-debt-controls">
          <label>Total monthly debt payment <div class="pro-input-dollar"><span>$</span><input id="pro-debt-payment" type="number" min="1" max="1000000" step="25" value="350"></div></label>
          <div class="pro-debt-total"><small>Tracked outstanding debt</small><strong id="pro-debt-total">—</strong></div>
        </div>
        <div id="pro-debt-results" class="pro-debt-results"></div>
        <p class="pro-disclaimer">Assumes fixed APRs, monthly interest, no new charges, and a simplified minimum of 2% of each balance or $25 (whichever is greater, capped at balance). The total payment is fixed and rolled to remaining debts. Actual creditor minimums and fees differ.</p>
      </section>
      <section class="pro-panel" aria-labelledby="pro-goal-title">
        <div class="pro-panel-head"><div><div class="pro-eyebrow">BONUS / NEXT MILESTONE</div><h3 id="pro-goal-title">Goal autopilot planner</h3><p>Find a monthly savings target to hit your goals.</p></div><span class="pro-tag">Goal tracking</span></div>
        <div class="pro-controls"><label>Reach your goals within <select id="pro-goal-months"><option value="3">3 months</option><option value="6">6 months</option><option value="12" selected>12 months</option><option value="24">24 months</option><option value="36">36 months</option></select></label></div>
        <div id="pro-goal-results"></div>
        <p class="pro-disclaimer">Simple target calculation, not automatic transfers or investment returns.</p>
      </section>
      <section class="pro-panel pro-protect" aria-labelledby="pro-first-title">
        <div class="pro-panel-head"><div><div class="pro-eyebrow">COMING TO MONEY REBOOT PLUS</div><h3 id="pro-first-title">What's next</h3><p>These future services require secure infrastructure before launch.</p></div></div>
        <div class="pro-coming"><span>✦</span><div><strong>Generative Reboot AI chat</strong><small>Open-ended AI conversations after secure backend review</small></div><b>Planned</b></div>
        <div class="pro-coming"><span>◷</span><div><strong>Smart bill reminders</strong><small>Real due dates and personalized alerts</small></div><b>Planned</b></div>
        <div class="pro-coming"><span>⚙</span><div><strong>Secure account syncing</strong><small>Encrypted customer records and bank connections</small></div><b>Planned</b></div>
        <div class="pro-coming"><span>◈</span><div><strong>Plus subscription billing</strong><small>$13.99/month once tested and approved</small></div><b>Not active</b></div>
      </section>
    </div>
    <p class="pro-legal">Money Reboot Plus is a free feature preview using fictional planning data. Reboot AI currently offers on-device guided calculations, not a live AI model. Future Planner is an early beta for hypothetical planning and requires manual cloud saves. Plus billing, bank connections, and generative AI services are not active.</p>`;
  $("#metrics").before(panel);

  const safeString = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const currency = value => Number.isFinite(value) ? new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(value) : "—";
  const numeric = selector => {const n=Number($(selector)?.value);return Number.isFinite(n)?n:0;};
  const bound = (value, min, max) => Math.min(max,Math.max(min,value));

  const configs = [
    ["#pro-start",0,1000000000,2000],
    ["#pro-horizon",30,90,90],
    ["#pro-scenario-amount",0,1000000,500],
    ["#pro-scenario-months",3,12,12],
    ["#pro-debt-payment",1,1000000,350],
    ["#pro-goal-months",3,36,12]
  ];
  // Only the fictional scenario inputs are retained; no credential, billing or banking data.
  let settings = {};
  try {
    const candidate = JSON.parse(localStorage.getItem("mr-pro-scenarios-v1") || "{}");
    if (candidate && typeof candidate==="object" && !Array.isArray(candidate)) settings = candidate;
  } catch(_) {}

  const scenarioType=$("#pro-scenario-type");
  const validModes=new Set(["earn","cut","bill","lose"]);
  scenarioType.value=validModes.has(settings["#pro-scenario-type"])?settings["#pro-scenario-type"]:"earn";
  scenarioType.addEventListener("change",()=>{ updatePro(); saveSettings(); });
  $$(".pro-example").forEach(button=>button.addEventListener("click",()=>{
    scenarioType.value=button.dataset.mode;
    $("#pro-scenario-amount").value=button.dataset.amount;
    updatePro();
    saveSettings();
  }));
  for(const [sel,min,max,defaultValue] of configs) {
    const input=$(sel);
    if (Number.isFinite(Number(settings[sel])) && settings[sel]!==undefined) {
      const value=bound(Number(settings[sel]),min,max);
      if (input.tagName==="SELECT") {
        if ([...input.options].some(o=>Number(o.value)===value)) input.value=String(value);
      } else input.value=String(value);
    } else input.value=String(defaultValue);
    input.addEventListener("input",()=>{ updatePro(); saveSettings(); });
    input.addEventListener("change",()=>{ updatePro(); saveSettings(); });
  }
  function saveSettings() {
    const state={};
    for(const [sel,min,max] of configs) state[sel] = bound(numeric(sel),min,max);
    state["#pro-scenario-type"]=scenarioType.value;
    try {localStorage.setItem("mr-pro-scenarios-v1",JSON.stringify(state));} catch(_) {}
  }

  const originalView=window.view;
  const heading=$("main > h1"),periodRow=$("main > p.muted");
  let onPro=false;
  function showPro() {
    onPro=true;
    panel.hidden=false;
    $(".split").style.display="none";
    $("#metrics").classList.add("hidden");
    $$(".overview-only").forEach(el=>el.classList.add("hidden"));
    $("#nav button").forEach(button=>{
      button.classList.remove("active");
      button.setAttribute("aria-current","false");
    });
    proTab.classList.add("active");
    proTab.setAttribute("aria-current","page");
    heading.textContent="Money Reboot Plus";
    if (periodRow?.firstChild?.nodeType === Node.TEXT_NODE) periodRow.firstChild.textContent="Predict, plan, and make progress. ";
    updatePro();
    window.scrollTo({top:0,behavior:"smooth"});
  }
  proTab.addEventListener("click",showPro);
  window.view=function(id,btn) {
    if(id==="pro"){showPro();return;}
    onPro=false;
    proTab.classList.remove("active");
    proTab.setAttribute("aria-current","false");
    panel.hidden=true;
    $(".split").style.removeProperty("display");
    originalView(id,btn);
  };

  function monthlyBaseline() {
    const selected=$("#month")?.value || new Date().toISOString().slice(0,7);
    const [yr,mo] = selected.split("-").map(Number);
    const periods=[];
    for(let i=0;i<3;i++) {
      const date=new Date(yr,mo-1-i,1);
      const m=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}`;
      const entries=Array.isArray(data.tx) ? data.tx.filter(x=>String(x.date).startsWith(m)) : [];
      if(entries.length) periods.push(entries);
    }
    if(!periods.length) return {income:0,expense:0,periods:0};
    const summed=periods.reduce((acc,entries)=>{
      for(const tx of entries) {
        const amount=Math.max(0,Number(tx.amount)||0);
        if(tx.type==="Income") acc.income+=amount;
        if(tx.type==="Expense") acc.expense+=amount;
      }
      return acc;
    },{income:0,expense:0});
    return {income:summed.income/periods.length,expense:summed.expense/periods.length,periods:periods.length};
  }
  function setText(id,value) {const el=$(id);if(el)el.textContent=value;}
  function setPositive(id,value) {const el=$(id);if(el)el.classList.toggle("pro-negative",value<0);}
  function renderForecast(base) {
    const start=bound(numeric("#pro-start"),0,1000000000);
    const days=numeric("#pro-horizon");
    const delta=base.income-base.expense;
    const end=start+delta*days/30;
    setText("#pro-ending",currency(end));
    setPositive("#pro-ending",end);
    setText("#pro-net-change",(delta*days/30>=0?"+":"")+currency(delta*days/30));
    setPositive("#pro-net-change",delta);
    setText("#pro-graph-end-label",days+" days");
    setText("#pro-ending-note",base.periods?`Estimated from ${base.periods} recorded month${base.periods===1?"":"s"} of sample entries.`:"Add fictional income and expenses for a meaningful projection.");
    const values=[0,1,2,3,4,5,6].map(i=>start+(end-start)*i/6);
    let lo=Math.min(...values),hi=Math.max(...values);
    const margin=Math.max(100,Math.abs(hi-lo)*.25);
    lo-=margin;hi+=margin;
    const pts=values.map((value,i)=>[14+i*95.3,153-(value-lo)/(hi-lo)*132]);
    const pointStr=pts.map(p=>p.map(n=>n.toFixed(1)).join(",")).join(" ");
    const line=pts.map((p,i)=>(i?"L":"M")+p[0].toFixed(1)+" "+p[1].toFixed(1)).join(" ");
    const fill=line+" L586 158 L14 158 Z";
    const neg=end<start;
    const themed=hex=>window.moneyRebootAccentColor?.(hex)||hex;
    $("#pro-forecast-graph").innerHTML=`
      <defs><linearGradient id="pro-area-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${neg?"#e9a46f":themed("#23dd91")}" stop-opacity=".34"/><stop offset="1" stop-color="${neg?"#e9a46f":themed("#23dd91")}" stop-opacity="0"/></linearGradient></defs>
      <path d="M14 41 H586 M14 89 H586 M14 137 H586" fill="none" stroke="${themed("#2b4739")}" stroke-dasharray="3 6" stroke-width="1"/>
      <path d="${fill}" fill="url(#pro-area-fill)"/><path d="${line}" fill="none" stroke="${neg?"#e9a46f":themed("#29ed9d")}" stroke-width="3.7" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${pts[6][0].toFixed(1)}" cy="${pts[6][1].toFixed(1)}" r="5" fill="${neg?"#e9a46f":themed("#29ed9d")}" stroke="${themed("#0d2217")}" stroke-width="3"/>
    `;
    setText("#pro-forecast-note",`Illustrative balance projection using ${base.periods?base.periods+" recorded month"+(base.periods===1?"":"s"):"no recorded months"} as the average. Not a real account balance. Exact bills, irregular income, fees, and subscription due dates are not forecast separately, avoiding double counting.`);
  }

  function renderScenario(base) {
    const months=bound(numeric("#pro-scenario-months"),3,12);
    const rawAmount=bound(numeric("#pro-scenario-amount"),0,1000000);
    const mode=scenarioType.value;
    const before=base.income-base.expense;
    const available=(mode==="cut"?base.expense:mode==="lose"?base.income:Infinity);
    const amount=Math.min(rawAmount,available);
    const sign=(mode==="earn"||mode==="cut")?1:-1;
    const monthlyChange=sign*amount;
    const after=before+monthlyChange;
    const totalChange=monthlyChange*months;
    const hasData=base.periods>0;
    const label={earn:"earning more each month",cut:"reducing monthly spending",bill:"adding a new monthly bill",lose:"earning less each month"}[mode];
    $$(".pro-example").forEach(button=>button.classList.toggle("selected",button.dataset.mode===mode && Number(button.dataset.amount)===rawAmount));
    setText("#pro-impact-label",`Difference after ${months} months`);
    if(!hasData){
      for(const id of ["#pro-scenario-before","#pro-scenario-after","#pro-annual-impact"])setText(id,"—");
      setText("#pro-scenario-baseline","Add fictional income and expenses on the Transactions page. We'll use those entries to create your starting point.");
      setText("#pro-scenario-explanation",`Example: ${label} by ${currency(rawAmount)} changes the budget by ${currency(Math.abs(rawAmount*months))} over ${months} months. Add sample transactions to see before and after numbers.`);
      return;
    }
    const avgWindow=base.periods===1?"one recorded month":`${base.periods} recorded months`;
    setText("#pro-scenario-baseline",`${currency(base.income)} monthly income − ${currency(base.expense)} monthly expenses = ${currency(before)} left, on average (${avgWindow}).`);
    setText("#pro-scenario-before",currency(before));
    setText("#pro-scenario-after",currency(after));
    setText("#pro-annual-impact",(totalChange>0?"+":"")+currency(totalChange));
    for(const [id,value] of [["#pro-scenario-before",before],["#pro-scenario-after",after],["#pro-annual-impact",totalChange]])setPositive(id,value);
    const action={
      earn:`earn ${currency(amount)} more each month`,
      cut:`cut ${currency(amount)} from monthly expenses`,
      bill:`take on a new ${currency(amount)} monthly bill`,
      lose:`earn ${currency(amount)} less each month`
    }[mode];
    const effect=monthlyChange>0?`${currency(monthlyChange)} more`:(monthlyChange<0?`${currency(-monthlyChange)} less`:"the same amount of");
    const shortfall=(mode==="cut"||mode==="lose")&&amount<rawAmount;
    const cappedExplanation=shortfall?` This scenario was limited to your recorded ${mode==="cut"?"expenses":"income"} (${currency(available)}/month), because it cannot be reduced below $0.`:"";
    setText("#pro-scenario-explanation",`If you ${action}, you'd have ${effect} money left each month. Over ${months} months, that's a ${currency(Math.abs(totalChange))} ${monthlyChange>=0?"improvement":"reduction"} compared with doing nothing.${cappedExplanation}`);
  }
  function renderScore(base) {
    if(!base.periods || base.income<=0) {
      setText("#pro-score-mini","—");
      setText("#pro-score-value","—");
      setText("#pro-score-caption","Add fictional income to unlock your score");
      $("#pro-score-ring").style.setProperty("--score-progress","0%");
      $("#pro-score-factors").innerHTML='<div class="pro-no-data">Add sample income and expenses in Transactions. Budgets, savings goals and debts will help complete your score.</div>';
      return;
    }
    const m=$("#month")?.value||"";
    const expenses=data.tx.filter(t=>String(t.date).startsWith(m)&&t.type==="Expense");
    const byCat={};
    for(const item of expenses) byCat[item.category]=(byCat[item.category]||0)+(Number(item.amount)||0);
    const categories=data.budget[m] || {};
    const budgets=Object.entries(categories);
    const goalEntries=data.goal || [];
    const debtTotal=(data.debt||[]).reduce((s,d)=>s+Math.max(0,Number(d.balance)||0),0);
    const cashRate=(base.income-base.expense)/base.income;
    const factors=[
      {label:"Cash-flow habits", score:cashRate>=.2?25:cashRate>=0?15+cashRate*50:Math.max(0,10+cashRate*20),detail:cashRate>=.2?"Spending below 80% of recorded income":"Built from recorded monthly income vs. spending"},
      {label:"Budget consistency", score:budgets.length?budgets.reduce((s,[name,limit])=>s+(Number(limit)>0?25/budgets.length*bound(1-Math.max(0,byCat[name]-Number(limit))/Math.max(Number(limit),1),0,1):0),0):null,detail:budgets.length?`${budgets.length} categories with limits`:"Add a monthly category budget"},
      {label:"Savings goal progress",score:goalEntries.length?25*goalEntries.reduce((s,g)=>s+bound(Number(g.saved)/Math.max(1,Number(g.target)),0,1),0)/goalEntries.length:null,detail:goalEntries.length?`${goalEntries.length} active savings goals`:"Add a savings goal"},
      {label:"Debt-to-income snapshot",score:!data.debt.length?null:debtTotal===0?25:debtTotal/base.income<2?20:debtTotal/base.income<5?10:3,detail:data.debt.length?"Total tracked debt vs. monthly income":"Add debt accounts, even if $0"}
    ];
    const scored=factors.filter(f=>f.score!==null);
    const score=Math.round(scored.reduce((n,f)=>n+f.score,0)*4/scored.length);
    setText("#pro-score-mini",`${score}/100`);
    setText("#pro-score-value",String(score));
    setText("#pro-score-caption",score>=80?"Strong momentum":score>=60?"Building momentum":score>=40?"Room to grow":"Let's strengthen the fundamentals");
    $("#pro-score-ring").style.setProperty("--score-progress",`${score}%`);
    $("#pro-score-factors").innerHTML=factors.map(f=>`<div class="pro-factor"><div><strong>${safeString(f.label)}</strong><small>${safeString(f.detail)}</small></div><b>${f.score===null?"Not scored":Math.round(f.score)+"/25"}</b></div>`).join("");
  }

  function payoffSimulation(initial,monthlyPayment,method) {
    const debts=initial.map((d,i)=>({i,balance:Math.max(0,Number(d.balance)||0),rate:bound(Number(d.apr)||0,0,100)/1200}));
    let totalInterest=0;
    for(let month=1;month<=600;month++){
      if(debts.every(d=>d.balance<.005)) return {months:month-1,interest:totalInterest};
      for(const d of debts) {
        if(d.balance<=0) continue;
        const interest=d.balance*d.rate;
        d.balance+=interest;totalInterest+=interest;
      }
      let available=monthlyPayment;
      const mins=debts.map(d=>d.balance>.005?Math.min(d.balance,Math.max(25,.02*d.balance)):0);
      const minimum=mins.reduce((s,x)=>s+x,0);
      if(minimum>available+.005) return {error:"Payment is below assumed combined minimums."};
      for(let i=0;i<debts.length;i++){debts[i].balance=Math.max(0,debts[i].balance-mins[i]);available-=mins[i];}
      const ranked=debts.slice().sort((a,b)=>method==="avalanche"?(b.rate-a.rate)||(a.balance-b.balance):(a.balance-b.balance)||(b.rate-a.rate));
      for(const d of ranked){
        if(available<=.005)break;
        const paid=Math.min(available,d.balance);
        d.balance=Math.max(0,d.balance-paid);
        available-=paid;
      }
      if(debts.every(d=>d.balance<.005)) return {months:month,interest:totalInterest};
    }
    return {error:"No payoff within 50 years using these assumptions."};
  }
  function renderDebts() {
    const debts=(data.debt||[]).filter(d=>Number(d.balance)>0.005);
    const balance=debts.reduce((s,d)=>s+(Number(d.balance)||0),0);
    setText("#pro-debt-total",currency(balance));
    const output=$("#pro-debt-results");
    if(!debts.length){output.innerHTML='<div class="pro-no-data">No outstanding debts are recorded. Add fictional balances on the Debt tracker page to compare strategies.</div>';return;}
    const payment=bound(numeric("#pro-debt-payment"),1,1000000);
    const avalanche=payoffSimulation(debts,payment,"avalanche");
    const snowball=payoffSimulation(debts,payment,"snowball");
    const card=(name,kind,result)=>`<div class="pro-strategy"><span>${safeString(kind)}</span><h4>${safeString(name)}</h4>${result.error?`<div class="pro-strategy-error">${safeString(result.error)}</div>`:`<strong>${Math.floor(result.months/12)?Math.floor(result.months/12)+" yr ":""}${result.months%12} mo</strong><small>Estimated interest: ${currency(result.interest)}</small>`}</div>`;
    output.innerHTML=card("Avalanche","Highest APR first",avalanche)+card("Snowball","Smallest balance first",snowball);
    if(!avalanche.error && !snowball.error){
      const saved=snowball.interest-avalanche.interest;
      output.innerHTML+=`<div class="pro-debt-foot">${Math.abs(saved)<.01?"Both models produce approximately the same interest under these assumptions.":saved>0?`The avalanche model estimates ${currency(saved)} less interest than snowball.`:`The snowball model estimates ${currency(-saved)} less interest than avalanche under these assumptions.`}</div>`;
    } else output.innerHTML+='<div class="pro-debt-foot">Try increasing the total monthly payment. These scenarios do not know your actual creditor minimums.</div>';
  }
  function renderGoals() {
    const months=numeric("#pro-goal-months");
    const goals=(data.goal||[]).slice(0,8);
    $("#pro-goal-results").innerHTML=goals.length?goals.map(g=>{
      const remaining=Math.max(0,(Number(g.target)||0)-(Number(g.saved)||0));
      return `<div class="pro-goal-item"><div><strong>${safeString(g.name)}</strong><small>${remaining<=.005?"Goal reached":currency(remaining)+" to go"}</small></div><div class="pro-goal-monthly"><strong>${currency(remaining/months)}</strong><small>per month</small></div></div>`;
    }).join(""):'<div class="pro-no-data">No savings goals are recorded yet. Add a fictional goal to try this planner.</div>';
  }
  function updatePro() {
    if(typeof data==="undefined"||!data) return;
    const b=monthlyBaseline(),difference=b.income-b.expense;
    setText("#pro-income",currency(b.income));
    setText("#pro-expense",currency(b.expense));
    setText("#pro-difference",currency(difference));
    setPositive("#pro-difference",difference);
    renderForecast(b);
    renderScenario(b);
    renderScore(b);
    renderDebts();
    renderGoals();
  }
  const previousRender=window.render;
  window.render=function(...args){const result=previousRender(...args);if(onPro) updatePro();return result;};
  $("#month")?.addEventListener("change",()=>{if(onPro)updatePro();});
  updatePro();
})();
