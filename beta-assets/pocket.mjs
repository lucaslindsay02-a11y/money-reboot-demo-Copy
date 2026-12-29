import { mountFirstPlan } from './first-plan.mjs?v=5';
import { mountPurchaseCheck } from './purchase-check.mjs?v=1';
// Progressive enhancements for the member entry. All writes stay with the editor.
(() => {
  'use strict';
  const root = document.documentElement;
  const $ = (selector, parent = document) => parent.querySelector(selector);
  const narrow = matchMedia(
    '(max-width: 800px), (max-width: 960px) and (max-height: 540px) and (pointer: coarse)'
  );
  const standalone = matchMedia('(display-mode: standalone)');
  const paths = {
    home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
    activity: 'M3 7h18l-5-5M21 17H3l5 5',
    expense: 'M5 12h14M12 5v14',
    budgets:
      'M3 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7q0-2 2-2L17 2v5M21 11h-5a3 3 0 0 0 0 6h5',
    more: 'M3 4h7v6H3zM14 4h7v6h-7zM3 14h7v6H3zM14 14h7v6h-7z',
    install: 'M3 15v4q0 2 2 2h14q2 0 2-2v-4M12 3v12m-5-5 5 5 5-5',
    share: 'M8 8H4v13h16V8h-4M12 14V2m-4 4 4-4 4 4',
    close: 'M6 6l12 12M6 18 18 6',
    sparkle: 'M10 4Q9 12 2 13q7 1 8 9 1-8 8-9-7-1-8-9ZM19 2v6m-3-3h6',
  };
  function icon(name) {
    return (
      '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      paths[name] +
      '"/></svg>'
    );
  }
  function button(label, action, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.addEventListener('click', action);
    return b;
  }

  // Capture Chrome's one-use event early. Never prompt on load or on a timer.
  let installEvent,
    installed = false;
  const inApp = () => installed || standalone.matches || navigator.standalone === true;
  const syncInstall = () => {
    root.toggleAttribute('data-home-app', inApp());
    if (inApp()) $('#pocket-setup')?.close();
  };
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event;
    const action = $('#pocket-install');
    if (action) action.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    installEvent = null;
    syncInstall();
  });
  standalone.addEventListener('change', syncInstall);
  syncInstall();
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener(
      'load',
      () => {
        navigator.serviceWorker
          .register('/app-worker.js', { scope: '/app.html', updateViaCache: 'none' })
          .catch(() => {
            // A private browsing session may disallow workers. Keep manual setup available.
          });
      },
      { once: true }
    );
  }

  function showSetup() {
    if (inApp() || $('dialog[open]')) return;
    const ua = navigator.userAgent;
    const ios =
      /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const android = /Android/.test(ua);
    const embedded = /FBAN|FBAV|FB_IAB|Instagram|; wv\)|TikTok|LinkedInApp/i.test(ua);
    const otherIOS = ios && (!/Safari/.test(ua) || /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua));
    const sheet = document.createElement('dialog');
    sheet.id = 'pocket-setup';
    sheet.setAttribute('aria-labelledby', 'pocket-title');
    // Never copy a sign-in, recovery or checkout URL into a shortcut.
    const clean = new URL('/app.html', location.origin).href;
    const steps =
      embedded || otherIOS || location.href !== clean
        ? '<li>Copy the member link below.</li><li>Paste it into <b>' +
          (ios ? 'Safari' : 'Chrome') +
          '</b> and open it.</li><li>Tap <b>Add to Home Screen</b> there to finish.</li>'
        : ios
          ? '<li>Tap <b>Share</b> ' +
            icon('share') +
            ' in Safari. You may need to tap <b>•••</b> first.</li><li>Scroll down and tap <b>Add to Home Screen</b>. If it’s missing, check <b>Edit Actions</b>.</li><li>Leave <b>Open as Web App</b> on if shown, then tap <b>Add</b>.</li>'
          : android
            ? '<li>In Chrome, tap the <b>⋮</b> menu at the top right.</li><li>Choose <b>Add to Home screen</b> or <b>Install app</b>.</li><li>Tap <b>Install</b> or <b>Add</b> to confirm.</li>'
            : '<li>On this computer, look for the install icon in the address bar or the browser menu.</li><li>On a phone, open the member link in Safari or Chrome and tap <b>Add to Home Screen</b>.</li>';
    sheet.innerHTML =
      '<button type="button" id="pocket-close" aria-label="Close setup">' +
      icon('close') +
      '</button>' +
      '<img src="/brand/app-192.png" alt="" width="66" height="66"><h2 id="pocket-title">Add to Home Screen</h2>' +
      '<p>Open Money Reboot from its own icon. You’ll need an internet connection and may need to sign in again.</p>' +
      '<button type="button" id="pocket-install">Install Money Reboot</button>' +
      '<ol>' +
      steps +
      '</ol><div class="pocket-link"><span></span><button type="button">Copy link</button></div><div role="status"></div>';
    $('.pocket-link span', sheet).textContent = clean;
    const status = $('[role=status]', sheet);
    $('.pocket-link button', sheet).onclick = async () => {
      try {
        await navigator.clipboard.writeText(clean);
        status.textContent = 'Member link copied.';
      } catch {
        const range = document.createRange();
        range.selectNodeContents($('.pocket-link span', sheet));
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        status.textContent = 'Use Copy on the selected link.';
      }
    };
    const install = $('#pocket-install', sheet);
    install.hidden = !installEvent;
    install.onclick = async () => {
      const prompt = installEvent;
      if (!prompt) return;
      installEvent = null;
      install.hidden = true;
      try {
        await prompt.prompt();
        if ((await prompt.userChoice).outcome === 'accepted') sheet.close();
      } catch {
        status.textContent = 'Try the browser menu instead.';
      }
    };
    $('#pocket-close', sheet).onclick = () => sheet.close();
    sheet.addEventListener('click', (event) => {
      if (event.target !== sheet) return;
      const rect = sheet.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        sheet.close();
    });
    sheet.addEventListener('close', () => sheet.remove(), { once: true });
    document.body.append(sheet);
    sheet.showModal();
  }
  function installButton() {
    const b = button('Add to Home Screen', showSetup, 'pocket-pin');
    b.insertAdjacentHTML('afterbegin', icon('install'));
    b.setAttribute('aria-haspopup', 'dialog');
    return b;
  }
  function setupLink() {
    if (location.hash !== '#install') return;
    history.replaceState(history.state, '', location.pathname + location.search);
    requestAnimationFrame(showSetup);
  }
  window.addEventListener('hashchange', setupLink);
  window.addEventListener('pageshow', setupLink);

  document.addEventListener('DOMContentLoaded', () => {
    const accountLabel = $('#mr-account-dialog .mr-account-kicker');
    if (accountLabel) accountLabel.textContent = 'Money Reboot · Member access';
    $('#beta-access')?.append(installButton());
    const observer = new MutationObserver(ready);
    observer.observe(root, { attributes: true, attributeFilter: ['data-locked'] });
    function ready() {
      if (root.hasAttribute('data-locked') || !$('#beta-home')) return;
      observer.disconnect();
      $('#mr-top-account-bar').after(installButton());
      mountTabs();
      import('./reminders.mjs?v=2').then(({ mountReminders }) =>
        mountReminders($('main>.pocket-pin'), showSetup)).catch(() => {});
      mountFirstPlan(installButton);
      mountPurchaseCheck(window.moneyRebootCloud);
    }
    ready();
  });

  // On a phone, the activity list comes first. Reuse the transaction form
  // and open it before the editor tries to focus an income entry.
  function activityForm() {
    const form = $('#tx');
    const search = $('#mr-tx-search');
    if (search) search.placeholder = 'Search activity';
    const toggle = button(
      '',
      () => {
        const open = toggle.getAttribute('aria-expanded') !== 'true';
        setOpen(open);
        if (open) form.elements.namedItem('name').focus();
      },
      'pocket-entry'
    );
    toggle.setAttribute('aria-controls', 'tx');
    function setOpen(value) {
      toggle.textContent = value ? 'New transaction   ⌃' : '＋ Add a transaction';
      toggle.setAttribute('aria-expanded', String(value));
    }
    form.before(toggle);
    setOpen(false);
    for (const field of form.querySelectorAll('input,select')) {
      if (!field.hasAttribute('aria-label'))
        field.setAttribute('aria-label', field.placeholder || 'Transaction ' + field.name);
    }
    document.addEventListener(
      'click',
      (e) => {
        if (
          e.target.closest('#mr-add') ||
          e.target.closest('#clarity-action-button')?.textContent === 'Add income'
        )
          setOpen(true);
      },
      true
    );
    form.addEventListener('reset', () => {
      if (!root.hasAttribute('data-pocket')) return;
      setOpen(false);
      if (form.contains(document.activeElement)) toggle.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
    for (const input of document.querySelectorAll('input[type=number]:not([inputmode])')) {
      if (input.step === '0.01' || input.step === '.01') input.inputMode = 'decimal';
    }
  }

  function mountTabs() {
    const cloud = window.moneyRebootCloud;
    const nav = $('#nav'),
      header = $('header'),
      panel = $('#beta-home');
    const plan = $('#beta-plan'),
      ai = $('.coach-launch'),
      actions = plan.parentNode;
    const links = ai?.parentNode,
      anchor = nav.nextSibling;
    const view = (name) => $(`#nav button[onclick*="'${name}'"]`);
    const destinations = { home: view('all'), activity: view('transactions'), budgets: view('budgets') };
    if (!cloud || !nav || !$('#mr-mobile-nav-toggle') || Object.values(destinations).some((el) => !el))
      return;

    activityForm();
    const expenseForm = $('#mr5-expense-form');
    $('[value=save]', expenseForm).textContent = 'Add to plan';
    $('[value=again]', expenseForm).textContent = 'Add and enter another';
    const bar = document.createElement('div');
    bar.id = 'pocket-bar';
    bar.innerHTML =
      '<span id="pocket-sync" role="status" hidden></span><div id="pocket-save"><strong role="status"></strong></div><div role="navigation" aria-label="Plan shortcuts"></div>';
    const save = $('#pocket-save', bar),
      tabs = $('[role=navigation]', bar);
    const buttons = {};
    for (const [key, label] of Object.entries({
      home: 'Home',
      activity: 'Activity',
      expense: 'Expense',
      budgets: 'Budget',
      more: 'More',
    })) {
      const tab = button(
        label,
        () => {
          $('#mr5-toast')?.classList.remove('shown');
          if (key === 'more') return toggleMore(!more);
          if (key === 'expense') {
            $('#beta-expense')?.click();
            return;
          }
          toggleMore(false);
          destinations[key].click();
          topOfView();
        },
        'pocket-tab'
      );
      tab.dataset.tab = key;
      tab.insertAdjacentHTML('afterbegin', icon(key));
      buttons[key] = tab;
      tabs.append(tab);
    }
    buttons.expense.setAttribute('aria-label', 'Add expense');
    buttons.expense.setAttribute('aria-haspopup', 'dialog');
    document.body.append(bar);
    const title = document.createElement('div');
    title.id = 'pocket-heading';
    title.innerHTML = '<h2 tabindex="-1">More</h2>';
    const back = button('Back', () => toggleMore(false), 'pocket-back');
    title.append(back);
    panel.before(title);
    const pin = $('main>.pocket-pin');
    if (ai) ai.insertAdjacentHTML('afterbegin', icon('sparkle'));
    let active = false,
      more = false,
      previousY = 0;
    function topOfView() {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    function mark() {
      const key = more
        ? 'more'
        : Object.keys(destinations).find((k) => destinations[k].classList.contains('active')) || 'more';
      for (const [id, tab] of Object.entries(buttons)) {
        if (key === id) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
      }
      buttons.more.setAttribute('aria-expanded', String(more));
    }
    function toggleMore(value) {
      if (more === value) return;
      more = value;
      root.toggleAttribute('data-pocket-more', more);
      // Reuse the real menu, tier-specific tools and account controls.
      if (more) {
        previousY = window.scrollY;
        pin.after(nav);
        topOfView();
        $('h2', title).focus({ preventScroll: true });
      } else {
        header.insertBefore(nav, anchor);
        window.scrollTo({ top: previousY, behavior: 'instant' });
        buttons.more.focus({ preventScroll: true });
      }
      mark();
    }
    nav.addEventListener('click', (e) => {
      if (active && e.target.closest('button')) {
        toggleMore(false);
        topOfView();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && more && !$('dialog[open]')) toggleMore(false);
    });
    new MutationObserver(mark).observe(nav, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    const badge=$('#pocket-sync',bar);
    let seen=0, hideBadge;
    function draw() {
      const s = cloud.betaState();
      const enabled =
        narrow.matches &&
        !root.hasAttribute('data-locked') &&
        s.active &&
        s.ready &&
        s.signedIn &&
        !window.moneyRebootRecoveryPending?.();
      if (enabled !== active) {
        active = enabled;
        root.toggleAttribute('data-pocket', active);
        if (active) {
          save.append(plan);
          if (ai) header.append(ai);
        } else {
          toggleMore(false);
          actions.prepend(plan);
          if (ai) links.prepend(ai);
        }
        mark();
      }
      const dirty = active && (s.dirty || s.needsIdentityUpgrade);
      const sync=s.sync||{};
      const attention=dirty&&!sync.pendingAuto;
      root.toggleAttribute('data-pocket-draft', attention);
      const text = attention ? (sync.label||'Unsaved changes') : '';
      if(!active || attention || sync.pendingAuto || seen!==sync.savedEdits){
        clearTimeout(hideBadge);
        badge.hidden=!active || !!attention || !(sync.pendingAuto || sync.savedEdits>seen);
        badge.textContent=badge.hidden?'':sync.pendingAuto?sync.label:'✓ Saved';
        if(!badge.hidden&&!sync.pendingAuto)hideBadge=setTimeout(()=>badge.hidden=true,1900);
      }
      seen=sync.savedEdits||0;
      if ($('strong', save).textContent !== text) $('strong', save).textContent = text;
      buttons.expense.disabled = !active || (s.busy && !sync.writing);
    }
    // Keep focused fields above the on-screen keyboard, especially when
    // Safari resizes just the visual viewport. Leave pinch zoom alone.
    function keyboard() {
      const vp = window.visualViewport;
      const typing = document.activeElement?.matches('input,textarea,[contenteditable=true]');
      const open = typing && vp && vp.scale === 1 && window.innerHeight - vp.height > 105;
      root.toggleAttribute('data-pocket-typing', !!open);
      if (open) {
        root.style.setProperty('--pocket-vh', vp.height + 'px');
        const field = document.activeElement;
        const rect = field.getBoundingClientRect();
        if (rect.bottom > vp.offsetTop + vp.height - 12 || rect.top < vp.offsetTop + 12)
          field.scrollIntoView({ block: 'center', behavior: 'instant' });
      } else root.style.removeProperty('--pocket-vh');
    }
    window.visualViewport?.addEventListener('resize', keyboard);
    document.addEventListener('focusout', () => requestAnimationFrame(keyboard));
    cloud.observePlan(draw);
    new MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ['data-locked'] });
    narrow.addEventListener('change', draw);
  }
})();
