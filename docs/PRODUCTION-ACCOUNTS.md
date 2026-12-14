# Money Reboot — Secure Accounts & Storage Implementation Plan

**Status: proposed architecture; not live, not connected, not approved for production customer data.**

## Facts verified (December 2026)

- Money Reboot is hosted on a **Render static-site service**. Its current demo saves fictional entries in browser `localStorage`.
- Its GitHub repository is **public**. Never commit passwords, API service-role keys, signing secrets, database passwords, or actual customer financial data.
- There is **no authenticated backend, cloud sync, or subscription entitlement enforcement** in the deployed app.
- The app must continue showing demo-only warnings until real security/privacy review is complete.

## Candidate architecture for a later, consented build

1. **Frontend:** retain Render static hosting initially, with all existing demo views unchanged.
2. **Identity:** Supabase Auth (managed login/session system). Email confirmation; password recovery; secure redirect allowlist; rate limits; MFA where available. Never create custom password handling in JavaScript.
3. **Storage:** Supabase Postgres. Start with one versioned JSON document per user for compatibility with the existing prototype; migrate to normalized tables if concurrency or reporting demands it.
4. **Authorization:** Postgres row-level security (RLS), with `user_id = auth.uid()` policies on SELECT / INSERT / UPDATE / DELETE. Confirm anonymous and cross-account requests are blocked. Never expose a service-role key to the browser.
5. **Consistency:** per-document revision incremented server-side. Writes use revision matching; stale writes report a conflict instead of silently overwriting changes.
6. **Privacy:** signed-in storage is opt-in, not an automatic import of local demo entries. New accounts begin empty. A separate explicit import confirmation would warn that local records become cloud records.
7. **Session control:** on sign-out, clear financial state from in-memory UI and detach subscriptions/listeners. Never let previous user data appear when signing in as someone else.
8. **Account deletion:** a server-side authenticated deletion endpoint must delete the Supabase Auth user, cascade stored documents, and acknowledge completion. This cannot be done with a public browser service-role key.
9. **Backups:** tested encrypted provider backups and documented restore/recovery procedures; users also need an export and deletion option. Establish retention and recovery objectives before launch.
10. **Monitoring:** anonymized operational errors and security events only; no raw financial data in logs or analytics. Add audit trails for sensitive operations.
11. **Compliance:** privacy/terms/consent review, accessibility, security testing to OWASP ASVS, and regulatory assessment appropriate to the services offered.
12. **Payments:** later, after security testing, subscription pricing validation and explicit approval. Paid feature checks must be enforced by trusted server state, never solely by hidden buttons.

## Work prepared in the repository

- `supabase/migrations/20261213000100_money_reboot_documents.sql` — **unapplied** user-document schema with RLS and database-controlled revisions.
- `cloud/supabase_document_store.mjs` — browser-independent data-store adapter, **not imported** in the live site, requiring an already authenticated client.
- `tests/cloud_store.mjs` — simulated test cases for sign-in requirement, revision conflicts, and tenant identity.
- `tests/browser_smoke.py` — Chromium navigation and demo transaction smoke tests, with isolated browser contexts.
- The deployed website remains the fictional demo. None of these files enable sign-up, cloud storage, account collection or billing.

## Production launch gates — MUST all pass

- [ ] Owner approves provider choice, account creation and any resulting costs.
- [ ] Dev/staging environment separate from public production; secrets managed only in provider environment settings.
- [ ] Migrations run only in staging first; review DB grants, trigger behavior and RLS.
- [ ] Test user A cannot read, create under, change, or delete user B data, even with forged IDs.
- [ ] Verify anonymous requests cannot access any financial documents.
- [ ] Verify auth expiration, email confirmation/recovery, rate limits, MFA where available, and session/device logout.
- [ ] Verify first user signup starts with an empty dataset (NO sample financial information silently copied).
- [ ] Verify signed-out UI clears all account-scoped data and another account cannot see previous data.
- [ ] Verify optimistic concurrency rejects stale revisions rather than overwriting.
- [ ] Verify large/corrupt input is rejected and no data is dropped on network failure.
- [ ] Verify encrypted transport, backups, delete/export, recovery, privacy notices, incident response and monitoring.
- [ ] Complete manual and automated browser / accessibility audit on the actual current build.
- [ ] Security review approves live financial-data collection; only then disable demo-only restrictions.

## Costs and provider approval

As of this review, Supabase advertises a **Free** tier with usage limits (including a 500 MB database and 50,000 monthly active users at the time checked). Those limits, service availability, and any upgrade charges must be checked again before enabling an account. Render remains the current static-hosting provider. **No Supabase account, project, database, credentials, or billing service has been created by this work.**

Pricing: https://supabase.com/pricing
RLS guidance: https://supabase.com/docs/guides/database/postgres/row-level-security
Auth/Users: https://supabase.com/docs/guides/auth/managing-user-data
OWASP ASVS: https://owasp.org/projects/ASVS

## Browser testing instructions

For the latest checkout, run a temporary static web server in the repository root:

```bash
python -m http.server 8765
```

In another shell (after installing Playwright and Chromium for your development machine):

```bash
MONEY_REBOOT_BASE_URL=http://127.0.0.1:8765 python -m unittest -v tests.browser_smoke
```

Use a **fresh, isolated demo browser context**. Never use your own bank details. These tests have not yet been executed against the live Render site from this environment because the hosted URL is not reachable from its browser runtime.
