// Server-only. No service endpoint, credentials, environment fallbacks or test
// bank identities in this module. The production account must be reviewed first.
import {
  collectTransactionBatch,
  applyTransactionBatch,
} from '../../../supabase/functions/_shared/bank_transaction_sync.mjs';

const fail = () => {
  throw Error('provider_unavailable');
};
const valid = (str, kind) =>
  typeof str === 'string' && new RegExp('^' + kind + '-production-[a-zA-Z0-9_-]{8,230}$').test(str);
const identified = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{5,255}$/.test(v);
const encoded = (v) =>
  btoa(String.fromCharCode(...v))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
function decode(str) {
  if (!/^[a-zA-Z0-9_-]{1,512}$/.test(str)) fail();
  const buf = Uint8Array.from(atob(str.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  if (encoded(buf) !== str) fail();
  return buf;
}

// Dedicated AES-GCM secret. Production and Sandbox cannot read each other's vault.
export async function createVault(raw) {
  if (typeof document !== 'undefined' || !(raw instanceof Uint8Array) || raw.length !== 32) fail();
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const encoder = new TextEncoder();
  const parameters = (scope, iv) => {
    const { owner, intent, purpose } = scope;
    if (
      !['link', 'access'].includes(purpose) ||
      ![owner, intent].every((x) => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)) ||
      iv.length !== 12
    )
      fail();
    return {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(['mr', 'plaid', 'production', 'v1', owner, intent, purpose].join(':')),
    };
  };
  return {
    async seal(scope, token) {
      if (!valid(token, scope.purpose)) fail();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ciphertext = await crypto.subtle.encrypt(parameters(scope, iv), key, encoder.encode(token));
      return 'v1.' + encoded(iv) + '.' + encoded(new Uint8Array(ciphertext));
    },
    async open(scope, value) {
      try {
        const [version, nonce, cipher, ...rest] = value.split('.');
        if (version !== 'v1' || rest.length) fail();
        const plain = await crypto.subtle.decrypt(parameters(scope, decode(nonce)), key, decode(cipher));
        const token = new TextDecoder('utf-8', { fatal: true }).decode(plain);
        if (!valid(token, scope.purpose)) fail();
        return token;
      } catch {
        fail();
      }
    },
  };
}

// Server composition only. The owner-approved Trial is a separate gate from
// the member handler's enabled switch and the database policy. Configuring
// these secrets never creates a Link session, an Item or a billable request.
export function trialProviderFromSecrets({ read, trialConfirmed = false, fetcher = fetch } = {}) {
  if (typeof document !== 'undefined' || trialConfirmed !== true || typeof read !== 'function') fail();
  try {
    if (read('SUPABASE_URL') !== 'https://abgkkvkcslezrmbqxbht.supabase.co') fail();
    const clientId = read('MONEY_REBOOT_PLAID_PRODUCTION_CLIENT_ID');
    const secret = read('MONEY_REBOOT_PLAID_PRODUCTION_SECRET');
    if (clientId === secret) fail();
    return createTransactionsOnly({ clientId, secret, trialConfirmed, fetcher });
  } catch {
    // A platform error may contain sensitive configuration.
    fail();
  }
}

export function createTransactionsOnly({ clientId, secret, fetcher = fetch, trialConfirmed = false }) {
  if (
    typeof document !== 'undefined' ||
    trialConfirmed !== true ||
    ![clientId, secret].every((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(x))
  )
    fail();
  async function post(path, fields) {
    let result;
    try {
      const response = await fetcher('https://production.plaid.com' + path, {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(11000),
        headers: {
          'Content-Type': 'application/json',
          'Plaid-Version': '2020-09-14',
          'PLAID-CLIENT-ID': clientId,
          'PLAID-SECRET': secret,
        },
        body: JSON.stringify(fields),
      });
      result = await response.json();
      if (!response.ok || result?.error_code) {
        if (
          result?.error_code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' &&
          path === '/transactions/sync'
        )
          throw Object.assign(Error('retry_batch'), { code: result.error_code });
        fail();
      }
      if (!identified(result?.request_id)) fail();
    } catch (e) {
      if (e?.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION') throw e;
      fail();
    }
    return result;
  }
  return {
    async begin(owner) {
      const res = await post('/link/token/create', {
        user: { client_user_id: owner },
        client_name: 'Money Reboot',
        language: 'en',
        country_codes: ['US'],
        products: ['transactions'],
        transactions: { days_requested: 30 },
        hosted_link: { url_lifetime_seconds: 600 },
      });
      if (
        !valid(res.link_token, 'link') ||
        !/^https:\/\/secure\.plaid\.com\/hl\/[a-zA-Z0-9_-]{8,250}$/.test(res.hosted_link_url)
      )
        fail();
      return { link: res.link_token, url: res.hosted_link_url };
    },
    async result(link) {
      if (!valid(link, 'link')) fail();
      const data = await post('/link/token/get', { link_token: link });
      if (data.link_token !== link || !Array.isArray(data.link_sessions) || data.link_sessions.length > 1)
        fail();
      if (!data.link_sessions.length) return null;
      const [session] = data.link_sessions;
      if (!session?.finished_at) return null;
      if (!identified(session.link_session_id) || !Number.isFinite(Date.parse(session.finished_at))) fail();
      const list = session.results?.item_add_results;
      if (!Array.isArray(list) || list.length !== 1 || !valid(list[0]?.public_token, 'public')) fail();
      if (session.on_success?.public_token && session.on_success.public_token !== list[0].public_token)
        fail();
      return list[0].public_token;
    },
    async exchange(token) {
      if (!valid(token, 'public')) fail();
      const data = await post('/item/public_token/exchange', { public_token: token });
      if (!valid(data.access_token, 'access')) fail();
      return data.access_token;
    },
    async review(token) {
      if (!valid(token, 'access')) fail();
      // Read-only preview with no cursor or bank details at rest. No balance
      // calls, refresh add-ons, money movement or writes into the member ledger.
      const batch = await collectTransactionBatch({
        maxPages: 6,
        maxRestarts: 1,
        fetchPage: (cursor) =>
          post('/transactions/sync', {
            access_token: token,
            cursor,
            count: 500,
            options: { personal_finance_category_version: 'v2' },
          }),
      });
      const first = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
      const last = new Date().toISOString().slice(0, 10);
      return applyTransactionBatch([], batch)
        .filter(
          (row) =>
            row.date >= first && row.date <= last && !row.pending && !row.reviewReason && row.suggestedType
        )
        .slice(0, 50)
        .map(({ date, label, cents, suggestedType: type, suggestedCategory: category }) => ({
          date,
          label,
          cents,
          type,
          category,
        }));
    },
    async remove(access) {
      if (!valid(access, 'access')) fail();
      await post('/item/remove', { access_token: access });
    },
  };
}
