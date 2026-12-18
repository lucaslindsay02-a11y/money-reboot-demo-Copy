# Plus and Family trial

Adults start at [trial signup](https://mymoneyreboot.com/trial.html). The public tour is read-only. Private testers use the beta entry and remain separate. A waitlist subscription is never used as an account, a trial, or payment consent.

The signup service generates a random single-use link, stores its digest, throttles requests and sends through Resend. Opening a link does not consume it. Submitting the setup form consumes the capability, creates a Supabase invitation and sets a password through Supabase Auth. A verified session and acceptance of the published trial terms are required. The server records the user ID, acceptance version and start timestamp. Passwords stay out of the signup function. Do not log link fragments, access tokens or customer records.

## Access rules

- One grant per eligible account. The clock starts on acceptance, never on an email request. The end is the later of 336 hours from acceptance or the first successful sale-ready Stripe preflight observed by the live billing service. Opening a tax account alone has no effect. Trial access cannot restart by signing out, clearing browser storage or canceling a subscription.
- The private database function verifies the current session and excludes beta testers and all users with a membership record. The existing workspace and document policies check this grant at the database. Editor refreshes receive short grants. When access ends, keep saved records and retain the sign-in, billing and privacy controls. Unsaved local work can be lost.
- The trial includes manual planning, local calculations and parent-guided activities. All bank review exercises are fictional and isolated. No paid Family add-on or Plaid Production request is made. The paid Basic plan does not include the trial tools. No trial data is sent to Stripe to create an automatic renewal.
- No paid plan is enabled by this release. Follow [live billing](LIVE-BILLING.md) before enabling sales. Once the signed-in status call passes the live checks and records launch, disabling sales again does not restart expired trials. Verify a real member status request during the launch check and confirm that checkout_opened_at is recorded. Keep the initial paid offering limited to the reviewed plans.

## Operations

The accepting column on the singleton money_reboot_private.trial_clock row controls new requests and new grants. Turning it off also pauses pending setup links. Existing trials continue. Do not edit checkout_opened_at to simulate a launch on production.

Setup emails expire in 30 minutes. New requests from one address within two minutes return the same neutral message. Repeated requests are limited to five per address in 24 hours, twelve per network per hour and 250 total in 24 hours. These limits protect against misuse and are independent of provider quotas. A replacement supersedes prior requests. A member who already verified their email can recover from [member sign in](https://mymoneyreboot.com/app.html). The help address is support@mymoneyreboot.com.

## Release checks

The trial database job in `.github/workflows/manual-browser-qa.yml` runs on an empty PostgreSQL database named `money_reboot_trial_fixture`. It supplies mock Auth records and applies every migration in filename order. Keep these tests on a disposable database. Never point the fixture or CI job at a hosted project.

- `supabase/tests/*.sql` checks owner isolation, workspace permissions, revision conflicts, billing, deletion requests and the separate waitlist.
- `tests/trial_access.sql` verifies authorization, link replacement, expiry, cooldown, replay protection, trial dates and saved data.
- `tests/trial_conversion.sql` simulates launch, a second customer's protected trial, revocation, checkout without payment, a verified Basic subscription, duplicate receipts and cancellation. It checks that a saved budget survives each change. No Stripe request or charge is made.
- Node tests cover email capabilities, payment controls and estimates. Browser tests use local fixtures only.
