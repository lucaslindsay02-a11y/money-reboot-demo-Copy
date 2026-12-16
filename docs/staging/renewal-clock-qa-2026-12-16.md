# Stripe Sandbox renewal clock QA — December 16, 2026

**PASS: isolated real Stripe Sandbox provider schedule and paid renewal.**

The test used Money Reboot's existing test secret from the server secret manager and a newly created fictional customer on a single disposable Stripe test clock. No live keys, bank information, real customer, real card, or customer email was used. The committed scheduler, quote, catalog, payment-evidence and Stripe REST adapter were exercised without mocking Stripe responses.

| Check | Observed |
| --- | --- |
| Initial subscription | Plus ($11.99) + Family ($2.99); paid/captured $14.98 |
| Preview target | Basic ($6.99) + Family ($2.99); $9.98 subtotal and total |
| Tax | Sandbox returned `not_collecting`; tax $0.00. **Not evidence of launch tax compliance.** |
| Schedule creation | Actual Stripe `from_subscription` creation succeeded; current and future phases retrieved and verified by the existing scheduler |
| Schedule update | Actual Stripe two-phase update succeeded with no immediate charge; initial invoice count exactly 1 |
| Clock advance | One monthly cycle plus two hours; Stripe reached `ready` |
| New invoice | `subscription_cycle`, `paid`, $9.98 captured, both lines non-prorated; exact invoice count 2 |
| Subscription | Basic + Family; existing paid base and Family predicates independently passed |
| Charge evidence | Invoice payment, charge, refund, dispute and early-fraud checks passed |
| Cleanup | Stripe confirmed deletion of only the isolated clock; synthetic owner had zero auth, membership, and closure rows before and after |
| Test function shutdown | Redeployed with disabled config and JWT verification; previous challenge rejected (HTTP 403); existing billing and webhook functions unchanged |

## Scope and remaining gates

The automatic test fixture uses an in-memory state machine and fictional trusted membership context, not the customer application's actual session or durable DB claim. Live billing, the customer-facing renewal endpoint and real entitlement changes were not activated; this verifies the real provider behavior and conservative contract only. It does not prove failed renewal, retry recovery, real webhook entitlement transition, or every possible tier and add-on transition.

The next high-priority work is the feature-gated customer plan-management panel, then a full two-account integration run that checks durable claim authorization, cancellation/session changes, paid/unpaid webhook behavior, pending schedule state and post-renewal access. Public launch still requires verified transactional email domain and tax/business setup.

The QA function is committed with a deliberately disabled configuration. An isolated, short-lived deployment may be used for future provider tests with a fresh synthetic owner, run marker, and challenge hash. Never commit the temporary challenge or operational configuration; redeploy disabled and verify rejection immediately after a run.

## Declined renewal — same-day isolated follow-up

**PASS:** an independently created fictional Stripe Sandbox test-clock subscription initially paid/captured $14.98. The fixture attached the documented declining test PaymentMethod only after that paid invoice, preserving its original payment. The same checked-in scheduler verified a Basic + Family $9.98 renewal with no immediate charge and one initial invoice. After the clock was ready, Stripe returned exactly two invoices: the original paid $14.98 invoice and the new $9.98 subscription-cycle invoice, open with $0 received and the full $9.98 remaining. The new invoice had exactly the expected non-prorated lines, a recorded payment attempt, and the subscription was past due. Both paid access predicates returned false; the full captured-payment evidence verifier rejected the invoice.

The isolated clock was deleted successfully; the synthetic owner's database auth, membership and closure counts remained zero before and after. The test route was redeployed with the checked-in disabled config and JWT verification and rejected the old challenge with HTTP 403. No actual customer entitlement or production billing setting changed. This confirms provider and predicate behavior, **not** the hosted webhook write path, payment recovery or real authenticated account flow.
