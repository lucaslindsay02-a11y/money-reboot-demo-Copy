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
