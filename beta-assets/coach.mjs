import {
  cents,
  usd,
  localDate,
  move,
  watch,
  weeklyReview,
  askedPrice,
  nextPayday,
  signedRoom,
  unpaid,
  total,
} from './coach-timing.mjs';
import { scenarios } from './coach-scenarios.mjs';
import { nearestTopic } from './coach-language.mjs';

export const labels = Object.freeze({
  weekly: 'My week',
  summary: 'Monthly summary',
  spending: 'Where did my money go?',
  limits: 'Am I over budget?',
  payday: 'Until payday',
  bills: 'Upcoming bills',
  savings: 'Find savings',
  debt: 'My debts',
  goals: 'My goals',
  subscriptions: 'My subscriptions',
  compare: 'Compare months',
});
const sensitive =
  /\b(password|passcode|social security|ssn|pin|routing number|account number|card number|bank login)\b|(?:\d[ -]?){9,}/i;
const outOfScope =
  /\b(crypto|bitcoin|invest\w*|stock[s]?|etf|securities|tax(?:es)?|bankruptcy|legal|transfer|send money|wire money|log in|place an order|guarantee|gambl\w*|betting|credit score|mortgage rate)\b/i;
const categoryWords = {
  food: ['groceries', 'grocery', 'dining', 'restaurants'],
  transport: ['gas', 'transportation'],
  housing: ['rent'],
};
const byName = (q, name) => (' ' + q + ' ').includes(' ' + name.toLowerCase() + ' ');
const rowsByCost = (t) =>
  Object.entries(t.categories)
    .map(([name, n]) => [name, cents(n)])
    .sort((a, b) => b[1] - a[1]);
const missing = {
  title: 'I need more of your plan',
  body: 'Enter take-home pay and expenses for this month to see what’s left. You can still check upcoming bills or use a cash amount for payday.',
  actions: ['Until payday', 'Upcoming bills'],
};
const prompt = {
  title: 'What would you like to check?',
  body: 'Try “Can we afford $65 a month for 4 months?” or choose a topic below.',
  actions: ['Check a purchase', 'Until payday', 'Find savings', 'My debts', 'My goals', 'Compare months'],
};

function classify(q) {
  if (
    /payday|pay ?check|get paid|(?:until|through|before|by) (?:next )?(?:tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)/.test(
      q
    )
  )
    return 'payday';
  if (/last month|previous month|compare months/.test(q)) return 'compare';
  if (/subscription|recurring services/.test(q)) return 'subscriptions';
  if (/\b(bills?|due|overdue)\b/.test(q)) return 'bills';
  if (/\b(goals?|targets?)\b/.test(q)) return 'goals';
  if (/\b(debts?|loans?|apr|pay off|payoff|cards?)\b/.test(q)) return 'debt';
  if (/\b(sav(?:e|ings?)|cut back|cut down|trim|reduce|free up|spend less)\b/.test(q)) return 'savings';
  if (/\b(budget|limits?|over|overspend|overspent)\b/.test(q) && !/left over/.test(q)) return 'limits';
  if (/\b(spend|spent|spending|categories|expenses?|biggest|most|purchases?)\b|money go/.test(q))
    return 'spending';
  if (/\b(left|income|cash flow|remaining|summary|surplus|balance)\b/.test(q)) return 'summary';
  return nearestTopic(q);
}

