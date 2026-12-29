// First-time members only. No amounts in browser storage, URLs or analytics.
// Account completion stores one flag. Only Save creates the first financial document.
import { chooseGoal, starterForm, starterSuccess, openStarter } from './first-goal.mjs?v=1';
import { amount, money, afterPurchase, remainingLabel } from './purchase-check.mjs?v=1';
const localDate = () => {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const art = [
  null,
  '<g class="fp-float" transform="rotate(-10 110 66)"><rect x="44" y="21" width="132" height="83" rx="15" fill="url(#paper)"/><rect x="53" y="30" width="114" height="65" rx="9" fill="none" stroke="#208d68"/><circle cx="110" cy="62" r="25" fill="#19835d"/><path d="M119 52c-8-8-23-2-17 6 3 5 20 2 17 11-1 7-15 8-19 2m10-26v34" stroke="white" stroke-width="4" fill="none" stroke-linecap="round"/></g><path d="M32 83Q32 74 44 74H78L92 87H128L142 74H176Q188 74 188 86V115Q188 125 177 125H43Q32 125 32 115Z" fill="url(#glass)" stroke="#6addbe"/>',
  '<g transform="translate(110 69)"><circle r="55" fill="#184738" stroke="#39816d"/><circle r="40" fill="url(#paper)"/><circle r="26" fill="#136451"/><circle r="12" fill="url(#paper)"/><g class="fp-float" stroke="#ffe0a0" stroke-width="6" stroke-linecap="round"><path d="M0 0 58-50"/><path d="M46-40 48-56 66-66 66-51 81-49 62-36Z" fill="#ffd290" stroke-width="2"/></g></g>',
  '<g class="fp-float" transform="rotate(-8 109 70)"><path fill="url(#paper)" d="M65 13h90v112l-11-7-11 7-11-7-12 7-11-7-11 7-11-7-12 7Z"/><path d="M81 36h36M81 53h54M81 66h23m21 0h10M81 81h54" stroke="#14775b" stroke-linecap="round" stroke-width="5"/></g><circle cx="152" cy="93" r="30" stroke="#73f6c4" fill="url(#glass)"/><path d="M152 81v24m-12-12h24" stroke="#c8ffdf" stroke-width="5" stroke-linecap="round"/>',
  '<g fill="url(#glass)" stroke="#64cca6"><rect x="46" y="70" width="32" height="48" rx="9"/><rect x="94" y="47" width="32" height="71" rx="9"/><rect x="142" y="17" width="32" height="101" rx="9" fill="url(#paper)"/></g>',
  '<circle cx="110" cy="68" r="60" fill="#76fcbc" opacity=".13"/><circle cx="110" cy="68" r="48" fill="url(#paper)"/><path class="fp-check" d="M85 67l17 17 34-36" fill="none" stroke="#0e5b43" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>',
];
function illustration(step) {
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
  let session;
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
      return;
    }
    if (session && !session.saving && ctx !== session.context) discard();
    if (eligible() && !session && window.moneyRebootWelcome?.required() && !$('dialog[open]')) open();
  }
  function open() {
    const today = localDate();
    const month = today.slice(0, 7);
    const period = $('#month');
    // Always show the same local month that will open on the dashboard.
    if (period.value !== month) period.value = month;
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
    let savedStarter;
    function next() {
      const nextStep = editing ? 4 : page + 1;
      editing = false;
      display(nextStep);
    }
    document.body.append(dialog);
    const find = (key) => dialog.querySelector('#fp-' + key);
    function addAccountActions() {
      // Banking remains optional and available only to eligible members after the required choice.
      const link = document.querySelector('main > .bank-entry:not(.bank-ended)');
      if (link) dialog.querySelector('.fp-actions').append(link.cloneNode(true));
      const manual = document.createElement('button');
      manual.type = 'button';
      manual.id = 'fp-manual';
      manual.textContent = 'Add numbers later';
      manual.onclick = stop;
      dialog.querySelector('.fp-actions').append(manual);
    }
    let savedCategory;
    function canLeave() {
      const dirty =
        run.values.income ||
        run.values.limit ||
        run.values.purchase ||
        find('amount')?.value ||
        find('limit')?.value ||
        find('cost')?.value ||
        find('name')?.value ||
        find('extra')?.value;
      return page === 5 || !dirty || window.confirm('Leave setup and discard these unsaved entries?');
    }
    function stop() {
      if (run.saving || run !== session || !run.choice || !canLeave()) return;
      discard();
      sync();
      if (page !== 5) $('#beta-plan')?.focus();
      else {
        window.scrollTo({ top: 0, behavior: 'instant' });
        $('main>h1')?.setAttribute('tabindex', '-1');
        $('main>h1')?.focus({ preventScroll: true });
      }
    }
    dialog.oncancel = (e) => {
      e.preventDefault();
      if (page === 'goals') return;
      stop();
    };
    dialog.onclose = () => {
      if (run === session) {
        discard();
        queueMicrotask(sync);
      }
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
    function setCategories(selected) {
      const category = find('category');
      for (const opt of $('#budget select').options) category.append(opt.cloneNode(true));
      category.value = selected;
    }
    function payload(v = run.values) {
      const tx = [],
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
        find('explain').textContent = 'Income minus recorded purchases. Limits don’t count as spending.';
      } else {
        find('total').textContent = run.values.limit ? 'Limit only' : 'Empty plan';
        find('explain').textContent = 'Your monthly total will update when you add income or expenses.';
      }
      if (limits[category]) {
        const row = totals.budgets.find((item) => item.category === category);
        find('explain').textContent += ' ' + category + ' · ' + remainingLabel(row.remaining) + '.';
      }
    }
    // The preview never becomes a transaction unless the member explicitly records it.
    function quickStart() {
      if (run !== session || run.saving) return;
      run.values = { category: 'Food', incomeDate: today, purchaseDate: today };
      page = 'quick';
      dialog.dataset.step = page;
      dialog.innerHTML = `
        <div class="fp-wrap">
          <div class="fp-head"><button type="button" id="fp-back">‹ Back</button><span>${monthName} budget</span></div>
          <form id="fp-form" autocomplete="off" novalidate>
            <div class="fp-body">
              <h1 id="fp-title" tabindex="-1">Does it fit?</h1>
              <p id="fp-copy">Try a price and see what’s left. Only this purchase counts here.</p>
              <label for="fp-category">What’s it for?</label><select id="fp-category"></select>
              <div class="fp-pair">
                <div><label for="fp-limit">My budget</label>
                  <div class="fp-money"><span aria-hidden="true">$</span><input id="fp-limit" type="text" inputmode="decimal" maxlength="20" placeholder="0.00" aria-describedby="fp-error" enterkeyhint="next"></div></div>
                <div><label for="fp-cost">Price</label>
                  <div class="fp-money"><span aria-hidden="true">$</span><input id="fp-cost" type="text" inputmode="decimal" maxlength="20" placeholder="Optional" aria-describedby="fp-error" enterkeyhint="done"></div></div>
              </div>
              <div class="fp-result" role="status" aria-atomic="true">
                <span id="fp-kind"></span><strong id="fp-total"></strong>
                <progress max="100" value="0" id="fp-used" aria-label="Share of limit used" aria-hidden="true"></progress>
                <small id="fp-explain"></small>
              </div>
              <label id="fp-record"><input id="fp-paid" type="checkbox" aria-controls="fp-when">I bought this. Add it to my spending.</label>
              <div id="fp-when" hidden><label for="fp-date">Purchase date</label>
              <input type="date" id="fp-date" min="${month}-01" max="${today}" value="${today}" aria-describedby="fp-error"></div>
            </div>
            <div class="fp-actions">
              <p role="alert" id="fp-error"></p>
              <button id="fp-next" type="submit">Save budget only</button>
              <small>Future changes save automatically.</small>
            </div>
          </form>
        </div>`;
      const category = find('category'),
        limit = find('limit'),
        cost = find('cost'),
        paid = find('paid'),
        date = find('date');
      setCategories('Food');
      function update(event) {
        if (run.saving || run !== session) return;
        // Never keep a prior instruction to log when trying a different purchase.
        if (event?.target === cost || event?.target === category) paid.checked = false;
        for (const field of [limit, cost, date]) field.removeAttribute('aria-invalid');
        find('error').textContent = '';
        find('when').hidden = !paid.checked;
        date.disabled = !paid.checked;
        find('next').textContent = paid.checked ? 'Save budget and purchase' : 'Save budget only';
        const cap = amount(limit.value),
          price = amount(cost.value);
        paid.disabled = !price;
        const valid = cap && (price || (!paid.checked && !cost.value.trim()));
        const total = find('total'),
          bar = find('used');
        find('kind').textContent =
          category.value + (price && !paid.checked ? ' · What if?' : ' · ' + monthName);
        total.classList.remove('fp-negative');
        bar.hidden = !valid;
        if (!valid) {
          total.textContent = !cap ? 'Set a budget' : 'Check the amount';
          find('explain').textContent = 'Start with how much you want to spend this month.';
          return;
        }
        const diff = afterPurchase(cap, price || 0);
        total.classList.toggle('fp-negative', diff < 0);
        total.textContent = remainingLabel(diff);
        bar.value = Math.min(100, ((price || 0) / cap) * 100);
        find('explain').textContent = price
          ? money(price) + ' of ' + money(cap) + (paid.checked ? ' · Counts as spending' : ' · Price won’t be saved')
          : 'You can save this limit and add purchases later.';
      }
      find('form').oninput = update;
      find('form').onkeydown = (e) => {
        if (e.key !== 'Enter' || (e.target !== limit && e.target !== cost)) return;
        e.preventDefault();
        if (e.target === limit) cost.focus();
        else cost.blur();
      };
      find('back').onclick = () => {
        changeGoal();
      };
      find('form').onsubmit = (e) => {
        e.preventDefault();
        if (run !== session || run.saving) return;
        function invalid(field, message) {
          find('error').textContent = message;
          field.setAttribute('aria-invalid', 'true');
          field.focus();
        }
        const cap = amount(limit.value),
          price = amount(cost.value);
        if (!cap) return invalid(limit, 'Enter a budget like 50 or 50.25.');
        if (!price && (paid.checked || cost.value.trim()))
          return invalid(cost, 'Enter a price like 10 or 10.50.');
        if (
          paid.checked &&
          (!date.value || !date.validity.valid || date.value.slice(0, 7) !== month || date.value > today)
        )
          return invalid(date, 'Choose a date this month, up to today.');
        const values = { category: category.value, limit: limit.value };
        if (paid.checked)
          Object.assign(values, {
            purchase: cost.value,
            purchaseCategory: category.value,
            purchaseDate: date.value,
          });
        return save(payload(values));
      };
      update();
      dialog.scrollTop = 0;
      find('title').focus({ preventScroll: true });
    }
    async function save(plan = payload()) {
      if (run !== session || run.saving || !eligible() || cloud.contextVersion() !== run.context) return;
      run.saving = true;
      dialog.querySelectorAll('button, input, select').forEach((b) => (b.disabled = true));
      find('next').textContent = 'Saving…';
      let saved;
      try {
        saved = await cloud.startGuided(plan);
      } catch {
        saved = false;
      }
      if (run !== session || !dialog.open) return;
      run.saving = false;
      if (saved && cloud.savedPlan()) {
        run.context = cloud.contextVersion();
        run.values = {};
        const quickSaved = page === 'quick';
        display(5);
        if (plan.starter) {
          savedStarter = plan.starter.kind;
          starterSuccess(savedStarter, dialog, find);
        } else if (quickSaved) {
          const { category, limit, spent, remaining } = window.moneyRebootBudget(plan.tx, month, plan.limits)
            .budgets[0];
          savedCategory = category;
          find('title').textContent = category + ' budget saved.';
          find('copy').textContent =
            money(limit) +
            ' for ' +
            monthName +
            '. ' +
            (spent
              ? money(spent) +
                ' logged. ' +
                money(Math.abs(remaining)) +
                (remaining < 0 ? ' over your limit.' : ' left.')
              : 'No purchases recorded.');
          find('next').textContent = 'Open my budget';
          dialog.querySelector('.fp-lessons p:nth-child(2)').lastChild.textContent =
            'Add take-home pay to see your monthly balance.';
        }
      } else {
        find('error').textContent =
          'We couldn’t confirm your save. Reload to check your account before starting again. These entries may be unsaved.';
        find('form').oninput = null;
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
      if (page === 5) {
        stop();
        if (savedStarter) openStarter(savedStarter);
        else if (savedCategory) {
          $('#budget select').value = savedCategory;
          const mobile = root.hasAttribute('data-pocket');
          $(mobile ? '#pocket-bar [data-tab="budgets"]' : '#nav button[onclick*=budgets]')?.click();
          $('#purchase-check summary')?.focus({ preventScroll: true });
        }
        return;
      }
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
    function changeGoal() {
      if (run.saving || !canLeave()) return;
      run.values = { category: 'Food', incomeDate: today, purchaseDate: today };
      editing = false;
      goals();
    }
    function goals() {
      page = 'goals';
      chooseGoal({
        dialog,
        find,
        run,
        current: () => run === session && dialog.open && cloud.contextVersion() === run.context,
        start(kind) {
          if (kind === 'pay') display(1);
          else if (kind === 'quick') quickStart();
          else {
            page = 'starter';
            starterForm({
              kind,
              dialog,
              find,
              today,
              month,
              back: changeGoal,
              save(starter) {
                if (!cloud.supportsStarter) {
                  find('error').textContent =
                    'A newer version is available. Reload before saving your first plan.';
                  return;
                }
                return save({ month, context: run.context, tx: [], limits: {}, starter });
              },
            });
          }
          if (kind !== 'pay') addAccountActions();
          dialog.scrollTop = 0;
          find('title').focus({ preventScroll: true });
        },
      });
      dialog.scrollTop = 0;
      if (dialog.open) find('title').focus({ preventScroll: true });
    }
    function display(step) {
      page = step;
      const v = run.values;
      const label = ['', 'Take-home pay', 'Monthly limit', 'Purchase amount'][step];
      const heading = [
        '',
        'Start with one paycheck.',
        'What’s your budget?',
        'What did you buy?',
        'Check your numbers.',
        'Your plan is ready.',
      ][step];
      const copy = [
        '',
        'Enter one paycheck you got in ' +
          monthName +
          ', after taxes. You can add more later.',
        'Choose a category and how much you want to spend on it in ' + monthName + '.',
        document.querySelector('main > .bank-entry:not(.bank-ended)')
          ? 'Enter one purchase from this month. Bank previews stay separate.'
          : 'Enter one purchase from this month. Bank linking is off for now.',
        'Tap a row to edit. Future changes save automatically.',
        'Your ' + monthName + ' plan is saved. Here’s how to keep it up to date.',
      ][step];
      const submit = editing
        ? 'Update review'
        : ['', 'Continue', 'Continue', 'Review my plan', 'Save my plan', 'Open my plan'][step];
      const later =
        editing && v[fields[page]]
          ? ['', 'Remove income', 'Remove limit', 'Remove purchase'][step]
          : ['', 'Add income later', 'Set a budget later', 'Add a purchase later'][step];
      const mobile = root.hasAttribute('data-pocket');
      const end = step === 5,
        entry = step > 0 && step < 4;
      const inner = entry
        ? (step >= 2 ? '<label for="fp-category">What’s it for?</label><select id="fp-category"></select>' : '') +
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
              '</b>Add income or edit an entry.</p><p><b>Your changes save automatically</b>Look for “Saved” before closing the app.</p></div>'
            : '';
      dialog.dataset.step = String(page);
      dialog.innerHTML =
        '<div class="fp-wrap"><div class="fp-head">' +
        (end ? '<strong>Money Reboot</strong>' : '<button type="button" id="fp-back">‹ Back</button>') +
        (end ? '<span>Saved ✓</span>' : '<span>Step ' + step + ' of 4</span>') +
        '</div>' +
        (!end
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
      if (find('back'))
        find('back').onclick = () => {
          if (editing) {
            editing = false;
            display(4);
            return;
          }
          if (page === 1) return changeGoal();
          stash();
          display(page - 1);
        };
      if (entry) {
        const input = find('amount');
        input.value = v[fields[page]] || '';
        if (step >= 2) setCategories(step === 3 && v.purchaseCategory ? v.purchaseCategory : v.category);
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
              const diff = afterPurchase(limit, dollars);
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
      if (step === 1 && !editing) addAccountActions();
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
    goals();
    dialog.showModal();
    find('title').focus({ preventScroll: true });
  }
  cloud.observePlan(sync);
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-locked'] });
  document.addEventListener('close', () => queueMicrotask(sync), true);
  window.addEventListener('pagehide', discard);
  window.addEventListener('pageshow', sync);
}
