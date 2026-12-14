# Money Reboot — Supabase Backend Status

**Updated:** 2026-12-13/14  
**Connected Supabase organization:** MoneyReboot  
**Existing Supabase project:** MoneyReboot (`abgkkvkcslezrmbqxbht`)  
**Public Render site:** https://money-reboot-demo.onrender.com

## Completed in connected database

- Applied migration `create_money_reboot_documents_rls`, which created `public.money_reboot_documents`.
- Document table has a foreign key to managed `auth.users`, a versioned JSON financial payload, revision counter and 1 MB size ceiling.
- Enabled **RLS** and **FORCE RLS**. Four policies restrict SELECT/INSERT/UPDATE/DELETE to `user_id = auth.uid()`.
- Direct grants for `anon` are revoked; authenticated role can read/delete and update only the allowed financial payload column.
- Revision, owner, schema version and timestamps are protected from direct client modification.
- Applied second migration `restrict_internal_trigger_execute` after Supabase security advisor reported public EXECUTE access on pre-existing `public.rls_auto_enable()`.
- Explicitly revoked EXECUTE on internal `rls_auto_enable()` and `mr_bump_document_revision()` from PUBLIC, anon and authenticated.
- Verified automatic-RLS event trigger remains active.
- Ran Supabase security issues check again; **zero reported issues**, check status **complete** at time of query.
- Verified the table currently has **0 rows**, and `auth.users` currently has **0 users**.

## Verified permissions

| Assertion | Observed |
|---|---|
| RLS enabled | true |
| FORCE RLS | true |
| RLS policies | 4 |
| Anonymous SELECT/INSERT/UPDATE/DELETE | all false |
| Authenticated SELECT | true |
| Authenticated payload UPDATE | true |
| Authenticated owner/revision UPDATE | false |
| Anonymous EXECUTE on internal trigger functions | false |
| Authenticated EXECUTE on internal trigger functions | false |
| Automatic-RLS event trigger | active |
| Supabase security scan | no reported issues |
| Account count | 0 |
| Financial-document row count | 0 |

This verifies schema and grants, but **does not yet prove cross-account isolation using two real authenticated sessions**. No accounts were created merely to test this.

## Critical next steps

1. Verify authentication settings (email confirmation, provider policies, CAPTCHA/rate limiting, redirect allowlist and session options) in Supabase dashboard; these cannot be assumed from a healthy database.
2. Confirm domain and callback URLs before enabling sign-in.
3. Create a *separate development or staging environment* if affordable and approved, or use clearly identified test accounts with fictional data only.
4. Test user A vs. B through actual publishable-key API requests: read, insert, update, delete and forged ownership. Verify anonymous requests are denied.
5. Test revision conflicts with two browsers for the same user.
6. Review/deploy privacy disclosures and consent-based cloud migration. Do not silently upload browser-local demo information.
7. Build login/logout/password reset UI only after reliable auth behavior is tested; clear private in-memory state on sign-out.
8. Complete functional QA and browser/accessibility testing, then run financial security review.
9. Enable production data collection or paid plans only after security, legal, testing, and billing gates are satisfied.

## Not yet live or enabled

- No frontend sign-in or sign-up.
- No cloud data synchronization.
- No real financial records, bank credentials, bank access, Stripe integration or paid subscription entitlement checks.
- The Render site is **still a demo** with local browser storage.
- The included cloud adapter is **disconnected** on purpose.
- Zero *additional* services or paid subscriptions were created by these steps. Usage costs of the user's existing Supabase/Render accounts depend on their own account terms.

## Security reference

https://supabase.com/docs/guides/database/postgres/row-level-security  
https://supabase.com/docs/guides/auth



## Account signup and reversible database-isolation check — December 13, 2026

- Confirmed **1 account**, **1 email-confirmed account**, and **1 account with a recorded sign-in** using Supabase Auth metadata. No identifying email or user ID included in this report.
- Verified that `public.money_reboot_documents` still has **0 rows**.
- Executed a **transactional, simulated RLS isolation test** with the confirmed owner ID and a synthetic outsider JWT subject. Within the transaction, the owner could insert/read/update/delete a fictional document, revisions incremented, and the outsider could not read/update/delete/forge-insert the owner's record. The test explicitly ran `ROLLBACK`, leaving zero documents.
- Reproducible SQL: `supabase/tests/transactional_isolation.sql`.
- **Limit:** This tests PostgreSQL policies with simulated JWT claims. It is **not** a real two-user, authenticated API/JWT end-to-end test; that gate remains open.
- Supabase Auth security advisor currently reports one **warning**: leaked password protection is disabled. Supabase documents that its leaked-password check requires **Pro or above**. The current MoneyReboot organization is on the **Free plan**. Do not upgrade without owner authorization; consider stronger free-tier password policy and rate limiting, and review https://supabase.com/docs/guides/auth/password-security.
- No extra cloud project, test account, real financial records, or payment subscription was created.
