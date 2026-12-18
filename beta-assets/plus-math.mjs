// Educational estimates. All debt cash flows are in whole cents.
const cents=x=>Math.round(Number(x)*100);
export function payoff(rows,monthly,strategy){
 const money=cents(monthly);
 if(!['rate','balance'].includes(strategy)||!Number.isSafeInteger(money)||money<=0)return null;
 const debts=rows.map(({balance,apr,minimum})=>({due:cents(balance),apr:Number(apr),min:cents(minimum)}));
 if(!debts.length||debts.some(d=>!Number.isFinite(d.apr)||d.apr<0||d.apr>1000||
    !Number.isSafeInteger(d.due)||d.due<=0||!Number.isSafeInteger(d.min)||d.min<0))return null;
 if(debts.reduce((a,d)=>a+Math.min(d.min,d.due),0)>money)return null;
 let interest=0;
 for(let month=1;month<=600;month++){
  let available=money;
  for(const d of debts){
   const cost=Math.round(d.due*d.apr/1200);
   if(!Number.isSafeInteger(cost+d.due))return {long:true};
   d.due+=cost;interest+=cost;
   const pay=Math.min(d.due,d.min);
   if(pay>available)return null;
   d.due-=pay;available-=pay;
  }
  debts.sort((a,b)=>strategy==='rate'?b.apr-a.apr||a.due-b.due:a.due-b.due||b.apr-a.apr);
  for(const d of debts){
   const pay=Math.min(available,d.due);
   d.due-=pay;available-=pay;
  }
  if(debts.every(d=>d.due===0))return {months:month,interest:interest/100};
 }
 return {long:true};
}

export function goalPayment(goal,months){
 if(!Number.isInteger(months)||months<1||months>600)return null;
 const remaining=cents(goal.target)-cents(goal.saved||0);
 return Number.isSafeInteger(remaining)?Math.ceil(Math.max(0,remaining)/months)/100:null;
}
export function momentum(snapshot){
 if(!snapshot.transactions||snapshot.income<=0)return [];
 const caps=Object.entries(snapshot.budgets).filter(([,limit])=>Number(limit)>0);
 return [
  ['Spending below income',snapshot.net>0],
  ['At least one category has a limit',caps.length>0],
  ['Within all recorded limits',caps.length>0&&!snapshot.overBudget.length],
  ['Progress on a savings goal',snapshot.goals.some(g=>Number(g.saved)>0)]
 ];
}
