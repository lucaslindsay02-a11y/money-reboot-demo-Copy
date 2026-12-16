/**
 * Reboot AI guided preview: transparent, local calculations using fictional app entries.
 * This is NOT an LLM or a network API. Do not transmit financial records.
 */
const usd = (n) => new Intl.NumberFormat("en-US", {style:"currency",currency:"USD",maximumFractionDigits:2}).format(n);
const amount = (n) => {
  const value = (typeof n === "number" || typeof n === "string") && String(n).trim() !== "" ? Number(n) : NaN;
  return Number.isFinite(value) && value >= 0 && value <= 1e12 ? value : 0;
};
const rows = (value) => Array.isArray(value) ? value : [];

export function summarizeRebootData(document, month) {
  const doc = document && typeof document === "object" ? document : {};
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month)) ? String(month) : "";
  const transactions = rows(doc.tx).filter(row => row && typeof row.date === "string" && row.date.startsWith(period) && period);
  const categories = Object.create(null);
  let income = 0, spending = 0;
  for (const item of transactions) {
    const value = amount(item.amount);
    if (item.type === "Income") income += value;
    if (item.type === "Expense") {
      spending += value;
      const category = typeof item.category === "string" && item.category ? item.category : "Other";
      categories[category] = (categories[category] || 0) + value;
    }
  }
  const subscriptions = rows(doc.sub).reduce((sum, item) => sum + amount(item?.amount), 0);
  const goals = rows(doc.goal).filter(x => x && typeof x === "object");
  const debts = rows(doc.debt).filter(x => x && typeof x === "object");
  const limitsByMonth = doc.budget && typeof doc.budget === "object" && !Array.isArray(doc.budget) ? doc.budget[period] : null;
  const budgets = limitsByMonth && typeof limitsByMonth === "object" && !Array.isArray(limitsByMonth) ? limitsByMonth : {};
  const overBudget = Object.entries(budgets)
    .filter(([name, limit]) => (categories[name] || 0) > amount(limit))
    .map(([name, limit]) => ({name, limit: amount(limit), spent: categories[name]}))
    .sort((a,b) => b.spent - b.limit - (a.spent - a.limit));
  return {
    month:period, income, spending, net:income-spending, categories,
    sortedCategories:Object.entries(categories).sort((a,b) => b[1]-a[1]),
    subscriptions, goals, debts, budgets, overBudget,
    totalDebt:debts.reduce((sum, item) => sum + amount(item.balance), 0),
    saved:goals.reduce((sum, item) => sum + amount(item.saved), 0),
    transactions:transactions.length
  };
}

function readScenario(question) {
  const lower = question.toLowerCase();
  const found = question.match(/\$\s*(\d[\d,]*(?:\.\d+)?)/) ||
    question.match(/\b(?:by|extra|additional|another)\s+(\d[\d,]*(?:\.\d+)?)/i);
  if (!found) return null;
  let deltaSign = null, description = "";
  if (/\b(cut|reduce|lower|spend less|save on)\b/.test(lower)) {
    deltaSign = 1; description = "Reducing monthly spending";
  } else if (/\b(raise|earn|earned|earning|make|making|income|salary|paycheck)\b/.test(lower) &&
      /\b(more|higher|extra|additional|increase|raise|make|making|earn|earning)\b/.test(lower)) {
    deltaSign = 1; description = "Increasing monthly income";
  } else if (/\b(add|new bill|extra bill|cost more|spend more)\b/.test(lower)) {
    deltaSign = -1; description = "Adding monthly costs";
  }
  if (deltaSign === null) return null;

  // This preview models one recurring monthly change only. Never silently
  // reinterpret weekly, annual, one-time or otherwise ambiguous amounts.
  if (/\b(weeks?|weekly|biweekly|fortnightly|days?|daily|years?|yearly|annual(?:ly)?|hours?|hourly|one[- ]time|once|every other|per check|per paycheck|each paycheck|per pay period|twice|semi[- ]?monthly|fortnights?|quarterly|quarters?|bimonthly|lump sum)\b/.test(lower) ||
      /\b(?:per|every|each)\s+\d+(?:\.\d+)?\s*months?\b/.test(lower) ||
      /\b(?:cut|reduce|lower)\b.*\b(?:income|salary|paycheck)\b/.test(lower) ||
      /\b(?:and|plus|minus|instead|versus|vs\.?|or)\b/.test(lower) ||
      /[-−+]\s*\$/.test(question) ||
      (question.match(/\$/g)||[]).length>1 ||
      !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(found[1])) {
    return {clarify:true};
  }
  const value = Number(found[1].replace(/,/g,""));
  if (!(value > 0 && value <= 1000000)) return {clarify:true};
  const periods = [...lower.matchAll(/\b(\d+(?:\.\d+)?)\s*months?\b/g)];
  const remainder = question.slice(0,found.index)+question.slice(found.index+found[0].length);
  // Ignore a single recognized duration when looking for competing numbers.
  if (periods.length>1 || /\d/.test(remainder.replace(/\b\d+(?:\.\d+)?\s*months?\b/i,""))) return {clarify:true};
  const months = periods.length ? Number(periods[0][1]) : 12;
  if (!Number.isInteger(months) || months<1 || months>120) return {clarify:true};
  return {delta:deltaSign*value, description, months, assumedMonths:periods.length===0};
}

