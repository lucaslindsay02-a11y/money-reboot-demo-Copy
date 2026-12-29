import { amount, money, afterPurchase } from './purchase-check.mjs?v=1';

const choices = [
  ['goal', 'Save for something', 'See how much more you need to save.', 'M3 17l6-6 4 4 8-9m-7 0h7v7'],
  [
    'quick',
    'Spend less',
    'See what’s left after a purchase.',
    'M20 7H5a2 2 0 0 1 0-4h12v4M3 5v14a2 2 0 0 0 2 2h15V7m1 5h-6v4h6z',
  ],
  ['debt', 'Pay down debt', 'Start with one card or loan.', 'M3 5h18v14H3zM3 10h18M6 15h4'],
  [
    'bills',
    'Pay bills on time',
    'Add one monthly bill to your calendar.',
    'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 15l3 3 5-5',
  ],
  [
    'pay',
    'Plan my paycheck',
    'Start with what you took home on payday.',
    'M4 4h16v16H4zM8 8h8M8 12h8M8 16h4',
  ],
];

export function chooseGoal({ dialog, find, run, current, start }) {
  dialog.dataset.step = 'goals';
  dialog.innerHTML = `<div class="fp-wrap">
    <div class="fp-head"><button type="button" id="fp-privacy">Data &amp; privacy</button><button type="button" id="fp-logout">Sign out</button></div>
    <form id="fp-form" autocomplete="off">
      <div class="fp-body">
        <div class="fp-brand"><img src="/brand/app-192.png" width="48" height="48" alt="">Welcome to Money Reboot</div>
        <h1 id="fp-title" tabindex="-1">What’s your first money goal?</h1>
        <p id="fp-copy">Pick one. You can add more later.</p>
        <div id="fp-choices" role="radiogroup" aria-required="true" aria-labelledby="fp-title">
          ${choices
            .map(
              ([id, label, , icon]) => `<label><input type="radio" name="priority" value="${id}" required>
             <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg>${label}</label>`
            )
            .join('')}
        </div>
      </div>
      <div class="fp-actions"><p role="status" id="fp-detail">You can change your mind on the next screen.</p>
      <p role="alert" id="fp-error"></p><button type="submit" id="fp-next" disabled>Continue</button></div>
    </form></div>`;
  const form = find('form'),
    next = find('next');
  find('privacy').onclick = () => document.getElementById('mr-account-privacy-open')?.click();
  find('logout').onclick = () => document.getElementById('mr-account-logout')?.click();
  form.onchange = () => {
    const item = choices.find(([id]) => id === form.elements.priority.value);
    next.disabled = !item;
    if (item) find('detail').textContent = item[2];
  };
  if (run.choice) {
    form.elements.priority.value = run.choice;
    form.onchange();
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    const answer = form.elements.priority.value;
    if (!current() || run.saving || !choices.some(([id]) => id === answer)) return;
    run.saving = true;
    next.textContent = 'One moment…';
    find('error').textContent = '';
    form.querySelectorAll('input,button').forEach((el) => (el.disabled = true));
    let ok = false;
    try {
      ok = await window.moneyRebootWelcome.complete();
    } catch {
      /* Allow a retry without a plan write. */
    }
    if (!current()) return;
    run.saving = false;
    if (!ok) {
      form.querySelectorAll('input,button').forEach((el) => (el.disabled = false));
      next.textContent = 'Try again';
      find('error').textContent = 'We couldn’t finish this step. Check your connection and try again.';
      return;
    }
    run.choice = answer;
    start(answer);
  };
}

const starters = {
  goal: {
    title: 'What are you saving for?',
    intro: 'Give it a name, like “New tires” or “Vacation.”',
    name: 'Name your goal',
    sample: 'Emergency fund',
    primary: 'How much do you want to save?',
    secondary: 'How much have you saved so far?',
    placeholder: '0.00',
    save: 'Save my goal',
    saved: 'Your goal is ready.',
    open: 'Open savings goals',
    help: 'Tap Update when you put money aside. Money Reboot doesn’t move your money.',
  },
  debt: {
    title: 'Which debt comes first?',
    intro: 'Use a name like “Car loan.” Leave out account numbers.',
    name: 'Card or loan name',
    sample: 'Car loan',
    primary: 'How much do you owe?',
    secondary: 'Yearly interest rate (%)',
    placeholder: '6.5',
    save: 'Save my debt',
    saved: 'Debt saved.',
    open: 'Open debt tracker',
    help: 'Add your other cards or loans when you’re ready. No payments are scheduled.',
  },
  bills: {
    title: 'Which bill comes first?',
    intro: 'Pick a bill you pay every month, like rent.',
    name: 'What’s the bill for?',
    sample: 'Rent',
    primary: 'How much is it?',
    secondary: 'What day is it due each month?',
    placeholder: '15 for the 15th',
    save: 'Save my bill',
    saved: 'Monthly bill saved.',
    open: 'Open bills calendar',
    help: 'Mark this bill paid on your calendar. Turn on reminders in Notifications if you’d like.',
  },
};

