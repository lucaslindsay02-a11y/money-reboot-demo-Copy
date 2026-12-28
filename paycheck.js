
(()=>{
  "use strict";
  const $=(selector,root=document)=>root.querySelector(selector);
  const $$=(selector,root=document)=>Array.from(root.querySelectorAll(selector));
  if(!$("#nav")||!$("#metrics")||!$("#month")||typeof window.view!=="function"||typeof data==="undefined")return;
  const fmt=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n)||0);
  const amount=n=>Number.isFinite(Number(n))?Math.max(0,Number(n)):0;
  const round=n=>Math.round(n*100)/100;
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const dateOK=s=>{
    if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
    const [y,m,d]=s.split("-").map(Number);
    return y>=1900&&y<=2200&&m>=1&&m<=12&&d>=1&&d<=new Date(y,m,0).getDate();
  };
  const localDate=()=>{
    const d=new Date();
    return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  };
  const shiftDate=(s,days)=>{
    const [y,m,d]=s.split("-").map(Number),dt=new Date(y,m-1,d+days);
    return dt.getFullYear()+"-"+String(dt.getMonth()+1).padStart(2,"0")+"-"+String(dt.getDate()).padStart(2,"0");
  };
  const yearMonth=date=>date.slice(0,7);
  const dueDay=(ym,day)=>{
    const [y,m]=ym.split("-").map(Number),last=new Date(y,m,0).getDate();
    return ym+"-"+String(Math.min(last,Math.max(1,Math.floor(amount(day))||1))).padStart(2,"0");
  };
  const monthWalk=(from,to)=>{
    const dates=[],[sy,sm]=from.slice(0,7).split("-").map(Number),[ey,em]=to.slice(0,7).split("-").map(Number);
    for(let y=sy,m=sm;(y<ey||y===ey&&m<=em)&&dates.length<4;){
      dates.push(y+"-"+String(m).padStart(2,"0"));
      if(++m===13){y++;m=1;}
    }
    return dates;
  };
  function billsBetween(from,to){
    if(!dateOK(from)||!dateOK(to)||from>=to)return [];
    const months=monthWalk(from,to),paid=data.billPaid&&typeof data.billPaid==="object"?data.billPaid:{};
    const result=[];
    const bills=Array.isArray(data.bills)?data.bills:[];
    for(const b of bills){
      if(!b||typeof b.name!=="string"||amount(b.amount)<=0)continue;
      for(const ym of months){
        const date=b.recurrence==="monthly"?dueDay(ym,b.day):b.recurrence==="once"&&dateOK(b.date)&&yearMonth(b.date)===ym?b.date:null;
        if(!date||date<from||date>=to||paid[String(b.id)+"@"+ym])continue;
        result.push({id:b.id,name:b.name,amount:round(amount(b.amount)),date});
      }
    }
    return result.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name));
  }
  if(!Array.isArray(data.paycheckPlans))data.paycheckPlans=[];
  const nav=$("#nav"),first=$("#nav button");
  const navButton=document.createElement("button");
  navButton.type="button";
  navButton.className="mr-paycheck-tab";
  navButton.textContent="↳ Paycheck Planner";
  navButton.setAttribute("aria-label","Paycheck Planner");
  const goals=$$("#nav button").find(b=>String(b.getAttribute("onclick")||"").includes("'goals'"));
  if(goals)goals.after(navButton);else nav.append(navButton);
  const page=document.createElement("div");
  page.id="mr-paycheck";
  page.className="mr-paycheck-root";
  page.hidden=true;
  page.innerHTML=`
   <section class="mr-paycheck-head">
     <div><small class="mr-paycheck-kicker">PAYCHECK PLANNER · SIMPLE MONEY DECISIONS</small><h2>Give your next paycheck a job.</h2><p>See what's due before payday comes around again. Then decide how to allocate the rest—without moving any money.</p></div>
     <span class="mr-paycheck-demo">Planner · No transfers</span>
   </section>
   <div class="mr-paycheck-columns">
    <section class="mr-paycheck-panel">
      <div class="mr-paycheck-section-header"><span class="mr-paycheck-step">1</span><div><h3>Start with your paycheck</h3><p>These are editable example values, not information from your bank.</p></div></div>
      <div class="mr-paycheck-fields">
       <label>Paycheck amount ($)<input id="mrp-pay" type="number" min=".01" max="100000000" step=".01" value="2000" inputmode="decimal"></label>
       <label>Paycheck date<input id="mrp-date" type="date"></label>
       <label>Next paycheck date<input id="mrp-next" type="date"></label>
      </div>
      <p id="mrp-date-error" class="mrp-error" role="alert" hidden></p>
    </section>
    <section class="mr-paycheck-panel">
      <div class="mr-paycheck-section-header"><span class="mr-paycheck-step">2</span><div><h3>Bills to cover first</h3><p>Unpaid bills scheduled between these paychecks.</p></div></div>
      <div id="mrp-bills" class="mrp-bills"></div>
      <div class="mrp-sum"><span>Unpaid bills to plan for</span><strong id="mrp-bills-total">—</strong></div>
      <p class="mrp-fine">These come from your Bills Calendar. A bill marked paid is excluded; bills aren't deducted from Transactions here.</p>
      <button type="button" class="mrp-link" id="mrp-open-bills">Edit Bills Calendar</button>
    </section>
   </div>
   <div class="mr-paycheck-columns">
    <section class="mr-paycheck-panel">
      <div class="mr-paycheck-section-header"><span class="mr-paycheck-step">3</span><div><h3>Decide what happens next</h3><p>Adjust these three amounts yourself. We won't recommend a split without knowing your circumstances.</p></div></div>
      <div class="mr-paycheck-fields">
       <label>Everyday spending ($)<input id="mrp-spend" type="number" min="0" max="100000000" step=".01" value="0" inputmode="decimal"></label>
       <label>Savings ($)<input id="mrp-save" type="number" min="0" max="100000000" step=".01" value="0" inputmode="decimal"></label>
       <label>Extra debt payments ($)<input id="mrp-debt" type="number" min="0" max="100000000" step=".01" value="0" inputmode="decimal"></label>
      </div>
      <div class="mrp-actions-row"><button type="button" class="mrp-button-secondary" id="mrp-example">Try an example split</button><button type="button" class="mrp-button-secondary" id="mrp-clear">Clear allocations</button></div>
      <p class="mrp-fine">Example splits are hypothetical, not personal financial advice. No payments or savings transfers occur.</p>
    </section>
    <section class="mr-paycheck-panel mrp-result-panel">
      <div class="mr-paycheck-section-header"><span class="mr-paycheck-step">4</span><div><h3>Your plan at a glance</h3><p>Every dollar gets counted once.</p></div></div>
      <div class="mrp-balance">
        <small id="mrp-balance-label">Unassigned money</small>
        <strong id="mrp-unassigned">$0.00</strong>
        <p id="mrp-plain-result" aria-live="polite"></p>
      </div>
      <div class="mrp-meter" id="mrp-meter" aria-label="Paycheck allocation diagram"></div>
      <div id="mrp-breakdown" class="mrp-breakdown"></div>
      <div id="mrp-shortfall" class="mrp-shortfall" hidden></div>
      <div class="mrp-actions-row"><button type="button" id="mrp-save-plan" class="mrp-button-primary">Save this plan</button><button type="button" id="mrp-copy" class="mrp-button-secondary">Copy summary</button></div>
      <p class="mrp-fine">This is a hypothetical allocation—not a safe-to-spend balance or a bank-account forecast.</p>
    </section>
   </div>
   <details class="mr-paycheck-history"><summary>Previously saved plans <span id="mrp-history-count"></span></summary><div id="mrp-history"></div></details>
   <div id="mrp-status" role="status" aria-live="polite" class="mrp-status"></div>`;
  $("#metrics").before(page);
  let onPage=false,lastResult=null;
  function text(id,value){const el=$(id);if(el)el.textContent=value;}
  function setInvalid(message){
    const node=$("#mrp-date-error");
    node.hidden=!message;node.textContent=message||"";
  }
  const fields=["mrp-pay","mrp-date","mrp-next","mrp-spend","mrp-save","mrp-debt"];
  function read(){
    const pay=Number($("#mrp-pay").value),from=$("#mrp-date").value,to=$("#mrp-next").value,
      spend=Number($("#mrp-spend").value),savings=Number($("#mrp-save").value),debt=Number($("#mrp-debt").value);
    if(![pay,spend,savings,debt].every(Number.isFinite)||pay<=0||pay>100000000||
      [spend,savings,debt].some(v=>v<0||v>100000000))return {error:"Enter a positive paycheck and nonnegative allocation amounts."};
    if([pay,spend,savings,debt].some(v=>Math.abs(v*100-Math.round(v*100))>0.000001))
      return {error:"Enter dollar amounts to the nearest cent (two decimal places)."};
    if(!dateOK(from)||!dateOK(to)||from>=to)return {error:"Choose a valid paycheck date and a later next-paycheck date."};
    const days=Math.round((Date.UTC(+to.slice(0,4),+to.slice(5,7)-1,+to.slice(8))-
      Date.UTC(+from.slice(0,4),+from.slice(5,7)-1,+from.slice(8)))/86400000);
    if(days>62)return {error:"Choose paychecks no more than 62 days apart to keep this plan easy to follow."};
    const bills=billsBetween(from,to),billTotal=round(bills.reduce((a,b)=>a+b.amount,0));
    const total=round(billTotal+spend+savings+debt);
    const left=round(pay-total);
    return {pay:round(pay),from,to,spend:round(spend),savings:round(savings),debt:round(debt),billTotal,bills,left,total};
  }
  const segments=[
    ["Bills","billTotal","#25945e"],["Everyday","spend","#4bc999"],["Savings","savings","#8de4b6"],["Debt","debt","#d6b076"]
  ];
  function render(){
    const result=read(),valid=!result.error;
    lastResult=valid?result:null;
    setInvalid(result.error||"");
    $("#mrp-save-plan").disabled=!valid||(valid&&result.left<0);
    $("#mrp-copy").disabled=!valid;
    $("#mrp-example").disabled=!valid;
    if(!valid){
      text("#mrp-bills-total","—");
      text("#mrp-unassigned","—");
      text("#mrp-plain-result","Correct the values above to see your plan.");
      $("#mrp-bills").innerHTML='<div class="mrp-empty">Choose valid paycheck dates to see the bills in between.</div>';
      $("#mrp-breakdown").replaceChildren();
      $("#mrp-meter").replaceChildren();
      $("#mrp-shortfall").hidden=true;
      return;
    }
    const {pay,bills,billTotal,left,total}=result;
    text("#mrp-bills-total",fmt(billTotal));
    $("#mrp-bills").innerHTML=bills.length?bills.map(b=>`<div class="mrp-bill"><span><strong>${esc(b.name)}</strong><small>Due ${esc(b.date)}</small></span><b>${fmt(b.amount)}</b></div>`).join(""):
      '<div class="mrp-empty">No unmarked bills are due before the next payday. Add any missing bills to the calendar.</div>';
    const over=left<0;
    text("#mrp-balance-label",over?"Overallocated by":"Money not yet assigned");
    text("#mrp-unassigned",fmt(Math.abs(left)));
    $("#mrp-unassigned").classList.toggle("mrp-over",over);
    text("#mrp-plain-result",over?
      `You've planned ${fmt(total)} from a ${fmt(pay)} paycheck. Reduce your allocations by at least ${fmt(-left)} to bring the plan back into balance.`:
      `After the ${fmt(billTotal)} in listed bills and your other allocations, you still have ${fmt(left)} to assign or keep as a buffer.`);
    const themed=hex=>window.moneyRebootAccentColor?.(hex)||hex;
    const rows=[...segments.map(([label,key,color])=>({label,val:result[key],color:themed(color)})),{label:"Unassigned",val:Math.max(0,left),color:themed("#365c49")}];
    $("#mrp-breakdown").innerHTML=rows.map(r=>`<div class="mrp-row"><span class="mrp-dot" style="background:${r.color}"></span><span>${r.label}</span><strong>${fmt(r.val)}</strong></div>`).join("");
    const scale=Math.max(pay,total,.01);
    $("#mrp-meter").innerHTML=rows.map(r=>r.val>0?`<span style="width:${Math.max(0,Math.min(100,r.val/scale*100))}%;background:${r.color}" title="${esc(r.label)}: ${fmt(r.val)}"></span>`:"").join("");
    $("#mrp-shortfall").hidden=!over;
    text("#mrp-shortfall",over?`This plan exceeds the paycheck by ${fmt(-left)}. It is not ready to save as a balanced plan.`:"");
  }
  for(const key of fields)$("#"+key).addEventListener("input",render);
  function chooseExample(){
    if(!lastResult)return;
    const available=Math.max(0,lastResult.pay-lastResult.billTotal);
    const exampleSpending=round(available*.6);
    const exampleSavings=round(available*.2);
    const hasDebt=Array.isArray(data.debt)&&data.debt.some(d=>amount(d.balance)>0);
    const exampleDebt=hasDebt?round(available*.1):0;
    $("#mrp-spend").value=exampleSpending.toFixed(2);
    $("#mrp-save").value=exampleSavings.toFixed(2);
    $("#mrp-debt").value=exampleDebt.toFixed(2);
    render();
    text("#mrp-status","Illustrative split applied, with money left unassigned as a buffer. Adjust it to fit your circumstances.");
  }
  $("#mrp-example").addEventListener("click",chooseExample);
  $("#mrp-clear").addEventListener("click",()=>{
    for(const id of ["mrp-spend","mrp-save","mrp-debt"])$("#"+id).value="0";
    render();
    text("#mrp-status","Allocations cleared.");
  });
  function populate(plan){
    $("#mrp-pay").value=plan.pay;
    $("#mrp-date").value=plan.from;
    $("#mrp-next").value=plan.to;
    $("#mrp-spend").value=plan.spend;
    $("#mrp-save").value=plan.savings;
    $("#mrp-debt").value=plan.debt;
    render();
  }
  function savePlan(){
    const plan=read();
    if(plan.error)return;
    if(plan.left<0){text("#mrp-status","Reduce allocations until the plan is balanced before saving.");return;}
    if(!Array.isArray(data.paycheckPlans))data.paycheckPlans=[];
    const id=plan.from+"@"+plan.to;
    const previous=data.paycheckPlans.findIndex(p=>p&&p.id===id);
    const saved={id,pay:plan.pay,from:plan.from,to:plan.to,spend:plan.spend,savings:plan.savings,debt:plan.debt};
    if(previous>=0)data.paycheckPlans[previous]=saved;
    else data.paycheckPlans.push(saved);
    if(data.paycheckPlans.length>100)data.paycheckPlans=data.paycheckPlans.slice(-100);
    const persisted=save();
    text("#mrp-status",window.moneyRebootCloud?.betaState?.().sync?.auto?"Plan added. Check the save status before leaving.":window.moneyRebootCloud?.isActive()?"Plan added to unsaved cloud draft. Select Save to Cloud before leaving.":(persisted?"Demo plan saved locally. No money was moved.":"Plan is available this session, but browser storage failed. Export a JSON backup."));
  }
  $("#mrp-save-plan").addEventListener("click",savePlan);
  function renderHistory(){
    const entries=(Array.isArray(data.paycheckPlans)?data.paycheckPlans:[]).slice().reverse().slice(0,8);
    text("#mrp-history-count",`(${Array.isArray(data.paycheckPlans)?data.paycheckPlans.length:0})`);
    $("#mrp-history").innerHTML=entries.length?entries.map(p=>`<div class="mrp-history-item"><span><strong>${fmt(amount(p.pay))}</strong><small>${esc(p.from)} to ${esc(p.to)}</small></span><div><button type="button" data-load="${esc(p.id)}">Load</button><button type="button" data-delete="${esc(p.id)}">Delete</button></div></div>`).join(""):
      '<div class="mrp-empty">No saved plans yet. Saving a draft keeps it in this browser and includes it in JSON backups.</div>';
  }
  $("#mrp-history").addEventListener("click",event=>{
    const button=event.target.closest("button"),id=button?.dataset.load||button?.dataset.delete;
    if(!id)return;
    const existing=(data.paycheckPlans||[]).find(p=>p.id===id);
    if(!existing)return;
    if(button.dataset.load){populate(existing);text("#mrp-status","Saved plan loaded.");page.scrollIntoView({block:"start",behavior:"smooth"});}
    else{
      if(!window.confirm("Delete this saved paycheck plan?"))return;
      data.paycheckPlans=data.paycheckPlans.filter(p=>p.id!==id);
      save();
      text("#mrp-status","Saved plan deleted.");
    }
  });
  $("#mrp-copy").addEventListener("click",async()=>{
    if(!lastResult)return;
    const r=lastResult;
    const summary=`Money Reboot — Paycheck Plan\nPaycheck: ${fmt(r.pay)} (${r.from})\nNext paycheck: ${r.to}\nListed unpaid bills: ${fmt(r.billTotal)}\nEveryday spending: ${fmt(r.spend)}\nSavings: ${fmt(r.savings)}\nExtra debt payments: ${fmt(r.debt)}\nUnassigned: ${fmt(r.left)}\nIllustrative only. No money was transferred.`;
    try{
      if(!navigator.clipboard?.writeText)throw Error("Clipboard not supported");
      await navigator.clipboard.writeText(summary);
      text("#mrp-status","Plan summary copied.");
    }catch(_){
      text("#mrp-status","Clipboard copy unavailable in this browser. You can still save the plan above.");
    }
  });
  const oldView=window.view,firstNav=$("#nav button");
  function open(){
    oldView("all",firstNav);
    onPage=true;
    page.hidden=false;
    $(".split").style.display="none";
    $("#metrics").classList.add("hidden");
    $$(".overview-only").forEach(el=>el.classList.add("hidden"));
    $$("#nav button").forEach(button=>{
      const active=button===navButton;
      button.classList.toggle("active",active);
      button.setAttribute("aria-current",active?"page":"false");
    });
    const heading=$("main > h1"),period=$("main > p.muted");
    if(heading)heading.textContent="Paycheck Planner";
    if(period?.firstChild?.nodeType===Node.TEXT_NODE)period.firstChild.textContent="A clear, adjustable plan for your next paycheck. ";
    render();
    renderHistory();
    window.scrollTo({top:0,behavior:"smooth"});
  }
  navButton.addEventListener("click",open);
  window.view=function(id,btn){
    if(id==="paycheck"){open();return;}
    onPage=false;
    page.hidden=true;
    $(".split").style.removeProperty("display");
    return oldView(id,btn);
  };
  const closePaycheckForNavigation=event=>{
    const target=event.target.closest("button");
    if(!target||target===navButton)return;
    onPage=false;
    page.hidden=true;
    const split=$(".split");if(split)split.style.removeProperty("display");
  };
  nav.addEventListener("click",closePaycheckForNavigation,true);
  nav.querySelector(".pro-nav-button")?.addEventListener("click",closePaycheckForNavigation,true);
  const oldRender=window.render;
  window.render=function(...args){const out=oldRender(...args);if(onPage){render();renderHistory();}return out};
  $("#mrp-open-bills").addEventListener("click",()=>{
    const btn=$$("#nav button").find(b=>(b.textContent||"").includes("Bills Calendar"));
    if(btn)btn.click();
  });
  const start=localDate();
  $("#mrp-date").value=start;
  $("#mrp-next").value=shiftDate(start,14);
  render();
  renderHistory();
})();
