// No external requests, real identities or durable secrets. Use the same
// handler and provider contract in the optional disposable PostgreSQL test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createVault,
  createTransactionsOnly,
  trialProviderFromSecrets,
} from '../supabase/functions/money-reboot-owner-bank/provider.mjs';
import {
  createPilotHandler,
  cleanExpired,
  pilotStore,
} from '../supabase/functions/money-reboot-owner-bank/handler.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const owner = crypto.randomUUID(),
  sid = crypto.randomUUID(),
  other = crypto.randomUUID();
const origin = 'https://mymoneyreboot.com',
  termsVersion = 'v1';
const link = 'link-production-pretend0001',
  pub = 'public-production-pretend0002',
  access = 'access-production-pretend0003';
const hosted = 'https://secure.plaid.com/hl/demoHostedLink01';
const credentials = { clientId: 'fictional-client-id', secret: 'fictional-secret-value' };
const start = { action: 'start', version: termsVersion, consent: true };
const today = new Date().toISOString().slice(0, 10);
const tx = {
  transaction_id: 'mock123',
  account_id: 'mockAccount',
  date: today,
  amount: 26.71,
  iso_currency_code: 'USD',
  name: 'Fictional groceries',
  pending: false,
  personal_finance_category: { primary: 'FOOD_AND_DRINK' },
};
function services(opts = {}) {
  const log = [];
  const fetcher = async (url, config) => {
    const { origin: host, pathname: path } = new URL(url);
    assert.equal(config.redirect, 'error');
    assert.equal(config.cache, 'no-store');
    if (host === 'https://abgkkvkcslezrmbqxbht.supabase.co') {
      if (path === '/auth/v1/user')
        return Response.json({
          id: owner,
          role: 'authenticated',
          is_anonymous: false,
          email_confirmed_at: today,
        });
      assert.equal(path, '/rest/v1/rpc/money_reboot_has_current_session');
      return Response.json(!opts.revoked);
    }
    assert.equal(host, 'https://production.plaid.com');
    const body = JSON.parse(config.body);
    log.push({ path, body });
    const ok = (data) => Response.json({ request_id: 'demo123456', ...data });
    if (opts.failure === path) throw Error('no raw error: ' + access);
    if (path === '/link/token/create') return ok({ link_token: link, hosted_link_url: opts.url || hosted });
    if (path === '/link/token/get')
      return ok({
        link_token: opts.wrongLink ? 'link-production-wrong1234' : link,
        link_sessions: opts.wait
          ? []
          : [
              {
                finished_at: new Date().toISOString(),
                link_session_id: 'sessionmock1',
                results: { item_add_results: [{ public_token: pub }] },
              },
            ],
      });
    if (path === '/item/public_token/exchange') {
      assert.deepEqual(body, { public_token: pub });
      return ok({ access_token: access, item_id: 'mock-item' });
    }
    if (path === '/transactions/sync') {
      assert.equal(body.access_token, access);
      await opts.onRead?.();
      const extra = [
        { pending: true },
        { iso_currency_code: 'EUR' },
        { date: '1999-01-01' },
        { amount: -4 },
        { personal_finance_category: { primary: 'TRANSFER_OUT' } },
        {},
      ];
      return ok({
        added: [tx, ...extra.map((x, i) => ({ ...tx, transaction_id: 'row' + i, ...x }))],
        modified: [],
        removed: [{ transaction_id: 'row5' }],
        has_more: false,
        next_cursor: 'cursor01',
      });
    }
    if (path === '/item/remove') {
      assert.deepEqual(body, { access_token: access });
      return ok({});
    }
    assert.fail('unexpected request');
  };
  return {
    log,
    fetcher,
    provider: createTransactionsOnly({ ...credentials, trialConfirmed: true, fetcher }),
  };
}

