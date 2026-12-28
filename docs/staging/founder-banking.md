# Founding family bank access

## Private operator test

The live, operator-only check uses bank.html, beta-assets/bank, supabase/functions/money-reboot-owner-bank and the owner_bank_preview and owner_bank_removal_clock migrations. It has its own disabled-by-default policy. It does not confer a paid membership. There is no subscriber rollout. Protocol and view code formerly staged under founder-pilot have moved to those two runtime directories. The original founder SQL below remains a separate disposable fixture.

The hosted operator is configured outside source control. Pin the confirmed account ID and email digest, set a short availability window, confirm the removal clock and enable only for the approved test. Check the control row without selecting secrets or account identifiers. One URL exhausts local capacity. A stored attempt expires after 24 hours. The clock checks every five minutes. Verify a successful worker heartbeat within 14 minutes before opening a new link. If the connection requires attention, inspect the failure counter and overdue state, disable the control flag, reconcile directly with Plaid and verify removal. Never reset the used bit to retry an ambiguous operation. Never post a bank screenshot, link, access credential or transaction history into support.

A signed-in user can disconnect through bank.html independently of access to the paid product. Closing the account or disabling access denies reads immediately and queues removal. The server clears the encrypted credential after a successful removal. The restrictive database reference prevents deleting an account with an unresolved hold. A private clock ticket is short-lived and can only trigger a cleanup check. There is no service credential in the scheduled HTTP request. The operator test has no customer-facing webhook receiver, auto-import or background transaction sync. Recheck provider revocation and data retention before broader use.

## Current customer experience

Bank connections explains that live linking is off. Founders can practice with fictional data or open the temporary cash and bills calculator. Neither contacts Plaid. Sample entries stay out of the plan, cloud and Reboot AI. Other Plus and trial members retain the practice exercise.

## Future subscriber pilot in staging

The public site omits this directory. There is no production grant or deployment of the subscriber schema. Keep the hosted Sandbox isolated. The SQL scripts are for a disposable fixture only.

- `founder-bank-access.sql` checks for a verified user, current session, active live Plus subscription, claimed founding place and no closure request. `founder-bank-pilot.sql` adds a time-limited allowlist, one hold per owner, explicit versioned consent, a limit on simultaneous holds and a lifetime trial counter. All limits start at zero and the policy is disabled.
- `supabase/functions/money-reboot-owner-bank/handler.mjs` verifies the bearer with Supabase Auth and checks the current session. The browser sends only an action, the displayed consent version and affirmative choice on start, or a server-issued attempt ID on subsequent operations. The ID selects an attempt after authentication. A stale page cannot cancel its replacement. Finishing requires the original session. Reading and disconnecting can use another verified session for the same member.
- `supabase/functions/money-reboot-owner-bank/provider.mjs` requests US Transactions only, with 30 days of history. A short-lived Hosted Link opens at Plaid. The server checks the result for that exact link, claims one exchange and seals credentials using a dedicated AES-GCM key bound to the owner, attempt, environment and token type. The provider result must contain one successful Item. Never accept a browser-supplied public token. No balance, account number, payment or refresh product is requested.
- `beta-assets/bank/panel.mjs` and `panel.css` implement consent, handoff, return, review and disconnect. The future host must supply the reviewed version, a transport bound to the current account and an AbortSignal that fires on account changes, sign-out, closure or unmount. Mount within the member sheet. Retain a disconnect entry point outside paid tools after membership lapses. Never preload Hosted Link or persist the URL, access token or review rows on a device.
- The preview returns at most 50 classified, posted USD rows from the last 30 UTC dates. It drops pending transactions, transfers, unsupported amounts, unclassified rows and provider IDs. No automatic import, balance, bank history store, family sharing, AI access or edits to the manual budget. Future imports would need separate consent, durable deduplication and member review.

## Server configuration

For the MoneyReboot project only, store the Plaid client ID under `MONEY_REBOOT_PLAID_PRODUCTION_CLIENT_ID` and the Production secret under `MONEY_REBOOT_PLAID_PRODUCTION_SECRET` in Supabase Edge Function Secrets. Both are server configuration. Never paste either into a ticket, browser app, source file or log. Keep the Sandbox entries unchanged. Supabase secrets are project-wide. Review project access and deployed functions before granting access to further operators.

The staged `trialProviderFromSecrets` reader checks the project and requires explicit confirmation of the Trial outside the client request. It cannot verify a plan or credential by inspecting the key string. Setting the pair alone performs no network request and grants no member access. Keep the pilot and limits off pending the release checks below. The token encryption key is a third, independent secret to provision on the server only.

