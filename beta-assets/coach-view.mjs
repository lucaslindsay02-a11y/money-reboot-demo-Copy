import { coach, labels } from './coach.mjs';
import { localDate, move, payday, usd } from './coach-timing.mjs';
import { installed, interpret } from './coach-language.mjs';

function element(tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  node.className = className;
  return node;
}
function action(text, click, style = '') {
  const button = element('button', text, style);
  button.type = 'button';
  button.onclick = click;
  return button;
}
function chart(room) {
  const chart = element('div', '', 'coach-chart');
  const scale = Math.max(1, ...room.map(Math.abs));
  for (const [i, n] of room.slice(0, 4).entries()) {
    const col = element('div', '', n < 0 ? 'negative' : '');
    const line = element('div', '', 'coach-bar'),
      fill = element('i');
    fill.style.width = (Math.abs(n) / scale) * 100 + '%';
    line.append(fill);
    col.append(
      element('span', 'Month ' + (i + 1)),
      line,
      element('b', usd(n)),
      element('span', n < 0 ? 'short' : 'left')
    );
    chart.append(col);
  }
  return chart;
}
function purchaseFields(card, ask) {
  const form = element('form', '', 'coach-fields');
  form.autocomplete = 'off';
  const price = element('input'),
    periods = element('input');
  price.type = periods.type = 'number';
  price.required = periods.required = true;
  price.min = price.step = '0.01';
  price.max = '1000000';
  price.inputMode = 'decimal';
  periods.min = periods.step = '1';
  periods.max = '120';
  periods.inputMode = 'numeric';
  periods.value = '1';
  const cost = element('label', 'Cost per payment ($)'),
    duration = element('label', 'Monthly payments (1 for a single purchase)');
  cost.append(price);
  duration.append(periods);
  form.append(cost, duration, element('button', 'Check the cost', 'coach-main'));
  form.onsubmit = (e) => {
    e.preventDefault();
    const n = periods.valueAsNumber;
    ask(
      'Can I afford $' +
        price.valueAsNumber.toFixed(2) +
        (n === 1 ? ' once?' : ' a month for ' + n + ' months?')
    );
  };
  card.append(form);
}
function paydayFields(card, doc, { today, date, amount }, respond) {
  const fields = element('form', '', 'coach-fields');
  fields.autocomplete = 'off';
  function field(name, type, min, max, initial) {
    const label = element('label', name);
    const input = element('input');
    input.type = type;
    input.min = min;
    input.max = max;
    input.required = true;
    input.value = initial;
    if (type === 'number') {
      input.step = '0.01';
      input.inputMode = 'decimal';
    }
    label.append(input);
    fields.append(label);
    return input;
  }
  const to = field('Next payday', 'date', move(today, 1), move(today, 62), date);
  const cash = field('Cash available today ($)', 'number', 0, 100000000, '');
  const reserve = field('Keep untouched ($)', 'number', 0, 100000000, '0');
  const price = field('Purchase to check ($, optional)', 'number', 0, 1000000, amount || '');
  const pending = field('Other pending charges ($, optional)', 'number', 0, 100000000, '');
  price.required = pending.required = false;
  fields.append(
    element(
      'p',
      'Only include charges missing from both cash and listed bills. Leave the purchase blank to see what’s left.',
      'coach-note'
    )
  );
  const go = element('button', 'Check my cash', 'coach-main');
  const error = element('span');
  error.setAttribute('role', 'alert');
  fields.append(go, error);
  fields.onsubmit = (e) => {
    e.preventDefault();
    const result = payday(doc, today, to.value, cash.value, reserve.value, price.value, pending.value);
    if (result.error) {
      error.textContent = result.error;
      return;
    }
    respond('Before payday · ' + to.value, { ...result, private: true });
  };
  card.append(fields);
}