async function harness(store, opts = {}) {
  const { log, fetcher, provider } = services(opts);
  const vault = await createVault(crypto.getRandomValues(new Uint8Array(32)));
  const handler = (enabled) =>
    createPilotHandler({ store, vault, provider, publicKey: 'test', fetcher, enabled, termsVersion });
  const call = async (input, claims = {}, enabled = true) => {
    const payload = Buffer.from(
      JSON.stringify({
        sub: owner,
        role: 'authenticated',
        session_id: sid,
        exp: Math.floor(Date.now() / 1000) + 300,
        ...claims,
      })
    ).toString('base64url');
    const response = await handler(enabled)(
      new Request('https://example.test', {
        method: 'POST',
        headers: {
          origin,
          'content-type': 'application/json',
          authorization: 'Bearer x.' + payload + '.x',
        },
        body: JSON.stringify(input),
      })
    );
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = await response.json();
    assert.doesNotMatch(
      JSON.stringify(data),
      /production-|mockAccount|mock123|fictional-secret|mock-item|sealed|receipt/
    );
    return data;
  };
  return { call, log, cleanup: () => cleanExpired({ store, vault, provider }) };
}

test('production setup is inert, project-specific and independent of Sandbox', async () => {
  const values = {
    SUPABASE_URL: 'https://abgkkvkcslezrmbqxbht.supabase.co',
    MONEY_REBOOT_PLAID_SANDBOX_CLIENT_ID: 'sandbox-client-id-only',
    MONEY_REBOOT_PLAID_SANDBOX_SECRET: 'sandbox-secret-only',
  };
  const names = [];
  const { log, fetcher } = services();
  const config = {
    read: (name) => {
      names.push(name);
      return values[name];
    },
    trialConfirmed: true,
    fetcher: (url, options) => {
      assert.equal(options.headers['PLAID-CLIENT-ID'], credentials.clientId);
      assert.equal(options.headers['PLAID-SECRET'], credentials.secret);
      return fetcher(url, options);
    },
  };
  const blocked = (config) =>
    assert.throws(() => trialProviderFromSecrets(config), { message: 'provider_unavailable' });
  blocked(config);
  values.MONEY_REBOOT_PLAID_PRODUCTION_CLIENT_ID = credentials.clientId;
  blocked(config);
  values.MONEY_REBOOT_PLAID_PRODUCTION_SECRET = credentials.clientId;
  blocked(config);
  values.MONEY_REBOOT_PLAID_PRODUCTION_SECRET = credentials.secret;
  blocked({
    ...config,
    read: () => {
      throw Error(credentials.secret);
    },
  });
  blocked({
    ...config,
    read: (name) => (name === 'SUPABASE_URL' ? 'https://other.example.com' : values[name]),
  });
  names.length = 0;
  blocked({ ...config, trialConfirmed: undefined });
  assert.deepEqual(names, []);
  const provider = trialProviderFromSecrets(config);
  assert.deepEqual(names, [
    'SUPABASE_URL',
    'MONEY_REBOOT_PLAID_PRODUCTION_CLIENT_ID',
    'MONEY_REBOOT_PLAID_PRODUCTION_SECRET',
  ]);
  assert.deepEqual(log, []);
  assert.equal(JSON.stringify(provider), '{}');
  assert.deepEqual(await provider.begin(owner), { link, url: hosted });
  assert.equal(log.length, 1);
});

test('enabling real requests requires an explicit decision, credentials and current confirmed session', async () => {
  assert.throws(() => createTransactionsOnly(credentials));
  const req = new Request('https://example.test', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
  });
  assert.equal((await createPilotHandler()(req)).status, 503);
  assert.equal((await createPilotHandler()(new Request('https://example.test'))).status, 403);
  let touches = 0;
  const opts = {};
  const { call, log } = await harness(
    {
      move: () => {
        touches++;
        return null;
      },
    },
    opts
  );
  for (const bad of [
    { ...start, owner },
    { ...start, consent: false },
    { ...start, version: 'old' },
    { action: 'finish', public_token: pub },
    { action: 'disconnect' },
    { ...start, version: 'x'.repeat(600) },
  ]) {
    assert.deepEqual(await call(bad), { state: 'unavailable' });
  }
  for (const claims of [{ sub: other }, { exp: 1 }, { session_id: 'invalid' }, { role: 'anon' }])
    assert.equal((await call(start, claims)).state, 'unavailable');
  assert.equal((await call(start, {}, false)).state, 'unavailable');
  opts.revoked = true;
  assert.equal((await call(start)).state, 'unavailable');
  assert.equal(touches, 0);
  assert.deepEqual(log, []);
});