export function starterForm({ kind, dialog, find, month, today, back, save }) {
  const spec = starters[kind];
  dialog.dataset.step = 'starter';
  dialog.innerHTML = `<div class="fp-wrap">
    <div class="fp-head"><button type="button" id="fp-back">‹ Change goal</button></div>
    <form id="fp-form" autocomplete="off" novalidate>
      <div class="fp-body">
        <h1 id="fp-title" tabindex="-1">${spec.title}</h1><p id="fp-copy">${spec.intro}</p>
        <label for="fp-name">${spec.name}</label>
        <input type="text" id="fp-name" maxlength="60" placeholder="${spec.sample}" aria-describedby="fp-error" enterkeyhint="next">
        <label for="fp-amount">${spec.primary}</label>
        <div class="fp-money"><span aria-hidden="true">$</span><input type="text" id="fp-amount" maxlength="20" inputmode="decimal" placeholder="0.00" aria-describedby="fp-error" enterkeyhint="next"></div>
        <label for="fp-extra">${spec.secondary}</label>
        <div class="${kind === 'goal' ? 'fp-money' : ''}">${kind === 'goal' ? '<span aria-hidden="true">$</span>' : ''}<input id="fp-extra" type="text" maxlength="20" inputmode="${kind === 'bills' ? 'numeric' : 'decimal'}" placeholder="${spec.placeholder}" aria-describedby="fp-error" enterkeyhint="done"></div>
        ${kind === 'debt' ? '<small class="fp-rate">Look for “APR” on your statement.</small>' : ''}
        <div class="fp-result" role="status"><strong id="fp-total"></strong><small id="fp-explain"></small></div>
      </div>
      <div class="fp-actions"><p role="alert" id="fp-error"></p>
        <button id="fp-next" type="submit">${spec.save}</button>
        <small>Future changes save automatically.</small>
      </div>
    </form></div>`;
  find('back').onclick = back;
  const name = find('name'),
    primary = find('amount'),
    extra = find('extra'),
    form = find('form');
  function parse(check = false) {
    function invalid(field, reason) {
      if (check) {
        find('error').textContent = reason;
        field.setAttribute('aria-invalid', 'true');
        field.focus();
      }
      return null;
    }
    const label = name.value.trim(),
      value = amount(primary.value),
      text = extra.value.trim();
    if (check && (!label || /\d{5}/.test(label)))
      return invalid(name, 'Give it a short name. Leave out account numbers.');
    if (!value) return invalid(primary, 'Enter an amount like 50 or 50.25.');
    if (kind === 'goal') {
      const saved = !text || /^\$?0(?:\.0{1,2})?$/.test(text) ? 0 : amount(text);
      if (saved === null) return invalid(extra, 'Enter the amount already saved or leave it blank for $0.');
      const left = afterPurchase(value, saved);
      return {
        entry: { name: label, target: value, saved },
        headline: left > 0 ? money(left) + ' to go' : 'You reached your goal!',
        note: money(saved) + ' saved toward ' + money(value) + '.',
      };
    }
    if (kind === 'debt') {
      const apr = Number(text);
      if (!/^(?:\d{1,3}(?:\.\d{1,3})?|\.\d{1,3})$/.test(text) || apr > 100)
        return invalid(extra, 'Use the rate marked APR on your statement, from 0 to 100%.');
      return {
        entry: { name: label, balance: value, apr },
        headline: money(value) + ' owed',
        note:
          'About ' +
          money((value * apr) / 1200) +
          ' in interest for a month at this balance. Your bill may vary.',
      };
    }
    const day = Number(text);
    if (value > 10000000) return invalid(primary, 'Enter a monthly bill up to $10,000,000.');
    if (!/^\d{1,2}$/.test(text) || day < 1 || day > 31)
      return invalid(extra, 'Enter the day of the month, from 1 to 31.');
    const [y, m] = month.split('-').map(Number);
    const due = new Date(y, m - 1, Math.min(day, new Date(y, m, 0).getDate()), 12);
    const labelDate = due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return {
      entry: { name: label, amount: value, day, recurrence: 'monthly', date: null },
      headline: money(value) + ' monthly',
      note:
        'This month’s due date is ' +
        labelDate +
        '. ' +
        (due.getDate() < Number(today.slice(-2))
          ? 'Mark it paid if you already covered it.'
          : day > 28
            ? 'Shorter months use their last day.'
            : 'You’ll see it on the bills calendar.'),
    };
  }
  function update() {
    for (const field of [name, primary, extra]) field.removeAttribute('aria-invalid');
    find('error').textContent = '';
    const preview = parse();
    find('total').textContent = preview?.headline || '';
    find('explain').textContent = preview?.note || 'Nothing is saved until you tap Save.';
  }
  form.oninput = update;
  form.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    if (e.target === extra) extra.blur();
    else (e.target === name ? primary : extra).focus();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const item = parse(true);
    if (!item) return;
    if (kind === 'bills') item.entry.id = 'bill-' + crypto.randomUUID();
    save({ kind, entry: item.entry });
  };
  update();
}

export function starterSuccess(kind, dialog, find) {
  const spec = starters[kind];
  find('title').textContent = spec.saved;
  find('copy').textContent = spec.help;
  find('next').textContent = spec.open;
  dialog.querySelector('.fp-lessons p').remove();
  const lesson = dialog.querySelector('.fp-lessons p');
  lesson.querySelector('b').textContent = 'Next step';
  lesson.lastChild.textContent = 'Add income and expenses in Transactions to see your monthly balance.';
  if (document.documentElement.hasAttribute('data-pocket'))
    lesson.lastChild.textContent = 'Use Activity to add income and expenses.';
}

export function openStarter(kind) {
  const button =
    kind === 'bills'
      ? [...document.querySelectorAll('#nav button')].find((b) => b.textContent.includes('Bills Calendar'))
      : document.querySelector('#nav button[onclick*="' + (kind === 'goal' ? 'goals' : 'debts') + '"]');
  button?.click();
}
