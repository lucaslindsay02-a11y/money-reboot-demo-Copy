# Sandbox renewal panel — integration gate

The browser panel is implemented, but it must stay hidden until the separate authenticated renewal service, durable private DB claims, and server-generated eligibility are deployed and verified. It never changes entitlements or sends a new Checkout session. Existing billing UI continues to work.

The existing authenticated `money-reboot-billing` status response must explicitly add these fields **only** for an allowlisted verified Sandbox account with a supported active paid subscription and current session:

- `renewalReady: true`
- `renewalState: "available" | "scheduled" | "review_required"`; only a fresh verified provider/claim readback may return `scheduled`
- `renewalBaseMonthlyCents`: validated actual recurring base price, not an amount from the browser
- Existing `environment: "test"`, `checkoutReady: true`, `billingState: "active"`, `membership`, `familyMembership`, `expiresAt`, `closurePending: false`, `cancellationScheduled: false`, `canOpenPortal: true`, launch pricing version and catalog values.
- For an already verified schedule, `pendingRenewal: { verified: true, targetPlan, targetFamily, effectiveAt, accessAfterPaidRenewal: true }`. An unknown or ambiguous provider result is not a confirmed schedule.

All other accounts should omit readiness or send false. Do not infer eligibility from a paid badge or browser-provided IDs.

The controller calls only the future fixed Supabase function `money-reboot-renewal`, sending `{action:"quote",targetPlan,targetFamily}` or exact `{action:"confirm",consent:{...}}` from the server's quote. Account and token are verified again before dispatch and after response; closure, auth and page events invalidate previous quotes. An ambiguous confirmation never auto-retries. Only a server-side durable claim can reliably prevent duplicate submissions across reloads.

Before enabling: securely provision server-only database access, implement status readback and reconciliation, test real authenticated QA accounts (including denial, billing recovery, closure, session races, repeated confirmation), and test paid and unpaid webhook entitlement transition. Public and live mode stay disabled pending launch review.

## Hosted private schema verified December 16, 2026

Migration `20261216232505_stage_subscription_renewal_claims_private_inert.sql` has been applied to Supabase. Catalog verification confirmed both new tables exist with forced RLS, eight private functions exist, zero table privileges and zero execute privileges for anon, authenticated and service_role, and zero rows in either table. No renewal service has been enabled. The next integration step is a least-privilege server-only database adapter with no public SQL entry point, plus a verified receipt/status readback.

## Server runtime staged

`supabase/functions/money-reboot-renewal/index.ts` now composes the authenticated handler, verified evidence, Stripe sandbox client, and private claim adapter. The runtime refuses live keys, missing or mismatched QA allowlists, disabled webhook/family flags, foreign origins/projects, and the default administrator DB URL. It will accept only a separately provisioned project-scoped transaction-pooler URL for the proposed `money_reboot_renewal_worker` login, and the driver verifies the actual DB role before executing an exact allowlist of parameterized claim procedures over validated TLS. It does not support arbitrary SQL.

Provisioning the restricted role, grants/RLS policies, worker secret, and verified pending schedule status is still outstanding. The role and credential have **not** been created; do not substitute `SUPABASE_DB_URL`. A hosted invocation has not been made against the proposed dedicated worker. After role policy tests and connection verification, deploy with capability off first, test two synthetic authenticated accounts, then consider allowlisted enablement.

## Restricted worker installed (inert)

Hosted migration `20261216234816_stage_renewal_private_worker_and_qa_allowlist.sql` installed the two NOLOGIN roles and an empty singleton QA allowlist. Verified 3 private tables with forced RLS; the worker has exactly 8 granted procedures owned by the restricted NOLOGIN engine, no direct table/column access, no membership in the engine and no access to auth or customer membership rows. An administrator's synthetic receipt request returned `eligible:false`; no customer rows or entitlements were modified. The isolated two-account role fixture passed in CI. Security advisor has no renewal-specific findings; an existing leaked-password-protection warning remains a separate auth launch task. Credentials and the single QA allowlist entry are not provisioned, the worker cannot sign in, and public/live renewal is off.

## Staged status readback