export function answerRebootQuestion(question, document, month) {
  const text = String(question || "").trim().slice(0,320);
  const q = text.toLowerCase();
  const s = summarizeRebootData(document, month);
  if (!text) return "Ask a question about your sample financial entries.";
  if (!s.month) return "Choose a month in the dashboard first so I can use the correct sample records.";

  const scenario = readScenario(text);
  if (scenario?.clarify) {
    return "This preview supports one recurring monthly change at a time, over 1–120 whole months. Enter a single fictional monthly amount, for example: 'What if I earn $500 more per month for 6 months?' I won't convert other frequencies or combine amounts automatically.";
  }
  if (scenario) {
    const change = scenario.delta * scenario.months;
    const net = s.net + scenario.delta;
    return scenario.description + " by " + usd(Math.abs(scenario.delta)) + " per month changes the hypothetical monthly difference by " +
      (scenario.delta < 0 ? "-" : "+") + usd(Math.abs(scenario.delta)) + ". Over " + scenario.months +
      " months, that is " + (change < 0 ? "-" : "+") + usd(Math.abs(change)) +
      " relative to the unchanged scenario. With the selected month's sample income and expenses held constant, the new monthly difference would be " +
      usd(net) + ". " + (scenario.assumedMonths ? "A 12-month duration is assumed. " : "") + "This is simple arithmetic, not a forecast; taxes, timing, inflation and other changes aren't included.";
  }

  if (/\b(where|biggest|most|top|categories|category|spending|spend on)\b/.test(q) &&
      !/\b(save|saving|debt|goal|subscription|budget)\b/.test(q)) {
    if (!s.sortedCategories.length) return "I don't see any recorded sample expenses for " + s.month + ". Add a fictional expense or choose another month to see the biggest spending category.";
    const [name, cost] = s.sortedCategories[0];
    return "For " + s.month + ", your largest recorded sample expense category is " + name + ": " +
      usd(cost) + " (" + (s.spending ? (cost / s.spending * 100).toFixed(1) : "0") +
      "% of " + usd(s.spending) + " in total tracked spending). " +
      (s.sortedCategories.length > 1 ? "The next category is " + s.sortedCategories[1][0] + " at " + usd(s.sortedCategories[1][1]) + ". " : "") +
      "These are entered transactions, not bank-verified spending.";
  }

  if (/\b(subscription|subscriptions|recurring services|streaming)\b/.test(q)) {
    if (!s.subscriptions) return "There are no recurring subscriptions in your sample list. Add a fictional service on the Subscriptions page.";
    return "Your listed subscriptions total " + usd(s.subscriptions) + " per month, or " + usd(s.subscriptions*12) +
      " over 12 months at unchanged prices. This is a separate recurring list and may overlap with expenses already entered, so I haven't added it to your tracked spending.";
  }

  if (/\b(budget|over budget|limit|overspend)\b/.test(q)) {
    const limits = Object.keys(s.budgets).length;
    if (!limits) return "No sample category budgets are set for " + s.month + ". Set a budget to compare spending against limits.";
    if (!s.overBudget.length) return "None of the " + limits + " category limits recorded for " + s.month + " are exceeded by the current sample transactions. Unrecorded expenses could change this.";
    return "For " + s.month + ", " + s.overBudget.map(row => row.name + " is " + usd(row.spent-row.limit) +
      " over its " + usd(row.limit) + " limit").join("; ") + ". This compares entered expenses with the limits you set.";
  }

  if (/\b(debt|credit card|interest|pay off|payoff|apr)\b/.test(q)) {
    const active = s.debts.filter(d => amount(d.balance) > 0).sort((a,b) => amount(b.apr)-amount(a.apr));
    if (!active.length) return "No outstanding sample debt is recorded. Add a fictional balance and APR to explore repayment strategies in the Debt freedom planner.";
    const top = active[0];
    return "Your tracked sample debt totals " + usd(s.totalDebt) + ". The highest listed APR is " +
      (typeof top.name === "string" ? top.name : "a debt") + " at " + amount(top.apr).toFixed(2) +
      "% with a " + usd(amount(top.balance)) + " balance. The Debt freedom planner can compare highest-interest-first and smallest-balance-first using a monthly payment you choose. Actual minimums and fees aren't available here.";
  }

  if (/\b(goals?|emergency fund|savings targets?|save for)\b/.test(q)) {
    if (!s.goals.length) return "No sample savings goals are recorded. Add a goal and target to see a monthly savings amount.";
    const incomplete = s.goals.find(g => amount(g.target) > amount(g.saved));
    if (!incomplete) return "Your entered sample savings goals have all reached their targets. Review the figures before treating them as real savings.";
    const remaining = Math.max(0, amount(incomplete.target)-amount(incomplete.saved));
    return "For " + String(incomplete.name || "your goal") + ", the sample target is " +
      usd(amount(incomplete.target)) + " and the recorded saved amount is " + usd(amount(incomplete.saved)) +
      ". That leaves " + usd(remaining) + ", which is " + usd(remaining/12) +
      " per month over 12 months with no interest or investment returns. No transfers will occur.";
  }

  if (/\b(save|saving|afford|left|remaining|surplus|cash flow|income|make|earn)\b/.test(q)) {
    if (s.income <= 0) return "There is no sample income recorded for " + s.month + ", so I can't estimate money left over. Add fictional income and expenses for the same month.";
    return "For " + s.month + ", the app records " + usd(s.income) + " in income minus " + usd(s.spending) +
      " in expenses = " + usd(s.net) + " difference. " +
      (s.net > 0 ? "That is an illustrative upper bound on possible savings before any missing expenses, obligations, or transfers." :
       "The sample spending is at least as high as recorded income, so this month doesn't show a positive leftover amount.") +
      " This is not a live account balance or a promise of available cash.";
  }

  return "In this first guided preview, I can calculate sample spending categories, monthly cash flow, budget limits, subscriptions, debt balances, savings goals, and what-if changes such as 'What if I earn $500 more?'. A generative AI chat model isn't connected yet.";
}
