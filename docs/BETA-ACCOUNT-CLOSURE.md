# Private beta account closure

This is an owner-scoped request queue, not a self-service deletion or billing cancellation. It is intentionally not a production erasure promise. Financial data must remain fictional throughout the beta.

## Customer experience

- A signed-in, verified beta account can open Data & privacy, submit one closure request, and inspect its current status.
- A pending request can be withdrawn; a request claimed by an operator cannot be withdrawn in the UI.
- Future Planner separately supports a saved-plan JSON download and deletion of the plan only. Downloading the server copy never overwrites the current draft or advances its revision.
- The request does not disable the account, end access, cancel payment, or confirm erasure. The customer must still be informed of the outcome through an approved support process once that exists.

## Operator review (manual beta only)

1. Inspect pending requests in the Supabase dashboard's Table Editor (money_reboot_deletion_requests). Do not share the queue or customer identifiers publicly.
2. Verify the requester controls the account through an approved secure support channel. If identity is uncertain, don't process closure.
3. Confirm no active or recoverable subscription, unresolved payment, open checkout reservation, or dispute. Review the Stripe customer record separately; do not remove entitlements or delete Stripe records as a shortcut.
4. Claim only the exact pending request (update status to processing where user_id and requested_at match, and status is pending; confirm exactly one row). If it was withdrawn or changed, stop.
5. Before actual deletion, independently verify account-access revocation, billing reconciliation, required record retention, and backup/restore handling. Use a supported Auth administration workflow, not SQL deletion of Auth users. A deleted user's old access token may remain valid until expiry; do not assert erasure or revocation until tested.
6. Verify final outcome and notify the requester via an approved authenticated communication channel. Account closure itself remains a production gate, and no automated worker processes this queue.

Pending requests contain only the user UUID, server-generated timestamp, and status. Clients cannot write the status/timestamp, read other accounts, impersonate another owner, or cancel a processing request. The queue is not a support SLA or an auditable long-term retention mechanism. Before onboarding real customers, assign a queue owner, regular review cadence, verified contact channel, secure deletion and session-revocation process, and approved retention policy.

## Evidence

- The two migrations were applied to the existing private beta project; no customer accounts were deleted. A rollback-only, synthetic two-account database test passed owner scope, duplicate rejection, forged owner denial, pending cancellation, operator claim and processing lock, and anonymous denial. Queue row count was zero after the initial test.
- The database advisor reported no new remaining warnings after the policy optimization; leaked-password protection remains disabled, a pre-existing Auth issue.
- Real signed-session API testing and actual account closure remain pending. No email or Stripe charge was sent/created by this work.

- December 16 authenticated browser QA: a dedicated fictional test account submitted and withdrew a closure request. Supabase confirmed no remaining request and no account or document deletion. This verifies the reversible UI request flow, not final account closure, retention, or revocation.
