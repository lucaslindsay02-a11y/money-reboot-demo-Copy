// Build locally from the exact member release. No downloaded executable UI,
// public tour, checkout, demo account, Plaid endpoints or cached member data.
import { readFile, writeFile, mkdir, rm, copyFile, readdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { build } from 'esbuild';
import { workspace } from '../scripts/workspace-release.mjs';
import { buildPublicSite, PUBLIC_FILES } from '../scripts/build-public-site.mjs';

const { source } = await workspace('..');
const base = await buildPublicSite('..');
const read = (name) => readFile(base + '/' + name, 'utf8');
const write = (name, data) => writeFile('www/' + name, data);
const pages = ['family-learning.html', 'academy-first-year.html', 'academy-independence.html'];
await rm('www', { recursive: true, force: true });
await mkdir('www');
for (const file of PUBLIC_FILES) {
  if (
    !/^(?:beta-assets\/(?!member-billing|activate)|cloud\/|academy\/|brand\/money-reboot-logo.webp|[\w-]+\.(?:js|css|mjs)$)/.test(
      file
    )
  )
    continue;
  if (/^(?:tour\.|waitlist|trial\.|auth-confirm|reboot-ai\.js)/.test(file)) continue;
  await mkdir('www/' + dirname(file), { recursive: true });
  await copyFile(base + '/' + file, 'www/' + file);
}
// Stop on an upstream change rather than accidentally shipping a web checkout.
function replace(s, pattern, next) {
  const out = s.replace(pattern, next);
  if (s === out) throw Error('Recheck mobile adaptation for ' + pattern);
  return out;
}
const csp =
  "default-src 'self'; connect-src 'self' https://abgkkvkcslezrmbqxbht.supabase.co; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const head =
  '<meta http-equiv="Content-Security-Policy" content="' +
  csp +
  '"><link rel="stylesheet" href="device.css"><script defer src="device.js"></script>';
for (const name of ['app.html', ...pages, 'privacy.html', 'terms.html']) {
  let html = (await read(name)).replace(/<meta charset="utf-8">/i, '<meta charset="utf-8">' + head);
  if (!html.includes(head)) throw Error('Missing document head ' + name);
  html = html.replace(/<link rel="stylesheet" href="billing\/stripe_beta_ui[^"]+">/g, '');
  html = html
    .replaceAll('href="welcome.html"', 'href="index.html"')
    .replace(
      'sign in at <a href="https://mymoneyreboot.com/app.html">Money Reboot</a>',
      'sign in to Money Reboot in a web browser'
    )
    .replace(/<a href="preview-privacy.html#[^"]+">[^<]+<\/a>/g, '');
  if (name === 'privacy.html')
    html = html.replace(
      '<main',
      '<section class="phone-privacy"><h2>On this phone</h2><p>Sign-in lasts for this app session. Optional Sunday reminders run on this device, even when signed out. They contain no balances or bill names. Turn them off under Phone settings here in the app. Use Data &amp; privacy to request account deletion.</p></section><main'
    );
  if (name === 'app.html') await write('index.html', html);
  await write(name, html);
}
let access = await read('beta-assets/access.js');
access = replace(
  access,
  /<a href="index.html">Browse the view-only demo.*?<\/a><a href="trial.html">.*?<\/a>/,
  '<a href="privacy.html">Privacy</a><a href="terms.html">Terms of use</a>'
);
access = replace(access, /  let billing;[^]*?  function message/, '  function message');
access = replace(access, /^    if\(state!==.denied.\).*$/m, '');
access = replace(access, /    enroll.hidden=[^]*?    gate.querySelector/, '    gate.querySelector');
access = replace(
  access,
  /        const deniedAt=epoch;[^]*?        return;\n      }\n      if\(family/,
  '        return;\n      }\n      if(family'
);
access = replace(access, /      billing\?\.then[^]*?\n      \}\);/, '');
access = replace(access, 'release_hash:academy||mounted?null:root.dataset.release', 'release_hash:null');
access = replace(
  access,
  /        const digest=await crypto[^]*?        mounted=mount\(data.source\);/,
  `        const {default:localEditor}=await import('./native-editor.mjs');
        if(version!==epoch)return;
        owner=user.id;
        mounted=mount(localEditor);`
);
access = replace(access, 'storageKey:', 'storage:sessionStorage,storageKey:');
access = replace(
  access,
  'Sign in to open your trial or paid plan.',
  'Use your existing Money Reboot account to open your plan.'
);
access = access.replace('Subscription required', 'Membership inactive');
if (/\.source\b|billing|trial\.html|enroll\.|checkout/i.test(access))
  throw Error('Unexpected web access path');
await write('beta-assets/access.js', access);
await write('beta-assets/native-editor.mjs', 'export default ' + JSON.stringify(source) + ';');
let auth = await read('auth.js');
auth = replace(auth, 'persistSession:true', 'storage:sessionStorage,persistSession:true');
auth = replace(auth, 'detectSessionInUrl:true', 'detectSessionInUrl:false');
auth = replace(
  auth,
  /const redirect=window.location.origin.*?;/,
  'const redirect="https://mymoneyreboot.com/";'
);
auth = replace(
  auth,
  'if(mode==="login")result=await client.auth.signInWithPassword',
  'if(mode==="signup")return;\nif(mode==="login")result=await client.auth.signInWithPassword'
);
auth = replace(auth, /else if\(mode==="signup"\)result=await client.auth.signUp.*?;/, '');
auth = replace(auth, 'ACCOUNT BETA', 'MEMBER ACCOUNT');
auth = replace(auth, 'Log In / Sign Up', 'Sign in');
await write('auth.js', auth);
const controls = await read('account-privacy.js');
await write(
  'account-privacy.js',
  replace(
    controls,
    'Download or delete your saved plan while your membership is active.',
    'Delete a saved plan here. Download backups from the web app while your membership is active.'
  )
);
const cloud = await read('cloud/cloud_workspace.mjs');
await write(
  'cloud/cloud_workspace.mjs',
  replace(
    cloud,
    /Download the last saved account plan.*?manage billing\./,
    'Delete your saved plan here or use the web app to download a copy. Deleting a plan keeps your account and subscription.'
  ).replace('id="mr-cloud-export"', 'hidden inert id="mr-cloud-export"')
);
// Keep modules on a recognized JS MIME type even on older iOS versions.
const nativeName = (file) => file.replaceAll('.mjs', '.module.js');
for (const path of await readdir('www', { recursive: true })) {
  if (!/\.(mjs|js|html)$/.test(path) || path.includes('supabase-2.117.1')) continue;
  const code = await readFile('www/' + path, 'utf8');
  if (code.includes('.mjs') || path.endsWith('.mjs')) await write(nativeName(path), nativeName(code));
  if (path.endsWith('.mjs')) await rm('www/' + path);
}
await copyFile('device.css', 'www/device.css');
await build({
  entryPoints: ['device.mjs'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  outfile: 'www/device.js',
});
