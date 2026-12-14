# Money Reboot — Future Planner cloud-data safety review
Review date: December 14, 2026 (UTC)

## Scope and constraints
The public site is still a **fictional-data beta**. This review does not authorize personal financial data collection, live payments, or a production launch. Do not expose service-role keys or real Stripe secrets.

## Verified live Supabase configuration
- `public.money_reboot_documents` has row-level security enabled and authenticated owner-only SELECT, INSERT, UPDATE and DELETE policies. The user ID is checked against `auth.uid()`.
- PostgreSQL column grants allow authenticated users to INSERT `user_id,payload` and UPDATE `payload`; users do **not** have direct UPDATE permission on `revision`. This is intentional, not a defect.
- The `mr_bump_revision` trigger updates the revision and timestamp and disallows changing the document owner or schema version.
- A simulated authenticated identity unrelated to the existing document saw **zero** rows. A simulated matching identity could see its own one row. These tests used temporary session settings and changed no user data.
- Current Supabase security advisor still reports **Leaked Password Protection Disabled**. Enable it in Auth settings before allowing unrestricted real-customer signups.

## Changes committed to GitHub
- `cloud/supabase_document_store.mjs`: deletion now requires a loaded positive revision, atomically matches the document's owner and expected revision, and checks the returned row before reporting success. Prevents a stale tab from wiping another device's newer document and avoids false deletion-success messages.
- `cloud/cloud_workspace.mjs`: the delete error explains possible conflicts and does not claim data was deleted. A dirty cloud draft now triggers the browser's standard leave confirmation during reload or tab close; clean plans and local demo work do not prompt.
- `tests/cloud_store.mjs`: regression tests for stale deletion and deletion of nonexistent rows.
- `tests/cloud_workspace.mjs`: regression test for browser-unload warnings only when a cloud draft is dirty.

## Verification performed
- Ten in-memory checks against the actual updated cloud data adapter passed: initial load, save, optimistic revision increment, stale deletion rejection, preservation, successful fresh deletion, missing-row rejection, no-document rejection, and cross-account isolation.
- Six in-memory checks against the actual updated Future Planner workspace passed: clean demo, cloud open, clean plan, unsaved-change warning, save clearing the warning, and sign-out clearing the warning.
- These are **focused mock checks, not a complete real browser or multi-user end-to-end QA suite**.
- The repository's `.github/workflows/manual-browser-qa.yml` includes the Node tests plus a Playwright Chromium suite, but it requires a manual GitHub Actions dispatch. This review did not trigger or claim that workflow passed.

## Still needed before launch
1. Execute the full repository test workflow and verify the website's deployed version.
2. Test cloud save, stale-tab conflict, deletion and sign-out with two distinct real Supabase test logins (fictional data only).
3. Enable leaked-password protection and review email verification, login recovery, and account deletion.
4. Implement and test production server-enforced Basic/Plus access, privacy controls, and approved personal-finance data handling. Sandbox Stripe payments must never unlock live features.
5. Complete live-billing, tax, terms/privacy policies, and real renewal failure/recovery tests.

## Deployment note
GitHub source updates are not a deployment confirmation. Verify the connected Render service's latest live deployment SHA matches the relevant GitHub commit before declaring these fixes live.
