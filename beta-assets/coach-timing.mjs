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

export function payday(doc, today, date, cash, reserve) {
  const days = (stamp(date) - stamp(today)) / day;
  const ok = (v) => /^\d{1,9}(?:\.\d{1,2})?$/.test(v) && Number(v) <= 100000000;
  if (!valid(date) || days < 1 || days > 62 || !ok(cash) || !ok(reserve))
    return {
      error: 'Choose a payday 1–62 days away and enter valid nonnegative amounts to the nearest cent.',
    };
  const bills = unpaid(doc, today, date),
    past = unpaid(doc, today.slice(0, 7) + '-01', today);
  const left = cents(cash) - cents(reserve) - total(bills);
  return {
    title: signedRoom(left) + ' before ' + when(date),
    body:
      left < 0
        ? 'Your listed bills and cushion exceed the cash you entered.'
        : 'That averages up to ' +
          usd(Math.floor(left / days)) +
          ' a day over ' +
          days +
          (days === 1 ? ' day.' : ' days.') +
          ' Allow for any other expenses first.',
    rows: [
      ['Cash today', usd(cents(cash))],
      ...bills.map((x) => [when(x.date) + ' · ' + x.name, '−' + usd(x.cost)]),
      ['Cash cushion', '−' + usd(cents(reserve))],
    ],
    warning: left < 0 || past.length > 0,
    fine:
      (past.length
        ? usd(total(past)) + ' still marked unpaid earlier this month is excluded. Check it first. '
        : '') +
      'Only unpaid calendar bills from ' +
      when(today) +
      ' through ' +
      when(move(date, -1)) +
      ' are deducted. Check older bills, subscriptions and pending purchases separately. No bank balance is read.',
    actions: ['Until payday', 'Upcoming bills'],
  };
}
