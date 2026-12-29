// Dates are local calendar dates. UTC is used only for arithmetic on the labels.
export const cents = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 1e12 ? Math.round(n * 100) : 0;
};
export const usd = (n) =>
  (n / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: n % 100 ? 2 : 0,
  });
export const signedRoom = (n) => usd(Math.abs(n)) + (n < 0 ? ' short' : ' left');
const day = 86400000;
export function localDate(now = new Date()) {
  return new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
const stamp = (d) => Date.parse(d + 'T00:00:00Z');
export const move = (date, days) => new Date(stamp(date) + days * day).toISOString().slice(0, 10);
function valid(d) {
  return /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(stamp(d)) && move(d, 0) === d;
}
export const when = (date) =>
  new Date(stamp(date)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
export const total = (rows) => rows.reduce((n, x) => n + x.cost, 0);

// Same inclusive start, exclusive end and per-month paid markers as Paycheck Planner.
export function unpaid(doc, from, to) {
  if (!valid(from) || !valid(to) || to <= from || to > move(from, 94)) return [];
  const rows = [];
  for (let first = from.slice(0, 7) + '-01'; first < to; ) {
    const ym = first.slice(0, 7);
    const last = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).getUTCDate();
    for (const bill of doc.bills || []) {
      if (!bill || !cents(bill.amount) || doc.billPaid?.[bill.id + '@' + ym]) continue;
      const due =
        bill.recurrence === 'monthly'
          ? move(first, Math.min(last, Math.max(1, Math.floor(Number(bill.day)) || 1)) - 1)
          : bill.recurrence === 'once'
            ? bill.date
            : null;
      if (valid(due) && due.startsWith(ym) && due >= from && due < to)
        rows.push({ date: due, name: String(bill.name || 'Bill'), cost: cents(bill.amount) });
    }
    first = move(first, last);
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

export function nextPayday(doc, today, text) {
  const iso = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  if (iso) return valid(iso) && iso > today && iso <= move(today, 62) ? iso : '';
  if (/\btomorrow\b/i.test(text)) return move(today, 1);
  const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].findIndex(
    (w) => text.toLowerCase().split(/\W+/).includes(w)
  );
  if (weekday >= 0) return move(today, (weekday - new Date(stamp(today)).getUTCDay() + 7) % 7 || 7);
  if (/\d/.test(text)) return '';
  return (
    (doc.paycheckPlans || [])
      .filter(
        (p) => valid(p?.from) && p.from <= today && valid(p.to) && p.to > today && p.to <= move(today, 62)
      )
      .map((p) => p.to)
      .sort()[0] || ''
  );
}

export function watch(doc, today) {
  const due = unpaid(doc, today, move(today, 7));
  const past = unpaid(doc, today.slice(0, 7) + '-01', today);
  const all = [...past, ...due];
  const label = [];
  if (past.length) label.push(usd(total(past)) + ' still marked unpaid earlier this month');
  if (due.length) label.push(usd(total(due)) + ' due in the next 7 days');
  return {
    title: label.join(' · ') || 'No unpaid bills listed for the next 7 days',
    body: all.length
      ? 'Check the Bills Calendar before counting these again. Marking a bill paid and recording an expense are separate steps.'
      : 'Only entries in your Bills Calendar appear here. Add upcoming due dates to see reminders.',
    rows: all.map((x) => [when(x.date) + ' · ' + x.name, usd(x.cost)]),
    actions: ['Until payday', 'Monthly summary'],
    count: all.length,
  };
}

export function payday(doc, today, date, cash, reserve, price = '', pending = '') {
  const days = (stamp(date) - stamp(today)) / day;
  const ok = (v) => /^\d{1,9}(?:\.\d{1,2})?$/.test(v) && Number(v) <= 100000000;
  if (
    !valid(date) ||
    days < 1 ||
    days > 62 ||
    !ok(cash) ||
    !ok(reserve) ||
    (price !== '' && !ok(price)) ||
    (pending !== '' && !ok(pending))
  )
    return {
      error: 'Choose a payday 1–62 days away and enter valid nonnegative amounts to the nearest cent.',
    };
  const bills = unpaid(doc, today, date),
    past = unpaid(doc, today.slice(0, 7) + '-01', today);
  const room = cents(cash) - cents(reserve) - total(bills) - cents(pending);
  const left = room - cents(price);
  const proposed = cents(price) > 0;
  const explanation = proposed
    ? signedRoom(room) +
      ' before the purchase. ' +
      (room < 0
        ? 'The ' + usd(cents(price)) + ' purchase would widen the gap.'
        : left < 0
          ? 'The ' + usd(cents(price)) + ' purchase exceeds that amount.'
          : 'After ' +
            usd(cents(price)) +
            ', that leaves up to ' +
            usd(Math.floor(left / days)) +
            ' a day for ' +
            days +
            (days === 1 ? ' day.' : ' days.'))
    : '';
  // Monthly entries do not have a creation date. Never invent an overdue
  // amount from before the user started their budget.
  const carry = unpaid(
    { bills: (doc.bills || []).filter((b) => b?.recurrence === 'once'), billPaid: doc.billPaid },
    move(today.slice(0, 7) + '-01', -7),
    today.slice(0, 7) + '-01'
  );
  const earlier =
    (past.length
      ? usd(total(past)) + ' still marked unpaid earlier this month is excluded. Check it first. '
      : '') +
    (carry.length ? usd(total(carry)) + ' from last month is still marked unpaid and excluded. ' : '');
  return {
    title: signedRoom(left) + (proposed ? ' after the purchase' : ' before ' + when(date)),
    body: proposed
      ? explanation
      : left < 0
        ? 'Your listed commitments exceed the cash you entered.'
        : 'That averages up to ' +
          usd(Math.floor(left / days)) +
          ' a day over ' +
          days +
          (days === 1 ? ' day.' : ' days.') +
          ' Allow for any other expenses first.',
    rows: [
      ['Cash today', usd(cents(cash))],
      ...bills.map((x) => [when(x.date) + ' · ' + x.name, '−' + usd(x.cost)]),
      ...(cents(pending) ? [['Other pending charges', '−' + usd(cents(pending))]] : []),
      ['Cash cushion', '−' + usd(cents(reserve))],
      ...(proposed ? [['Proposed purchase', '−' + usd(cents(price))]] : []),
    ],
    warning: left < 0 || past.length > 0 || carry.length > 0,
    attention: earlier,
    fine:
      earlier +
      'Includes unpaid calendar bills ' +
      (days === 1 ? 'for ' + when(today) : 'from ' + when(today) + ' through ' + when(move(date, -1))) +
      '. Check older bills and other expenses. No bank balance is read.',
    actions: ['Until payday', 'Upcoming bills'],
  };
}

// Use equal, adjacent local-calendar windows. No extrapolation from sparse data.
export function weeklyReview(doc, today) {
  const start = move(today, -6),
    prior = move(today, -13);
  const buckets = [new Map(), new Map()];
  const sums = [0, 0];
  for (const tx of doc.tx || []) {
    if (!tx || tx.type !== 'Expense' || !valid(tx.date) || tx.date < prior || tx.date > today) continue;
    const value = cents(tx.amount);
    if (!value) continue;
    const i = tx.date < start ? 0 : 1;
    const category = String(tx.category || 'Other');
    buckets[i].set(category, (buckets[i].get(category) || 0) + value);
    sums[i] += value;
  }
  const [old, recent] = sums;
  const diff = recent - old;
  const bills = unpaid(doc, today, move(today, 7));
  const due = bills[0];
  const actions = ['Upcoming bills', 'Until payday', 'Am I over budget?'];
  const rows = [];
  const lines = [];
  const both = old > 0 && recent > 0;
  if (both) {
    const changes = [...new Set([...buckets[0].keys(), ...buckets[1].keys()])]
      .map((name) => ({ name, change: (buckets[1].get(name) || 0) - (buckets[0].get(name) || 0) }))
      .filter((x) => x.change)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    const first = changes[0];
    if (first)
      lines.push(
        first.name +
          ' changed the most, ' +
          (first.change > 0 ? 'up ' : 'down ') +
          usd(Math.abs(first.change)) +
          ' from the previous seven days.'
      );
    rows.push([when(prior) + ' – ' + when(move(start, -1)), usd(old)]);
  } else if (recent) {
    const [name, amount] = [...buckets[1]].sort((a, b) => b[1] - a[1])[0];
    lines.push(
      name +
        ' was the largest category at ' +
        usd(amount) +
        '. The prior week has no recorded spending to compare.'
    );
  } else {
    lines.push('Add your recent expenses to see what changed.');
  }
  if (recent) rows.push([when(start) + ' – ' + when(today), usd(recent)]);
  if (due) {
    lines.push(
      'Next up is ' +
        due.name +
        ' (' +
        usd(due.cost) +
        ') ' +
        (due.date === today ? 'today' : due.date === move(today, 1) ? 'tomorrow' : 'on ' + when(due.date)) +
        '.'
    );
    rows.push(['Unpaid bills in the next 7 days', usd(total(bills))]);
  }
  return {
    title: both
      ? diff
        ? usd(Math.abs(diff)) + (diff > 0 ? ' more' : ' less') + ' spent in 7 days'
        : 'Same spending in both weeks'
      : recent
        ? usd(recent) + ' spent in 7 days'
        : 'No expenses entered in 7 days',
    body: lines.join(' '),
    rows,
    actions,
    fine: 'Based on your entries through today. Bills are shown separately. Missing entries can change the comparison.',
  };
}

// A single stated purchase is a starting value, never an automatic decision.
export function askedPrice(text) {
  const s = String(text).trim();
  if (
    !/\b(afford|buy|spend|purchase|cost|pay for|swing)\b/i.test(s) ||
    /\b(each|per|month|monthly|weekly|less|more|save|income|recurring|owe|every|daily|refund)\b/i.test(s)
  )
    return '';
  const match = s.match(/\$((?:\d{1,3}(?:,\d{3})+|\d{1,8})(?:\.\d{1,2})?)(?=\s|[?!]|\.$|$)/);
  if (!match || /[\d$%+-]/.test(s.replace(match[0], ''))) return '';
  const amount = match[1].replaceAll(',', '');
  return +amount > 0 && +amount <= 1000000 ? amount : '';
}
