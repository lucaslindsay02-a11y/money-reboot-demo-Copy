// Owner-only, read-only bank pilot. Requires a restricted server database
// connection with autocommit, a dedicated vault, and a reviewed Trial account.
const ORIGIN = 'https://mymoneyreboot.com';
const AUTH = 'https://abgkkvkcslezrmbqxbht.supabase.co';
const uuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const check = (ok) => {
  if (!ok) throw Error('unavailable');
};
const unavailable = { state: 'unavailable' };
async function identify(req, publicKey, fetcher) {
  const auth = req.headers.get('authorization');
  check(
    publicKey &&
      auth &&
      auth.length < 12000 &&
      /^Bearer [a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(auth)
  );
  const call = async (path, method) => {
    const reply = await fetcher(AUTH + path, {
      method,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(6500),
      headers: { apikey: publicKey, Authorization: auth, 'Content-Type': 'application/json' },
      body: method === 'POST' ? '{}' : undefined,
    });
    check(reply.ok);
    return reply.json();
  };
  // Verify this exact bearer with Auth before extracting its session claim.
  const user = await call('/auth/v1/user', 'GET');
  check(
    uuid(user.id) && user.role === 'authenticated' && user.is_anonymous === false && user.email_confirmed_at
  );
  const payload = auth.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
  const claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')));
  check(
    claims.sub === user.id &&
      uuid(claims.session_id) &&
      claims.role === 'authenticated' &&
      Number.isSafeInteger(claims.exp) &&
      claims.exp > Date.now() / 1000
  );
  check((await call('/rest/v1/rpc/money_reboot_has_current_session', 'POST')) === true);
  return { owner: user.id, sid: claims.session_id };
}
// Direct adapter for the separate, offline founder fixture only.
export function pilotStore(db) {
  return {
    async move({ owner, sid, intent }, op, value = null) {
      const { rows } = await db.query('select founder_bank_private.transition($1,$2,$3,$4,$5) result', [
        op,
        owner,
        sid,
        intent ?? null,
        value,
      ]);
      return rows[0]?.result;
    },
    async unconfirmed() {
      return Number((await db.query('select founder_bank_private.unconfirmed() total')).rows[0].total);
    },
    async due() {
      return (await db.query('select person as owner, attempt as intent from founder_bank_private.due()'))
        .rows;
    },
  };
}

async function revoke(store, vault, provider, actor, command) {
  const claim = await store.move(actor, command);
  check(claim?.receipt && claim.sealed);
  const access = await vault.open({ ...actor, purpose: 'access' }, claim.sealed);
  // An uncertain removal must leave the encrypted credential and claim in place.
  await provider.remove(access);
  check((await store.move(actor, 'removed', claim.receipt))?.ok);
}
// Run from a separately scheduled server job, never through the member API.
// A failed claim stays held. Operations must reconcile the removal with Plaid.
export async function cleanExpired({ store, vault, provider }) {
  const results = [];
  for (const { owner, intent } of await store.due()) {
    try {
      await revoke(store, vault, provider, { owner, intent, sid: null }, 'expire');
      results.push(true);
    } catch {
      results.push(false);
    }
  }
  return {
    removed: results.filter(Boolean).length,
    failed: results.filter((v) => !v).length,
    overdue: await store.unconfirmed(),
  };
}

export function createPilotHandler({
  store,
  vault,
  provider,
  publicKey,
  fetcher = fetch,
  enabled = false,
  termsVersion,
} = {}) {
  const cors = {
    'Access-Control-Allow-Origin': ORIGIN,
    'Access-Control-Allow-Headers': 'authorization,content-type',
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  };
  const reply = (body, status = 200) => Response.json(body, { status, headers: cors });
  async function perform(actor, body) {
    const scope = (purpose) => ({ ...actor, purpose });
    const move = (op, value) => store.move(actor, op, value);
    if (body.action === 'start') {
      check(enabled === true && body.consent === true && termsVersion && body.version === termsVersion);
      const held = await move('reserve', termsVersion);
      check(uuid(held?.intent));
      actor.intent = held.intent;
      let created;
      try {
        created = await provider.begin(actor.owner);
      } catch {
        await move('cancel');
        throw Error('provider_start_failed');
      }
      const { link, url } = created;
      check((await move('link', await vault.seal(scope('link'), link)))?.ok);
      return { state: 'link', url, intent: actor.intent };
    }
    if (body.action === 'status') {
      const state = await move('status', termsVersion);
      if (enabled === true && termsVersion && state?.phase === 'ready')
        return { state: 'ready', version: termsVersion };
      if (state?.phase === 'complete') return { state: 'complete' };
      if (!uuid(state?.intent)) return unavailable;
      return {
        state: state.phase,
        intent: state.intent,
        paused: enabled !== true || state.paused === true,
        until: state.until,
      };
    }
    // Attempt ids select the intended record, never its owner or login.
    // A stale screen must not revoke a newer connection.
    actor.intent = body.intent;
    check(uuid(actor.intent));
    if (body.action === 'disconnect') {
      if (!(await move('cancel'))?.ok) await revoke(store, vault, provider, actor, 'disconnect');
      return { state: 'disconnected' };
    }
    check(enabled === true);
    if (body.action === 'finish') {
      const link = await vault.open(scope('link'), (await move('poll'))?.sealed);
      const token = await provider.result(link);
      if (!token) return { state: 'pending' };
      // A single, committed winner. Never accept public tokens sent by a browser.
      check((await move('exchange'))?.ok);
      const access = await provider.exchange(token);
      try {
        check((await move('store', await vault.seal(scope('access'), access)))?.ok);
      } catch {
        // If storing failed after exchange, try to stop billing immediately.
        // The intent stays quarantined for independent reconciliation.
        try {
          await provider.remove(access);
        } catch {}
        throw Error('review_required');
      }
      check((await move('read'))?.sealed);
      return { state: 'connected' };
    }
    if (body.action === 'review') {
      const grant = await move(store.previewGuard ? 'preview' : 'read');
      if (grant?.slow) return { state: 'slow' };
      const token = await vault.open(scope('access'), grant?.sealed);
      const rows = await provider.review(token);
      check((await move('read'))?.sealed === grant.sealed);
      return { state: 'review', rows };
    }
    throw Error('unknown');
  }
  return async (req) => {
    if (req.headers.get('origin') !== ORIGIN) return reply(unavailable, 403);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors, status: 204 });
    if (req.method !== 'POST' || !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || ''))
      return reply(unavailable, 400);
    if (!store || !vault || !provider || !publicKey) return reply(unavailable, 503);
    try {
      const length = Number(req.headers.get('content-length'));
      check(length >= 0 && length <= 512);
      const reader = req.body.getReader();
      const bytes = new Uint8Array(512);
      let offset = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.length > 512) {
          void reader.cancel().catch(() => {});
          throw Error('size');
        }
        bytes.set(value, offset);
        offset += value.length;
      }
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset));
      const body = JSON.parse(text);
      const keys = Object.keys(body).sort().join(',');
      check(
        body.action === 'start'
          ? keys === 'action,consent,version'
          : body.action === 'status'
            ? keys === 'action'
            : keys === 'action,intent' &&
              ['finish', 'review', 'disconnect'].includes(body.action) &&
              uuid(body.intent)
      );
      const actor = await identify(req, publicKey, fetcher);
      return reply(await perform(actor, body));
    } catch {
      return reply(unavailable, 403);
    }
  };
}
