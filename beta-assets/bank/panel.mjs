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
  const stop = () => {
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
      element(
        'span',
        'I authorize Money Reboot to read my transactions through Plaid for this 24-hour test.'
      )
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
    const returnStep = () => {
      step.textContent = '3 of 3 · Confirm the connection';
      message.textContent = waiting
        ? 'Plaid hasn’t confirmed yet. Finish in the Plaid tab, then tap the button below to check again.'
        : 'Once you’ve approved access in Plaid, tap “I finished in Plaid” below. Complete setup within 10 minutes of starting.';
      finish.className = 'bp-primary';
    };
    if (url) {
      if (typeof url !== 'string' || !/^https:\/\/secure\.plaid\.com\/hl\/[a-zA-Z0-9_-]{8,250}$/.test(url))
        return unavailable();
      step.textContent = '2 of 3 · Choose your bank';
      message.textContent =
        'Tap “Open Plaid” to sign in with your bank in a new tab. Keep this tab open. Return here after approval to finish within 10 minutes. Keep the link private.';
      const open = element('a', 'Open Plaid ↗', 'bp-primary');
      open.href = url;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      open.referrerPolicy = 'no-referrer';
      open.addEventListener('click', () => {
        open.className = '';
        returnStep();
        container.querySelector('h3').textContent = 'Finish setup';
      });
      children.push(open);
    } else returnStep();
    children.push(finish, end(intent, false));
    render(
      waiting ? 'Still waiting for Plaid' : url ? 'Sign in through Plaid' : 'Finish setup',
      ...children
    );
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
    const list = element('ul');
    for (const row of rows) {
      if (
        !['Income', 'Expense'].includes(row.type) ||
        !Number.isSafeInteger(row.cents) ||
        row.cents <= 0 ||
        typeof row.label !== 'string' ||
        typeof row.category !== 'string'
      )
        throw Error();
      const item = element('li'),
        who = element('span'),
        income = row.type === 'Income';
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
    }
    render(
      'Recent activity',
      para('Read-only preview · Last 30 days'),
      rows.length ? list : para('No eligible transactions yet. If you just connected, check again later.'),
      para(
        'Up to 50 posted US dollar entries. Pending charges, transfers and unclassified entries are hidden. Nothing is added to your plan.'
      ),
      ...actions
    );
  }
  async function send(body) {
    if (!active() || pending) return;
    pending = true;
    const note = element('p', 'Checking bank status…');
    note.setAttribute('role', 'status');
    note.tabIndex = -1;
    const focus = container.contains(document.activeElement);
    container.replaceChildren(note);
    if (focus) note.focus();
    try {
      const result = await request(body, { signal: scope.signal });
      if (!active()) return;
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
      if (['connected', 'review'].includes(result.state)) return connected(id, result.rows);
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
      if (document.hidden && container.querySelector('ul')) render('Preview hidden', again());
    },
    { signal: scope.signal }
  );
  status();
  return stop;
}
