// This shortcut is separate from the workspace grant. Only a status check may
// run here. The private page always verifies access again before showing consent.
const endpoint = 'https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-owner-bank';
const labels = {
  ready: ['Connect your bank', 'Private test · Read-only for 24 hours'],
  link: ['Finish bank setup', 'Return here after approving in Plaid'],
  connected: ['View bank activity', 'Read-only preview · Manage connection'],
  manage: ['Check bank status', 'Manage your private bank connection'],
  complete: ['Bank test closed', 'View status · No active connection in Money Reboot'],
};

export async function checkBankEntry(jwt, signal) {
  const response = await fetch(endpoint, {
    method: 'POST',
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal,
    headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'status' }),
  });
  if (!response.ok) return;
  const { state, version, paused } = await response.json();
  if (state === 'complete') return 'complete';
  if (state === 'ready' && version === 'owner-us-1') return 'ready';
  if (!['link', 'connected', 'reserved', 'exchanging', 'removing'].includes(state)) return;
  return paused || !['link', 'connected'].includes(state) ? 'manage' : state;
}

export function showBankEntry(state, locked) {
  const target = document.querySelector(locked ? '#beta-access h1' : '#beta-home');
  if (!target || !state || target.parentNode.querySelector('.bank-entry')) return;
  const link = document.createElement('a');
  link.className = 'bank-entry';
  if (state === 'complete') link.classList.add('bank-ended');
  link.href = '/bank.html';
  const title = document.createElement('strong');
  const detail = document.createElement('span');
  [title.textContent, detail.textContent] = labels[state];
  link.append(title, detail);
  target.before(link);
  // The welcome dialog can already be open when the server responds.
  if (state !== 'complete')
    document.querySelector('#first-plan[data-step="0"] .fp-note')?.before(link.cloneNode(true));
}