export function mountCoach(dialog, snapshot, doc, initial) {
  const today = localDate();
  const data = coach(doc, snapshot.month, today);
  const root = element('div', '', 'coach');
  const earlier = element('details', '', 'coach-history');
  const past = element('div');
  earlier.append(element('summary', 'Earlier questions'), past);
  earlier.hidden = true;
  const area = element('div', '', 'coach-area');
  area.setAttribute('aria-live', 'polite');
  area.setAttribute('aria-atomic', 'true');
  const tools = element('div', '', 'coach-options');
  const form = element('form', '', 'coach-form');
  const box = element('input');
  box.maxLength = 320;
  box.autocomplete = 'off';
  box.type = 'text';
  box.spellcheck = false;
  box.enterKeyHint = 'send';
  box.setAttribute('aria-label', 'Question about this month');
  box.placeholder = 'Can we afford $65 a month?';
  const submit = element('button', 'Ask', 'coach-main');
  submit.setAttribute('aria-label', 'Ask about my plan');
  submit.type = 'submit';
  form.autocomplete = 'off';
  form.append(box, submit);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (box.value.trim()) ask(box.value.trim());
  };
  const more = element('details', '', 'coach-more');
  more.append(element('summary', 'More questions'));
  const list = element('div', '', 'coach-options');
  for (const text of Object.values(labels)) list.append(action(text, () => ask(text)));
  more.append(list);
  const clear = action('Start over', mountFresh, 'coach-clear');
  const footer = element('div', '', 'coach-foot');
  footer.append(more, clear);
  const note = element(
    'p',
    'Private to this window. Closing clears the conversation. Estimates use your entries. Leave out account numbers and passwords.',
    'coach-note'
  );
  root.append(area, tools, earlier, footer, note, form);
  dialog.append(root);
  dialog.classList.add('coach-open');
  let previous, controller;
  function cleanup() {
    controller?.abort();
    root.remove();
    if (!dialog.querySelector('.coach')) dialog.classList.remove('coach-open');
    dialog.removeEventListener('close', onClose);
  }
  function mountFresh() {
    cleanup();
    mountCoach(dialog, snapshot, doc);
    dialog.scrollTop = 0;
  }
  // A previous close can dispatch after another view has opened in the same dialog.
  function onClose() {
    if (!dialog.open || !root.isConnected) cleanup();
  }
  dialog.addEventListener('close', onClose);
  async function languageHelp(parent, text) {
    if (!(await installed()) || !parent.isConnected || !dialog.open) return;
    const hint = element(
      'p',
      'Use the language model installed in this browser to suggest a topic for this question. It won’t see your plan.',
      'coach-note'
    );
    const btn = action('Suggest a topic on this device', async () => {
      const task = new AbortController();
      controller = task;
      const timer = setTimeout(() => task.abort(), 4500);
      btn.disabled = true;
      btn.textContent = 'Checking the question…';
      const result = await interpret(text, task.signal);
      clearTimeout(timer);
      if (!parent.isConnected || !dialog.open || controller !== task) return;
      btn.remove();
      hint.textContent = result
        ? 'Is this what you meant?'
        : 'I couldn’t match this question. Choose a topic or try different wording.';
      if (result) parent.append(action(labels[result], () => ask(labels[result])));
    });
    parent.append(hint, btn);
  }
  function ask(q) {
    if (!dialog.open && !initial) return;
    respond(q, data.ask(q));
  }
  function respond(q, reply) {
    if (!root.isConnected || (q && !dialog.open && !initial)) return;
    controller?.abort();
    controller = null;
    if (previous) {
      past.append(element('b', previous.q), element('p', previous.answer));
      while (past.children.length > 12) {
        past.firstChild.remove();
        past.firstChild.remove();
      }
      earlier.hidden = false;
    }
    previous = q && !reply.private ? { q, answer: reply.title + ' · ' + reply.body } : null;
    box.value = '';
    box.placeholder = reply.scenario ? 'Add $25 just once?' : 'Can we afford $65 a month?';
    earlier.open = more.open = false;
    area.replaceChildren();
    if (q && !reply.private) area.append(element('div', q, 'coach-question'));
    const card = element('section', '', reply.warning ? 'coach-card caution' : 'coach-card');
    card.append(
      element('div', q ? 'Reboot AI' : 'Your month', 'coach-eyebrow'),
      element('h3', reply.title),
      element('p', reply.body)
    );
    if (!q && data.warning)
      card.append(action(data.warning + ' →', () => ask(data.warningTopic), 'coach-warning'));
    if (reply.attention) card.append(element('p', reply.attention, 'coach-due-note'));
    if (!q) {
      if (data.budgetNote)
        card.append(action(data.budgetNote + ' →', () => ask('Am I over budget?'), 'coach-warning'));
      card.append(action('My week · ' + data.weekly.title + ' →', () => ask('My week'), 'coach-week'));
    }
    if (reply.purchase) purchaseFields(card, ask);
    if (reply.payday) paydayFields(card, doc, reply.payday, respond);
    if (reply.room?.length > 1) {
      if (reply.room.length > 4) card.append(element('p', 'First four months', 'coach-note'));
      card.append(chart(reply.room));
    }
    if (reply.rows?.length) {
      const table = element('div', '', 'coach-rows');
      for (const [label, value] of reply.rows) {
        const row = element('div');
        row.append(element('span', label), element('b', value));
        table.append(row);
      }
      if (reply.rows.length > 5 || reply.scenario) {
        const details = element('details');
        details.append(
          element('summary', reply.scenario ? 'Show the math' : 'View all ' + reply.rows.length + ' items'),
          table
        );
        if (reply.scenario) details.append(element('p', reply.fine, 'coach-note'));
        card.append(details);
      } else card.append(table);
    }
    if (reply.scenario)
      card.append(element('p', 'Based on recorded entries. Check unentered bills.', 'coach-note'));
    else if (reply.fine)
      card.append(
        element('p', reply.attention ? reply.fine.slice(reply.attention.length) : reply.fine, 'coach-note')
      );
    area.append(card);
    if (reply.unknown) void languageHelp(card, q);
    tools.replaceChildren();
    for (const text of reply.actions || []) tools.append(action(text, () => ask(text)));
    if (q) {
      dialog.scrollTop = dialog.querySelector('h3')?.textContent === 'Money Momentum' ? root.offsetTop : 0;
      area.tabIndex = -1;
      area.focus({ preventScroll: true });
    }
  }
  if (initial) ask(initial);
  else respond('', data.summary);
  initial = null;
}
