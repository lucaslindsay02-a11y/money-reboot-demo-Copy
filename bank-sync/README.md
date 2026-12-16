# Money Reboot Plus — bank syncing (sandbox development)

This branch is a starting point, **not a deployed integration**. The adapter has nine passing mocked Node tests; no Plaid account, credentials, real bank accounts or production payments were used.

## Setup
1. Create a Money Reboot developer team at https://dashboard.plaid.com/signup. Use a business email and select the US Transactions use case. Do not activate a paid plan without owner approval.
2. Obtain sandbox Client ID and Secret in the Plaid dashboard. Store these directly in Supabase Edge Function secrets, never in Git, browser JavaScript, local storage, or chat. Keep sandbox mode feature-flagged off until the authenticated server endpoint is implemented and exercised.
3. Run `node --test bank-sync/plaid-sandbox.test.mjs` to check the provider adapter. References: https://plaid.com/docs/transactions/add-to-app/ and https://plaid.com/docs/sandbox/.

## Next server integration
- Verify current user with Supabase Auth, then independently verify server-side Plus sandbox entitlement and explicit opt-in. Deny anonymous, cross-user, or non-entitled requests; do not trust client flags or user metadata.
- Generate Link token using the verified user ID; bind each Link attempt to that user with short lifetime and replay protection. Browser only receives Link token and returns temporary public token. Exchange server-side, validate ownership of completed Link attempt, and encrypt the access token with a managed server-side key before storage. Never return access tokens to the client.
- Store bank items, cursors and transactions separately from demo and cloud planner data. Encrypt access tokens, deny direct browser access to the secret table, enable RLS and restrict reads to the owner. Service role only in server runtime. Use scoped item IDs and owner verification on every action. No financial information in logs.
- Apply a full sync's upserts, removals and cursor advancement atomically under per-item concurrency protection. Uniqueness per provider item + transaction ID; pending to posted transitions, removed records, modified categories, reconnect and duplicate institutions must be tested. No loading real financial data into shared browser demo storage. Preserve transfer/refund semantics, transaction direction, and currency. Escape all provider-supplied display text.
- Add Connect Bank / Sync / Disconnect UI only for authorized testers; clear all displayed bank data on account change. Provide clear consent, connection status and last sync, error/reconnect controls. Disconnect calls Plaid item removal, then securely handles local data retention or deletion according to reviewed policy. Handle ambiguous exchange or removal results and prevent orphaned items.
- For automatic updates: verify Plaid webhook signatures and request-body hash before processing, schedule owner-scoped serialized sync jobs, recover safely from retries. Do not treat a webhook as user authorization.
- Sandbox integration tests: two authorized synthetic users, impersonation and replay rejection, consent, Link, 90-day import, duplicate sync, pending to posted, removal, reconnect, disconnect, log-out and cross-account isolation. Production must remain off until existing release gates and bank-specific security/privacy review are met.

## Pricing
Planned Plus price remains $11.99/month; no promise of unlimited institutions. Plaid Transactions is subscription-priced; optional recurring and refresh products have their own pricing models. Request an actual quote and estimate cost by active Item count, not merely subscriber count, before production approval. Start with Transactions only; no payment movement, identity, bank routing/account numbers, recurring add-on or paid refresh calls needed in the first version.
