import test from 'node:test';
import assert from 'node:assert/strict';
import calculate from '../budget-totals.js';
import { coach, labels } from '../beta-assets/coach.mjs';
import { installed, interpret, nearestTopic } from '../beta-assets/coach-language.mjs';
import { payday, unpaid, nextPayday, watch } from '../beta-assets/coach-timing.mjs';

const doc = {
  tx: [
    { type: 'Income', amount: 4200, date: '2026-12-01' },
    { type: 'Expense', amount: 3500, date: '2026-12-01', category: 'Housing', name: 'Rent' },
    { type: 'Expense', amount: 590, date: '2026-12-02', category: 'Food', name: 'Groceries' },
    { type: 'Expense', amount: 100, date: '2026-11-03', category: 'Food', name: 'November' },
  ],
  bills: [
    { id: 'old', name: 'Phone', amount: 40, day: 2, recurrence: 'monthly' },
    { id: 'auto', name: 'Insurance', amount: 65.01, day: 31, recurrence: 'monthly' },
    { id: 'once', name: 'Registration', date: '2026-12-30', amount: 14.99, recurrence: 'once' },
    { id: 'rent', name: 'Rent', amount: 3500, day: 1, recurrence: 'monthly' },
    { id: 'util', name: 'Utilities', amount: 80, day: 29, recurrence: 'monthly' },
  ],
  billPaid: { 'util@2026-12': true, 'rent@2026-12': true },
  budget: { '2026-12': { Food: 500, Housing: 3600 } },
  goal: [{ name: 'Trip', target: 200, saved: 100 }],
  debt: [{ name: 'Student loan', balance: 345, apr: 7 }],
  sub: [{ name: 'Streaming', amount: 18 }],
  paycheckPlans: [{ from: '2026-12-15', to: '2027-01-01' }],
};
const start = '2026-12-30';
const run = (data = doc) => coach(data, '2026-12', start, calculate);
const soccer = 'Can we afford soccer at $65 a month for 4 months?';
test('first answer considers the price and one-time follow-up preserves the original fee', () => {
  const a = run();
  assert.match(a.summary.title, /\$110 left/);
  assert.match(a.ask(soccer).body, /\$260/);
  const follow = a.ask('What if we add $80 for cleats?');
  assert.match(follow.title, /How often/);
  const result = a.ask('Just once');
  assert.deepEqual(result.room, [-3500, 4500, 4500, 4500]);
  assert.match(result.title, /be \$35 short/);
  assert.match(result.body, /\$340/);
  assert.deepEqual(a.ask('Undo last change').room, [4500, 4500, 4500, 4500]);
  assert.match(a.ask('And $80 for cleats just once?').body, /\$340/);
  assert.deepEqual(a.ask('Can I afford a $400 car payment?').room, [-29000]);
  assert.equal(a.ask('What if I spend $45 less each month?').room[0], 15500);
});
test('edits, monthly follow-ups, explicit duration changes and reset', () => {
  const a = run();
  assert.deepEqual(a.ask('What if I add $65 a month for four months?').room, [4500, 4500, 4500, 4500]);
  assert.deepEqual(a.ask('Make that $50 instead').room, [6000, 6000, 6000, 6000]);
  assert.deepEqual(a.ask('For 2 months').room, [6000, 6000]);
  assert.deepEqual(a.ask('Also add $30 monthly').room, [3000, 3000]);
  a.ask('New scenario');
  assert.deepEqual(a.ask('What if I add $19.99 a month for 2 months?').room, [9001, 9001]);
  a.ask('What if we add $40?');
  assert.deepEqual(a.ask('For 2 months').room, [5001, 5001]);
  assert.match(run().ask('Just once').title, /What would/);
});
test('income and cost changes use the right sign and cannot create negative expenses', () => {
  const a = run();
  assert.equal(a.ask('What if I earn $500 more per month?').room[0], 61000);
  assert.equal(a.ask('What if I earn $500 less a month?').room[0], -39000);
  assert.match(a.ask('Reduce spending by $5000 monthly').title, /exceeds/);
  assert.equal(a.ask('Can we afford $110 once?').room[0], 0);
  assert.equal(a.ask('Can we afford $1,234.56 once?').room[0], -112456);
});
test('ambiguous or malformed amounts never silently become monthly scenarios', () => {
  for (const input of [
    'Can I afford $500 and $300 monthly?',
    'What if I earn $10 weekly?',
    'Can I afford $-20 monthly?',
    'Add $40 per year',
    'Add $25 every 2 months',
    'Add $60.555 a month',
    'What if I make $4,500 a month?',
    'Can we afford $500 a month for 0 months?',
    'Can I afford $40 for 1.5 months?',
    'Can I afford $1k a month?',
    'Can I afford £44 monthly?',
    'What if I add $2,50?',
    'Can I afford $50 monthly for 121 months?',
    'What if we spend $10 less per week?',
  ]) {
    const result = run().ask(input);
    assert(!result.room, input);
    assert(!result.scenario, input);
  }
});
test('no invented balance or comparisons on empty data', () => {
  assert.match(run({}).ask(soccer).title, /income/);
  assert.match(run({}).ask('Compare months').title, /two months/);
  assert.match(run({}).ask('Where do I spend most?').title, /No expenses/);
  assert.match(run({}).ask('Can we afford the trip?').title, /check/);
});
test('calendar clamps dates and uses month-specific paid state', () => {
  assert.deepEqual(
    unpaid(doc, start, '2027-01-01').map((x) => x.cost),
    [1499, 6501]
  );
  assert.equal(unpaid(doc, '2027-02-27', '2027-03-01')[0].date, '2027-02-28');
  assert.equal(unpaid(doc, '2028-02-28', '2028-03-01')[0].date, '2028-02-29');
  assert.equal(unpaid(doc, '2027-01-01', '2027-01-02')[0].name, 'Rent');
  assert.match(watch(doc, start).title, /\$40 still marked unpaid/);
  assert.equal(nextPayday(doc, start, 'Until payday'), '2027-01-01');
  assert.equal(nextPayday({}, start, 'How much until Friday?'), '2027-01-01');
  assert.equal(nextPayday({}, start, 'tomorrow'), '2026-12-31');
});
test('payday reserves cash and excludes paid items and payday itself', () => {
  const a = payday(doc, start, '2027-01-01', '150.01', '20');
  assert.match(a.title, /\$50.01 left/);
  assert.match(a.body, /\$25 a day/);
  assert.match(a.fine, /\$40 still marked unpaid/);
  assert.match(payday(doc, start, '2027-01-01', '50', '20').title, /\$50 short/);
  for (const d of ['2026-12-30', '2026-12-31-', '2027-02-30', '2027-07-04', ''])
    assert(payday(doc, start, d, '100', '0').error);
  for (const x of ['1.111', '', '-1', '3e10', 'NaN'])
    assert(payday(doc, start, '2027-01-01', x, '0').error);
});
test('spending, break down, limits, goals and ways to save use actual ledger fields', () => {
  const a = run(),
    before = structuredClone(doc);
  for (const q of Object.values(labels)) assert(!a.ask(q).unknown, q);
  assert.match(a.ask('Where do I spend most?').title, /Housing/);
  assert.equal(a.ask('Break it down').rows[0][0], 'Rent');
  assert.match(a.ask('How much did I spend on groceries?').title, /\$590/);
  assert.match(a.ask('Am I over budget?').title, /\$90 over/);
  assert.match(a.ask('My goals').title, /\$8.34/);
  assert.match(a.ask('My debts').title, /\$345/);
  assert.match(a.ask('My subscriptions').body, /\$216/);
  assert.match(a.ask('Find savings').rows[0][1], /\$59/);
  assert.match(a.ask('Compare months').title, /\$3,990 more/);
  assert.match(a.ask('Monthly summary').title, /\$110 left/);
  assert.deepEqual(before, doc);
});
test('savings deadlines round up to cents and allow a new deadline', () => {
  const a = run();
  assert.match(a.ask('How can I save $500 in 3 months?').title, /166.67/);
  assert.match(a.ask('6 months').title, /83.34/);
  assert.match(a.ask('I want to save $900').title, /When/);
  assert.match(a.ask('12 months').body, /\$35 left/);
});
test('privacy, prompt handling and local-only topic selection', async () => {
  assert.equal(run().ask('my account number is 12345').private, true);
  assert.equal(run().ask('Which stocks should I own?').private, true);
  assert.equal(nearestTopic('help me free up money'), 'savings');
  const signal = new AbortController().signal;
  let destroyed = 0;
  const model = {
    availability: async () => 'available',
    create: async () => ({
      async prompt(text) {
        assert(!text.includes('4577'));
        assert(!text.includes('Rent'));
        return '{"topic":"payday"}';
      },
      destroy() {
        destroyed++;
      },
    }),
  };
  assert.equal(await interpret('stretch 4577', signal, model), 'payday');
  assert.equal(destroyed, 1);
  assert.equal(await installed({ availability: async () => 'downloadable' }), false);
  model.create = async () => ({
    prompt: async () => '{"topic":"<script>"}',
    destroy() {
      destroyed++;
    },
  });
  assert.equal(await interpret('anything', signal, model), null);
  assert.equal(destroyed, 2);
  model.create = async () => {
    throw Error('unavailable');
  };
  assert.equal(await interpret('any', signal, model), null);
});
test('income surprises, monthly affordability wording and new savings deposits', () => {
  for (const q of ['What if I get a $150 bonus once?', 'What if my pay goes up by $150 a month?'])
    assert.deepEqual(run().ask(q).room, [26000], q);
  assert.deepEqual(run().ask('What if I take a $200 pay cut monthly?').room, [-9000]);
  for (const q of [
    'Could we handle $45 a month in daycare?',
    'Do we have enough for $45/month?',
    'Can I afford $45 per month?',
    'What if we save $45 every month?',
  ])
    assert.deepEqual(run().ask(q).room, [6500], q);
  assert.match(run().ask('What is left after my bills?').title, /\$10 short if/);
  assert.match(run().warning, /if all unpaid/);
  assert.match(run().summary.title, /\$110 left/);
});

