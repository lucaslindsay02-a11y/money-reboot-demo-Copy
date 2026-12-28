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
    const info = element('dl');
    for (const [title, detail] of [
      [
        'What you share',
        'Up to 30 days of transactions from one institution. Sign in only with Plaid or your bank.',
      ],
      [
        'What we keep',
        'We store an encrypted connection token. The preview doesn’t save your purchases or share them with Reboot AI.',
      ],
      [
        'You’re in control',
        'Disconnect here at any time. Read access ends automatically after 24 hours. Money Reboot can’t move money.',
      ],
    ])
      info.append(element('dt', title), element('dd', detail));
    render(
      'See recent purchases',
      info,
      para('One setup attempt is available. Start only when you can finish within 10 minutes.'),
      label,
      next
    );
  }
  function setup(intent, url, waiting) {
    const children = [
      para(
        url
          ? 'Open Plaid and select your bank. After approval, return to this tab and tap “I finished in Plaid” within 10 minutes. Keep the link private.'
          : 'Finish in Plaid, then return to the device where you started. If the link expired, cancel setup.'
      ),
    ];
    if (url) {
      if (typeof url !== 'string' || !/^https:\/\/secure\.plaid\.com\/hl\/[a-zA-Z0-9_-]{8,250}$/.test(url))
        return unavailable();
      const open = element('a', 'Open Plaid ↗', 'bp-primary');
      open.href = url;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      open.referrerPolicy = 'no-referrer';
      children.push(open);
    }
    children.push(
      action('I finished in Plaid', () => send({ action: 'finish', intent })),
      end(intent, false)
    );
    render(waiting ? 'Still waiting for Plaid' : 'Finish setup', ...children);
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
          'Test finished',
          para('No active connection remains in Money Reboot. This single-use test is closed.')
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
