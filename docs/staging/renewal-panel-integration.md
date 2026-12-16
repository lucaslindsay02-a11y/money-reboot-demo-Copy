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
