// A local "what if" against monthly limits. Never write to the expense form or ledger.
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (value) => usd.format(value);

export function amount(text) {
  const cleaned = text.trim();
  if (!/^\$?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(cleaned)) return null;
  const n = Number(cleaned.replace(/[$,]/g, ''));
  return n > 0 && n <= 1e12 ? Math.round(n * 100) / 100 : null;
}

export function afterPurchase(available, price) {
  return (Math.round(available * 100) - Math.round(price * 100)) / 100;
}

export function remainingLabel(value) {
  return money(Math.abs(value)) + (value < 0 ? ' over' : ' left');
}

export function mountPurchaseCheck(cloud) {
  const root = document.documentElement,
    form = document.getElementById('budget');
  const period = document.getElementById('month'),
    list = document.getElementById('budgets');
  if (!cloud || !form || !period || !list || root.dataset.mode !== 'app') return;
  const panel = document.createElement('details');
  panel.id = 'purchase-check';
  panel.hidden = true;
  panel.innerHTML = `
    <summary><span>Check a purchase<b></b></span></summary>
    <div class="pc-fields">
      <label>Category<select autocomplete="off"></select></label>
      <label>Price ($)<input type="text" inputmode="decimal" maxlength="20" autocomplete="off" placeholder="0.00"></label>
    </div>
    <output aria-live="polite"></output>
    <small>Uses spending recorded for the selected month. Trying a price won’t add an expense.</small>`;
  form.before(panel);
  const category = panel.querySelector('select'),
    price = panel.querySelector('input');
  const current = panel.querySelector('b'),
    result = panel.querySelector('output');
  let context,
    month,
    limits = [];
  function preview() {
    const row = limits.find((r) => r.category === category.value);
    if (!row) return;
    current.textContent = row.category + ' · ' + remainingLabel(row.remaining);
    const cost = amount(price.value);
    const after = afterPurchase(row.remaining, cost || 0);
    result.classList.toggle('pc-over', cost !== null && after < 0);
    result.textContent = cost
      ? remainingLabel(after) + ' after this purchase'
      : price.value.trim()
        ? 'Enter a price above $0 with up to two decimals.'
        : money(row.spent) + ' spent of ' + money(row.limit);
  }
  function reset() {
    panel.hidden = true;
    panel.open = false;
    price.value = '';
    category.replaceChildren();
    current.textContent = result.textContent = '';
    limits = [];
  }
  function refresh() {
    const state = cloud.betaState();
    if (
      !state.active ||
      !state.signedIn ||
      !state.ready ||
      root.hasAttribute('data-locked') ||
      window.moneyRebootRecoveryPending?.()
    )
      return reset();
    if (context !== cloud.contextVersion() || month !== period.value) reset();
    context = cloud.contextVersion();
    month = period.value;
    // Use the same in-memory data and totals as the active budget screen.
    const totals = window.moneyRebootBudget(data.tx, month, data.budget[month] || {});
    limits = totals.budgets.filter((row) => row.limit !== null);
    if (!limits.length) return reset();
    const prior = category.value;
    const names = limits.map((row) => row.category);
    if (
      category.options.length !== names.length ||
      names.some((name, i) => category.options[i].value !== name)
    ) {
      category.replaceChildren(...names.map((name) => new Option(name, name)));
      if (names.includes(prior)) category.value = prior;
      else price.value = '';
    }
    panel.hidden = false;
    preview();
  }
  category.onchange = price.oninput = preview;
  panel.ontoggle = () => {
    if (!panel.open) {
      price.value = '';
      preview();
    }
  };
  cloud.observePlan(refresh);
  new MutationObserver(refresh).observe(list, { childList: true });
  new MutationObserver(refresh).observe(root, { attributes: true, attributeFilter: ['data-locked'] });
  window.addEventListener('pagehide', reset);
  window.addEventListener('pageshow', refresh);
}
