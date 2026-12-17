# Sandbox checkout recovery

December 16, 2026. This change only modifies Money Reboot's existing Stripe Sandbox flow. Production payment activation and customer data remain blocked.

## Customer path
- The billing status endpoint checks a previously reserved checkout against Stripe when the account would otherwise be eligible for a new purchase.
- A known completed session with an unsynchronized membership shows a verification-pending state, not a fresh purchase. Existing paid access is still derived only from trusted webhook-reconciled membership state.
- A pending or expired ambiguous reservation never offers a replacement payment while unresolved. A conclusively expired session can be replaced after the local hold ends. A verified completed, already-canceled subscription retains the existing safe replacement behavior.
- A current, unpaid, open test session is resumable only if the exact owner, Stripe test object ID, subscription mode, current approved price/quantity, family capability, provider expiry and HTTPS Checkout destination verify. Status returns the plan, monthly pre-tax subtotal and expiry, never provider IDs or URLs.
- An explicit Resume test checkout request repeats verification, checks exact displayed quote and current session/closure/hold/member state, then returns the previously created URL only. The resume action cannot create a new Checkout Session, reserve or patch a database row, charge, change plans, or grant access.
- A customer can refresh billing without reattempting checkout. Lost/ambiguous responses hide purchase controls; stale account results cannot navigate; raw provider messages are not presented. Signed-out visitors retain read-only pricing comparison.

## Test evidence and remaining requirements
- Local fixture tests cover existing billing lifecycle and owner binding, open and completed sessions, expired/ambiguous holds, read-only resume, wrong amount/owner/environment, unapproved add-on, unsafe URL, session revocation, closure/hold/member changes during provider reads, and missing response handling.
- Added isolated browser fixture with real UI code, mocked Stripe/Auth responses and synthetic link only.
- Independent point-in-time inspection: five previously created Stripe Checkout Sessions, all complete, paid and test mode; all have owner reference, expiry and expanded line item structures. Three database reservations, all past known sessions; zero pending or ambiguous reservations. No actual open session was available to exercise on hosted infrastructure, so full signed-in hosted resume remains unverified.
- No live keys, payment, tax registration, subscription changes, or actual customer records were modified. No persistent auth helper or renewal worker login was created. Real verified email and authenticated two-account QA remain required, as do production-specific Stripe configuration and tax registration verification.
