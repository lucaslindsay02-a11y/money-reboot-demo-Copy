# Academy Family Pack — Stripe sandbox QA, 2026-12-15

Only fictional customers on the Money Reboot sandbox were used. No live subscriptions, payment keys, real customer information or tax registrations were modified.

| Check | Observed result |
|---|---|
| Product tax classification | Sandbox Family Pack product set to txcd_10103000 (SaaS - personal use), provisionally approved for testing |
| Basic test subscription | Active; paid 999 cents |
| Upgrade invoice preview | Basic 999 cents + Academy 299 cents = 1298 cents; no prorated lines; same renewal date |
| Existing subscription item add | Same subscription ID and same original base item; two items; latest paid invoice unchanged at 999 cents |
| Removal invoice preview | 999 cents, only original base item |
| Existing subscription item removal | Same active subscription, original base item retained; paid invoice unchanged |
| New combined test subscription | Active; paid 1298 cents, two full-period non-prorated lines, quantity one each |
| Stripe Tax | Automatic tax completed; taxability_reason not_collecting; zero active registrations |

The direct add/remove experiments mutate only the fictional subscription immediately with proration disabled. They do NOT prove the future-dated schedule workflow, a real customer-facing checkout, renewal webhook processing, or access provisioning.

The observed historical test prices were legacy sandbox Basic 9.99 and Plus 14.99, not final launch prices. See STRIPE-LAUNCH-PRICING.md for the new sandbox catalog. Classification is provisional; confirm legal tax treatment and registration requirements before production. Stripe collects no tax in a jurisdiction until a registration is configured there. Next steps: https://docs.stripe.com/tax/set-up

Current connector discovery did not expose test-clock advance or create-schedule operations, so actual future renewal transitions remain unverified. Two fictional subscriptions remain on the named QA clock for follow-up simulation; Stripe test data only. The code now includes a separate sandbox base-plan eligibility predicate so a recognized unpaid add-on does not itself remove existing paid base access. It is not connected to the production membership resolver.

Launch gates: reviewed payment endpoints, final price migration, verified parent identity and consent, secure staging integration, webhook mapping and idempotency, renewal/removal scheduling, payment failure recovery, and end-to-end authorization tests.
