import { usd, signedRoom } from './coach-timing.mjs';

const retry = {
  title: 'Let’s check one change at a time',
  body: 'Try “Can we afford $65 a month for 4 months?” or “What if I spend $45 less each month?” Use dollars and cents. I can compare a one-time purchase or a monthly change.',
  actions: ['Check a purchase', 'Monthly summary'],
};
const kinds = {
  expense: 'New cost',
  saving: 'Spending cut',
  raise: 'Extra income',
  loss: 'Less income',
  deposit: 'Set aside',
};
const number = /(?:\$\s*)?\d[\d,]*(?:\.\d+)?/g;
const duration = /\b(\d+)\s*(?:months?|mos?)\b/i;

function parse(text, prior) {
  const q = text
    .toLowerCase()
    .replace(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) months?\b/g,
      (_, word) =>
        1 +
        'one two three four five six seven eight nine ten eleven twelve'.split(' ').indexOf(word) +
        ' months'
    )
    .replace(/(\d),(?=\s|$)/g, '$1');
  const period = q.match(duration);
  if (/\b(?:every|each|per) \d+ mos?\b|\d+\.\d+\s*months?/.test(q)) return { invalid: true };
  const months = period ? Number(period[1]) : null;
  const stripped = q.replace(duration, ' ');
  const matches = stripped.match(number) || [];
  if (period && !matches.length && !q.includes('$')) return { invalid: true };
  if (!matches.length && !q.includes('$')) return null;
  if (
    matches.length !== 1 ||
    (q.match(/\$/g) || []).length > 1 ||
    /[−+\-]\s*\$?\s*\d|\.\s*\$?\d|\d\s*(?:%|k\b|m\b|thousand|million)|\b(?:per|every|each)\s+\d+\s+months?\b/.test(
      q.replace(/\d\.\d{1,2}\b/g, '0')
    ) ||
    /\b(weeks?|weekly|biweekly|days?|daily|fortnightly|annually|annual|years?|yearly|hourly|hours?|twice|quarterly|every other|paychecks?|bi-?monthly|or|versus|vs|not|never|tax|interest)\b/.test(
      q
    ) ||
    /\b(?:twice|every other|semimonthly|quarter|per check|bi-weekly|nightly|per night|half|cancelled|cancel my|stop paying|reduce to)\b/.test(
      q
    ) ||
    /\d\.\d+\s*(?:months?|mos?)\b|\bfor\s+[a-z]+\s+months?\b|\d+[a-z]+\b/.test(q) ||
    (period && (months < 1 || months > 120))
  )
    return { invalid: true };
  if (
    /\b(?:eur|euros?|gbp|pounds?|cad|percent|yen|dollars? off|percent off)\b|[£€¥]|\$\s*\D/.test(
      q.replace(/\$\s+(?=\d)/g, '$')
    )
  )
    return { invalid: true };
  if (!/\b(?:save|put away|set aside)\b/.test(q) && /\b(?:in|after) \d+ months?\b/.test(q))
    return { invalid: true };
  const raw = matches[0].replace(/\$\s*/, '');
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(raw)) return { invalid: true };
  const value = Math.round(Number(raw.replaceAll(',', '')) * 100);
  if (!value || value > 100000000) return { invalid: true };
  if (
    /\b(?:save|set aside|put away)\b/.test(q) &&
    !/\b(?:save on|save more|withdraw|already|have|saved|interest)\b/.test(q)
  ) {
    if (/\b(?:each|every|per|a) month\b|\bmonthly\b|\/mo(?:nth)?\b/.test(q))
      return { kind: 'deposit', value, span: months || 1, base: [] };
    return { goal: value, months };
  }
  const replace = prior && /\b(instead|change (?:it|that|the fee) to|make (?:it|that))\b/.test(q);
  const follow =
    prior &&
    !replace &&
    /^(and|plus|also|then|add|what about|how about|include|what if (?:we |i )?(?:also )?(?:add|include))\b/.test(
      q
    );
  const income =
    /\b(earn|make|making|earned|income|raise|salary|bring home|take home|pay cut|bonus|got a raise|pay goes|pay drops)\b/.test(
      q
    );
  const less =
    /\b(cut|stop spending|cancel|trim|drops?|reduce|lower|less|lose|decrease|save on|goes down)\b/.test(q);
  // An absolute salary or price is not an increase. Only accept an explicit change.
  if (
    income &&
    !replace &&
    !/\b(more|less|raise|bonus|extra|additional|increase|decrease|cut|lose|drops?|reduce|lower|goes down|goes up)\b/.test(
      q
    )
  )
    return { invalid: true };
  if (
    /\b(?:cut|reduce|increase|lower|decrease|drop)\b.*\bto\s*\$?\d/.test(q) ||
    /\b(?:extra|more)\b.*\b(?:less|cut)\b/.test(q)
  )
    return { invalid: true };
  if (/\b(?:afford|cost|buy|spend|use)\b/.test(q) && income) return { invalid: true };
  if (
    /\b(?:less than|under|at least|up to|budget is|owe|owes|credit|loan|income of|down payment)\b/.test(q)
  )
    return { invalid: true };
  const cost =
    /\b(afford|swing|handle|enough for|room for|costs?|pay|spend|spending|budget for|buy|purchase|payment|add|new bill|rent|fee|splurge|extra bill|take on|fit)\b/.test(
      q
    );
  if (
    /\b(?:lost|losing|received|receive|reimbursed|get back|sell|sold|revenue|found|won|won’t|don’t|can't|don't|skip|discount|cheaper)\b/.test(
      q
    )
  )
    return { invalid: true };
  if (
    /\b(?:rent|bills?|price|cost|expenses?)\b.*\b(?:increases?|rises?|goes up|went up)\b/.test(q) &&
    !/\bby\b/.test(q)
  )
    return { invalid: true };
  if (!replace && !follow && !income && !cost && !less) return { invalid: true };
  if (
    /\b(save|saved|savings|balance|worth|owe|owed|spent|paid|refund|already|borrow|invest)\b/.test(q) &&
    !/\bsave on\b/.test(q)
  )
    return { invalid: true };
  if (/\bhave\b/.test(q) && !/\b(?:enough for|room for)\b/.test(q)) return { invalid: true };
  const last = prior?.at(-1);
  const kind = replace ? last.kind : income ? (less ? 'loss' : 'raise') : less ? 'saving' : 'expense';
  const once = /\b(once|one[- ]time|one[- ]off|upfront|today|just this month|single purchase)\b/.test(q);
  const recurring =
    /\b(monthly|a month|each month|per month|every month|car payment|mortgage payment)\b|\/mo(?:nth)?\b/.test(
      q
    );
  if (once && (recurring || months > 1)) return { invalid: true };
  let span = once ? 1 : months;
  if (!span && replace) span = last.span;
  if (!span && recurring) span = follow ? prior[0].span : 1;
  return { kind, value, span, base: replace ? prior.slice(0, -1) : follow ? prior : [] };
}