test('encrypted tokens are bound to the exact owner, purpose and attempt', async () => {
  const vault = await createVault(crypto.getRandomValues(new Uint8Array(32)));
  const scope = { owner, intent: crypto.randomUUID(), purpose: 'access' };
  const value = await vault.seal(scope, access);
  assert.notEqual(value, await vault.seal(scope, access));
  assert.equal(await vault.open(scope, value), access);
  for (const delta of [{ owner: other }, { purpose: 'link' }, { intent: crypto.randomUUID() }])
    await assert.rejects(vault.open({ ...scope, ...delta }, value));
  await assert.rejects(vault.seal(scope, 'access-sandbox-never000'));
  await assert.rejects(vault.open(scope, value + 'a'));
});

test('requests only US transactions, checks Hosted Link and filters the preview', async () => {
  const opts = {},
    { provider, log } = services(opts);
  assert.deepEqual(await provider.begin(owner), { link, url: hosted });
  assert.deepEqual(log[0].body, {
    user: { client_user_id: owner },
    client_name: 'Money Reboot',
    language: 'en',
    country_codes: ['US'],
    products: ['transactions'],
    transactions: { days_requested: 30 },
    hosted_link: { url_lifetime_seconds: 600 },
  });
  opts.url = 'https://secure.plaid.com.example.org/hl/demoHostedLink01';
  await assert.rejects(provider.begin(owner));
  opts.wrongLink = true;
  await assert.rejects(provider.result(link));
  opts.wrongLink = false;
  opts.wait = true;
  assert.equal(await provider.result(link), null);
  opts.wait = false;
  assert.equal(await provider.exchange(await provider.result(link)), access);
  assert.deepEqual(await provider.review(access), [
    { date: today, label: tx.name, cents: 2671, type: 'Expense', category: 'Food' },
  ]);
});

test('failed vault write triggers immediate removal, uncertain removal is reported', async () => {
  const intent = crypto.randomUUID(),
    opts = {};
  let sealed;
  const store = {
    async move(actor, op, value) {
      if (op === 'reserve') return { intent };
      if (op === 'link') {
        sealed = value;
        return { ok: true };
      }
      if (op === 'poll') return { sealed };
      if (op === 'exchange') return { ok: true };
      if (op === 'store') {
        sealed = value;
        return null;
      }
      if (op === 'expire') return { sealed, receipt: crypto.randomUUID() };
      return null;
    },
    due: async () => [{ owner, intent }],
    unconfirmed: async () => 1,
  };
  const { call, log, cleanup } = await harness(store, opts);
  assert.equal((await call(start)).state, 'link');
  assert.deepEqual(await call({ action: 'finish', intent }), { state: 'unavailable' });
  assert.equal(log.at(-1).path, '/item/remove');
  opts.failure = '/item/remove';
  assert.deepEqual(await cleanup(), { removed: 0, failed: 1, overdue: 1 });
});

