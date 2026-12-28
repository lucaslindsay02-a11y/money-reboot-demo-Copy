// First-time members only. No amounts in browser storage, URLs or analytics.
// A single confirmed document creation is the only write in this walkthrough.
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (value) => usd.format(value);
const localDate = () => {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

function amount(text) {
  const cleaned = text.trim();
  if (!/^\$?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(cleaned)) return null;
  const n = Number(cleaned.replace(/[$,]/g, ''));
  return n > 0 && n <= 1e12 ? Math.round(n * 100) / 100 : null;
}

const art = [
  '<div class="fp-orbit"><i></i><i></i><img src="/brand/app-192.png" width="106" height="106" alt=""></div>',
  '<g class="fp-float" transform="rotate(-10 110 66)"><rect x="44" y="21" width="132" height="83" rx="15" fill="url(#paper)"/><rect x="53" y="30" width="114" height="65" rx="9" fill="none" stroke="#208d68"/><circle cx="110" cy="62" r="25" fill="#19835d"/><path d="M119 52c-8-8-23-2-17 6 3 5 20 2 17 11-1 7-15 8-19 2m10-26v34" stroke="white" stroke-width="4" fill="none" stroke-linecap="round"/></g><path d="M32 83Q32 74 44 74H78L92 87H128L142 74H176Q188 74 188 86V115Q188 125 177 125H43Q32 125 32 115Z" fill="url(#glass)" stroke="#6addbe"/>',
  '<g transform="translate(110 69)"><circle r="55" fill="#184738" stroke="#39816d"/><circle r="40" fill="url(#paper)"/><circle r="26" fill="#136451"/><circle r="12" fill="url(#paper)"/><g class="fp-float" stroke="#ffe0a0" stroke-width="6" stroke-linecap="round"><path d="M0 0 58-50"/><path d="M46-40 48-56 66-66 66-51 81-49 62-36Z" fill="#ffd290" stroke-width="2"/></g></g>',
  '<g class="fp-float" transform="rotate(-8 109 70)"><path fill="url(#paper)" d="M65 13h90v112l-11-7-11 7-11-7-12 7-11-7-11 7-11-7-12 7Z"/><path d="M81 36h36M81 53h54M81 66h23m21 0h10M81 81h54" stroke="#14775b" stroke-linecap="round" stroke-width="5"/></g><circle cx="152" cy="93" r="30" stroke="#73f6c4" fill="url(#glass)"/><path d="M152 81v24m-12-12h24" stroke="#c8ffdf" stroke-width="5" stroke-linecap="round"/>',
  '<g fill="url(#glass)" stroke="#64cca6"><rect x="46" y="70" width="32" height="48" rx="9"/><rect x="94" y="47" width="32" height="71" rx="9"/><rect x="142" y="17" width="32" height="101" rx="9" fill="url(#paper)"/></g>',
  '<circle cx="110" cy="68" r="60" fill="#76fcbc" opacity=".13"/><circle cx="110" cy="68" r="48" fill="url(#paper)"/><path class="fp-check" d="M85 67l17 17 34-36" fill="none" stroke="#0e5b43" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>',
];
function illustration(step) {
  if (step === 0) return art[0];
  return (
    '<svg aria-hidden="true" viewBox="0 0 220 136"><defs><linearGradient id="paper" x2="1" y2="1"><stop stop-color="#dbffea"/><stop offset="1" stop-color="#42e6ae"/></linearGradient><linearGradient id="glass" x1="0" y1="0" x2="0.7" y2="1"><stop stop-color="#319e79"/><stop offset="1" stop-color="#0c493b"/></linearGradient></defs>' +
    art[step] +
    '</svg>'
  );
}

export function mountFirstPlan(installButton) {
  const cloud = window.moneyRebootCloud;
  const root = document.documentElement;
  if (!cloud?.startGuided || root.dataset.mode !== 'app') return;
  const $ = (selector) => document.querySelector(selector);
  const reopen = document.createElement('button');
  reopen.type = 'button';
  reopen.id = 'first-reopen';
  reopen.textContent = 'Walk me through it';
  reopen.hidden = true;
  $('#beta-plan').after(reopen);
  let session, dismissed;
  function eligible() {
    const s = cloud.betaState();
    return (
      s.signedIn &&
      s.ready &&
      !s.active &&
      !s.exists &&
      !s.busy &&
      !root.hasAttribute('data-locked') &&
      !window.moneyRebootRecoveryPending?.()
    );
  }
  function discard() {
    const old = session;
    session = null;
    if (!old) return;
    old.dialog.close();
    old.dialog.remove();
    old.values = {};
  }
  function sync() {
    const ctx = cloud.contextVersion();
    if (
      root.hasAttribute('data-locked') ||
      !cloud.betaState().signedIn ||
      window.moneyRebootRecoveryPending?.()
    ) {
      discard();
      reopen.hidden = true;
      return;
    }
    if (session && !session.saving && ctx !== session.context) discard();
    reopen.hidden = !eligible() || dismissed !== ctx;
    if (eligible() && !session && dismissed !== ctx && !$('dialog[open]')) open();
  }
  reopen.onclick = () => {
    dismissed = undefined;
    sync();
  };
  function open() {
    const today = localDate();
    const month = today.slice(0, 7);
    const period = $('#month');
    // Always show the same local month that will open on the dashboard.
    if (period.value !== month) return;
    const monthName = new Date(today + 'T12:00:00').toLocaleString('en-US', { month: 'long' });
    const dialog = document.createElement('dialog');
    dialog.id = 'first-plan';
    dialog.setAttribute('aria-labelledby', 'fp-title');
    const run = (session = {
      context: cloud.contextVersion(),
      dialog,
      saving: false,
      values: { category: 'Food', incomeDate: today, purchaseDate: today },
    });
    let page = 0,
      editing = false;
    function next() {
      const nextStep = editing ? 4 : page + 1;
      editing = false;
      display(nextStep);
    }
    document.body.append(dialog);
    const find = (key) => dialog.querySelector('#fp-' + key);
    function stop() {
      if (run.saving || run !== session) return;
      if (
        page < 5 &&
        (run.values.income || run.values.limit || run.values.purchase || find('amount')?.value) &&
        !window.confirm('Leave setup and discard these unsaved entries?')
      )
        return;
      dismissed = run.context;
      discard();
      sync();
      if (page !== 5) reopen.focus();
      else {
        window.scrollTo({ top: 0, behavior: 'instant' });
        $('main>h1')?.setAttribute('tabindex', '-1');
        $('main>h1')?.focus({ preventScroll: true });
      }
    }
    dialog.oncancel = (e) => {
      e.preventDefault();
      stop();
    };
    dialog.onclose = () => {
      if (run === session) discard();
    };
    const fields = ['', 'income', 'limit', 'purchase'];
    function stash() {
      if (!fields[page]) return;
      const v = run.values;
      v[fields[page]] = find('amount').value;
      if (page === 2) v.category = find('category').value;
      else v[fields[page] + 'Date'] = find('date').value;
      if (page === 3) v.purchaseCategory = find('category').value;
    }
    function payload() {
      const v = run.values,
        tx = [],
        limits = {};
      if (v.income)
        tx.push({
          type: 'Income',
          name: 'Take-home pay',
          amount: amount(v.income),
          category: 'Other',
          date: v.incomeDate,
        });
      if (v.limit) limits[v.category] = amount(v.limit);
      if (v.purchase)
        tx.push({
          type: 'Expense',
          name: v.purchaseCategory,
          amount: amount(v.purchase),
          category: v.purchaseCategory,
          date: v.purchaseDate,
        });
      return { tx, limits, month, context: run.context };
    }
    function review() {
      const { tx, limits } = payload();
      const totals = window.moneyRebootBudget(tx, month, limits);
      const category = run.values.category;
      const lines = [
        ['Take-home pay', totals.income, run.values.incomeDate],
        [category + ' limit', limits[category]],
        [
          run.values.purchase ? run.values.purchaseCategory + ' purchase' : 'Purchase',
          totals.spending,
          run.values.purchaseDate,
        ],
      ];
      const rows = lines.map(([label, value, date], i) => {
        const when =
          value && date
            ? ' · ' +
              new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
            : '';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'fp-row';
        const name = document.createElement('span');
        name.textContent = label + when;
        const number = document.createElement('b');
        number.textContent = (value ? money(value) : 'Add') + '  ›';
        b.append(name, number);
        b.onclick = () => {
          editing = true;
          display(i + 1);
        };
        return b;
      });
      find('rows').replaceChildren(...rows);
      if (tx.length) {
        find('total').textContent = money(totals.remaining);
        find('total').classList.toggle('fp-negative', totals.remaining < 0);
        find('explain').textContent =
          'Income minus recorded purchases. Your limit doesn’t count as spending.';
      } else {
        find('total').textContent = run.values.limit ? 'Limit only' : 'Empty plan';
        find('explain').textContent = 'Your monthly total will update when you add income or expenses.';
      }
    }
    async function save() {
      if (run !== session || run.saving || !eligible() || cloud.contextVersion() !== run.context) return;
      run.saving = true;
      dialog.querySelectorAll('button').forEach((b) => (b.disabled = true));
      find('next').textContent = 'Saving…';
      let saved;
      try {
        saved = await cloud.startGuided(payload());
      } catch {
        saved = false;
      }
      if (run !== session || !dialog.open) return;
      run.saving = false;
      if (saved && cloud.savedPlan()) {
        run.context = cloud.contextVersion();
        run.values = {};
        display(5);
      } else {
        find('error').textContent =
          'We couldn’t confirm your save. Reload to check your account before starting again. These entries may be unsaved.';
        find('next').textContent = 'Reload and check my plan';
        find('next').disabled = false;
        find('form').onsubmit = (e) => {
          e.preventDefault();
          location.reload();
        };
      }
    }
    function advance(e) {
      e.preventDefault();
      if (run !== session || run.saving) return;
      if (page === 5) return stop();
      if (page === 4) return save();
      if (page > 0) {
        if (amount(find('amount').value) === null) {
          find('error').textContent =
            'Enter an amount greater than $0 with up to two decimal places, or choose the option below to do this later.';
          find('amount').setAttribute('aria-invalid', 'true');
          find('amount').focus();
          return;
        }
        const date = find('date');
        if (
          date &&
          (!date.value || !date.validity.valid || date.value.slice(0, 7) !== month || date.value > today)
        ) {
          find('error').textContent = 'Choose a date this month, up to today.';
          date.focus();
          return;
        }
        stash();
      }
      next();
    }
    function display(step) {
      page = step;
      const v = run.values;
      const label = ['', 'Take-home pay', 'Monthly limit', 'Purchase amount'][step];
      const heading = [
        'Welcome to <span>Money Reboot.</span>',
        'Start with one paycheck.',
        'Pick one spending limit.',
        'Log your first purchase.',
        'Check your numbers.',
        'Your plan is ready.',
      ][step];
      const copy = [
        'See what’s left after payday. Let’s build your ' +
          monthName +
          ' plan together, one step at a time.',
        'Enter one payment you’ve already received in ' +
          monthName +
          ', after taxes. You can add more later.',
        'Choose a category and how much you want to spend on it in ' + monthName + '.',
        document.querySelector('main > .bank-entry:not(.bank-ended)')
          ? 'Bank previews stay separate from your plan. Add a purchase from this month by hand or skip this step.'
          : 'Bank linking is off for now. Add a purchase from this month by hand or skip this step.',
        'Tap a row to edit. After you save this plan, future changes save automatically.',
        'Your ' + monthName + ' plan is saved. Here’s how to keep it up to date.',
      ][step];
      const submit = editing
        ? 'Update review'
        : ['Get started', 'Continue', 'Continue', 'Review my plan', 'Save my plan', 'Open my plan'][step];
      const later =
        editing && v[fields[page]]
          ? ['', 'Remove income', 'Remove limit', 'Remove purchase'][step]
          : ['', 'Add income later', 'Set a limit later', 'Add a purchase later'][step];
      const mobile = root.hasAttribute('data-pocket');
      const start = step === 0,
        end = step === 5,
        entry = step > 0 && step < 4;
      const inner = entry
        ? (step >= 2 ? '<label for="fp-category">Category</label><select id="fp-category"></select>' : '') +
          '<label for="fp-amount">' +
          label +
          '</label><div class="fp-money"><span aria-hidden="true">$</span><input id="fp-amount" type="text" inputmode="decimal" maxlength="20" placeholder="0.00" aria-describedby="fp-error" enterkeyhint="done"></div>' +
          (step !== 2
            ? '<label for="fp-date">' +
              (step === 1 ? 'Date received' : 'Purchase date') +
              '</label><input type="date" id="fp-date" min="' +
              month +
              '-01" max="' +
              today +
              '">'
            : '') +
          '<div id="fp-hint" aria-live="polite"></div>'
        : step === 4
          ? '<div id="fp-rows"></div><div class="fp-result"><span>Monthly overview</span><strong id="fp-total"></strong><small id="fp-explain"></small></div>'
          : end
            ? '<div class="fp-lessons"><p><b>' +
              (mobile ? '＋ Expense' : 'Add expense') +
              '</b>Record a purchase as you go.</p><p><b>' +
              (mobile ? 'Activity' : 'Transactions') +
              '</b>Add income or edit an entry.</p><p><b>Autosave is on</b>Wait for Saved before leaving. You can change this in Plan options.</p></div>'
            : '<div class="fp-note">You can skip any step. Keep bank logins and account numbers private.</div>';
      dialog.dataset.step = String(page);
      dialog.innerHTML =
        '<div class="fp-wrap"><div class="fp-head">' +
        (start || end
          ? '<strong>Money Reboot</strong>'
          : '<button type="button" id="fp-back">‹ Back</button>') +
        (start
          ? '<button type="button" id="fp-skip">Skip setup</button>'
          : end
            ? '<span>Saved ✓</span>'
            : '<span>Step ' + step + ' of 4</span>') +
        '</div>' +
        (!start && !end
          ? '<div class="fp-steps" aria-hidden="true">' +
            [1, 2, 3, 4].map((i) => (i <= step ? '<i class="filled"></i>' : '<i></i>')).join('') +
            '</div>'
          : '') +
        '<form id="fp-form" autocomplete="off" novalidate><div class="fp-body"><div class="fp-art" aria-hidden="true">' +
        illustration(step) +
        '</div>' +
        '<h1 id="fp-title" tabindex="-1">' +
        heading +
        '</h1><p id="fp-copy">' +
        copy +
        '</p>' +
        inner +
        '</div><div class="fp-actions"><p role="alert" id="fp-error"></p><button type="submit" id="fp-next">' +
        submit +
        '</button>' +
        (later ? '<button id="fp-later" type="button">' + later + '</button>' : '') +
        '</div></form></div>';
      if (start) {
        find('skip').onclick = stop;
        const link = document.querySelector('main > .bank-entry:not(.bank-ended)');
        if (link) dialog.querySelector('.fp-note').before(link.cloneNode(true));
      }
      if (find('back'))
        find('back').onclick = () => {
          if (editing) {
            editing = false;
            display(4);
            return;
          }
          stash();
          display(page - 1);
        };
      if (entry) {
        const input = find('amount');
        input.value = v[fields[page]] || '';
        if (step >= 2) {
          const category = find('category');
          for (const opt of $('#budget select').options) category.append(opt.cloneNode(true));
          category.value = step === 3 && v.purchaseCategory ? v.purchaseCategory : v.category;
        }
        if (step !== 2) find('date').value = v[fields[page] + 'Date'] || today;
        const hint = () => {
          input.removeAttribute('aria-invalid');
          find('error').textContent = '';
          const dollars = amount(input.value),
            income = amount(v.income || ''),
            limit = amount(v.limit || '');
          let note = 'This will be recorded as take-home pay.';
          if (step === 2)
            note =
              dollars && income
                ? 'That’s ' +
                  window.moneyRebootShares.share(Math.round(dollars * 100), Math.round(income * 100)) +
                  ' of the income you entered.'
                : 'A limit is a target. It doesn’t subtract money from your plan.';
          if (step === 3) {
            note = 'You can change the category or date above.';
            if (dollars && limit && find('category').value === v.category) {
              const diff = (Math.round(limit * 100) - Math.round(dollars * 100)) / 100;
              note = money(Math.abs(diff)) + (diff < 0 ? ' over your limit' : ' left in this category');
            }
          }
          find('hint').textContent = note;
        };
        input.oninput = hint;
        if (find('category')) find('category').onchange = hint;
        if (find('date')) find('date').oninput = hint;
        hint();
        find('later').onclick = () => {
          delete v[fields[page]];
          if (step === 3) delete v.purchaseCategory;
          if (step !== 2) v[fields[page] + 'Date'] = today;
          next();
        };
      }
      if (step === 4) review();
      if (end) {
        const pin = installButton();
        pin.addEventListener('click', stop, { capture: true });
        dialog.querySelector('.fp-actions').append(pin);
      }
      find('form').onsubmit = advance;
      dialog.scrollTop = 0;
      if (dialog.open) find('title').focus({ preventScroll: true });
    }
    display(0);
    dialog.showModal();
    find('title').focus({ preventScroll: true });
  }
  cloud.observePlan(sync);
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-locked'] });
  document.addEventListener('close', () => queueMicrotask(sync), true);
  window.addEventListener('pagehide', discard);
  window.addEventListener('pageshow', sync);
}