function evaluate(items, totals) {
  const horizon = Math.max(...items.map((x) => x.span));
  const changes = items.map((x) => ({
    ...x,
    delta: ['loss', 'expense', 'deposit'].includes(x.kind) ? -x.value : x.value,
  }));
  const room = [],
    net = Math.round(totals.remaining * 100);
  for (let i = 0; i < horizon; i++) {
    let income = Math.round(totals.income * 100),
      spending = Math.round(totals.spending * 100);
    for (const x of changes) {
      if (x.span <= i) continue;
      if (['raise', 'loss'].includes(x.kind)) income += x.delta;
      else spending -= x.delta;
    }
    if (spending < 0 || income < 0)
      return {
        error: true,
        title: 'That cut exceeds the amount recorded',
        body: 'Check the selected month’s spending and income, then try a smaller change.',
      };
    room.push(income - spending);
  }
  const impact = changes.reduce((sum, x) => sum + x.span * x.delta, 0);
  const last = changes.at(-1);
  const rows = [
    ['Monthly starting point', usd(net)],
    ...changes.map((x) => [
      kinds[x.kind] + ' · ' + (x.span === 1 ? 'this month' : x.span + ' months × ' + usd(x.value)),
      (x.delta < 0 ? '−' : '+') + usd(x.value * x.span),
    ]),
  ];
  const same = room.every((v) => v === room[0]);
  const period = horizon === 1 ? 'this month' : same ? 'each month' : 'in month one';
  const title =
    room[0] === 0
      ? 'You’d break even ' + period
      : (room[0] < 0 ? 'You’d be ' : 'You’d have ') + signedRoom(room[0]) + ' ' + period;
  const body = [];
  if (!same) {
    for (let i = 1; i < horizon; ) {
      let j = i;
      while (j + 1 < horizon && room[j + 1] === room[i]) j++;
      body.push(
        (i === j ? 'Month ' + (i + 1) : 'Months ' + (i + 1) + '–' + (j + 1)) +
          (room[i] < 0 ? ' would be ' : ' would have ') +
          signedRoom(room[i]) +
          '.'
      );
      i = j + 1;
    }
  }
  if (horizon > 1 && impact === 0) body.push('The changes cancel out across ' + horizon + ' months.');
  else if (horizon > 1)
    body.push(
      changes.every((x) => x.kind === 'expense')
        ? 'Total cost over ' + horizon + ' months is ' + usd(-impact) + '.'
        : 'You’d have ' +
            usd(Math.abs(impact)) +
            (impact < 0 ? ' less' : ' more') +
            ' across ' +
            horizon +
            ' months.'
    );
  if (room[0] < 0 && last.kind === 'expense' && room[0] + last.value >= 0)
    body.push('Up to ' + usd(room[0] + last.value) + ' would fit in month one before other costs.');
  if (last.kind === 'deposit')
    body.push('This sets aside ' + usd(last.value) + ' per month outside your recorded expenses.');
  if (!body.length) body.push('You started with ' + signedRoom(net) + ' in the selected month.');
  return {
    title,
    body: body.join(' '),
    rows,
    room,
    warning: room.some((v) => v < 0),
    scenario: true,
    fine: 'Uses the selected month’s recorded income and expenses, repeated for the months shown. Check missing bills first. This does not change the plan.',
    actions: [...(items.length > 1 ? ['Undo last change'] : []), 'New scenario', 'Until payday'],
  };
}