## Cost and failure handling

Confirm the actual team plan, approvals, Products and remaining capacity in the [Plaid Dashboard](https://dashboard.plaid.com/). The [Trial plan](https://support.plaid.com/hc/en-us/articles/39994173227159-What-is-the-Plaid-Trial-plan) permits up to ten lifetime production Items across a team. One person connecting at one institution can link several accounts. Removal does not restore capacity. Team activity outside this pilot also counts. Paid Transactions can carry recurring charges per Item. Confirm all costs against the $2.99 price before any paid expansion.

Start with one eligible consenting operator and one attempt only after approval. The pilot conservatively debits the local lifetime allowance before it releases a URL. A canceled or expired URL still consumes that local allowance. It does not prove Plaid created an Item. Never automatically recycle an allowance. Verify usage with Plaid before changing a limit. An abandoned reservation with no URL expires after ten minutes.

Use one committed database statement per transition. Never hold a database transaction over a provider call in production. Never replay an uncertain exchange. A successful exchange with a failed store triggers an immediate removal attempt. If the outcome of storage or removal is uncertain, pause access, reconcile the Item directly with Plaid and verify removal and local state before resuming. Keep the original claim until reviewed. Never log tokens, bearer headers, Hosted Links, response bodies or bank records.

Run `cleanExpired` separately from user traffic. It claims removals when membership, authorization, pilot approval or consent ends, a deletion is pending, or the database policy is disabled. A member may still disconnect when the API flag is off. Alert on failed runs, nonzero failures or unresolved exchanges/removals older than two minutes. Confirm removal with Plaid before clearing a hold or hard-deleting the user. Do not disable removal credentials while any claims remain.

## Before opening to subscribers

1. Confirm eligibility, costs, unused Trial capacity, permitted use and owner acceptance of applicable Plaid agreements. Keep live access off until confirmed.
2. Review consent text, retention, disclosures, privacy and support procedures. Existing subscriptions do not convey bank consent.
3. Review and install least-privilege server and cleanup roles, a dedicated vault key with recovery and rotation, production-only credentials, account-bound transport, request limits and redaction. No browser, client role or generic service role should have direct access to this schema.
4. Wire member and expired-member disconnect, account closure, authenticated provider revocation events, scheduled cleanup and monitored reconciliation. Test under real database concurrency, worker restarts, ambiguous failures and actual phone handoffs. Confirm a controlled connection and removal with the provider before inviting members.

## Verification

Use the disposable PostgreSQL setup in `.github/workflows/manual-browser-qa.yml`. `tests/founder_bank.sql` rolls back the entire schema and all test users. `node --test tests/founder_pilot.test.mjs` exercises the vault, service and provider with simulated responses. For the optional integrated test, install the Node pg module locally and set FOUNDER_TEST_SOCKET to the local Unix socket directory of the disposable money_reboot_trial_fixture database. The test runs in a rollback transaction and simulates Supabase Auth and Plaid. It checks logical transitions, including a double finish, without testing multi-client locking. Run `python -m unittest -v tests.test_founder_pilot_browser` with Playwright. Set PILOT_TEST_WEBKIT=1 for WebKit.

See also [Hosted Link](https://plaid.com/docs/link/hosted-link/), [billing](https://plaid.com/docs/account/billing/) and [Item removal](https://plaid.com/docs/api/items/#itemremove).

## December 28, 2026 · Sandbox retest without a personal account

Use the server-only checkSandbox helper in supabase/functions/_shared/bank_sandbox_journey.mjs with Sandbox secrets and a short-lived private operator check. Never mount it on a member route. It issues a Hosted Link, checks its initial status without opening it, and separately creates one fictional Transactions Item through Plaid's Sandbox API. No live trial slot is needed. Do not repeat an uncertain exchange. Require a successful removal and a rejected read on that same token before passing the test.

A fresh /link/token/get can omit link_sessions entirely. The owner service and Sandbox adapter now show pending for the matching unexpired response with a valid creation time. The new branch cannot exchange a token. The fixture produced 16 rows, 10 eligible and 6 excluded. The follow-up sync produced zero additional changes. Plaid confirmed removal and responded ITEM_NOT_FOUND to a subsequent read. The temporary diagnostic was restored to unconditional denial. No live bank login, real transaction retrieval, subscription entitlement or ongoing import was tested. Leave the previously spent operator allowance untouched pending a separate capacity check.
