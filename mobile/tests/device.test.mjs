import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { changeReminder, reminderEnabled } from '../reminder.mjs';
const read = (f) => readFileSync('www/' + f, 'utf8');
test('native build starts locked with no storefront or downloaded editor', () => {
  const html = read('index.html'),
    access = read('beta-assets/access.js');
  assert.match(html, /<html data-locked/);
  assert.equal(html, read('app.html'));
  assert.match(html, /Content-Security-Policy/);
  assert.match(access, /money_reboot_workspace_access/);
  assert.match(access, /getUser\(session.access_token\)/);
  assert.match(access, /import\('\.\/native-editor.module.js'\)/);
  assert.doesNotMatch(access, /data\.source|\.signUp|checkout|billing|trial\.html/);
  assert.doesNotMatch(read('auth.js'), /auth\.signUp|detectSessionInUrl:true/);
  assert.match(read('auth.js'), /storage:sessionStorage/);
  assert.match(read('account-privacy.js'), /Request account deletion/);
  assert.match(read('privacy.html'), /On this phone/);
  assert.doesNotMatch(read('terms.html'), /href="https:\/\/mymoneyreboot.com\/app.html"/);
  assert.match(read('cloud/cloud_workspace.module.js'), /hidden inert id="mr-cloud-export"/);
  assert.match(read('beta-assets/native-editor.module.js'), /customer\.module\.js/);
  for (const path of [
    'trial.html',
    'beta.html',
    'billing',
    'bank-link-test.html',
    'beta-assets/member-billing.module.js',
    'activate.html',
    'bank-sandbox-qa.html',
  ])
    assert.ok(!existsSync('www/' + path));
  assert.equal(JSON.parse(readFileSync('capacitor.config.json')).server, undefined);
});
test('only one device-local reminder, no amounts, identity or remote delivery', async () => {
  const notifications = [];
  const api = {
    requestPermissions: async () => ({ display: 'granted' }),
    getPending: async () => ({ notifications }),
    schedule: async (s) => notifications.push(...s.notifications),
    cancel: async (s) =>
      notifications.splice(
        notifications.findIndex((n) => n.id === s.notifications[0].id),
        1
      ),
  };
  assert.equal(await reminderEnabled(api), false);
  await changeReminder(api, true);
  await changeReminder(api, true);
  assert.equal(notifications.length, 1);
  assert.deepEqual(notifications[0].schedule.on, { weekday: 1, hour: 19, minute: 0, second: 0 });
  assert.equal(notifications[0].body, 'Take a minute to check the week ahead.');
  await changeReminder(api, false);
  assert.equal(notifications.length, 0);
  api.requestPermissions = async () => ({ display: 'denied' });
  await assert.rejects(changeReminder(api, true), /permission/);
  api.requestPermissions = async () => ({ display: 'granted' });
  api.schedule = async () => {};
  await assert.rejects(changeReminder(api, true), /verify/);
});
