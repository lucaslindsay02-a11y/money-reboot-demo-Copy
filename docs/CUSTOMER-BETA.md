# Money Reboot customer beta

The public entry point is https://money-reboot-demo.onrender.com/beta.html.
The public demo at / stays separate. Both use the same Supabase identity
and account plan, so testers should use the beta address for sample checking.
Use fictional data only. No billing module or live bank provider is loaded
by the beta. The three sample transactions form a simulated statement.

## First session

Quick start lets customers preview a monthly limit, review a sample statement
and compare income with spending. The initial Food example has $420 spent
against a $600 limit. Trying $500 shows $80 left. Only confirming the new
limit changes the plan. Matching groceries, adding the $78.50 climbing
purchase and skipping Uber leaves $2,791.50 in a fresh browser demo or
$2,701.50 in a new private sample plan. The two plans have different
starter entries. Choose **Skip guide** to explore freely and **Quick start**
on Overview to return. **Get Started** also opens this guide in the beta.

Guests can review transactions immediately. Guest edits stay in the current
browser. To keep work across devices, activate a personal invitation, log in
and choose **Create sample plan**. This creates a separate fictional plan.
It does not upload guest edits. Existing plans are opened without replacement.
To copy a local demo explicitly, use Future Planner and its consent checkbox
before creating a new plan. After editing, use **Save to Cloud**. Reopening
the beta on another device loads the last saved version. A concurrent edit
requires reloading or exporting the draft before retrying.

## Operator enrollment

Public sign-up stays disabled. Only enroll a tester who has agreed to join.
Verify the intended recipient and their delivery address. The operator runs
`node scripts/issue-beta-invite.mjs /absolute/private/path/invitation.txt`
from the checkout in a trusted server environment. Supply SUPABASE_SECRET_KEY
through secret storage and MR_APPROVED_BETA_EMAIL as the approved lowercase
email. Never put either in the static build. The script creates an invited
Supabase identity and writes a single-use invitation to a new private file
outside the checkout. It does not send email. Deliver the link privately
only to that address. Remove the file afterward. Never paste links into
issues, chat, analytics or CI logs. Do not reuse the link for another tester.

Opening the activation page removes the token from the URL. A form submission
verifies the invitation and recipient before setting the password. Activation
uses a separate in-memory session and ends it before normal sign-in.
If activation fails after verification, retry on the same page. If it has
closed, check the identity in Supabase before arranging recovery. External
SMTP and recovery delivery are not certified. Do not enable broad enrollment
or accept real financial records before the production gates are met.

## Deploy and verify

Render builds the main branch with `node scripts/build-public-site.mjs` and
serves dist. The beta shell uses the existing dashboard, a separate browser
storage key, and the MIT-licensed Supabase JS 2.117.1 UMD file from npm.
Run `node --test tests/customer_checking.test.mjs tests/public_site_build.test.mjs`.
Serve dist locally, set MONEY_REBOOT_BASE_URL, then run
`python -m unittest tests.test_customer_beta` with Playwright Chromium.
For rollback, pause enrollment and revert the release commit. Do not delete
account documents. Account deletion requests remain in the privacy controls.