The authenticated Sandbox renewal HTTP handler now accepts the exact read-only request `{action:"status"}`, with no user or provider IDs supplied by the browser. It binds the private receipt to the server-verified owner, current session, membership subscription and period; verifies current captured payment, catalog and provider subscription; verifies both actual active schedule phases against the persisted intent and current paid subscription; and rechecks auth and the claim after provider calls. No raw Stripe IDs or receipt records are returned. An ambiguous result returns readiness false (and optionally review_required); there is no retry or mutation. A successful pending read exposes only the verified future plan, Family selection, date, and paid-renewal condition. The in-process integration covers reload with a new current session, tampered schedule, unpaid invoice, closure, revoked session, foreign account, receipt races and unexpected provider schedule.

This endpoint and its client/status integration are not hosted or enabled. The worker login and allowlist remain locked. Billing-status UI wiring, hosted authenticated session tests, stale-claim reconciliation after renewal, webhook/retry recovery, and launch tax and email domain verification remain outstanding.

## Hosted disabled endpoint and billing status bridge

On December 16 the renewal endpoint was deployed to Supabase (version 1, JWT verification enabled) with an additional compile-time `HOSTED_QA_BUILD_ENABLED=false` interlock. A dashboard Test invocation with the expected application origin and status action returned HTTP 403 `renewal_disabled`. The billing function version 34 now has the read-only bridge, which is disabled for all non-QA accounts and requires matching test-only feature flags, active paid term, no closure or cancellation, and known Family state. The server forwards only the verified caller's JWT and public project key to the fixed same-project renewal route. It validates exact current plan, Family state, and effective period, sanitizes the response, and rechecks current session, closure, term and Family entitlement before showing any controls. No service role bearer is sent to the renewal route. The portal remains available during an ambiguous status; the UI source warns not to re-submit. All 85 targeted tests passed, and all four GitHub workflows passed for commit 42e7d5954037f0d3e152665543d7234d94025135.

Hosted database readback confirms worker NOLOGIN, zero allowlisted identities and zero durable claims. Frontend source has the new status message and cache version; Render deployment has not yet been promoted for this commit. The renewal endpoint remains deliberately disabled, so no customer can schedule changes. Next: dedicated QA worker credential, one QA allowlist entry, actual two-account authorization/recovery test, status and payment webhook reconciliation; do not enable live billing.

## Repeat renewal changes — staged for CI

The original one-claim-per-account uniqueness would block every later plan change. A completed-claim transition now retains historical receipt and provider IDs, but permits a second active claim only after the entire scheduled phase has ended, the original schedule is conclusively terminal and linked to the same test subscription, the currently paid term has the exact resulting plan/items, and the current auth session and membership are still eligible. A status request never writes; a later quote request must repeat provider verification and atomically settle the old claim before storing a new one. Uncertain, early-released, unlinked, unpaid, or changed schedules remain locked for review. Partial unique indexes still enforce at most one unresolved claim per account and subscription. Completion writes only audit fields, never memberships or Stripe. SQL is in `docs/staging/subscription-renewal-completion.sql`, not applied to the hosted database. The build-time renewal lock remains false. The actual Stripe terminal object and the retention/account-closure policy must be validated before promotion; the current conservative policy requires the entire scheduled phase to finish.

### Hosted completion schema and disabled deployment

Both isolated database/JavaScript jobs passed, as did every other CI workflow for cf9ae4a60b0d5df0c59ae831a54b18c4e2b86168. The exact tested SQL was installed with an inert-state guard as migration `20261217004813_stage_renewal_claim_completion_inert.sql`. The migration is now authoritative, superseding the staged SQL. Hosted readback confirms two partial unique indexes, three forced-RLS tables, exactly nine worker-callable private procedures, no direct worker table access, zero login-enabled renewal roles, zero allowlist entries and zero claims. A synthetic non-allowlisted receipt read and completion request both returned false. Supabase renewal function version 2 was deployed with JWT verification true and its compile-time Sandbox interlock still false; hosted source readback confirms the new completion module and the lock. No provider or entitlement changes, no actual signed-in account test, and no public/live renewal were enabled. The exact real terminal Stripe schedule shape and historical claim retention/closure handling remain launch gates; ambiguous evidence stays blocked. Existing leaked-password protection advisor remains unresolved.
