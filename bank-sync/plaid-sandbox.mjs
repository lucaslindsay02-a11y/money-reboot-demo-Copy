// Server-only sandbox adapter. Do not import from public browser code.
// Credentials and access tokens must only be supplied by the server.
export class PlaidError extends Error {
  constructor(code = "PLAID_REQUEST_FAILED") {
    super("Bank sandbox request failed");
    this.code = code;
  }
}

export function createPlaidSandbox({ clientId, secret, enabled = false, fetchImpl = globalThis.fetch } = {}) {
  if (enabled !== true || !clientId || !secret) throw new PlaidError("SANDBOX_DISABLED");
  const base = "https://sandbox.plaid.com";
  async function request(path, body) {
    let response;
    try {
      response = await fetchImpl(base + path, {
        method: "POST",
        headers: {"Content-Type": "application/json", "Plaid-Version": "2020-09-14"},
        body: JSON.stringify({...body, client_id: clientId, secret}),
        redirect: "error",
        signal: AbortSignal.timeout(15000)
      });
    } catch { throw new PlaidError("NETWORK_ERROR"); }
    let result;
    try { result = await response.json(); } catch { throw new PlaidError(); }
    if (!response.ok || result?.error_code) {
      const code = result?.error_code;
      // Whitelist diagnostic codes; never propagate provider response details.
      throw new PlaidError(["TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION",
        "ITEM_LOGIN_REQUIRED", "PRODUCT_NOT_READY", "INVALID_PUBLIC_TOKEN",
        "INVALID_ACCESS_TOKEN", "RATE_LIMIT_EXCEEDED"].includes(code) ? code : undefined);
    }
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new PlaidError();
    return result;
  }
  return Object.freeze({
    async createLinkToken(verifiedUserId) {
      if (typeof verifiedUserId !== "string" || !verifiedUserId.trim()) throw new PlaidError("USER_REQUIRED");
      const result = await request("/link/token/create", {
        user: {client_user_id: verifiedUserId}, client_name: "Money Reboot",
        products: ["transactions"], country_codes: ["US"], language: "en",
        transactions: {days_requested: 90}
      });
      if (typeof result.link_token !== "string" || !result.link_token) throw new PlaidError();
      return {linkToken: result.link_token, expiration: result.expiration};
    },
    async exchange(publicToken) {
      if (typeof publicToken !== "string" || !publicToken.startsWith("public-sandbox-")) throw new PlaidError("SANDBOX_TOKEN_REQUIRED");
      const result = await request("/item/public_token/exchange", {public_token: publicToken});
      if (typeof result.access_token !== "string" || !result.access_token.startsWith("access-sandbox-") ||
          typeof result.item_id !== "string" || !result.item_id) throw new PlaidError();
      // Persist encrypted, owned by the verified user; NEVER return this object to a browser.
      return {accessToken: result.access_token, itemId: result.item_id};
    },
    async sync(accessToken, initialCursor = null) {
      assertSandboxToken(accessToken);
      if (initialCursor !== null && typeof initialCursor !== "string") throw new PlaidError("INVALID_CURSOR");
      // Restart from original cursor on mutation. Do not persist partial pages.
      for (let attempt = 0; attempt < 3; attempt++) {
        let cursor = initialCursor;
        const changes = new Map();
        try {
          for (let page = 0; page < 100; page++) {
            const result = await request("/transactions/sync", {
              access_token: accessToken, ...(cursor ? {cursor} : {}), count: 100
            });
            if (typeof result.next_cursor !== "string" || typeof result.has_more !== "boolean" ||
                ![result.added, result.modified, result.removed].every(Array.isArray)) throw new PlaidError("INVALID_SYNC_PAGE");
            for (const row of [...result.added, ...result.modified]) {
              const tx = normalizeTransaction(row);
              changes.set(tx.id, {type: "upsert", transaction: tx});
            }
            for (const row of result.removed) {
              if (typeof row?.transaction_id !== "string" || !row.transaction_id) throw new PlaidError("INVALID_SYNC_PAGE");
              changes.set(row.transaction_id, {type: "remove", id: row.transaction_id});
            }
            if (!result.has_more) {
              // Caller must atomically apply changes + cursor, using a per-item lock/CAS.
              return {cursor: result.next_cursor, changes: [...changes.values()]};
            }
            if (!result.next_cursor || result.next_cursor === cursor) throw new PlaidError("CURSOR_STALLED");
            cursor = result.next_cursor;
          }
          throw new PlaidError("PAGE_LIMIT");
        } catch (error) {
          if (error.code !== "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" || attempt === 2) throw error;
        }
      }
    },
    async disconnect(accessToken) {
      assertSandboxToken(accessToken);
      await request("/item/remove", {access_token: accessToken});
    }
  });
}
function assertSandboxToken(token) {
  if (typeof token !== "string" || !token.startsWith("access-sandbox-")) throw new PlaidError("SANDBOX_TOKEN_REQUIRED");
}
export function normalizeTransaction(tx) {
  if (!tx || typeof tx.transaction_id !== "string" || !tx.transaction_id ||
      typeof tx.account_id !== "string" || !tx.account_id ||
      typeof tx.amount !== "number" || !Number.isFinite(tx.amount) ||
      typeof tx.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(tx.date) ||
      typeof tx.pending !== "boolean") throw new PlaidError("INVALID_TRANSACTION");
  // Plaid positive amounts represent outflows, negative amounts inflows.
  // Preserve denomination and signed amount. Do not sum different currencies or
  // silently classify transfers, refunds or credit card payments as income.
  return {
    id: tx.transaction_id, accountId: tx.account_id, amount: tx.amount,
    currency: tx.iso_currency_code || tx.unofficial_currency_code || null,
    date: tx.date, pending: tx.pending, pendingId: tx.pending_transaction_id || null,
    name: String(tx.merchant_name || tx.name || "Transaction").slice(0, 200),
    category: tx.personal_finance_category?.primary || null,
    detailedCategory: tx.personal_finance_category?.detailed || null
  };
}
