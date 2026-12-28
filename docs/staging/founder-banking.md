# Founding family bank access

The signed-in founding tools include Bank connections. The current version shows live linking as off. It offers an isolated sample review and a shortcut to the temporary cash and bills calculator. Neither path contacts Plaid. No sample rows enter the member's plan, the cloud or Reboot AI. The rest of Plus and trial users retain the existing practice exercise.

The server preflight is a rollback-tested staging script only. A current live Plus membership with the founding flag, claimed place, verified user, current session and no closure request are required. The policy is off with zero capacity. The database serializes holds, limits each owner to one, and binds consent to the version, session and subscription. See tests/founder_bank.sql. There are no grants to customers or a worker. Do not deploy this file as a migration.

## Before switching on real connections

- Confirm US production Transactions access, approved data use and contracted cost per Item with Plaid. Compare the minimum, support, processing and tax costs against the $2.99 founding payment. Set a deliberate global cap and honor a one-institution limit. A Plaid Item can have several accounts. Never count ten trial Items as ten guaranteed households.
- Review the product, consent, retention and privacy terms. Obtain separate affirmative consent with a version and timestamp. Existing subscriptions confer no consent. Never enter bank credentials in Money Reboot.
- Use a dedicated production store and encrypted token vault. Authenticate and derive owner and session server-side on every request. Require a fresh hold before a single atomic exchange claim. Quarantine uncertainty, never retry an ambiguous exchange. Keep the existing sandbox routes and credentials isolated.
- Recheck payment, consent and closure before syncing. Expose only reviewed, deduplicated entries to budget and assistant calculations. Require review again on revisions. Exclude pending and unsupported rows. Verify dashboard parity before shipping.
- Provide disconnect even for an expired member. Remove the Item with Plaid when revoked, expired, canceled at term, or closing. Reconcile failures independently of app logins. Retain the hold and block replacement until provider removal is verified. Complete cleanup before account deletion. This needs a verified removal worker before the staging table with its restrictive owner reference can be used.
- Acceptance test with controlled accounts, provider webhooks, revocation, partial failures and monitoring before offering access. Never market live linking in the meantime.

Provider references are [billing](https://plaid.com/docs/account/billing/) and [Item removal](https://plaid.com/docs/api/items/#itemremove).