// State belongs only to a single open dialog. A new standalone purchase starts over.
export function scenarios(totals) {
  let items = [],
    pending;
  const reset = () => {
    items = [];
    pending = null;
  };
  function apply(change) {
    const { base, ...entry } = change;
    const next = [...base, entry];
    if (next.length > 6)
      return {
        title: 'Compare up to six changes',
        body: 'Undo a change or start again.',
        actions: ['Undo last change', 'New scenario'],
      };
    const result = evaluate(next, totals);
    if (!result.error) items = next;
    return result;
  }
  function goal(target, months) {
    items = [];
    if (!months || months > 120) return retry;
    const payment = Math.ceil(target / months),
      room = Math.round(totals.remaining * 100) - payment;
    pending = { goal: target };
    return {
      title: 'Set aside ' + usd(payment) + ' a month',
      body:
        'To save ' +
        usd(target) +
        ' in ' +
        months +
        (months === 1 ? ' month' : ' months') +
        ', you’d ' +
        (room < 0 ? 'be ' : 'have ') +
        signedRoom(room) +
        ' each month at that pace.',
      warning: room < 0,
      rows: [
        ['Monthly starting point', usd(Math.round(totals.remaining * 100))],
        ['Monthly savings', usd(payment)],
      ],
      fine: 'Rounded up to the next cent. Assumes unchanged income and expenses, no interest and no existing deposits toward this target. Try another deadline, like “8 months”.',
      actions: ['Find savings', 'My goals'],
    };
  }
  function ask(text) {
    const q = text
      .toLowerCase()
      .replace(/[?.!]+$/, '')
      .trim();
    if (q === 'new scenario' || q === 'check a purchase') {
      reset();
      return {
        title: 'Would it fit?',
        purchase: true,
        body: 'Enter a one-time price or check a monthly cost against your plan.',
      };
    }
    if (q === 'undo last change' && items.length > 1) {
      pending = null;
      items = items.slice(0, -1);
      return evaluate(items, totals);
    }
    if (pending?.goal) {
      const target = pending.goal;
      pending = null;
      const match = q.match(/^(?:in |over |for )?(\d+) months?$/);
      if (match) return goal(target, Number(match[1]));
    }
    if (pending) {
      let span;
      const m = q.match(/^(?:monthly )?(?:for )?(\d+) months?$/);
      if (m && Number(m[1]) >= 1 && Number(m[1]) <= 120) span = Number(m[1]);
      if (/^(?:just )?(?:once|one[- ]time|this month|one[- ]off)$/.test(q)) span = 1;
      if (/^(monthly|every month|a month|each month)$/.test(q)) span = pending.base[0]?.span || 1;
      const change = pending;
      pending = null;
      if (span) return apply({ ...change, span });
    }
    if (items.length && /^(?:what if (?:it['’]s |we do )?)?(?:for )?\d+ months?(?: instead)?$/.test(q)) {
      const span = Number(q.match(/\d+/)[0]);
      if (span < 1 || span > 120) return retry;
      return apply({ ...items.at(-1), base: items.slice(0, -1), span });
    }
    const change = parse(text, items.length ? items : null);
    if (!change) return null;
    if (change.invalid) return retry;
    if (!totals.income)
      return {
        title: 'Enter income first',
        body: 'Add take-home pay and expenses for the selected month so I can check this change.',
      };
    if (change.goal) {
      if (change.months) return goal(change.goal, change.months);
      pending = change;
      items = [];
      return {
        title: 'When do you need ' + usd(change.goal) + '?',
        body: 'Choose a deadline or type the number of months.',
        actions: ['3 months', '6 months', '12 months'],
      };
    }
    if (!change.span) {
      pending = change;
      return {
        title: 'How often is the ' + usd(change.value) + ' change?',
        body: change.base.length
          ? 'I’ll include it with the previous scenario. Choose once for month one, or type a number of months.'
          : 'Choose once for this month, or type a duration like “4 months”. Monthly without a duration shows one month.',
        actions: [
          'Just once',
          change.base[0]?.span > 1 ? 'For ' + change.base[0].span + ' months' : 'Monthly',
          'New scenario',
        ],
      };
    }
    return apply(change);
  }
  return { ask, reset };
}
