// An isolated, one-operator trial with an independent clock. No billing changes.
import { selectSupabaseServerKeys, supabaseAdminHeaders } from '../_shared/supabase_server_keys.mjs';
import { createVault, trialProviderFromSecrets } from './provider.mjs';
import { createPilotHandler, cleanExpired } from './handler.mjs';
const base = 'https://abgkkvkcslezrmbqxbht.supabase.co';
const endpoint = '/money-reboot-owner-bank';
const denied = () => new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } });
const check = (value) => {
  if (!value) throw Error('bank_unavailable');
};

export function ownerBank({ read, fetcher = fetch }) {
  check(typeof document === 'undefined' && read('SUPABASE_URL') === base);
  const keys = selectSupabaseServerKeys(read);
  check(keys);
  const provider = trialProviderFromSecrets({ read, fetcher, trialConfirmed: true });
  async function move({ owner = null, sid = null, intent = null }, cmd, detail = null) {
    const res = await fetcher(base + '/rest/v1/rpc/money_reboot_owner_bank', {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { ...supabaseAdminHeaders(keys.adminKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd, person: owner, login_id: sid, attempt: intent, detail }),
    });
    check(res.ok);
    const body = await res.text();
    return body ? JSON.parse(body) : null;
  }
  const store = {
    move,
    previewGuard: true,
    due: () => move({}, 'due'),
    unconfirmed: () => move({}, 'overdue'),
  };
  async function forAttempt(scope) {
    const secret = await move(scope, 'vault');
    check(typeof secret === 'string' && /^[0-9a-f]{64}$/.test(secret));
    const bytes = Uint8Array.from(secret.match(/../g), (s) => parseInt(s, 16));
    try {
      return await createVault(bytes);
    } finally {
      bytes.fill(0);
    }
  }
  const vault = {
    async seal(scope, value) {
      return (await forAttempt(scope)).seal(scope, value);
    },
    async open(scope, value) {
      return (await forAttempt(scope)).open(scope, value);
    },
  };
  const handler = createPilotHandler({
    store,
    provider,
    vault,
    publicKey: keys.publicKey,
    fetcher,
    enabled: true,
    termsVersion: 'owner-us-1',
  });
  return async (req) => {
    const { pathname, search } = new URL(req.url);
    if (search) return denied();
    if (pathname === endpoint || pathname === '/functions/v1' + endpoint) return handler(req);
    if (
      ![endpoint + '/cleanup', '/functions/v1' + endpoint + '/cleanup'].includes(pathname) ||
      req.method !== 'POST' ||
      req.headers.has('origin') ||
      !/^application\/json/i.test(req.headers.get('content-type') || '') ||
      !/^[1-9][0-9]?$/.test(req.headers.get('content-length') || '')
    )
      return denied();
    try {
      const { ticket } = await req.json();
      if (
        typeof ticket !== 'string' ||
        !/^[a-f0-9]{64}$/.test(ticket) ||
        !(await move({}, 'worker', ticket))?.ok
      )
        return denied();
      const stats = await cleanExpired({ store, provider, vault });
      if (stats.failed || stats.overdue) {
        console.error('Owner bank removal needs reconciliation');
        return new Response(null, { status: 503 });
      }
      return new Response(null, { status: 204 });
    } catch {
      return denied();
    }
  };
}
