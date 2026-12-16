import test from "node:test";
import assert from "node:assert/strict";
import {summarizeRebootData, answerRebootQuestion} from "../reboot-ai-core.mjs";

const sample = {
  tx: [
    {date:"2026-12-01",type:"Income",name:"Sample paycheck",amount:5200,category:"Other"},
    {date:"2026-12-02",type:"Expense",name:"Rent",amount:1450,category:"Housing"},
    {date:"2026-12-03",type:"Expense",name:"Groceries",amount:420,category:"Food"},
    {date:"2026-11-02",type:"Expense",name:"Old bill",amount:900,category:"Housing"},
  ],
  budget: {"2026-12":{Housing:1400,Food:600}},
  sub: [{name:"Music",amount:12},{name:"Video",amount:16}],
  goal: [{name:"Emergency fund",saved:4200,target:10000}],
  debt: [{name:"Card",balance:2300,apr:21}],
};
const ask = question => answerRebootQuestion(question,sample,"2026-12");

test("uses selected month and does not include other months",() => {
  const s=summarizeRebootData(sample,"2026-12");
  assert.equal(s.income,5200);
  assert.equal(s.spending,1870);
  assert.equal(s.net,3330);
  assert.equal(s.sortedCategories[0][0],"Housing");
  assert.equal(s.transactions,3);
});

test("spending answer includes category and supporting amount",() => {
  const reply=ask("Where am I spending most?");
  assert.match(reply,/Housing/);
  assert.match(reply,/\$1,450/);
  assert.match(reply,/tracked spending/);
});

test("budgets flag tracked amounts over a limit",() => {
  const reply=ask("Am I over budget?");
  assert.match(reply,/Housing is \$50/);
  assert.doesNotMatch(reply,/Food is/);
});

test("subscriptions are separate rather than silently double counted",() => {
  const reply=ask("How much are subscriptions?");
  assert.match(reply,/\$28\.00 per month/);
  assert.match(reply,/\$336\.00/);
  assert.match(reply,/may overlap/);
});

test("what-if change uses explicit monthly difference and duration",() => {
  const reply=ask("What if I earn $500 more for 6 months?");
  assert.match(reply,/\+\$3,000\.00/);
  assert.match(reply,/\$3,830\.00/);
  assert.match(reply,/not a forecast/);
});

test("savings and debt only refer to entered sample records",() => {
  assert.match(ask("How are my savings goals?"),/\$5,800\.00/);
  assert.match(ask("What debt should I pay off?"),/21\.00%/);
});

test("missing financial data produces an explicit limitation",() => {
  const empty={tx:[],budget:{},sub:[],goal:[],debt:[]};
  assert.match(answerRebootQuestion("Can I save money?",empty,"2026-12"),/no sample income/i);
  assert.match(answerRebootQuestion("Where do I spend most?",empty,"2026-12"),/don't see any recorded/i);
});

test("unknown questions cannot claim to be a live generative model",() => {
  assert.match(ask("Tell me a joke"),/generative AI chat model isn't connected yet/);
});

test("non-finite or negative amounts don't inflate totals",() => {
  const bad={...sample,tx:[{date:"2026-12-10",type:"Expense",category:"Food",amount:"Infinity"},{date:"2026-12-11",type:"Expense",category:"Food",amount:-500}]};
  assert.equal(summarizeRebootData(bad,"2026-12").spending,0);
});


test("plural savings goals and natural future-income phrasing",() => {
  assert.match(ask("How are my savings goals?"),/\$5,800\.00/);
  assert.match(ask("What if I started making $2,000 more per month?"),/\+\$24,000\.00/);
});

test("hypothetical cash flow never claims to be a live bank balance",() => {
  const response=ask("How much can I save?");
  assert.match(response,/\$3,330\.00/);
  assert.match(response,/not a live account balance/);
});


test("what-if amounts with weekly, annual, or one-time frequencies are not treated as monthly", () => {
  for (const prompt of [
    "What if I earn $500 more per week?", "What if I earn $500 more weekly?",
    "What if I earn $500 more per year?", "What if I earn $500 more per paycheck?",
    "What if I earn $500 more one time?", "What if I earn $500 more every 2 months?",
    "What if I earn $500 more quarterly?"
  ]) {
    const response=ask(prompt);
    assert.match(response,/one recurring monthly change/);
    assert.doesNotMatch(response,/new monthly difference would be/);
  }
});

test("supported integer durations are used exactly; unsupported durations prompt clarification", () => {
  assert.match(ask("What if I earn $500 more per month for 2 months?"), /Over 2 months, that is \+\$1,000\.00/);
  assert.match(ask("What if I earn $500 more for 7 months?"), /Over 7 months, that is \+\$3,500\.00/);
  assert.match(ask("What if I earn $500 more?"), /12-month duration is assumed/);
  for (const duration of ["0 months","1.5 months","121 months","2 years"]) {
    assert.match(ask("What if I earn $500 more for "+duration+"?"), /one recurring monthly change/);
  }
});

test("ambiguous scenario inputs are not silently calculated", () => {
  for (const prompt of [
    "What if I earn $500 more and add a $200 bill?",
    "What if I earn $500 or $700 more?",
    "What if I cut my income by $500?",
    "What if I earn -$500 more?",
    "What if I earn $12,34 more?",
    "What if I earn $12.345 more?"
  ]) {
    assert.match(ask(prompt), /one recurring monthly change/);
  }
});

test("monthly expense increase correctly lowers the cash-flow difference", () => {
  const response=ask("What if I add a $100 new bill for 3 months?");
  assert.match(response,/Over 3 months, that is -\$300\.00/);
  assert.match(response,/\$3,230\.00/);
});
