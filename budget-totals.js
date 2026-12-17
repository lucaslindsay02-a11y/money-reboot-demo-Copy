// Shared by the dashboard, monthly review and server-side review fixture.
// Input amounts and limits are dollars. Accumulate in cents before formatting.
(function () {
  'use strict';
  const cents = value => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
  };
  function calculate(transactions, month, limits = {}) {
    let income = 0, spending = 0;
    const spent = new Map();
    for (const row of transactions) {
      if (String(row.date).slice(0, 7) !== month) continue;
      const amount = cents(row.amount);
      if (row.type === 'Income') income += amount;
      if (row.type !== 'Expense') continue;
      spending += amount;
      const category = String(row.category || 'Other');
      spent.set(category, (spent.get(category) || 0) + amount);
    }
    const categories = Object.create(null);
    const budgets = [];
    for (const category of new Set([...Object.keys(limits), ...spent.keys()])) {
      const used = spent.get(category) || 0;
      const limit = Object.hasOwn(limits, category) ? cents(limits[category]) : null;
      if (spent.has(category)) categories[category] = used / 100;
      budgets.push({category, spent: used / 100, limit: limit === null ? null : limit / 100,
        remaining: limit === null ? null : (limit - used) / 100});
    }
    return {income: income / 100, spending: spending / 100, remaining: (income - spending) / 100,
      categories, budgets};
  }
  if (typeof module === 'object' && module.exports) module.exports = calculate;
  else window.moneyRebootBudget = calculate;
})();
