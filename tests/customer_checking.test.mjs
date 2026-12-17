import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connect,entries,separate} from '../beta-assets/checking.mjs';
import calculate from '../budget-totals.js';
const bank=connect('2026-12');
bank.choices=['match','separate','skip'];
const manual=[{date:'2026-12-01',name:'Food',type:'Expense',amount:420,category:'Food'}];
test('sample statement counts confirmed separate spending only in the correct month',()=>{
 const tx=[...manual,...separate(manual,bank)];
 assert.equal(calculate(tx,'2026-12').spending,498.50);
 assert.equal(calculate(tx,'2027-01').spending,0);
 assert.deepEqual(separate(manual,null),[]);
 assert.equal(manual.length,1);
});
test('an edited match or a new duplicate requires another review',()=>{
 const changed=[{...manual[0],amount:78.50,date:'2026-12-02'}];
 assert.deepEqual(entries(changed,bank).map(x=>x.decision),[null,null,'skip']);
 assert.deepEqual(separate(changed,bank),[]);
 assert.equal(entries([...manual,...manual],bank)[0].decision,null);
});

for(const [name,income,expenses] of [
 ['empty month',0,[]],
 ['expenses before payday',0,[25,1250]],
 ['income exactly covers expenses',3000,[1000,2000]],
 ['variable income with a shortfall',95050,[90000,7000]],
 ['income with savings left',450000,[150000,5031,2090]]
]){
 test(name+' across all eight add or skip combinations',()=>{
  const month='2026-12';
  const tx=expenses.map(cents=>({type:'Expense',date:month+'-15',category:'Housing',amount:cents/100}));
  if(income)tx.push({type:'Income',date:month+'-15',amount:income/100});
  const original=structuredClone(tx);
  for(let mask=0;mask<8;mask++){
   const plan=connect(month);
   plan.choices=plan.choices.map((_,i)=>mask&(1<<i)?'separate':'skip');
   const rows=tx.concat(separate(tx,plan));
   const expected=expenses.reduce((a,b)=>a+b,0)+(mask&1?42000:0)+(mask&2?7850:0)+(mask&4?540:0);
   const totals=calculate(rows,month,{Food:400});
   assert.equal(totals.income,income/100);
   assert.equal(totals.spending,expected/100);
   assert.equal(totals.remaining,(income-expected)/100);
   assert.equal(totals.budgets.find(x=>x.category==='Food').remaining,mask&1?-20:400);
   assert.equal(calculate(rows,'2027-01').spending,0);
   assert.deepEqual(tx,original);
  }
 });
}
