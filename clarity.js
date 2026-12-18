
(()=>{
"use strict";
const $=(s,root=document)=>root.querySelector(s);
const $$=(s,root=document)=>Array.from(root.querySelectorAll(s));
const metrics=$("#metrics");
if(!metrics||!$("#nav")||!window.render)return;
const currency=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(n)||0);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const amount=v=>{const n=Number(v);return Number.isFinite(n)?Math.max(0,n):0;};
const month=()=>$("#month")?.value||new Date().toISOString().slice(0,7);
const today=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");};
const dueDay=(m,day)=>{const [y,mo]=m.split("-").map(Number);const last=new Date(y,mo,0).getDate();return m+"-"+String(Math.min(last,Math.max(1,Math.floor(amount(day))||1))).padStart(2,"0");};
const focus=document.createElement("section");
focus.className="clarity-panel clarity-focus overview-only";
focus.id="clarity-focus";
focus.innerHTML='<div><small class="clarity-eyebrow">ONE GOOD NEXT STEP</small><h2 id="clarity-action-title">Your next move</h2><p id="clarity-action-detail">A suggestion based on your recorded entries.</p><button id="clarity-action-button" class="clarity-primary" type="button">Get started</button></div><div class="clarity-readout"><small class="clarity-eyebrow">THIS MONTH, EXPLAINED</small><p id="clarity-month-result"></p><small id="clarity-transaction-count"></small></div>';
metrics.after(focus);
const billsPanel=document.createElement("section");
billsPanel.id="clarity-bills";
billsPanel.className="clarity-panel clarity-bills overview-only";
billsPanel.innerHTML='<div class="clarity-topline"><div><small class="clarity-eyebrow">PLAN AHEAD</small><h2>Bills at a glance</h2><p>Know what’s scheduled without mixing it into your spending totals.</p></div><button class="clarity-secondary" id="clarity-bills-button" type="button">Open Bills Calendar</button></div><div id="clarity-bill-items"></div><p class="clarity-footnote">Bills are reminders, not bank transactions. Marking a bill paid does not change your cash-flow totals. Record each actual expense once under Transactions.</p>';
focus.after(billsPanel);
const explanation=document.createElement("details");
explanation.className="clarity-explain overview-only";
explanation.innerHTML='<summary>How do my dashboard numbers work?</summary><div><p><strong>Income and spending</strong> come from manually recorded transactions in the selected month.</p><p><strong>Income minus expenses</strong> is not your bank account balance or a guaranteed safe-to-spend amount.</p><p><strong>Savings goals</strong> track progress you enter manually. They do not transfer funds.</p><p><strong>Upcoming bills</strong> are separate from expenses to avoid counting the same payment twice.</p><p>This is a demo using fictional information, stored in your current browser.</p></div>';
billsPanel.after(explanation);
let nextDestination="transactions";
function navigate(to){
 const buttons=$$("#nav button");
 let b;
 if(to==="bills")b=buttons.find(x=>(x.textContent||"").includes("Bills Calendar"));
 else if(to==="setup")b=buttons.find(x=>(x.textContent||"").includes("Get Started"));
 else if(to==="savings")b=buttons.find(x=>(x.textContent||"").includes("Savings Coach"));
 else b=buttons.find(x=>String(x.getAttribute("onclick")||"").includes("'"+to+"'"));
 if(b)b.click();
}
$("#clarity-action-button").addEventListener("click",()=>navigate(nextDestination));
$("#clarity-bills-button").addEventListener("click",()=>navigate("bills"));
function getBills(m){
 const paid=data.billPaid&&typeof data.billPaid==="object"?data.billPaid:{};
 return (Array.isArray(data.bills)?data.bills:[]).filter(b=>b&&typeof b.name==="string"&&amount(b.amount)>0).map(b=>{
   const due=b.recurrence==="monthly"?dueDay(m,b.day):b.recurrence==="once"&&String(b.date||"").startsWith(m)?b.date:null;
   return {...b,due,isPaid:!!paid[String(b.id)+"@"+m]};
 }).filter(b=>b.due).sort((a,b)=>a.due.localeCompare(b.due));
}
function chooseNext(tx,income,spending,bills,m,totals){
 const all=Array.isArray(data.tx)?data.tx:[];
 if(document.documentElement.dataset?.mode==='app'&&!income)return ["Record your income","Add a paycheck or another source of income to see how much is available for this month.","Add income","transactions"];
 if(!all.length&&!income&&!spending)return ["Create your sample budget","Use a simple three-step guide to explore the app with fictional numbers.","Start guided setup","setup"];
 if(!tx.length&&!income&&!spending)return ["Record something this month","There are no transactions for the selected month yet. Add an entry or select another month.","Add transaction","transactions"];
 if(income===0)return ["Add a paycheck","The app needs an income entry to explain how much of your recorded income is left.","Record income","transactions"];
 const budgets=data.budget?.[m]||{};
 if(document.documentElement.hasAttribute("data-customer-beta")){
   const deficit=Math.round(spending*100)-Math.round(income*100);
   if(deficit>0)return ["Review your spending",`Expenses exceed income by ${currency(deficit/100)}. Check your transactions for missing income or duplicate expenses.`,"View transactions","transactions"];
   const gaps=Object.entries(budgets).map(([name,limit])=>[name,Math.round((totals[name]||0)*100)-Math.round(amount(limit)*100)]);
   const largest=gaps.sort((a,b)=>b[1]-a[1])[0];
   if(largest?.[1]>0)return [`${largest[0]} is ${currency(largest[1]/100)} over budget`,"Check the expenses in this category or adjust its limit.","Review budgets","budgets"];
 }
 const over=Object.entries(budgets).filter(([name,limit])=>(totals[name]||0)>amount(limit)+.005);
 if(over.length)return ["Check an over-budget category",`${over.length} category limit${over.length===1?" has":"s have"} been exceeded according to your entries.`, "Review budgets","budgets"];
 const d=today(),past=bills.filter(b=>!b.isPaid&&m===d.slice(0,7)&&b.due<d);
 if(past.length)return ["Check an unmarked bill",`${past.length} bill${past.length===1?" has":"s have"} a past due date but isn't marked paid. Confirm what happened.`, "Review bills","bills"];
 if(!Object.keys(budgets).length)return ["Set one simple budget","Add a spending limit for groceries or another category you want to watch.","Set a budget","budgets"];
 if(!Array.isArray(data.goal)||!data.goal.length)return ["Choose a savings goal","Make your plan more motivating by tracking one goal.","Add a goal","goals"];
 if(bills.length===0)return ["Track your upcoming bills","Seeing due dates in one place can help prevent surprises.","Add a bill","bills"];
 if(spending>income)return ["Find room in your spending","Recorded expenses exceed recorded income for this month. Explore one change you could make.","Open Savings Coach","savings"];
 return ["Find your next opportunity to save","See three clear ideas based on the expenses you entered.","Open Savings Coach","savings"];
}
function showBills(bills,m){
 const node=$("#clarity-bill-items"),open=bills.filter(b=>!b.isPaid);
 if(!bills.length){node.innerHTML='<p class="clarity-empty">No bills scheduled for this month. Add a bill to see it here.</p>';return;}
 if(!open.length){node.innerHTML='<p class="clarity-empty">All scheduled bills this month are marked paid. ✓</p>';return;}
 const now=today(),current=m===now.slice(0,7);
 node.innerHTML=open.slice(0,3).map(b=>{
  const status=current?(b.due<now?"Date passed · not marked paid":b.due===now?"Due today":"Coming up"):"Not marked paid";
  return `<div class="clarity-bill-item"><span class="clarity-date">${Number(b.due.slice(-2))}</span><span class="clarity-bill-label"><b>${esc(b.name)}</b><small>${esc(status)}</small></span><b>${currency(amount(b.amount))}</b></div>`;
 }).join("")+(open.length>3?`<small class="clarity-more">+${open.length-3} more in your calendar</small>`:"");
}
function updateClarity(){
 const m=month(),all=Array.isArray(data.tx)?data.tx:[],tx=all.filter(t=>String(t.date||"").startsWith(m));
 const {income,spending,remaining:difference,categories,bankIncome,bankSpending}=window.moneyRebootBudget(tx,m);
 const bills=getBills(m),action=chooseNext(tx,income,spending,bills,m,categories);
 $("#clarity-action-title").textContent=action[0];
 $("#clarity-action-detail").textContent=action[1];
 $("#clarity-action-button").textContent=action[2];
 nextDestination=action[3];
 $("#clarity-month-result").textContent=!tx.length&&!income&&!spending?"No entries for this month yet. Add income and expenses to see your monthly picture.":income===0?`You recorded ${currency(spending)} in expenses but no income yet.`:difference===0?`Income and spending matched at ${currency(income)} this month.`:difference>0?`You recorded ${currency(income)} in income and ${currency(spending)} in spending. That's ${currency(difference)} more income than expenses.`:`You recorded ${currency(income)} in income and ${currency(spending)} in spending. Expenses are ${currency(-difference)} higher than income.`;
 $("#clarity-transaction-count").textContent=bankIncome||bankSpending?"Includes saved Sandbox entries · Not your bank balance":`Based on ${tx.length} manually entered ${tx.length===1?"transaction":"transactions"} · Not your bank balance`;
 showBills(bills,m);
 const naming={"Cash remaining":["Income minus expenses","From entered transactions, not bank balance"],"Total savings":["Saved toward goals","Based on manually updated goals"],"Monthly subscriptions":["Subscriptions tracked","Monthly list total, not deducted automatically"]};
 for(const card of $$("#metrics .card")){
   const label=card.querySelector("small"),definition=label?naming[label.textContent.trim()]:null;
   if(!definition)continue;
   label.textContent=definition[0];
   const helper=document.createElement("span");helper.className="clarity-card-helper";helper.textContent=definition[1];card.append(helper);
 }
}
const help={
 "#transactions":["What counts as a transaction?","An income entry adds to the recorded monthly income. An expense entry adds to recorded spending. Bills and subscriptions are planning lists until you record their expenses here. Nothing connects to a bank."],
 "#budget":["What does a budget do?","A budget is a spending limit you choose. It doesn't move money. This page compares limits with transactions entered for the month."],
 "#goal":["Does this actually move my savings?","No. The amount saved is a progress number that you enter. Money Reboot does not transfer money."],
 "#debt":["How are debt balances used?","Enter balances and interest rates manually. Debt payoff results are estimates, not lender statements."],
 "#sub":["Does adding a subscription deduct it?","No. Subscriptions here are reminders. Record a matching expense transaction to include the charge in monthly spending."],
 "#asset":["What counts toward net worth?","Net worth is manually entered assets minus debt balances. Savings goals are separate so they aren't accidentally counted twice."],
 "#planner":["Why is the payoff date an estimate?","It assumes a fixed interest rate, no new charges, and a consistent monthly payment. Actual creditor terms can differ."],
 "#flow":["What is cash flow?","Cash flow here means recorded income minus recorded expenses for the selected month, not your account balance."],
 "#insights":["Where do the suggestions come from?","These are rules and simple calculations from your entries. There is no external AI or bank service."]
};
for(const [selector,[title,description]] of Object.entries(help)){
 const child=$(selector),section=child?.closest("section");
 if(!section||section.querySelector(".clarity-help"))continue;
 const d=document.createElement("details");d.className="clarity-help";
 const s=document.createElement("summary");s.textContent=title;
 const p=document.createElement("p");p.textContent=description;d.append(s,p);
 const heading=section.querySelector("h2");if(heading)heading.after(d);else section.prepend(d);
}
const original=window.render;
window.render=function(...args){const out=original(...args);updateClarity();return out;};
// Switching directly from a standard planning page to Pro should close that page.
const proNav=$("#nav .pro-nav-button");
proNav?.addEventListener("click",()=>{const essentials=$("#mr-essentials");if(essentials)essentials.hidden=true;});
$("#month")?.addEventListener("change",updateClarity);
updateClarity();
})();
