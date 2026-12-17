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
