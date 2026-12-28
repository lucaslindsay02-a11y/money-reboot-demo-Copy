
(()=>{
"use strict";
const $=(s,root=document)=>root.querySelector(s);
const $$=(s,root=document)=>Array.from(root.querySelectorAll(s));
if(!$("#nav")||!$("#metrics")||!$("#month")||typeof window.view!=="function"||typeof data==="undefined")return;
const usd=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n)||0);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num=v=>{const n=Number(v);return Number.isFinite(n)?Math.max(0,n):0;};
const currentMonth=()=>$("#month").value||new Date().toISOString().slice(0,7);
const localDate=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
const mPrev=m=>{const [year,month]=m.split("-").map(Number);const d=new Date(year,month-2,1);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")};
const monthLabel=m=>{const [year,month]=m.split("-").map(Number);return new Date(year,month-1,1).toLocaleString("en-US",{month:"long",year:"numeric"})};
const txFor=m=>(Array.isArray(data.tx)?data.tx:[]).filter(t=>String(t.date||"").startsWith(m));
const ensure=()=>{if(!data.review||typeof data.review!=="object"||Array.isArray(data.review))data.review={}};
ensure();

const nav=$("#nav"),first=$("#nav button");
const reviewTab=document.createElement("button");
reviewTab.type="button";reviewTab.className="mr5-review-tab";reviewTab.textContent="▣ Monthly Review";reviewTab.setAttribute("aria-label","Monthly money review");
const pro=nav.querySelector(".pro-nav-button");
if(pro)pro.after(reviewTab);else if(first)first.after(reviewTab);else nav.append(reviewTab);

const review=document.createElement("div");review.id="mr5-review";review.className="mr5-review-root";review.hidden=true;
review.innerHTML=`
<div class="mr5-intro">
 <div><small class="mr5-eyebrow">YOUR TWO-MINUTE MONTHLY CHECK-IN</small><h2 id="mr5-review-title">Your monthly money review</h2><p id="mr5-review-summary">A straightforward picture of your recorded income and expenses.</p></div>
 <span class="mr5-chip">Monthly totals · Manual entries</span>
</div>
<div class="mr5-stats">
 <div><small>Income recorded</small><strong id="mr5-income">—</strong><span>Transactions marked Income</span></div>
 <div><small>Expenses recorded</small><strong id="mr5-expenses">—</strong><span>Transactions marked Expense</span></div>
 <div><small>Income minus expenses</small><strong id="mr5-difference">—</strong><span>Not a bank balance</span></div>
</div>
<div class="mr5-dual">
 <section class="mr5-panel">
  <div class="mr5-heading"><div><small class="mr5-eyebrow">WORTH A LOOK</small><h3>Spending alerts</h3><p>Only clear, explainable signals from your entries. No fraud detection.</p></div><span id="mr5-alert-count" class="mr5-count"></span></div>
  <div id="mr5-alerts" class="mr5-alerts" aria-live="polite"></div>
 </section>
 <section class="mr5-panel">
  <div class="mr5-heading"><div><small class="mr5-eyebrow">PROGRESS, NOT PERFECTION</small><h3>Finish your monthly check-in</h3><p>Three small actions help you stay on top of your plan.</p></div><span class="mr5-count" id="mr5-checked">0 / 3</span></div>
  <div id="mr5-checklist"></div>
  <p class="mr5-explainer">Checking these boxes only records that you've reviewed something. It does not pay bills or move money.</p>
 </section>
</div>
<div class="mr5-dual">
 <section class="mr5-panel">
  <div class="mr5-heading"><div><small class="mr5-eyebrow">MAKE THE NUMBERS MEAN SOMETHING</small><h3>Your month in plain English</h3></div></div>
  <p id="mr5-month-story" class="mr5-story"></p>
  <p id="mr5-previous" class="mr5-calm"></p>
 </section>
 <section class="mr5-panel">
  <div class="mr5-heading"><div><small class="mr5-eyebrow">NEXT STEP</small><h3>Keep it simple</h3></div></div>
  <div id="mr5-next-summary" class="mr5-next-summary"></div>
  <button id="mr5-next-btn" class="mr5-secondary" type="button">Open Savings Coach</button>
 </section>
</div>
<p class="mr5-disclaimer">This is an educational planning report based on manually entered transactions. Scheduled bills and subscriptions do not automatically appear as expenses, and goal balances do not move real money.</p>`;
$("#metrics").before(review);

const quick=document.createElement("button");quick.id="mr5-quick";quick.type="button";
quick.innerHTML='<span aria-hidden="true">＋</span> Add Expense';
quick.setAttribute("aria-label","Quickly add an expense transaction");
document.body.append(quick);

const dialog=document.createElement("dialog");dialog.id="mr5-expense-dialog";
dialog.innerHTML=`<form id="mr5-expense-form">
 <div class="mr5-dialog-head"><div><small class="mr5-eyebrow">FAST ENTRY</small><h2>Add an expense</h2><p>One entry, four details. No bank connection.</p></div><button type="button" id="mr5-close" aria-label="Close expense entry">×</button></div>
 <label for="mr5-amount">Amount ($)</label><input id="mr5-amount" name="amount" type="number" inputmode="decimal" min=".01" max="100000000" step=".01" placeholder="0.00" required>
 <label for="mr5-description">What was it for?</label><input id="mr5-description" name="description" maxlength="160" type="text" placeholder="e.g., Groceries at the market" autocomplete="off" required>
 <label for="mr5-category">Category</label><select id="mr5-category" name="category"><option>Food</option><option>Housing</option><option>Transport</option><option>Shopping</option><option>Entertainment</option><option>Utilities</option><option>Other</option></select>
 <label for="mr5-date">Date</label><input id="mr5-date" name="date" type="date" required>
 <p class="mr5-form-note">This adds a recorded expense, not a scheduled bill. It's saved in this browser's demo data.</p>
 <div class="mr5-form-buttons"><button type="button" class="mr5-secondary" id="mr5-cancel">Cancel</button><button type="submit" class="mr5-secondary" value="again" data-keep-open="1">Save & add another</button><button type="submit" class="mr5-primary" value="save">Save expense</button></div>
 </form>`;
document.body.append(dialog);
const toast=document.createElement("div");toast.id="mr5-toast";toast.setAttribute("role","status");toast.setAttribute("aria-live","polite");
document.body.append(toast);
let toastTimeout=null;
function notify(message){
 toast.textContent=message;toast.classList.add("shown");
 if(toastTimeout)clearTimeout(toastTimeout);
 toastTimeout=setTimeout(()=>toast.classList.remove("shown"),4000);
}
function dateForCurrentMonth(){
 const m=currentMonth(),now=localDate();
 return now.startsWith(m)?now:m+"-01";
}
function openQuick(){
 $("#mr5-date").value=dateForCurrentMonth();
 if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");
 $("#mr5-amount").focus();
}
function closeQuick(){
 if(typeof dialog.close==="function")dialog.close();else dialog.removeAttribute("open");
}
quick.addEventListener("click",openQuick);
$("#mr5-close").addEventListener("click",closeQuick);
$("#mr5-cancel").addEventListener("click",closeQuick);
$("#mr5-expense-form").addEventListener("submit",event=>{
 event.preventDefault();
 const form=event.currentTarget;
 if(!form.reportValidity())return;
 const value=Number($("#mr5-amount").value),name=$("#mr5-description").value.trim(),category=$("#mr5-category").value,date=$("#mr5-date").value;
 const safeDate=(()=>{if(!/^(\d{4})-(\d{2})-(\d{2})$/.test(date))return false;const [y,m,d]=date.split("-").map(Number);return y>=1900&&y<=2200&&m>=1&&m<=12&&d>=1&&d<=new Date(y,m,0).getDate()})();
 if(!Number.isFinite(value)||value<=0||value>100000000||!name||name.length>160||!safeDate){window.alert("Enter a valid amount, description, and date.");return;}
 const record={name,date,category,type:"Expense",amount:Math.round(value*100)/100};
 if(!Array.isArray(data.tx))data.tx=[];
 data.tx.push(record);
 if($("#month").value!==date.slice(0,7))$("#month").value=date.slice(0,7);
 const persisted=save();
 const more=event.submitter?.dataset.keepOpen==="1";
 // On phones the live save badge already confirms this action.
 if(document.documentElement.hasAttribute("data-pocket") && window.moneyRebootCloud?.betaState?.().sync?.auto){
  toast.classList.remove("shown");
  toast.textContent="Purchase added.";
 }else notify(window.moneyRebootCloud?.betaState?.().sync?.auto?"Purchase added. Check the save status before leaving.":window.moneyRebootCloud?.isActive()?`Expense added to cloud draft: ${name}. Select Save to Cloud to store it.`:(persisted?`Added ${usd(record.amount)} expense: ${name}`:"Expense added for this session, but browser storage failed. Export a backup."));
 if(more){$("#mr5-amount").value="";$("#mr5-description").value="";$("#mr5-amount").focus();}
 else{closeQuick();form.reset();}
});

let reviewActive=false,nextPage="savings";
const baseView=window.view;
function go(to){
 const navButtons=$$("#nav button");
 let button;
 if(to==="bills")button=navButtons.find(b=>(b.textContent||"").includes("Bills Calendar"));
 else if(to==="savings")button=navButtons.find(b=>(b.textContent||"").includes("Savings Coach"));
 else button=navButtons.find(b=>String(b.getAttribute("onclick")||"").includes("'"+to+"'"));
 if(button)button.click();else if(["transactions","budgets","goals","subs","flow"].includes(to))window.view(to);
}
function openReview(){
 baseView("all",first);
 reviewActive=true;
 review.hidden=false;
 $("#metrics").classList.add("hidden");
 $$(".overview-only").forEach(el=>el.classList.add("hidden"));
 const split=$(".split");if(split)split.style.display="none";
 $$("#nav button").forEach(b=>{const yes=b===reviewTab;b.classList.toggle("active",yes);b.setAttribute("aria-current",yes?"page":"false")});
 const h=$("main > h1");if(h)h.textContent="Monthly Review";
 const period=$("main > p.muted");if(period?.firstChild?.nodeType===Node.TEXT_NODE)period.firstChild.textContent="Understand the month, then choose what to do. ";
 renderReview();
 window.scrollTo({top:0,behavior:"smooth"});
}
reviewTab.addEventListener("click",openReview);
window.view=function(id,btn){
 if(id==="review"){openReview();return;}
 reviewActive=false;review.hidden=true;
 const split=$(".split");if(split)split.style.removeProperty("display");
 return baseView(id,btn);
};
// Pro, Bills Calendar, and Savings Coach have independent click handlers.
// A capture handler closes the Review before those handlers display their pages.
const closeReviewForNavigation=event=>{
 const button=event.target.closest("button");
 if(!button||button===reviewTab)return;
 reviewActive=false;review.hidden=true;
 const split=$(".split");if(split)split.style.removeProperty("display");
};
nav.addEventListener("click",closeReviewForNavigation,true);
// The Pro button is later moved into its own sidebar footer card.
nav.querySelector(".pro-nav-button")?.addEventListener("click",closeReviewForNavigation,true);
$("#mr5-next-btn").addEventListener("click",()=>go(nextPage));
$("#mr5-checklist").addEventListener("change",event=>{
 const box=event.target.closest("input[data-check]");
 if(!box)return;
 const m=currentMonth(),key=box.dataset.check;
 if(!["spending","bills","savings"].includes(key))return;
 ensure();
 if(!data.review[m]||typeof data.review[m]!=="object")data.review[m]={};
 data.review[m][key]=box.checked;
 save();
});
$("#mr5-checklist").addEventListener("click",event=>{
 const btn=event.target.closest("button[data-page]");
 if(btn)go(btn.dataset.page);
});
$("#mr5-alerts").addEventListener("click",event=>{
 const btn=event.target.closest("button[data-page]");
 if(btn)go(btn.dataset.page);
});
function alertItems({categories:exp, spending:sum, income},m){
 const budget=data.budget?.[m]||{};
 const alerts=[];
 for(const [cat,value] of Object.entries(budget)){
  const limit=num(value),spent=exp[cat]||0;
  // Compare whole cents so an exact 80% does not fall below the threshold.
  const usedCents=Math.round(spent*100),limitCents=Math.round(limit*100);
  if(usedCents>limitCents){
    alerts.push({kind:"high",title:`${cat}: ${usd(spent-limit)} over your limit`,detail:`You entered ${usd(spent)} of ${cat.toLowerCase()} spending against a ${usd(limit)} budget.`,page:"budgets",action:"Review budget"});
  }else if(limitCents>0&&usedCents*5>=limitCents*4){
    alerts.push({kind:"near",title:`${cat}: ${Math.round(spent/limit*100)}% of your budget used`,detail:`You have ${usd(limit-spent)} left within the ${usd(limit)} limit you set.`,page:"budgets",action:"View category"});
  }
 }
 const other=exp.Other||0;
 if(sum>0&&other>=75&&other/sum>=.3){
  alerts.push({kind:"note",title:"A large share is categorized as Other",detail:`${usd(other)} of ${usd(sum)} is in Other. Giving these expenses better categories could improve your reports.`,page:"transactions",action:"Review entries"});
 }
 if(income===0&&sum>0){
  alerts.unshift({kind:"high",title:"Income is missing for this month",detail:"Expenses are recorded, but no income is entered. Add a paycheck for a useful comparison.",page:"transactions",action:"Add income"});
 }
 alerts.sort((a,b)=>({high:0,near:1,note:2}[a.kind])-({high:0,near:1,note:2}[b.kind]));
 return alerts.slice(0,4);
}
function renderReview(){
 ensure();
 const m=currentMonth(),t=txFor(m),totals=window.moneyRebootBudget(t,m);
 const {income:inc, spending:out, remaining:difference}=totals, alerts=alertItems(totals,m);
 $("#mr5-review-title").textContent=monthLabel(m)+" money check-in";
 $("#mr5-review-summary").textContent="See what your entries tell you, then focus on one useful change.";
 $("#mr5-income").textContent=usd(inc);$("#mr5-expenses").textContent=usd(out);$("#mr5-difference").textContent=usd(difference);
 $("#mr5-difference").classList.toggle("mr5-negative",difference<0);
 $("#mr5-alert-count").textContent=alerts.length?`${alerts.length} to review`:"No alerts";
 if(alerts.length){
  $("#mr5-alerts").innerHTML=alerts.map(a=>`<div class="mr5-alert ${a.kind}"><div><strong>${esc(a.title)}</strong><p>${esc(a.detail)}</p></div><button type="button" data-page="${esc(a.page)}">${esc(a.action)}</button></div>`).join("");
 }else if(!Object.keys(data.budget?.[m]||{}).length){
  $("#mr5-alerts").innerHTML='<div class="mr5-no-alert">No budget alerts yet. Add a category budget to start seeing when spending is approaching a limit.</div><button type="button" data-page="budgets" class="mr5-secondary">Set a budget</button>';
 }else{
  $("#mr5-alerts").innerHTML='<div class="mr5-no-alert"><strong>Nothing urgent from your recorded budgets.</strong><p>You can keep tracking expenses as the month goes on.</p></div>';
 }
 const checks=data.review[m]&&typeof data.review[m]==="object"?data.review[m]:{};
 const steps=[
  {key:"spending",title:"Review your transactions",detail:"Confirm your entries and categories.",page:"transactions",cta:"View spending"},
  {key:"bills",title:"Look over upcoming bills",detail:"Check what is due, without marking anything paid automatically.",page:"bills",cta:"Bills Calendar"},
  {key:"savings",title:"Choose one savings action",detail:"Pick a realistic amount or category to work on.",page:"savings",cta:"Savings Coach"}
 ];
 const count=steps.filter(s=>checks[s.key]===true).length;
 $("#mr5-checked").textContent=count+" / 3 complete";
 $("#mr5-checklist").innerHTML=steps.map(s=>`<div class="mr5-check-row"><label><input type="checkbox" data-check="${s.key}" ${checks[s.key]===true?"checked":""}><span><strong>${esc(s.title)}</strong><small>${esc(s.detail)}</small></span></label><button type="button" data-page="${s.page}">${esc(s.cta)}</button></div>`).join("");
 if(!t.length&&!inc&&!out){
  $("#mr5-month-story").textContent="There are no transactions for this month yet. Add income and expenses to see a useful monthly review.";
  $("#mr5-next-summary").textContent="Start by recording one expense. You'll immediately see how the dashboard changes.";
  nextPage="transactions";$("#mr5-next-btn").textContent="Go to Transactions";
 }else{
  $("#mr5-month-story").textContent=inc===0?
    `You recorded ${usd(out)} in expenses, but no income for this month. Add an income entry before interpreting the difference.`:
    difference===0?
    `Income and spending matched at ${usd(inc)} this month.`:
    difference>0?
    `You recorded ${usd(inc)} of income and ${usd(out)} of expenses. Income exceeded recorded spending by ${usd(difference)}. This is not your bank balance or money automatically saved.`:
    `You recorded ${usd(inc)} of income and ${usd(out)} of expenses. Spending was ${usd(-difference)} higher than income. Start by reviewing the largest expense categories.`;
  const goals=Array.isArray(data.goal)?data.goal:[];
  if(goals.length&&difference>0){
    const g=goals.find(x=>num(x.target)>num(x.saved))||goals[0];
    const remaining=Math.max(0,num(g.target)-num(g.saved));
    const suggestion=Math.min(remaining,Math.floor(Math.max(0,difference*.1)/5)*5);
    $("#mr5-next-summary").textContent=suggestion>=5?
      `One manageable idea: consider directing ${usd(suggestion)} a month toward "${g.name}". That's about 10% of the income-minus-expenses difference you entered—not a guarantee of available cash.`:
      `Review the savings goal "${g.name}" and see whether a small monthly contribution fits your real circumstances.`;
    nextPage="goals";$("#mr5-next-btn").textContent="View savings goals";
  }else{
    $("#mr5-next-summary").textContent=alerts.length?
      "Choose one of the spending alerts above and work through it. You don't need to fix everything at once.":
      "Review your biggest expenses and pick one achievable savings adjustment.";
    nextPage=alerts.length?alerts[0].page:"savings";$("#mr5-next-btn").textContent=alerts.length?"Review first alert":"Open Savings Coach";
  }
 }
 const prev=mPrev(m),previous=txFor(prev),todayMonth=localDate().slice(0,7);
 const prior=window.moneyRebootBudget(previous,prev);
 if(previous.length||prior.bankIncome||prior.bankSpending){
  const prevSpent=prior.spending,priorLabel=monthLabel(prev);
  $("#mr5-previous").textContent=m===todayMonth?
    `For context: ${priorLabel} had ${usd(prevSpent)} in recorded expenses. The current month is not finished, so a direct comparison could be misleading.`:
    `Previous month (${priorLabel}): ${usd(prevSpent)} in recorded expenses. The figures reflect only the transactions entered for each month.`;
 }else{
  $("#mr5-previous").textContent="No earlier month is recorded to compare with yet. That's fine—start with this month's entries.";
 }
}
const prevRender=window.render;
window.render=function(...args){const result=prevRender(...args);if(reviewActive)renderReview();return result;};
$("#month").addEventListener("change",()=>{if(reviewActive)renderReview();});
})();
