# Account closure review (beta, non-destructive)
Customers may open Data & privacy, open saved plan tools to export the last saved fictional plan, or request closure and withdraw a pending request. Exported JSON excludes auth credentials, account identifiers and unsaved drafts. Restore validates the backup locally, creates a draft, and requires explicit save. Deleting a saved plan is separate from account closure. No automatic account erasure is enabled.

## Review workflow
1. Verify the request is still pending and tied to the correct verified adult account. Do not identify accounts by email alone. Confirm intent and provide the export option before irreversible actions.
2. Inspect all subscription and Checkout Session records for the mapped Stripe customer in the exact environment; reconcile unresolved reservations, open sessions, payment recovery, cancellations, refunds, disputes, and scheduled changes. Never create another charge to cancel an account; the customer can continue to access the portal. Any incomplete, unknown, or active billing state blocks final erasure pending review.
3. Recheck the exact request generation and current billing status immediately before any authorized irreversible action. Never treat an expired local reservation, a missing local membership, or local cancellation as proof of no Stripe obligation. Requests remain cancellable while pending. A request can arrive during an already in-flight external checkout; validate Stripe directly.
4. Define and approve the retention policy for invoices, tax records, backups, logs, and payment disputes. Do not promise erasure from third-party backups or legally retained records until policy and actual systems support it.
5. Only after approval, implement a reviewed service-side processing transition, revoke sessions, remove scope-approved app records and account through supported Auth Admin API, and verify completion. Do not run deletion against a real or test account merely to validate this runbook.
6. Verify user-facing completion and record a minimal non-sensitive audit result. A canceled request or uncertain external response must not be treated as completed.

## Read-only operator triage
Run a service-authorized query on the deletion requests table, joined on exact user ID to memberships and checkout reservations. Only report aggregate counts unless reviewing a specific authorized request. Local pending billing or reservation status is a review flag, not authorization to delete. Review credentials and access are not available to ordinary users.

## Remaining release gates
Actual authorized erasure worker, independently verified Stripe terminal state, account-level data/retention inventory, retention/legal review, authenticated signed-email recovery and production signup. No real account deletion or payment is performed by this workflow.
