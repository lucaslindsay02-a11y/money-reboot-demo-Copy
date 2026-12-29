// Private pilot UI. The host supplies a same-account transport, aborts on
// account changes and unmounts on close. No SDK, credentials or storage here.
const element = (tag, text, cls) => {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
const para = (s) => element('p', s);
const action = (s, fn, cls = '') => {
  const el = element('button', s, cls);
  el.type = 'button';
  el.addEventListener('click', fn);
  return el;
};
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const valid = (id) => typeof id === 'string' && /^[0-9a-f]{8}(?:-[a-f0-9]{4}){3}-[0-9a-f]{12}$/.test(id);
export function mountBankPilot(root, { request, signal, version }) {
  const container = element('div', '', 'bank-pilot');
  if (!signal || signal.aborted || !version || typeof request !== 'function') return;
  const scope = new AbortController();
  // Only a deliberate handoff from this page may check once on return.
  // Never poll on a timer or replay a finish after a failed exchange.
  let handoff = null;
  let hiddenDuringReview = false;
  const stop = () => {
    handoff = null;
    scope.abort();
    container.replaceChildren();
    container.remove();
  };
  signal.addEventListener('abort', stop, { once: true, signal: scope.signal });
  window.addEventListener('pagehide', stop, { once: true, signal: scope.signal });
  root.closest('dialog')?.addEventListener('close', stop, { once: true, signal: scope.signal });
  root.append(container);
  const active = () => !scope.signal.aborted && container.isConnected;
  const render = (title, ...children) => {
    if (!active()) return;
    handoff = null;
    const heading = element('h3', title);
    heading.tabIndex = -1;
    const focus = container.contains(document.activeElement);
    container.replaceChildren(heading, ...children);
    if (focus) heading.focus();
  };
  let pending = false;
  const status = () => send({ action: 'status' });
  const again = () => action('Check status', status);
  const unavailable = () =>
    render(
      'Bank access unavailable',
      para(
        'Keep using your plan manually. If you were connecting or disconnecting, check the status before trying again.'
      ),
      again(),
      para('For help, email support@mymoneyreboot.com. Keep bank details private.')
    );
  const confirmEnd = (intent, linked) => {
    render(
      linked ? 'Disconnect your bank?' : 'Cancel setup?',
      para(
        linked
          ? 'This stops access and requests removal from Plaid. Your manual entries stay in place.'
          : 'Money Reboot will stop this connection attempt. Close the Plaid tab if it’s still open.'
      ),
      action(
        linked ? 'Yes, disconnect' : 'Cancel this setup',
        () => send({ action: 'disconnect', intent }),
        'bp-danger'
      ),
      action('Go back', status)
    );
  };
  const end = (intent, linked) =>
    action(linked ? 'Disconnect bank' : 'Cancel setup', () => confirmEnd(intent, linked), 'bp-text');
  function welcome() {
    const tick = element('input');
    tick.type = 'checkbox';
    const label = element('label');
    label.append(
      tick,
      element('span', 'I authorize Money Reboot to read my transactions through Plaid for this 24-hour test.')
    );
    const next = action(
      'Set up with Plaid',
      () => {
        if (tick.checked) send({ action: 'start', consent: true, version });
      },
      'bp-primary'
    );
    next.disabled = true;
    tick.addEventListener('change', () => {
      next.disabled = !tick.checked;
    });
    const info = para(
      'Preview up to 30 days of transactions from one bank. Money Reboot can’t move money. Disconnect anytime. Access ends after 24 hours.'
    );
    const privacy = para(
      'We encrypt your connection token. Purchases stay out of your budget and Reboot AI. We don’t save them.'
    );
    const limit = element('p', 'One attempt · Finish within 10 minutes.', 'bp-limit');
    render(
      'Connect your bank',
      element('div', '1 of 3 · Give permission', 'bp-step'),
      info,
      privacy,
      limit,
      label,
      next
    );
  }
  function setup(intent, url, waiting) {
    const step = element('div', '', 'bp-step');
    const message = para('');
    const children = [step, message];
    const finish = action('I finished in Plaid', () => send({ action: 'finish', intent }));
    const tip = element('small', 'Your login stays with Plaid or your bank.', 'bp-privacy');
    const returnStep = () => {
      step.textContent = '3 of 3 · Confirm the connection';
      message.textContent = waiting
        ? 'Plaid hasn’t confirmed yet. Finish in the Plaid tab, then tap the button below to check again.'
        : 'If you’ve approved access, tap “I finished in Plaid” to check. Finish within 10 minutes of starting.';
      finish.className = 'bp-primary';
      tip.hidden = true;
    };
    if (url) {
      if (typeof url !== 'string' || !/^https:\/\/secure\.plaid\.com\/hl\/[a-zA-Z0-9_-]{8,250}$/.test(url))
        return unavailable();
      step.textContent = '2 of 3 · Choose your bank';
      message.textContent =
        'Choose your bank in the new tab, sign in and approve access. Return here within 10 minutes. We’ll check once when you return.';
      const open = element('a', 'Open Plaid ↗', 'bp-primary');
      open.href = url;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      open.referrerPolicy = 'no-referrer';
      open.addEventListener('click', () => {
        handoff = { intent, left: false };
        open.className = '';
        returnStep();
        container.querySelector('h3').textContent = 'Finish setup';
      });
      children.push(open, tip);
    } else returnStep();
    children.push(finish, end(intent, false));
    render(waiting ? 'Still waiting for Plaid' : url ? 'Sign in through Plaid' : 'Finish setup', ...children);
  }
  function connected(intent, rows) {
    if (rows && document.hidden) return render('Preview hidden', again());
    const actions = [
      action(
        rows ? 'Refresh preview' : 'View transactions',
        () => send({ action: 'review', intent }),
        'bp-primary'
      ),
      end(intent, true),
    ];
    if (!rows)
      return render(
        'Bank connected',
        para(
          'View recent purchases here for up to 24 hours. A new connection can take a little while to show activity.'
        ),
        ...actions
      );
    if (!Array.isArray(rows) || rows.length > 50) throw Error();
    const review = element('section', '', 'bp-review');
    review.dataset.bankReview = '';
    const list = element('ul');
    const groups = new Map();
    let total = 0;
    const records = rows.map((row) => {
      if (
        !['Income', 'Expense'].includes(row.type) ||
        !Number.isSafeInteger(row.cents) ||
        row.cents <= 0 ||
        row.cents > 10000000000 ||
        typeof row.label !== 'string' ||
        !row.label.trim() ||
        row.label.length > 120 ||
        typeof row.category !== 'string' ||
        !row.category.trim() ||
        row.category.length > 60 ||
        typeof row.date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
        new Date(row.date + 'T00:00Z').toISOString().slice(0, 10) !== row.date
      )
        throw Error();
      const item = element('li');
      const who = element('span');
      const income = row.type === 'Income';
      if (!income) {
        total += row.cents;
        groups.set(row.category, (groups.get(row.category) || 0) + row.cents);
      }
      who.append(
        element('bdi', row.label),
        element(
          'small',
          date.format(new Date(row.date + 'T00:00Z')) + ' · ' + (income ? 'Income' : row.category)
        )
      );
      item.append(
        who,
        element('strong', (income ? '+' : '−') + money.format(row.cents / 100), income ? 'bp-income' : '')
      );
      list.append(item);
      return { item, category: income ? null : row.category };
    });
    if (!rows.length)
      review.append(para('No eligible transactions yet. If you just connected, check again later.'));
    else {
      const stats = element('div', '', 'bp-stats');
      stats.append(
        element('small', 'Spending in this preview'),
        element('strong', money.format(total / 100))
      );
      const ranked = [...groups].sort((a, b) => b[1] - a[1]);
      if (ranked.length) {
        const [top, cost] = ranked[0];
        const insight =
          ranked.length === 1
            ? 'All shown spending is in ' + top + '.'
            : ranked[1][1] === cost
              ? top + ' is tied for the most spending.'
              : top + ' accounts for ' + Math.round((100 * cost) / total) + '% of shown spending.';
        stats.append(element('span', insight));
      } else stats.append(element('span', 'Only income is shown.'));
      const bars = element('div', '', 'bp-bars');
      const count = element('div', '', 'bp-count');
      count.setAttribute('role', 'status');
      const showAll = action('Show all', () => filter(null), 'bp-all');
      let selected = null;
      const buttons = [];
      function filter(key) {
        const restoreFocus = showAll === document.activeElement;
        selected = key;
        let n = 0;
        for (const { item, category } of records) {
          item.hidden = key !== null && category !== key;
          if (!item.hidden) n++;
        }
        for (const [category, button] of buttons)
          button.setAttribute('aria-pressed', String(category === key));
        count.textContent = (key ?? 'All activity') + ' · ' + n + (n === 1 ? ' entry' : ' entries');
        showAll.hidden = key === null;
        if (restoreFocus) buttons[0]?.[1].focus();
      }
      for (const [category, value] of ranked) {
        const button = action('', () => filter(selected === category ? null : category), 'bp-bar');
        const graph = element('progress');
        graph.max = total;
        graph.value = value;
        graph.setAttribute('aria-hidden', 'true');
        button.append(element('span', category), graph, element('b', money.format(value / 100)));
        buttons.push([category, button]);
        bars.append(button);
      }
      filter(null);
      const title = element('div', '', 'bp-list-head');
      title.append(count, showAll);
      review.append(stats);
      if (ranked.length)
        review.append(element('small', 'Tap a category to see its purchases.', 'bp-instruction'), bars);
      review.append(title, list);
    }
    actions[1].classList.add('bp-disconnect');
    const note = element(
      'p',
      'Up to 50 posted USD entries. Some activity, including pending charges and transfers, is excluded. Your saved plan is unchanged.',
      'bp-note'
    );
    render(
      'Recent activity',
      element('div', 'Read-only · Last 30 days', 'bp-step'),
      element(
        'p',
        'The total covers only this preview. Check your bank for your available balance.',
        'bp-intro'
      ),
      actions[1],
      review,
      note,
      actions[0]
    );
  }
  async function send(body) {
    if (!active() || pending) return;
    handoff = null;
    pending = true;
    hiddenDuringReview = body.action === 'review' && document.hidden;
    const note = element('p', 'Checking bank status…');
    note.setAttribute('role', 'status');
    note.tabIndex = -1;
    const focus = container.contains(document.activeElement);
    container.replaceChildren(note);
    if (focus) note.focus();
    try {
      const result = await request(body, { signal: scope.signal });
      if (!active()) return;
      if (body.action === 'review' && hiddenDuringReview) return render('Preview hidden', again());
      if (result.intent && body.intent && result.intent !== body.intent) return unavailable();
      const id = result.intent || body.intent;
      if (result.state === 'ready' && result.version === version) return welcome();
      if (result.state === 'slow')
        return render(
          'Just refreshed',
          para('Give the bank a few seconds before checking again.'),
          again(),
          end(id, true)
        );
      if (result.state === 'complete')
        return render(
          'Bank test closed',
          para(
            'No bank is connected in Money Reboot. This one-time test has ended. Your manual budget is unchanged.'
          ),
          para(
            'If you approved sharing at your bank, you can review that permission in your bank’s connected apps.'
          )
        );
      if (result.state === 'disconnected')
        return render('No bank connected', para('Your plan and manual purchases are unchanged.'));
      if (!valid(id)) return unavailable();
      if (['removing', 'exchanging'].includes(result.state))
        return render(
          'Waiting for confirmation',
          para('Check the status again in a moment. If this continues, contact support@mymoneyreboot.com.'),
          again()
        );
      if (result.paused && result.state === 'link') {
        const expired = Date.parse(result.until) <= Date.now();
        return render(
          expired ? 'Setup time expired' : 'Setup paused',
          para(
            expired
              ? 'The 10-minute window closed before Money Reboot confirmed a connection. The original link can’t be used again.'
              : 'Return to the original tab and sign-in where you started. If that session is unavailable, let the one-time link expire.'
          ),
          para('If you approved sharing, check your bank’s connected apps to review permissions.'),
          again(),
          end(id, false)
        );
      }
      if (result.paused || result.state === 'reserved')
        return render('Bank access paused', again(), end(id, result.state === 'connected'));
      if (['link', 'pending'].includes(result.state))
        return setup(id, result.url, result.state === 'pending');
      if (result.state === 'connected') return connected(id);
      if (body.action === 'review' && result.state === 'review' && Array.isArray(result.rows))
        return connected(id, result.rows);
      unavailable();
    } catch {
      unavailable();
    } finally {
      pending = false;
    }
  }
  // Erase visible activity on backgrounding. Never retain the rows to restore.
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) {
        hiddenDuringReview = true;
        if (handoff) handoff.left = true;
        if (container.querySelector('[data-bank-review]')) render('Preview hidden', again());
      } else if (handoff?.left) {
        const { intent } = handoff;
        handoff = null;
        send({ action: 'finish', intent });
      }
    },
    { signal: scope.signal }
  );
  status();
  return stop;
}