test('purchase check reserves pending charges, detects gaps, and keeps the decision editable',()=>{
 const input={bills:[{id:'a',day:30,name:'Power',amount:118,recurrence:'monthly'},
 {id:'b',day:31,name:'Child care',amount:240,recurrence:'monthly'}]};
 const calc=(price,pending='')=>payday(input,'2026-12-29','2027-01-01','610','100',price,pending);
 const result=calc('180');
 assert.match(result.title,/\$28 short after the purchase/);
 assert.match(result.body,/\$152 left before/);
 assert.equal(result.warning,true);
 assert.match(calc('100','52').title,/\$0 left/);
 assert.match(calc('100','0.01').title,/\$51.99 left/);
 assert(calc('1e3').error);assert(calc('20','-5').error);
 assert.equal(run().ask('Can we spend $180 before payday?').payday.amount,'180');
 for (const q of ['Can we spend $180 and $40 before payday?','Can I afford $80 monthly before payday?', 'Can we spend $30.023 before payday?'])
  assert.equal(run().ask(q).payday.amount,'');
 assert.equal(run().ask('Can I buy $1,001.50 before Friday?').payday.amount,'1001.50');
});
test('weekly review compares equal windows across years and identifies unpaid bills and tight limits',()=>{
 const inWeek={tx:[
  {type:'Expense',category:'Food',date:'2026-12-21',amount:100},
  {type:'Expense',category:'Food',date:'2026-12-22',amount:36.50},
  {type:'Expense',category:'Food',date:'2026-12-29',amount:10.12},
  {type:'Income',category:'Other',date:'2027-01-01',amount:1000},
  {type:'Expense',category:'Food',date:'2027-01-04',amount:85},
  {type:'Expense',category:'Food',date:'2027-01-05',amount:42}],
  bills:[{name:'Rent',recurrence:'monthly',day:4,amount:900,id:'one'},
    {name:'Phone',recurrence:'monthly',day:5,amount:55,id:'two'}],
  billPaid:{'one@2027-01':true},budget:{'2027-01':{Food:150}}};
 const before=structuredClone(inWeek);
 const agent=coach(inWeek,'2027-01','2027-01-04',calculate);
 const result=agent.ask('What changed this week?');
 assert.equal(result.title,'$58.62 more spent in 7 days');
 assert.match(result.body,/Food changed the most/); assert.match(result.body,/Phone .*tomorrow/);
 assert.doesNotMatch(result.body,/Rent/);
 assert.match(agent.budgetNote,/\$23 left/);
 assert.equal(agent.ask('My week').title,result.title);
 assert.deepEqual(inWeek,before);
 assert.doesNotMatch(coach({tx:inWeek.tx.slice(2)},'2027-01','2027-01-04',calculate).weekly.title,/more spent/);
});
test('a new monthly bill never implies an unpaid amount before the first month',()=>{
 const calendar={bills:[{id:'new',name:'Phone',amount:15,day:29,recurrence:'monthly'}]};
 assert.equal(payday(calendar,'2026-12-29','2026-12-30','50','0').attention,'');
 calendar.bills.push({id:'earlier',name:'Charge',amount:40,recurrence:'once',date:'2026-11-30'});
 assert.match(payday(calendar,'2026-12-29','2026-12-30','50','0').attention,/\$40/);
});