export function coach(doc, month, today = localDate(), calculate = globalThis.moneyRebootBudget) {
  // Share the dashboard's cent rounding, category logic and month boundaries.
  const transactions = (doc.tx || []).filter(Boolean);
  const t = calculate(transactions, month, doc.budget?.[month] || {});
  const net = Math.round(t.remaining * 100);
  const ranked = rowsByCost(t);
  const caps = t.budgets.filter((b) => b.limit !== null).sort((a, b) => a.remaining - b.remaining);
  const over = caps.filter((x) => x.remaining < 0);
  const forecast = scenarios(t);
  let topic;
  const monthName = new Date(month + '-01T12:00:00Z').toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const summary = !t.income
    ? missing
    : {
        title: signedRoom(net) + ' in ' + monthName,
        warning: net < 0,
        body: usd(cents(t.income)) + ' in income minus ' + usd(cents(t.spending)) + ' in recorded expenses.',
        fine: 'Your budget only knows the transactions you enter. Check unpaid bills and pending purchases separately.',
        actions: ['Check a purchase', 'Until payday', 'Find savings'],
      };
  const headsUp = watch(doc, today);
  const weekly = weeklyReview(doc, today);
  const tight = caps.filter(
    (b) => b.limit > 0 && b.spent > 0 && b.remaining >= 0 && cents(b.spent) * 100 >= cents(b.limit) * 80
  )[0];
  const budgetNote = tight
    ? tight.category +
      ' has ' +
      usd(cents(tight.remaining)) +
      ' left of ' +
      usd(cents(tight.limit)) +
      ' in ' +
      monthName +
      '.'
    : '';
  const end = move(month + '-28', 4).slice(0, 7) + '-01';
  const unrecorded = total(unpaid(doc, month + '-01', end));
  const afterBills = net - unrecorded;
  const billCheck = !t.income
    ? missing
    : {
        title: signedRoom(afterBills) + ' if all unpaid bills are additional',
        body: 'Check the list against your transactions. A bill left marked unpaid can already be included in expenses.',
        rows: [
          ['Income less recorded expenses', usd(net)],
          ['Unpaid calendar bills in ' + month, '−' + usd(unrecorded)],
        ],
        warning: afterBills < 0,
        actions: ['Upcoming bills', 'Until payday'],
      };
  const gap = !!(unrecorded && t.income && afterBills < 0);
  const warning = gap
    ? usd(-afterBills) + ' short if all unpaid bills for ' + monthName + ' are extra'
    : headsUp.count
      ? headsUp.title
      : over.length
        ? over[0].category + ' is ' + usd(cents(-over[0].remaining)) + ' over its limit.'
        : net < 0 && t.income
          ? 'Recorded spending exceeds income by ' + usd(-net) + '.'
          : '';
  function explain(kind, text = '') {
    switch (kind) {
      case 'weekly':
        return weekly;
      case 'summary':
        return summary;
      case 'bills':
        return headsUp;
      case 'payday':
        return {
          title: 'Plan through payday',
          body: 'Use cash you have today, after cleared expenses. I’ll set aside your cushion and unpaid calendar bills due before payday.',
          payday: { today, date: nextPayday(doc, today, text), amount: askedPrice(text) },
        };
      case 'compare': {
        const prev = move(month + '-01', -1).slice(0, 7);
        const old = calculate(transactions, prev);
        if (!(old.income || old.spending) || !(t.income || t.spending))
          return {
            title: 'I need two months of entries',
            body: 'Record activity for ' + prev + ' and ' + month + ' to compare them.',
          };
        const diff = cents(t.spending) - cents(old.spending);
        const changes = [...new Set([...Object.keys(t.categories), ...Object.keys(old.categories)])]
          .map((n) => [n, cents(t.categories[n]) - cents(old.categories[n])])
          .filter(([, n]) => n !== 0)
          .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
        return {
          title:
            diff === 0
              ? 'Recorded spending is unchanged'
              : usd(Math.abs(diff)) + (diff > 0 ? ' more' : ' less') + ' in expenses',
          body:
            usd(cents(t.spending)) +
            ' in ' +
            month +
            ' compared with ' +
            usd(cents(old.spending)) +
            ' in ' +
            prev +
            '. Partial months can look very different.',
          rows: changes.map(([n, x]) => [n, (x > 0 ? '+' : '') + usd(x)]),
          actions: ['Find savings', 'Am I over budget?'],
        };
      }
      case 'spending': {
        if (!ranked.length)
          return {
            title: 'No expenses recorded for ' + month,
            body: 'Enter a purchase to see where your money went.',
          };
        const [name, amount] = ranked[0];
        return {
          title: name + ' leads at ' + usd(amount),
          body:
            'That’s ' +
            ((amount / cents(t.spending)) * 100 || 0).toFixed(1) +
            '% of ' +
            usd(cents(t.spending)) +
            ' recorded spending.',
          rows: ranked.map(([n, v]) => [n, usd(v)]),
          actions: ['Break it down', 'Am I over budget?', 'Compare months', 'Find savings'],
        };
      }
      case 'limits':
        return !caps.length
          ? {
              title: 'No category limits yet',
              body: 'Set a monthly limit in Budgets to compare it with recorded spending.',
              actions: [labels.spending],
            }
          : {
              title: over.length
                ? over[0].category + ' is ' + usd(cents(-over[0].remaining)) + ' over'
                : 'Within your recorded limits',
              warning: !!over.length,
              body: 'These compare your recorded spending with the categories you’ve limited.',
              rows: caps.map((b) => [b.category, usd(cents(b.spent)) + ' of ' + usd(cents(b.limit))]),
              actions: ['Find savings', 'Compare months'],
            };
      case 'savings': {
        const subs = (doc.sub || []).filter((x) => cents(x?.amount)).sort((a, b) => b.amount - a.amount);
        const flexible = ranked.find(([n, v]) => v > 0 && /^(shopping|entertainment|dining|food)$/i.test(n));
        const rows = [];
        if (flexible) {
          const [name, spent] = flexible,
            cut = Math.floor(spent / 10);
          if (cut) rows.push(['10% less on ' + name + ' (' + usd(spent) + ')', usd(cut) + '/mo']);
        }
        if (subs.length)
          rows.push(['Review ' + (subs[0].name || 'subscription'), usd(cents(subs[0].amount)) + '/mo']);
        if (over.length)
          rows.push([
            'Bring ' + over[0].category + ' back to its limit',
            usd(cents(-over[0].remaining)) + '/mo',
          ]);
        if (!rows.length)
          return {
            title: 'Let’s look for room to save',
            body: 'Add a spending limit, a subscription, or expenses like food and shopping to see specific options.',
            actions: [labels.spending, 'My goals'],
          };
        return {
          title: 'Start with one change',
          body: 'These are separate possibilities based on your entries. Check what you can actually change next month.',
          rows,
          fine: 'Ideas may overlap. A subscription only affects recorded spending if you entered the payment.',
          actions: ['My subscriptions', 'My goals'],
        };
      }
      case 'subscriptions': {
        const subs = (doc.sub || []).filter((x) => cents(x?.amount));
        const amount = subs.reduce((n, x) => n + cents(x.amount), 0);
        return {
          title: amount ? usd(amount) + ' a month in subscriptions' : 'No subscriptions recorded',
          body: amount
            ? usd(amount * 12) +
              ' for a year at current prices. I haven’t deducted these again from spending.'
            : 'Add services and their monthly cost to check recurring charges.',
          rows: subs.map((x) => [x.name || 'Service', usd(cents(x.amount))]),
          actions: ['Find savings'],
        };
      }
      case 'goals': {
        const goals = (doc.goal || []).filter((g) => cents(g?.target) > 0);
        const rows = goals.map((g) => [g.name || 'Goal', Math.max(0, cents(g.target) - cents(g.saved))]);
        const need = rows.reduce((n, [, v]) => n + Math.ceil(v / 12), 0);
        return {
          title: !rows.length
            ? 'No goals recorded'
            : !need
              ? 'You’ve reached your recorded goals'
              : usd(need) + ' a month for a year',
          body: !goals.length
            ? 'Set a target and record what you’ve saved to see the gap.'
            : 'These are the amounts left to save. Goal planner can compare different timelines without assuming interest.',
          rows: rows.map(([n, v]) => [n, v ? usd(v) + ' to go' : 'Reached']),
          actions: ['Find savings'],
        };
      }
      case 'debt': {
        const debts = (doc.debt || [])
          .filter((x) => cents(x?.balance))
          .sort((a, b) => (+b.apr || 0) - (+a.apr || 0));
        const due = debts.reduce((sum, d) => sum + cents(d.balance), 0);
        return {
          title: due ? usd(due) + ' in recorded debt' : 'No positive debt balances recorded',
          body: due
            ? 'Here are the highest entered rates first. Open Debt payoff to compare payoff dates using your minimums.'
            : 'Enter balances and APRs to compare them.',
          rows: debts.map((d) => [
            d.name || 'Debt',
            usd(cents(d.balance)) +
              (d.apr != null && d.apr !== '' ? ' · ' + d.apr + '% APR' : ' · APR missing'),
          ]),
        };
      }
      default:
        return { ...prompt, unknown: true };
    }
  }
  function ask(question) {
    const text = String(question).slice(0, 320).trim();
    const q = text
      .toLowerCase()
      .replace(/[?!.,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (sensitive.test(text) || outOfScope.test(text)) {
      forecast.reset();
      topic = null;
      return {
        title: 'Let’s keep this to your budget',
        body: 'Leave out passwords and account numbers. I can compare costs and plan bills. I can’t move money or give investment, tax or legal advice.',
        private: true,
      };
    }
    if (/\b(bank(?:ing|s)?|checking account|linked accounts?|available balance|plaid)\b/.test(q)) {
      forecast.reset();
      topic = null;
      return {
        title: 'No live bank connection',
        body: 'I can see your plan entries only. The amount left in your monthly budget can differ from what’s in checking. Choose Until payday to check a cash amount against upcoming bills. Keep bank credentials out of chat.',
        actions: ['Until payday', 'Upcoming bills'],
      };
    }
    if (
      /\b(payday|get paid|(?:until|through|before|by) (?:next )?(?:tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day))\b/.test(
        q
      )
    ) {
      forecast.reset();
      topic = 'payday';
      return explain(topic, text);
    }
    if (
      /\b(after (?:my |all |unpaid )?bills|after (?:my |all )?expenses and bills|check unpaid bills)\b/.test(
        q
      ) &&
      !/[0-9$]/.test(text)
    ) {
      forecast.reset();
      topic = 'bills';
      return billCheck;
    }
    if (/\b(bills? due|upcoming bills?|due this week)\b/.test(q) && !text.includes('$')) {
      forecast.reset();
      topic = 'bills';
      return headsUp;
    }
    if (
      /\b(my week|this week|last (?:7|seven) days|week in review|weekly review)\b/.test(q) &&
      !text.includes('$') &&
      !/\b(bill|bills|due|afford|buy|purchase|next week)\b/.test(q)
    ) {
      forecast.reset();
      topic = 'weekly';
      return weekly;
    }
    const scenario = forecast.ask(text);
    if (scenario) {
      topic = 'scenario';
      if (scenario.scenario && unrecorded && scenario.room[0] >= 0 && scenario.room[0] < unrecorded) {
        scenario.warning = true;
        scenario.body +=
          ' If ' +
          usd(unrecorded) +
          ' of listed unpaid bills still need to come out, you’d be ' +
          usd(unrecorded - scenario.room[0]) +
          ' short this month.';
      }
      return scenario;
    }
    forecast.reset();
    if (/\b(afford|swing|buy|purchase|cost of)\b/.test(q)) return prompt;
    if (/\b(last month|previous month)\b/.test(q)) {
      topic = 'compare';
      return explain('compare');
    }
    const budget = t.budgets.find((b) =>
      [
        b.category,
        ...(Object.hasOwn(categoryWords, b.category.toLowerCase())
          ? categoryWords[b.category.toLowerCase()]
          : []),
      ].some((n) => byName(q, n))
    );
    if (budget && !/\b(cut|save|reduce)\b/.test(q)) {
      const { category, spent, limit, remaining } = budget;
      topic = 'category';
      return {
        title: usd(cents(spent)) + ' spent on ' + category,
        body:
          limit === null
            ? 'You haven’t set a monthly limit here.'
            : usd(cents(Math.abs(remaining))) +
              (remaining < 0 ? ' over' : ' left against') +
              ' your ' +
              usd(cents(limit)) +
              ' limit.',
        warning: remaining < 0,
        actions: ['Find savings', 'Compare months'],
      };
    }
    if (/\b(spend|spent|spending) on \w/.test(q))
      return {
        title: 'I couldn’t match that category',
        body: 'Use the category name in your plan, or check the full breakdown.',
        actions: [labels.spending],
      };
    if (topic === 'spending' && /\b(which ones|more detail|break it down|show me)\b/.test(q)) {
      const rows = transactions
        .filter((x) => x.type === 'Expense' && x.date?.slice(0, 7) === month)
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5);
      return {
        title: 'Largest individual expenses',
        body: 'Up to five recorded purchases for ' + month + '.',
        rows: rows.map((x) => [x.name || x.category, usd(cents(x.amount))]),
      };
    }
    topic = classify(q);
    return explain(topic, text);
  }
  return {
    ask,
    summary,
    warning,
    headsUp,
    weekly,
    budgetNote,
    warningTopic: gap
      ? 'Check unpaid bills'
      : headsUp.count
        ? labels.bills
        : over.length
          ? labels.limits
          : labels.savings,
  };
}
