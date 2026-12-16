# Bank connections — read-only sandbox foundation

Status: staged source only. No hosted bank endpoint, no live Plaid account, no credential collection, no database migration, no real transactions. Current hosted app remains fictional-data-only.

## Implementation
- `supabase/functions/_shared/plaid_sandbox.mjs`: fixed Sandbox origin, explicit enable switch, Transactions-only 90-day US Link intent, one-time public-token exchange, cursor sync and Item revocation. Server-only API keys, bounded timeout, redirects disallowed and error redaction. No money movement, Auth, identity, account/routing-number, or balance products.
- `bank_token_vault.mjs`: AES-256-GCM encrypted access tokens, unique random nonce and authenticated binding to owner UUID, connection UUID, and sandbox environment. Key comes from a secure secret manager; never persist or log the plaintext. Versioned envelope is not a key rotation policy.
- `bank_transaction_sync.mjs`: bounded pagination, provider mutation retries from the original cursor, all-or-nothing batch, scoped per-Item IDs compatible with idempotent replay, modified/removed transactions, pending-to-posted reconciliation, integer USD cents, bounded labels and minimal fields. Non-USD, transfers, repayments, pending, zero/invalid precision and ambiguous inflows/refunds are excluded from proposed budget totals; no FX assumptions. All eligible rows still need explicit review; this is not verified income or an authoritative bank balance.
- `bank_sync_service.mjs`: requires an injected verified current session and sandbox allowlist check before provider access, owner/connection binding, encrypted token access, verified session before commit, and atomic datastore compare-and-swap contract. It is not mounted as an API and the datastore/authorizer are not implemented. Never use caller-defined flags as authorization.

## Next implementation gates (before external sandbox)
1. Create/confirm the Money Reboot developer account at https://dashboard.plaid.com/ using business credentials; use Sandbox only. Do not send keys via chat, GitHub, or browser frontend. Put dedicated Sandbox client ID and secret and an independently generated 32-byte encryption key into Supabase Edge Function secrets. Use separate environment, allowlisted fictional adult testers and an explicit feature flag default false. Do not create or enroll a paid plan without cost review.
2. Add a non-exposed, service-only staging schema for connections, encrypted token envelopes, normalized transactions and review decisions. Persist owner, connection, provider item ID, committed cursor and revision. Unique `(owner,connection,provider_transaction_id)`; provider item ID unique per environment so duplicate links cannot silently import a second copy. RLS and no browser access to tokens. Atomic server-side sync commit must recheck owner/session, allowlist/closure, active state, expected revision and cursor; apply changes and advance cursor in one transaction. Verify CAS with two overlapping requests and blocked writes on disconnect. Add retention cap and limits.
3. Implement verified owner-bound link intent (short expiry, one-time use and account-bound session), token exchange and encrypted persistence; handle uncertain exchange without orphaning a provider Item. Wire the current-session helper, account-closure guard, exact origin and authorization checks; add rate limiting. No provider access token/cursor to browser. Never accept provider credentials from a user.
4. Use Plaid Sandbox data and official hosted Link for a test connection. Verify initial sync, pending/posted updates, modification/removal, relink, user switching, cross-owner access denial, duplicate connection, pagination error and concurrent sync. Test provider revocation and local erasure; preserve only minimal private retry info when revocation is uncertain. Verify app manual records are untouched.
5. Design the authenticated transaction review UI and explicit reconciliation with manually entered records, no silent duplicate or blind matching across institutions. User approves categories, transfers and corrections; use stable source ID and atomic reconciliation. Keep source-linked entries separate from manual ones. Before automatically posting or updating imported transactions, establish reversible change history and account-specific export/deletion.
6. Enable signed webhook verification/replay protection and bounded background sync, operational metrics without financial payloads, rate limits, support, disconnect/revoke workflow and documented handling of closed accounts/backups.
7. Production approval, provider contract/price per connection and margins at Basic $6.99/Plus $11.99, data/security/privacy review, verified signup and recovery, consent and explicit customer launch authorization. No real financial data or live endpoints until approved.

Provider references (reviewed December 16, 2026):
- https://plaid.com/docs/transactions/add-to-app/
- https://plaid.com/docs/transactions/sync-migration/
- https://plaid.com/docs/transactions/transactions-data/
- https://plaid.com/docs/api/products/transactions/
- https://plaid.com/docs/api/items/
- https://plaid.com/docs/api/link/
- https://plaid.com/docs/sandbox/
- https://supabase.com/docs/guides/functions/secrets

Local fixture evidence: 24 tests pass; mocked API responses and injected datastore only. No real API or hosted runtime test claimed.