// Optional local integration against a disposable Unix socket only. Requires
// pg on NODE_PATH and the trial fixtures described in founder-banking.md.
test(
  'PostgreSQL journey with simulated Auth and Plaid, no hosted database',
  { skip: !process.env.FOUNDER_TEST_SOCKET },
  async () => {
    const path = process.env.FOUNDER_TEST_SOCKET;
    assert.match(path, /^\/[\w/.-]+$/);
    const { Client } = createRequire(import.meta.url)('pg');
    const db = new Client({
      host: path,
      user: 'postgres',
      database: 'money_reboot_trial_fixture',
      ssl: false,
    });
    await db.connect();
    const source = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8');
    try {
      await db.query('begin');
      assert.equal(
        (await db.query('select current_database() db,inet_server_addr() addr')).rows[0].addr,
        null
      );
      await db.query(source('../docs/staging/founder-bank-access.sql'));
      await db.query(source('../docs/staging/founder-bank-pilot.sql'));
      await db.query(source('./founder_pilot_fixture.sql'));
      await db.query('select pg_temp.prepare_pilot($1,$2)', [owner, sid]);
      const store = pilotStore(db),
        opts = {};
      const { call, log, cleanup } = await harness(store, opts);
      assert.deepEqual(await call({ action: 'status' }), { state: 'ready', version: 'v1' });
      const first = await call(start);
      assert.equal(first.url, hosted);
      assert.equal((await call(start)).state, 'unavailable');
      const attempt = (action) => ({ action, intent: first.intent });
      opts.wait = true;
      assert.equal((await call(attempt('finish'))).state, 'pending');
      opts.wait = false;
      const a = await Promise.all([call(attempt('finish')), call(attempt('finish'))]);
      assert.deepEqual(a.map((x) => x.state).sort(), ['connected', 'unavailable']);
      assert.equal(log.filter((x) => x.path === '/item/public_token/exchange').length, 1);
      assert.equal((await call(attempt('review'))).rows[0].cents, 2671);
      assert.equal((await call(attempt('review'), { session_id: other })).state, 'unavailable');
      opts.onRead = () => db.query('update founder_bank_private.policy set enabled=false');
      assert.equal((await call(attempt('review'))).state, 'unavailable');
      assert.equal((await call(attempt('disconnect'), {}, false)).state, 'disconnected');
      await db.query('update founder_bank_private.policy set enabled=true');
      const second = await call(start);
      assert.equal((await call(attempt('disconnect'))).state, 'unavailable');
      assert.equal((await call({ action: 'finish', intent: second.intent })).state, 'connected');
      await db.query('insert into public.money_reboot_deletion_requests(user_id) values($1)', [owner]);
      assert.deepEqual(await cleanup(), { removed: 1, failed: 0, overdue: 0 });
      await db.query('delete from public.money_reboot_deletion_requests where user_id=$1', [owner]);
      assert.equal((await call(start)).state, 'unavailable');
      assert.equal(log.filter((x) => x.path === '/item/remove').length, 2);
      assert.equal((await db.query('select count(*) n from founder_bank_private.holds')).rows[0].n, '0');
    } finally {
      await db.query('rollback');
      await db.end();
    }
  }
);

