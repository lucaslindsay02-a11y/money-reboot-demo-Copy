import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { LocalNotifications as reminders } from '@capacitor/local-notifications';
import { changeReminder, reminderEnabled } from './reminder.mjs';

function settings(container) {
  if (!container || container.querySelector('.phone-options')) return;
  const details = document.createElement('details');
  details.className = 'phone-options';
  details.innerHTML =
    '<summary>Phone settings</summary><strong>Sunday check-in</strong><p>Get a reminder around 7 PM on this phone. It stays on after sign-out and shows no financial details.</p><button type="button" disabled>Check reminder</button><p role="status"></p>';
  const button = details.querySelector('button'),
    status = details.querySelector('[role=status]');
  let current,
    busy = false;
  async function check(toggle) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    try {
      current =
        toggle && typeof current === 'boolean'
          ? await changeReminder(reminders, !current)
          : await reminderEnabled(reminders);
      status.textContent = current ? 'Sunday reminder scheduled.' : 'Reminder off.';
      button.textContent = current ? 'Turn off reminder' : 'Turn on reminder';
    } catch (err) {
      current = undefined;
      status.textContent =
        err.message === 'permission'
          ? 'Notifications are off. Check your phone’s notification settings.'
          : 'Unable to confirm the reminder on this device.';
      button.textContent = 'Check reminder';
    } finally {
      busy = false;
      button.disabled = false;
    }
  }
  details.ontoggle = () => {
    if (details.open) void check(false);
  };
  button.onclick = () => void check(true);
  container.append(details);
}

document.addEventListener(
  'click',
  (e) => {
    const link = e.target.closest?.('a[href]');
    if (!link) return;
    const url = new URL(link.href, location.href);
    if (url.protocol === 'mailto:' && url.pathname === 'support@mymoneyreboot.com') return;
    if (url.href === 'https://stripe.com/privacy') return;
    if (
      url.protocol !== location.protocol ||
      url.host !== location.host ||
      !/^\/(?:index|app|privacy|terms|family-learning|academy-first-year|academy-independence)\.html$/.test(
        url.pathname
      )
    ) {
      e.preventDefault();
      return;
    }
    if (
      (url.pathname !== location.pathname || url.search !== location.search) &&
      window.moneyRebootCloud?.betaState().dirty
    ) {
      if (!confirm('Your changes are unsaved. Leave without saving?')) {
        e.preventDefault();
        return;
      }
    }
    link.target = '_self';
  },
  true
);

if (Capacitor.isNativePlatform()) {
  document.addEventListener('DOMContentLoaded', () => {
    settings(document.getElementById('beta-access'));
    settings(document.querySelector('#mr-account-privacy .mr-account-card'));
  });
  App.addListener('backButton', () => {
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (dialog) {
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
      return;
    }
    if (
      /\/(?:terms|privacy|family-learning|academy-first-year|academy-independence)\.html$/.test(
        location.pathname
      )
    ) {
      location.replace('index.html');
      return;
    }
    App.minimizeApp();
  });
}
