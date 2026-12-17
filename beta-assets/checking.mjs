// Fixed fictional statement. Only the month and decisions belong in a plan.
export const statement=[
 {name:'Groceries',amount:420,category:'Food',day:'01'},
 {name:'Touchstone Climbing',amount:78.50,category:'Other',day:'02'},
 {name:'Uber',amount:5.40,category:'Transport',day:'03'}
];
export const connect=month=>({month,choices:statement.map(()=>null)});
export function entries(tx,bank){
 if(!bank)return [];
 return statement.map(({day,...item},i)=>{
  const date=bank.month+'-'+day;
  const matches=tx.filter(t=>t.type==='Expense'&&t.date===date&&Math.round(t.amount*100)===Math.round(item.amount*100));
  const match=matches.length===1?matches[0]:null;
  const saved=bank.choices[i];
  // A newly introduced duplicate must be resolved again before inclusion.
  const decision=(saved==='match'&&!match)||(saved==='separate'&&matches.length)?null:saved;
  return {...item,date,type:'Expense',decision,match,duplicate:matches.length>0};
 });
}
export function separate(tx,bank){
 return entries(tx,bank).filter(r=>r.decision==='separate');
}
