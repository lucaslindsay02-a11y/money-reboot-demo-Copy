
(()=>{
  "use strict";
  const $=(s,scope=document)=>scope.querySelector(s);
  const $$=(s,scope=document)=>Array.from(scope.querySelectorAll(s));
  if(!$("#nav") || !$("#metrics") || typeof window.view!=="function" || typeof data==="undefined")return;
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const fmt=n=>Number.isFinite(n)?new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(n):"—";
  const n=v=>Number.isFinite(Number(v))?Math.max(0,Number(v)):0;
  const selectedMonth=()=>$("#month")?.value||new Date().toISOString().slice(0,7);
  const fullDate=(m,d)=>{const [y,mo]=m.split("-").map(Number);const last=new Date(y,mo,0).getDate();return `${m}-${String(Math.max(1,Math.min(last,Number(d)||1))).padStart(2,"0")}`;};
  const validDate=s=>{if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const [y,m,d]=s.split("-").map(Number);return y>=1900&&y<=2200&&m>=1&&m<=12&&d>=1&&d<=new Date(y,m,0).getDate();};
  const ensureBills=()=>{
    if(!Array.isArray(data.bills))data.bills=[];
    if(!data.billPaid||typeof data.billPaid!=="object"||Array.isArray(data.billPaid))data.billPaid={};
  };
  ensureBills();
  const parent=$("#nav"), firstNav=$("#nav button");
  const mkNav=(label,index)=>{
    const b=document.createElement("button");b.type="button";b.className="ess-nav";b.textContent=label;
    const anchor=$$("#nav button")[index];if(anchor)parent.insertBefore(b,anchor);else parent.append(b);
    return b;
  };
  const billNav=mkNav("◷ Bills Calendar",6);
  const savingsNav=mkNav("✧ Savings Coach",8);
  const setupNav=mkNav("✓ Get Started",12);
  const root=document.createElement("div");root.id="mr-essentials";root.className="ess-root";root.hidden=true;
  root.innerHTML=`
    <section id="ess-bills-page" class="ess-page" hidden>
      <div class="ess-hero"><div><span class="ess-kicker">SMART BILL ORGANIZER</span><h2>Know what's due before it's due.</h2><p>Put your fictional monthly bills on a calendar, mark them paid, and spot upcoming costs.</p></div><span class="ess-demo-chip">In-app demo · No automatic reminders</span></div>
      <div class="ess-figures"><div><small>Bills this month</small><strong id="ess-total">—</strong></div><div><small>Not marked paid</small><strong id="ess-unpaid">—</strong></div><div><small>Bills still open</small><strong id="ess-count">—</strong></div></div>
      <div class="ess-cols">
        <div class="ess-box"><div class="ess-box-head"><div><h3>Bill calendar</h3><p>Use the month selector above to switch months.</p></div><span id="ess-calendar-month"></span></div><div id="ess-calendar" class="ess-calendar"></div><p class="ess-help">Select a date to highlight its bills. A checked bill is only a tracking marker—not a payment.</p></div>
        <div class="ess-box"><div class="ess-box-head"><div><h3 id="ess-bill-form-title">Add a bill</h3><p>Try sample values only. Nothing is charged.</p></div></div>
          <form id="ess-bill-form" class="ess-form">
            <label>Bill name<input name="name" maxlength="80" placeholder="e.g. Internet" required></label>
            <label>Amount ($)<input name="amount" type="number" min="0.01" max="10000000" step=".01" placeholder="e.g. 75" required></label>
            <label>Repeats<select name="recurrence"><option value="monthly">Every month</option><option value="once">One time only</option></select></label>
            <label id="ess-day-wrap">Due day each month<input name="day" type="number" min="1" max="31" step="1" value="15"></label>
            <label id="ess-date-wrap" hidden>One-time due date<input name="date" type="date"></label>
            <div class="ess-form-actions"><button class="ess-primary" type="submit" id="ess-save-bill">Add bill</button><button type="button" id="ess-cancel-edit" hidden>Cancel editing</button></div>
          </form>
        </div>
      </div>
      <div class="ess-box"><div class="ess-box-head"><div><h3>Bills for this month</h3><p>Marking a bill paid will not change your transaction records or cash balance.</p></div><button type="button" class="ess-secondary" id="ess-example-bills">Load example bills</button></div><div id="ess-bill-list" class="ess-bill-list"></div></div>
    </section>
    <section id="ess-savings-page" class="ess-page" hidden>
      <div class="ess-hero"><div><span class="ess-kicker">PERSONALIZED SAVINGS GUIDE</span><h2>Small changes. Real momentum.</h2><p>Simple, explainable suggestions calculated from the fictional transactions and goals you've recorded.</p></div><span class="ess-demo-chip">Rules-based · No AI service</span></div>
      <div class="ess-figures"><div><small>Monthly recorded income</small><strong id="ess-save-income">—</strong></div><div><small>Monthly spending</small><strong id="ess-save-spent">—</strong></div><div><small>Money left this month</small><strong id="ess-save-buffer">—</strong></div></div>
      <div class="ess-box"><div class="ess-box-head"><div><h3>Your next three smart moves</h3><p>Recommendations update as you change your demo entries.</p></div><button type="button" class="ess-secondary" data-go="transactions">Edit transactions</button></div><div id="ess-recommendations" class="ess-recommendations"></div></div>
      <div class="ess-cols"><div class="ess-box"><h3>Where your spending goes</h3><p class="ess-help">Based only on expenses entered for the selected month.</p><div id="ess-categories"></div></div><div class="ess-box"><h3>Your savings goals</h3><p class="ess-help">Suggested monthly contribution to reach each target in 12 months.</p><div id="ess-goals"></div><button type="button" class="ess-secondary" data-go="goals">Manage goals</button></div></div>
      <p class="ess-disclaimer">Suggestions are educational estimates, not guaranteed savings. This demo does not monitor bank accounts or execute transfers.</p>
    </section>
    <section id="ess-setup-page" class="ess-page" hidden>
      <div class="ess-hero"><div><span class="ess-kicker">GET STARTED · THREE SIMPLE STEPS</span><h2>Build your first money dashboard.</h2><p>Explore the app with pretend finances. These examples will replace existing demo entries only if you confirm.</p></div><span class="ess-demo-chip">Demo figures only</span></div>
      <div class="ess-box ess-wizard">
        <div class="ess-steps"><span data-step-indicator="0">1 · Income</span><span data-step-indicator="1">2 · Expenses</span><span data-step-indicator="2">3 · Goal</span></div>
        <form id="ess-onboarding-form">
          <div class="ess-step" data-step="0"><h3>How much could your fictional household earn per month?</h3><p>Start with a pretend paycheck to explore your cash-flow dashboard.</p><label>Example monthly take-home pay ($)<input name="income" type="number" min="1" max="1000000" step=".01" value="5200" required></label></div>
          <div class="ess-step" data-step="1" hidden><h3>What might you spend each month?</h3><p>We'll add these as fictional expenses and create initial budget limits.</p><div class="ess-step-grid"><label>Housing ($)<input name="housing" type="number" min="0" max="1000000" step=".01" value="1450" required></label><label>Groceries ($)<input name="food" type="number" min="0" max="1000000" step=".01" value="420" required></label><label>Transportation ($)<input name="transport" type="number" min="0" max="1000000" step=".01" value="380" required></label><label>Utilities ($)<input name="utilities" type="number" min="0" max="1000000" step=".01" value="150" required></label></div></div>
          <div class="ess-step" data-step="2" hidden><h3>Choose something worth saving for.</h3><p>Watch progress grow as you update your fictional savings goal.</p><label>Goal name<input name="goal" type="text" maxlength="60" value="Emergency fund" placeholder="Emergency fund" required></label><label>Goal amount ($)<input name="target" type="number" min="1" max="100000000" step=".01" value="10000" required></label><div class="ess-box" id="ess-setup-review" role="status" aria-live="polite"></div><div class="ess-setup-warning" id="ess-setup-warning">Finishing will replace the existing demo dataset in this browser—including transactions, goals, and bills. Export a backup first if you'd like to keep the current entries.</div></div>
          <p id="ess-setup-status" role="status" aria-live="polite" hidden></p><div class="ess-wizard-actions"><button type="button" class="ess-secondary" id="ess-back">Back</button><button type="button" class="ess-primary" id="ess-next">Continue</button><button type="submit" class="ess-primary" id="ess-finish" hidden>Build my demo dashboard</button></div>
        </form>
      </div>
    </section>`;
  $("#metrics").before(root);
  const banner=document.createElement("div");banner.className="ess-welcome overview-only";
  banner.innerHTML='<div><strong>New here? Set up Money Reboot in 3 steps.</strong><span>Try a guided, fictional starter budget in under a minute.</span></div><div><button type="button" id="ess-welcome-start">Get started</button><button type="button" id="ess-welcome-dismiss" aria-label="Dismiss setup suggestion">Not now</button></div>';
  $("#metrics").before(banner);
  const onboardingDismissed=()=>{try{return localStorage.getItem("mr-essentials-setup-dismissed")==="1";}catch(e){return false}};
  function updateBanner(){banner.hidden=onboardingDismissed();}
  updateBanner();
  $("#ess-welcome-start").addEventListener("click",()=>open("setup"));
  $("#ess-welcome-dismiss").addEventListener("click",()=>{try{localStorage.setItem("mr-essentials-setup-dismissed","1")}catch(e){}updateBanner()});
  const oldView=window.view;let active="";
  const navFor={bills:billNav,savings:savingsNav,setup:setupNav};
  const pageTitles={bills:["Bills Calendar","Plan your upcoming bills, one month at a time."],savings:["Savings Coach","See exactly where small changes could help."],setup:["Let's get you started","Build a demo budget step by step."]};
  function open(name){
    if(!navFor[name])return;
    oldView("all",firstNav);
    active=name;
    root.hidden=false;
    $$(".ess-page",root).forEach(section=>section.hidden=section.id!==`ess-${name}-page`);
    $(".split").style.display="none";
    $("#metrics").classList.add("hidden");
    $$(".overview-only").forEach(el=>el.classList.add("hidden"));
    $$("#nav button").forEach(btn=>{const yes=btn===navFor[name];btn.classList.toggle("active",yes);btn.setAttribute("aria-current",yes?"page":"false");});
    $("main > h1").textContent=pageTitles[name][0];
    const period=$("main > p.muted");if(period.firstChild?.nodeType===Node.TEXT_NODE)period.firstChild.textContent=pageTitles[name][1]+" ";
    if(name==="bills")renderBills();
    if(name==="savings")renderSavings();
    if(name==="setup")renderStep();
    window.scrollTo({top:0,behavior:"smooth"});
  }
  billNav.addEventListener("click",()=>open("bills"));
  savingsNav.addEventListener("click",()=>open("savings"));
  setupNav.addEventListener("click",()=>open("setup"));
  window.view=function(id,btn){
    if(navFor[id]){open(id);return;}
    active="";root.hidden=true;
    $(".split").style.removeProperty("display");
    const out=oldView(id,btn);
    updateBanner();
    return out;
  };
  root.addEventListener("click",event=>{
    const btn=event.target.closest("[data-go]");if(!btn)return;
    const id=btn.dataset.go;
    const target=$$("#nav button").find(b=>b.getAttribute("onclick")?.includes(`'${id}'`));
    window.view(id,target);
  });
  $("#month")?.addEventListener("change",()=>{if(active==="bills")renderBills();if(active==="savings")renderSavings()});
  const prevRender=window.render;
  window.render=function(...args){ensureBills();const out=prevRender(...args);if(active==="bills")renderBills();if(active==="savings")renderSavings();return out;};
  let editingId=null,highlightDay=null;
  const billForm=$("#ess-bill-form");
  const dueFor=(bill,m)=>{
    if(bill.recurrence==="once")return bill.date?.startsWith(m)?bill.date:null;
    return fullDate(m,bill.day);
  };
  const paidKey=(bill,m)=>`${bill.id}@${m}`;
  function billOccurrences(m){
    ensureBills();
    return data.bills.filter(b=>b&&typeof b.name==="string"&&n(b.amount)>0).map(b=>({...b,due:dueFor(b,m)})).filter(b=>b.due).sort((a,b)=>a.due.localeCompare(b.due)||a.name.localeCompare(b.name));
  }
  function renderBills(){
    const m=selectedMonth(), bills=billOccurrences(m);
    $("#ess-total").textContent=fmt(bills.reduce((s,b)=>s+n(b.amount),0));
    const unpaid=bills.filter(b=>!data.billPaid[paidKey(b,m)]);
    $("#ess-unpaid").textContent=fmt(unpaid.reduce((s,b)=>s+n(b.amount),0));
    $("#ess-count").textContent=String(unpaid.length);
    $("#ess-calendar-month").textContent=new Date(Number(m.slice(0,4)),Number(m.slice(5))-1,1).toLocaleString("en-US",{month:"long",year:"numeric"});
    const [year,mon]=m.split("-").map(Number);const first=new Date(year,mon-1,1).getDay(),days=new Date(year,mon,0).getDate();
    const dayNames=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
    const byDay={};for(const bill of bills){const day=Number(bill.due.slice(-2));(byDay[day]??=[]).push(bill);}
    let cells=dayNames.map(d=>`<span class="ess-cal-label">${d}</span>`).join("");
    for(let i=0;i<first;i++)cells+='<span class="ess-cal-blank" aria-hidden="true"></span>';
    for(let d=1;d<=days;d++){
      const matches=byDay[d]||[];
      const paid=matches.length&&matches.every(b=>data.billPaid[paidKey(b,m)]);
      const pending=matches.some(b=>!data.billPaid[paidKey(b,m)]);
      const highlight=highlightDay===d;
      cells+=`<button type="button" data-day="${d}" class="ess-cal-day ${matches.length?"has-bills":""} ${paid?"all-paid":""} ${highlight?"selected":""}" aria-pressed="${highlight}" aria-label="${esc(m)} day ${d}; ${matches.length} bill${matches.length===1?"":"s"}"><span>${d}</span>${matches.length?`<small>${matches.length} bill${matches.length===1?"":"s"}</small><i class="${pending?"due":"paid"}"></i>`:""}</button>`;
    }
    $("#ess-calendar").innerHTML=cells;
    $("#ess-bill-list").innerHTML=bills.length?bills.map(b=>{
      const paid=!!data.billPaid[paidKey(b,m)],day=Number(b.due.slice(-2));
      return `<div class="ess-bill-row ${paid?"is-paid":""} ${highlightDay===day?"is-highlighted":""}"><div class="ess-bill-date"><strong>${day}</strong><small>${new Date(year,mon-1,day).toLocaleDateString("en-US",{weekday:"short"})}</small></div><div class="ess-bill-info"><strong>${esc(b.name)}</strong><small>${b.recurrence==="monthly"?"Repeats monthly":"One-time"} · ${paid?"Marked paid":"Not marked paid"}</small></div><div class="ess-bill-amount">${fmt(n(b.amount))}</div><div class="ess-bill-actions"><button type="button" class="${paid?"ess-secondary":"ess-primary"}" data-paid="${esc(b.id)}">${paid?"Undo paid":"Mark paid"}</button><button type="button" class="ess-secondary" data-edit="${esc(b.id)}">Edit</button><button type="button" class="ess-secondary" data-delete="${esc(b.id)}">Remove</button></div></div>`;
    }).join(""):'<div class="ess-empty">Nothing due in this month yet. Add a fictional bill using the form above.</div>';
    const oldDate=billForm.elements.date; if(!oldDate.value)oldDate.value=`${m}-15`;
  }
  $("#ess-calendar").addEventListener("click",event=>{
    const btn=event.target.closest("[data-day]");if(!btn)return;
    const day=Number(btn.dataset.day);
    highlightDay=highlightDay===day?null:day;
    renderBills();
  });
  $("#ess-bill-list").addEventListener("click",event=>{
    const btn=event.target.closest("button");if(!btn)return;
    const m=selectedMonth(),id=btn.dataset.paid||btn.dataset.edit||btn.dataset.delete;
    if(!id)return;
    ensureBills();const match=data.bills.find(b=>b.id===id);if(!match)return;
    if(btn.dataset.paid){
      const key=paidKey(match,m);data.billPaid[key]=!data.billPaid[key];save();
    }else if(btn.dataset.edit){
      editingId=id;billForm.elements.name.value=match.name;billForm.elements.amount.value=match.amount;
      billForm.elements.recurrence.value=match.recurrence;
      billForm.elements.day.value=match.day||15;billForm.elements.date.value=match.date||`${m}-15`;
      toggleRecurrence();$("#ess-bill-form-title").textContent="Edit bill";$("#ess-save-bill").textContent="Save changes";$("#ess-cancel-edit").hidden=false;
      billForm.scrollIntoView({behavior:"smooth",block:"center"});billForm.elements.name.focus();
    }else if(btn.dataset.delete){
      if(!confirm(`Remove the fictional bill "${match.name}" and its paid markers?`))return;
      data.bills=data.bills.filter(b=>b.id!==id);
      for(const key of Object.keys(data.billPaid))if(key.startsWith(id+"@"))delete data.billPaid[key];
      if(editingId===id)resetBillForm();save();
    }
  });
  function toggleRecurrence(){
    const isOnce=billForm.elements.recurrence.value==="once";
    $("#ess-day-wrap").hidden=isOnce;$("#ess-date-wrap").hidden=!isOnce;
    billForm.elements.day.required=!isOnce;billForm.elements.date.required=isOnce;
  }
  billForm.elements.recurrence.addEventListener("change",toggleRecurrence);
  function resetBillForm(){
    editingId=null;billForm.reset();billForm.elements.day.value=15;billForm.elements.date.value=`${selectedMonth()}-15`;
    toggleRecurrence();$("#ess-bill-form-title").textContent="Add a bill";$("#ess-save-bill").textContent="Add bill";$("#ess-cancel-edit").hidden=true;
  }
  $("#ess-cancel-edit").addEventListener("click",resetBillForm);
  billForm.addEventListener("submit",event=>{
    event.preventDefault();
    if(!billForm.reportValidity())return;
    const fields=billForm.elements;
    const name=fields.name.value.trim(),amount=Number(fields.amount.value),recurrence=fields.recurrence.value,day=Number(fields.day.value);
    const date=fields.date.value;
    if(!name||name.length>80||!(amount>0&&amount<=10000000)||(recurrence==="monthly"&&(!Number.isInteger(day)||day<1||day>31))||(recurrence==="once"&&!validDate(date))){alert("Enter a valid name, amount, and due date.");return;}
    ensureBills();
    const bill={id:editingId||"bill-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,9),name,amount,recurrence,day:recurrence==="monthly"?day:1,date:recurrence==="once"?date:null};
    if(editingId){const i=data.bills.findIndex(b=>b.id===editingId);if(i>=0)data.bills[i]=bill;}
    else data.bills.push(bill);
    resetBillForm();save();
  });
  $("#ess-example-bills").addEventListener("click",()=>{
    if(!confirm("Add three fictional sample bills to your calendar? Existing bills will stay."))return;
    const defaults=[["Rent (sample)",1450,1],["Internet (sample)",75,12],["Electricity (sample)",120,20]];
    ensureBills();
    for(const [name,amount,day] of defaults)data.bills.push({id:"bill-"+Date.now().toString(36)+Math.random().toString(36).slice(2,9),name,amount,recurrence:"monthly",day,date:null});
    save();
  });
  toggleRecurrence();

  function renderSavings(){
    const m=selectedMonth();
    const tx=(Array.isArray(data.tx)?data.tx:[]).filter(x=>String(x.date||"").startsWith(m));
    const income=tx.filter(x=>x.type==="Income").reduce((s,x)=>s+n(x.amount),0);
    const spend=tx.filter(x=>x.type==="Expense").reduce((s,x)=>s+n(x.amount),0);
    const diff=income-spend;
    $("#ess-save-income").textContent=fmt(income);$("#ess-save-spent").textContent=fmt(spend);
    $("#ess-save-buffer").textContent=fmt(diff);
    $("#ess-save-buffer").classList.toggle("ess-danger",diff<0);
    const expenses=tx.filter(x=>x.type==="Expense");
    const cat={};for(const item of expenses)cat[item.category||"Other"]=(cat[item.category||"Other"]||0)+n(item.amount);
    const categories=Object.entries(cat).sort((a,b)=>b[1]-a[1]);
    const suggestions=[];
    if(!tx.length){
      suggestions.push({title:"Record a sample paycheck and a few expenses",amount:"Start here",detail:"Once you enter fictional transactions, we'll calculate specific actions from them.",go:"transactions",cta:"Add transactions"});
    } else {
      if(income<=0)suggestions.push({title:"Add a sample income transaction",amount:"Needs income",detail:"Without income, we can't calculate your leftover monthly money.",go:"transactions",cta:"Record income"});
      if(income>0&&diff>0) {
        const target=Math.floor(Math.min(diff*.2,diff)/5)*5;
        if(target>=5)suggestions.push({title:"Turn some leftover cash into a savings habit",amount:`${fmt(target)}/month`,detail:`You recorded ${fmt(diff)} left over. Setting aside 20% of it would be roughly ${fmt(target)} monthly, or ${fmt(target*12)} in one year.`,go:"goals",cta:"See savings goals"});
      } else if(income>0&&diff<0){
        suggestions.push({title:"Close your monthly gap first",amount:fmt(-diff),detail:`Recorded spending exceeds income by ${fmt(-diff)}. Consider lowering expenses or increasing income before setting a new savings target.`,go:"budgets",cta:"Review budgets"});
      }
      const candidate=categories.find(([name,value])=>name!=="Housing"&&value>=50)||categories.find(([name,value])=>value>=50);
      if(candidate){const [name,value]=candidate,cut=Math.round(value*.1*100)/100;
        suggestions.push({title:`Try trimming ${name.toLowerCase()} by 10%`,amount:`${fmt(cut)}/month`,detail:`You recorded ${fmt(value)} of ${name.toLowerCase()} spending. Reducing that category by 10% would free up ${fmt(cut*12)} over 12 similar months.`,go:"transactions",cta:"Review spending"});
      }
      const subscriptions=(Array.isArray(data.sub)?data.sub:[]).filter(x=>n(x.amount)>0);
      if(subscriptions.length){
        const largest=subscriptions.slice().sort((a,b)=>n(b.amount)-n(a.amount))[0];
        suggestions.push({title:"Review your largest subscription",amount:`${fmt(n(largest.amount))}/month`,detail:`Your tracked "${largest.name}" subscription costs ${fmt(n(largest.amount)*12)} per year. If you no longer use it, canceling it could avoid that future cost.`,go:"subs",cta:"Review subscriptions"});
      }
      const budget=data.budget?.[m]||{};
      const over=Object.entries(budget).map(([name,limit])=>({name,over:(cat[name]||0)-n(limit)})).filter(x=>x.over>0.005);
      if(over.length){const total=over.reduce((s,x)=>s+x.over,0);suggestions.push({title:"Bring overspent budgets back into balance",amount:fmt(total),detail:`You're over your recorded category limits by ${fmt(total)} in total this month. Review your budget before adding new commitments.`,go:"budgets",cta:"View budgets"});}
    }
    while(suggestions.length<3){
      const pool=[
        {title:"Pick one achievable savings target",amount:"Start small",detail:"A clear goal can make saving feel more manageable. Set a fictional target amount and track progress.",go:"goals",cta:"Add a goal"},
        {title:"Create category spending limits",amount:"Plan ahead",detail:"Budgets help flag categories that need attention before the month is over.",go:"budgets",cta:"Set budgets"},
        {title:"Check for upcoming bills",amount:"Avoid surprises",detail:"Enter your fictional recurring bills on the calendar to see what's due.",go:"bills",cta:"Open calendar"}
      ];
      const x=pool.find(x=>!suggestions.some(y=>y.title===x.title))||pool[0];suggestions.push(x);
    }
    $("#ess-recommendations").innerHTML=suggestions.slice(0,3).map((s,i)=>`<article class="ess-tip"><div class="ess-tip-num">${i+1}</div><div><h4>${esc(s.title)}</h4><p>${esc(s.detail)}</p><button type="button" data-go="${esc(s.go)}">${esc(s.cta)}</button></div><strong>${esc(s.amount)}</strong></article>`).join("");
    $("#ess-categories").innerHTML=categories.length?categories.slice(0,7).map(([catName,value])=>`<div class="ess-category"><div><strong>${esc(catName)}</strong><span>${fmt(value)}</span></div><div class="ess-bar"><i style="width:${Math.min(100,value/Math.max(1,spend)*100)}%"></i></div></div>`).join(""):'<div class="ess-empty">No expenses recorded for this month.</div>';
    const goals=Array.isArray(data.goal)?data.goal:[];
    $("#ess-goals").innerHTML=goals.length?goals.slice(0,7).map(goal=>{
      const remaining=Math.max(0,n(goal.target)-n(goal.saved));
      return `<div class="ess-goal"><strong>${esc(goal.name)}</strong><span>${fmt(n(goal.saved))} saved of ${fmt(n(goal.target))}</span><p>${remaining>.005?`To reach it in 12 months, aim for <b>${fmt(remaining/12)} per month</b>.`:"You have reached this goal!"}</p></div>`;
    }).join(""):'<div class="ess-empty">No savings goals yet. Add one to see your suggested monthly target.</div>';
  }
  let step=0;
  const setup=$("#ess-onboarding-form"),steps=$$(".ess-step"),indicators=$$("[data-step-indicator]");
  function demoSetupBlocked(){return !!(window.moneyRebootCloud?.isActive?.() || window.moneyRebootRecoveryPending?.());}
  function setupStatus(message){const el=$("#ess-setup-status");el.textContent=message;el.hidden=!message;}
  function reviewSetup(){const f=setup.elements;const expenses=["housing","food","transport","utilities"].reduce((sum,key)=>sum+Math.round(n(f[key].value)*100),0)/100;const remaining=(Math.round(n(f.income.value)*100)-Math.round(expenses*100))/100;$("#ess-setup-review").textContent=`Example income: ${fmt(n(f.income.value))} · Listed expenses: ${fmt(expenses)} · ${remaining<0?"Shortfall":"Unassigned after listed expenses"}: ${fmt(Math.abs(remaining))}. Other expenses may not be listed.`;}
  function renderStep(){
    steps.forEach((pane,i)=>pane.hidden=i!==step);
    indicators.forEach((badge,i)=>{badge.classList.toggle("current",i===step);badge.classList.toggle("completed",i<step)});
    $("#ess-back").hidden=step===0;$("#ess-next").hidden=step===2;$("#ess-finish").hidden=step!==2;
    const blocked=demoSetupBlocked();$("#ess-finish").disabled=blocked;
    setupStatus(blocked?"Starter setup is available only in the local demo. Return to the local demo or finish account recovery before creating sample data.":"");
    if(step===2)reviewSetup();
  }
  function stepValid(){
    const current=steps[step];
    return $$("input",current).every(input=>input.reportValidity());
  }
  $("#ess-next").addEventListener("click",()=>{if(stepValid()&&step<2){step++;renderStep();}});
  $("#ess-back").addEventListener("click",()=>{if(step>0){step--;renderStep();}});
  setup.addEventListener("submit",event=>{
    event.preventDefault();
    if(demoSetupBlocked()){setupStatus("Starter setup cannot replace a private plan or run during recovery. Switch to the local demo first.");return;}
    if(step!==2)return;
    const invalid=steps.findIndex(pane=>$$("input",pane).some(input=>!input.checkValidity()));
    if(invalid>=0){step=invalid;renderStep();stepValid();return;}
    const f=setup.elements,month=selectedMonth();
    const income=n(f.income.value),housing=n(f.housing.value),food=n(f.food.value),transport=n(f.transport.value),utilities=n(f.utilities.value),target=n(f.target.value),goal=f.goal.value.trim();
    if(!income||!target||!goal||goal.length>60||![housing,food,transport,utilities].every(Number.isFinite)){alert("Please enter valid fictional amounts and a savings goal.");return;}
    if(!confirm("Replace all current browser demo data with this fictional starter setup? Export a backup first if you'd like to keep your existing entries."))return;
    if(demoSetupBlocked())return;
    data=blank();data.tx=[{date:`${month}-01`,name:"Sample monthly paycheck",amount:income,type:"Income",category:"Other"}];
    for(const [label,amount,category] of [["Sample rent / housing",housing,"Housing"],["Sample groceries",food,"Food"],["Sample transportation",transport,"Transport"],["Sample utilities",utilities,"Utilities"]]){
      if(amount>0)data.tx.push({date:`${month}-01`,name:label,amount,type:"Expense",category});
    }
    data.goal=[{name:goal,target,saved:0}];
    data.budget[month]={Housing:Math.ceil(housing*1.1),Food:Math.ceil(food*1.1),Transport:Math.ceil(transport*1.1),Utilities:Math.ceil(utilities*1.1)};
    data.bills=[];data.billPaid={};
    if(housing>0)data.bills.push({id:"setup-rent-"+Date.now(),name:"Sample housing bill",amount:housing,recurrence:"monthly",day:1,date:null});
    if(utilities>0)data.bills.push({id:"setup-utilities-"+Date.now(),name:"Sample utilities",amount:utilities,recurrence:"monthly",day:15,date:null});
    try{localStorage.setItem("mr-essentials-setup-dismissed","1")}catch(e){}
    save();updateBanner();step=0;renderStep();window.view("all",firstNav);
  });
  renderStep();
  updateBanner();
})();
