import { mountBankPilot } from './panel.mjs?v=2';
const project = 'https://abgkkvkcslezrmbqxbht.supabase.co';
const recoveryKey = 'money-reboot-password-recovery-v1';
const $ = (id) => document.getElementById(id);
let active, identity, auth;
const gate = (text, login = false) => {
  active?.abort();
  identity = null;
  $('gate').hidden = false;
  $('gate-title').textContent = login ? 'Sign in to connect your bank' : 'Bank access unavailable';
  $('notice').textContent = text;
  $('login').hidden = !login;
  $('again').hidden = login;
};
const expired = () =>
  gate(
    'Use the Money Reboot account invited to this private test. You’ll return here after signing in.',
    true
  );
function checkSession(s) {
  return s?.access_token && s.user?.id && !s.user.is_anonymous && !localStorage.getItem(recoveryKey);
}
async function mount() {
  const controller = new AbortController();
  active?.abort();
  active = controller;
  const { signal } = controller;
  try {
    const {
      data: { session },
      error,
    } = await auth.getSession();
    if (signal.aborted) return;
    if (error || !checkSession(session)) return expired();
    const owner = session.user.id;
    identity = owner;
    const assertOwner = async () => {
      const current = await auth.getSession();
      const s = current.data.session;
      if (signal.aborted) throw Error();
      if (current.error || !checkSession(s) || s.user.id !== owner) {
        expired();
        throw Error();
      }
      return s.access_token;
    };
    async function request(body, { signal }) {
      const jwt = await assertOwner();
      const timeout = new AbortController();
      const relay = () => timeout.abort();
      if (signal.aborted) throw Error();
      signal.addEventListener('abort', relay, { once: true });
      const timer = setTimeout(relay, 45000);
      let res;
      try {
        res = await fetch(project + '/functions/v1/money-reboot-owner-bank', {
          method: 'POST',
          redirect: 'error',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: timeout.signal,
        });
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', relay);
      }
      await assertOwner();
      if (res.status === 401) {
        expired();
        throw Error();
      }
      if (!res.ok) throw Error();
      const result = await res.json();
      if (result.state === 'unavailable' && body.action === 'status') {
        gate(
          'This sign-in has no active bank test. If you used a different account, go back to your plan, sign out, then return here and sign in with the invited account.'
        );
      }
      return result;
    }
    $('gate').hidden = true;
    mountBankPilot($('bank-content'), { signal, request, version: 'owner-us-1' });
  } catch {
    if (!signal.aborted) gate('Unable to check your sign-in. Check your connection and try again.');
  }
}
$('again').onclick = () => location.reload();
try {
  if (window.top !== window.self || location.search || location.hash) throw Error();
  auth = window.supabase.createClient(project, 'sb_publishable_S2CfoBSG7_9rk4n4CmGbNw_Y98b38FK', {
    auth: {
      storageKey: 'money-reboot-auth-v1',
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    },
  }).auth;
  auth.onAuthStateChange((event, s) => {
    if (event === 'SIGNED_OUT' || event === 'PASSWORD_RECOVERY' || (identity && s?.user?.id !== identity))
      expired();
  });
  window.addEventListener('storage', (e) => {
    if (e.key === recoveryKey || e.key === null) expired();
  });
  window.addEventListener('pagehide', () => {
    active?.abort();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  mount();
} catch {
  gate('Open the private bank review directly in your browser and allow sign-in storage.');
}
