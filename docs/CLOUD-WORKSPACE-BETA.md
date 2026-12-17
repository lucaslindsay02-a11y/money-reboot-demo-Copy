# Money Reboot — Private Cloud Workspace Beta

**Status:** Prototype, fictional-data only. Do not treat as production financial-data storage.

## What was added

A new **Private Workspace** control appears after a user signs in. It uses the existing Supabase Auth client and the existing RLS-protected `public.money_reboot_documents` table.

1. **Signing in does not upload the browser demo.** The app checks whether the signed-in user already has a private workspace.
2. **Existing account workspace:** the app loads the user's saved document into a separate active cloud-draft mode.
3. **New account:** the user chooses explicitly:
   - **Start with a blank workspace** (no browser information uploaded), or
   - **Copy fictional browser demo** only after affirmatively checking a consent box and approving a confirmation dialog.
4. **Editing cloud workspace:** editing an entry changes the in-memory draft. It **does not automatically store the data locally or in the cloud**.
5. **Save to Cloud:** explicit manual action persists the snapshot under the authenticated user's UUID. A visible indicator remains "Not saved" until Supabase confirms success.
6. **Unsaved edits:** an offline error, revision conflict, or invalid payload preserves the draft in memory and displays a warning. Saving after connectivity returns may require retrying or resolving a conflict.
7. **Switch to local demo:** restores the browser demo as it existed before opening the cloud workspace. An unsaved-draft warning appears first.
8. **Logout or account change:** private cloud information is immediately removed from the app's visible state; the local demo is restored. The login handler asks before discarding any unsaved draft during normal sign-out.
9. **Reload cloud copy:** discards a pending draft only after user approval and retrieves the last saved account document.
10. **Delete private workspace:** explicitly confirmed; deletes **only** that account's private document, **not** the account itself.
11. **Restore JSON backup:** use Restore backup into draft in Future Planner to validate a fictional JSON backup locally, with a size limit of 2 MB. Confirm replacement; the saved copy stays unchanged until explicit Save to Cloud. Demo restore is separate and blocked in cloud mode. Both imports reject stale context after account or workspace changes.

## Security

- Authentication handled by Supabase Auth. No passwords, private service keys, or bank tokens stored in application source.
- User ownership is enforced by RLS in Postgres. Optimistic revision matching prevents silent multi-device overwrite.
- A cloud document never goes into `localStorage['moneyreset-v1']` through the app's normal `save()` path.
- No automatic migration of browser records; no bank integration; no background autosave.
- No real-user customer financial information has been uploaded by development or testing.
- Existing Supabase organization remains Free. No new provider or paid resource created here.

## Targeted tests

- **24 simulated interaction checks passed** for account A/B separation, explicit workspace creation, local demo preservation, save, failed-save warning, sign-out, cross-account switching, and draft cancellation.
- **Automated repository regression tests** in `tests/cloud_workspace.mjs` exercise core flows using mocked identities and storage. Added to existing **manual-only** QA workflow.
- Additional browser smoke checks now confirm the cloud workspace is inactive for unauthenticated visitors.
- **Still outstanding:** real-browser test of latest build, direct live authenticated API test from two genuine user sessions, mobile/keyboard QA, reliable error recovery, account deletion flow, privacy and security review, and backup/restore validation.
- Never assume that simulated RLS checks prove real-user JWT token isolation end-to-end.

## Known limitations

- Drafts are in memory only until saved. Closing the browser or reloading with unsaved edits may lose them.
- If another device saves first, this device's next save detects a revision conflict and retains its unsaved draft.
- When cloud mode is active, some older feature screens may use terms like "local demo" in static descriptive text. Verify and continue improving these labels.
- The prototype is not yet approved for real financial information or paying customers.
- Supabase Auth security advisor has warned that leaked-password protection is disabled; that managed feature requires a paid plan.

## Verification checklist before full launch

- [ ] Authenticate with two separate verified users and exercise the actual PostgREST Data API under their own JWTs.
- [ ] Confirm anonymous requests cannot read or write financial documents.
- [ ] Confirm each user can only read, create, change and delete their own document, including forged IDs.
- [ ] Complete browser QA (Chromium, Firefox, WebKit, mobile Safari/Chrome), including signed-in cloud workspace actions.
- [ ] Test a real network failure during save, stale revision conflicts, account switch during in-flight write, and failed delete.
- [ ] Implement production account export and deletion with secure session revocation and verified backup retention.
- [ ] Confirm legal and privacy obligations, security review, support operations and monitoring.
- [ ] Upgrade email delivery configuration before inviting external users.
- [ ] Only then authorize production real financial information and subscription billing.

## December 15 account-bound request hardening

- Each cloud adapter is scoped to the account reported by the current UI. It verifies the session's access token with Supabase Auth, checks the account again before dispatch, and pins that token in the PostgREST request Authorization header. The pinned Supabase JS 2.117.1 build supports this header binding. No service key or new permission is used. Row-level security remains the server-side authorization boundary.
- Verify the current account again before returning results; disposing an adapter on sign-out or switch permanently prevents late responses from being acknowledged, including same-account re-login. A prior authorized request may already have completed on the server; uncertain outcomes must be reconciled by reloading.
- Writes and deletes match owner, revision and the database-generated creation timestamp. This also blocks stale operations after a delete/recreate with the same revision but a different creation timestamp. Production should consider an immutable random document-generation identifier as a stronger guarantee. Returned owner, revision and generation are validated before acknowledging results.
- Switching identities resets the busy state and removes the previous draft; browser back/forward cache is cleared of the previous account's displayed plan and the session is reconciled on restoration. A delayed identity read cannot resurrect a session after sign-out.
- Added ten mock regression cases covering request token binding, silent/late account changes, response shape, missing header binding, account switch during save, same-revision delete/recreate and history restoration. Existing test coverage remains. These tests do not replace two real verified test logins, production data-handling review, or verified backup/deletion testing. No live customer data or payments have been enabled.


## December 17 — atomic reload and nested data validation
The saved-plan controller validates nested collections using the existing backup validator before opening, copying or saving a plan. The accepted fields use the existing canonical backup format; nothing is uploaded on load. Invalid saved entries leave the local demo or current draft untouched; no automatic repair or deletion occurs. Saved-copy export remains a separate read-only recovery path for an existing opened plan. A failed renderer restores the prior in-memory snapshot.

Reload uses a disposable reader and adopts its revision only after successful validation/render and confirmation that no edit or account change happened while loading. A rejected reload keeps the old draft's compare-and-swap guard, preventing it from overwriting a newer remote revision. Added regression cases for malformed nested records, stale/corrupt remote revisions, edits during asynchronous reload, invalid demo copy, and render rollback. All 32 local cloud adapter/controller tests passed with fictional mocks. Hosted signed-session regression and release verification still required; no hosted database/account/billing mutation performed.