test(
  'owner Edge handler, encrypted store, manual and scheduled removal with a local Postgres socket',
  { skip: !process.env.FOUNDER_TEST_SOCKET },
  async () => {
    const { ownerBank } = await import('../supabase/functions/money-reboot-owner-bank/runtime.mjs');
    const { Client } = createRequire(import.meta.url)('pg');
    const path = process.env.FOUNDER_TEST_SOCKET;
    assert.match(path, /^\/[\w/.-]+$/);
    const db = new Client({
      host: path,
      user: 'postgres',
      database: 'money_reboot_trial_fixture',
      ssl: false,
    });
    await db.connect();
    try {
      await db.query('begin');
      assert.equal((await db.query('select inet_server_addr() addr')).rows[0].addr, null);
      await db.query(
        "create schema vault; create view vault.decrypted_secrets as select repeat('19',32) decrypted_secret, 'mr_owner_bank_v1' as name"
      );
      await db.query(
        "insert into auth.users(id,email,email_confirmed_at,is_anonymous) values($1,'pilot@example.invalid',now(),false)",
        [owner]
      );
      await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [sid, owner]);
      const ticket = '5'.repeat(64);
      const arm = () =>
        db.query(
          "update mr_bank_private.control set worker_due=now()+interval '90 seconds', worker_hash=sha256(convert_to($1,'UTF8'))",
          [ticket]
        );
      await db.query(
        "update mr_bank_private.control set enabled=true,operator_id=$1,email_hash=sha256(convert_to('pilot@example.invalid','UTF8')),available_until=now()+interval '1 week'",
        [owner]
      );
      const env = {
        SUPABASE_URL: 'https://abgkkvkcslezrmbqxbht.supabase.co',
        SUPABASE_ANON_KEY: 'private-test-anon',
        SUPABASE_SERVICE_ROLE_KEY: 'server-test-key',
        MONEY_REBOOT_PLAID_PRODUCTION_CLIENT_ID: credentials.clientId,
        MONEY_REBOOT_PLAID_PRODUCTION_SECRET: credentials.secret,
      };
      const { fetcher, log } = services();
      const handler = ownerBank({
        read: (name) => env[name],
        fetcher: async (url, req) => {
          if (url === env.SUPABASE_URL + '/rest/v1/rpc/money_reboot_owner_bank') {
            assert.equal(req.headers.apikey, env.SUPABASE_SERVICE_ROLE_KEY);
            const { cmd, person, login_id, attempt, detail } = JSON.parse(req.body);
            const row = await db.query('select public.money_reboot_owner_bank($1,$2,$3,$4,$5) result', [
              cmd,
              person,
              login_id,
              attempt,
              detail,
            ]);
            return Response.json(row.rows[0].result);
          }
          return fetcher(url, req);
        },
      });
      const endpoint = env.SUPABASE_URL + '/functions/v1/money-reboot-owner-bank';
      const jwt = Buffer.from(
        JSON.stringify({
          sub: owner,
          role: 'authenticated',
          session_id: sid,
          exp: Math.floor(Date.now() / 1000) + 300,
        })
      ).toString('base64url');
      async function call(input) {
        const response = await handler(
          new Request(endpoint, {
            method: 'POST',
            headers: {
              origin,
              'content-type': 'application/json',
              authorization: 'Bearer x.' + jwt + '.x',
            },
            body: JSON.stringify(input),
          })
        );
        const value = await response.json();
        assert.doesNotMatch(
          JSON.stringify(value),
          /production-|mock123|sealed|server-test-key|19191919|receipt/
        );
        return value;
      }
      const cleanup = async () => {
        const body = JSON.stringify({ ticket });
        const r = await handler(
          new Request(endpoint + '/cleanup', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'content-length': String(body.length) },
            body,
          })
        );
        return r.status;
      };
      assert.equal(await cleanup(), 403);
      await arm();
      assert.equal(await cleanup(), 204);
      assert.equal(await cleanup(), 403);
      assert.deepEqual(await call({ action: 'status' }), { state: 'ready', version: 'owner-us-1' });
      assert.equal(log.length, 0);
      for (const auto of [false, true]) {
        const first = await call({ ...start, version: 'owner-us-1' });
        assert.equal(first.url, hosted);
        const act = (action) => call({ action, intent: first.intent });
        assert.equal((await act('finish')).state, 'connected');
        assert.equal((await act('finish')).state, 'unavailable');
        assert.equal((await act('review')).rows[0].cents, 2671);
        assert.equal((await act('review')).state, 'slow');
        if (auto) {
          await db.query("update mr_bank_private.session set valid_until=now()-interval '1 minute'");
          assert.equal((await act('review')).state, 'unavailable');
          await arm();
          assert.equal(await cleanup(), 204);
        } else {
          assert.equal((await act('disconnect')).state, 'disconnected');
        }
        assert.equal((await call({ action: 'status' })).state, 'complete');
        assert.equal((await call({ ...start, version: 'owner-us-1' })).state, 'unavailable');
        assert.equal((await db.query('select count(*) n from mr_bank_private.session')).rows[0].n, '0');
        if (!auto) await db.query('update mr_bank_private.control set used=false');
      }
      assert.equal(log.filter((r) => r.path === '/item/remove').length, 2);
    } finally {
      await db.query('rollback');
      await db.end();
    }
  }
);

test('A newly issued Hosted Link without a session is pending, never an exchange', async () => {
  let calls=0;
  const liveShape = { request_id:'fixture', link_token:link, created_at:new Date(Date.now()-1000).toISOString(),
    expiration:new Date(Date.now()+550000).toISOString() };
  const output={...liveShape};
  const provider=createTransactionsOnly({...credentials,trialConfirmed:true,fetcher:async (url) => {
    calls++;assert.equal(url,'https://production.plaid.com/link/token/get');
    return Response.json(output);
  }});
  assert.equal(await provider.result(link),null);
  assert.equal(calls,1);
  for (const change of [{link_token:link+'other'},{expiration:null},{expiration:'2000-01-01T00:00:00Z'},
      {link_sessions:null},{link_sessions:{}},{link_sessions:[{},{}]},{results:{}}]) {
    Object.assign(output,liveShape,change);
    await assert.rejects(provider.result(link),{message:'provider_unavailable'});
    for(const k of Object.keys(change)) delete output[k];
  }
});
