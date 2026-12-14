# Money Reboot Plus — Membership Foundation

**Current status:** The server-verified membership layer is ready. Checkout, customer charges, and premium tools are not active.

## Access and permissions

- The Plus comparison page remains read-only and shows the planned $14.99/month price.
- Supabase Auth identifies the account; merely signing in does not grant Plus.
- The public.money_reboot_plus_memberships table has RLS enabled, with SELECT restricted to the authenticated user's own row.
- Anonymous visitors cannot read membership rows, and customers cannot INSERT, UPDATE, or DELETE them.
- Only trusted service processes can write membership state. No service-role key is embedded in public JavaScript.
- public.money_reboot_has_active_plus() is a SECURITY INVOKER database function using auth.uid() and database time. It requires an active, verified, unexpired membership.
- plus-membership.js displays an informational account status based on the authenticated account and database check; it does not unlock any premium tool.
- Future protected endpoints must independently check entitlements on the server for every privileged request. No localStorage, user_metadata, DOM, query-parameter, or customer-editable flag is authoritative.

## Stripe development status

- The Stripe app is installed but no active Stripe account connection is confirmed here. An account connection requires the owner's explicit authorization.
- `billing/stripe_contract.mjs` provides pre-launch validation only: exact $14.99 USD monthly price, verified-user checkout parameter structure, SHA-256 signed webhook verification with timestamp tolerance, and conservative subscription eligibility checks.
- `tests/stripe_contract.mjs` contains unit tests for valid and forged webhooks, incorrect pricing, unsafe redirect URLs, and canceled/paused/expired subscriptions. These tests are added to the manually triggered QA workflow, but have **not yet been executed** in this session.
- There is no payment endpoint, webhook receiver, live Stripe customer, price object, or Stripe secret configured yet. No checkout is active.

## Future billing integration requirements

1. Connect a payment provider using server-managed secrets, not static browser keys.
2. Verify signed webhook signatures, account ownership, price/product, state, and billing period.
3. Store the provider event ID for idempotency; handle duplicate/out-of-order events.
4. Write memberships only from a trusted server process after verified payment events.
5. Handle renewals, cancellations, failed payments, refunds, and expiration safely.
6. Gate Plus calculators and Reboot AI behind protected endpoints with real-time database entitlement checks.
7. Pass webhook, RLS, browser, security, privacy, and pricing tests before switching on checkout.

## Database migrations

- supabase/migrations/20261214032322_create_plus_membership_read_only_entitlements.sql
- supabase/migrations/20261214032420_add_server_evaluated_plus_access_check.sql

## Tests and known limitations

- The correct account can see its own membership record and receives a true database check for a verified active record.
- A different account sees zero records and a false access check. An expired record also returns false.
- All temporary test memberships were rolled back. Production membership table had zero rows after testing.
- UI simulations cover signed-out status, no row, expired, server rejection, and API errors.
- Browser regression tests are included but must be executed before production payment activation.
- Supabase's security advisor currently flags leaked-password protection as disabled. Review before charging: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

**No one has been charged, and no premium access is currently enabled.**