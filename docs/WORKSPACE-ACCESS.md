# Workspace access

The public tour and waitlist remain free. The app.html sign-in route requires a current Supabase session and a server-verified active live Basic or Plus entitlement. The database checks the period end on every document operation. The browser renews access every 40 seconds with a maximum 60-second lifetime, shortened by JWT or plan expiry. A declined check locks the workspace. Account closure requests remain available separately.

The beta.html route uses an expiring private tester list maintained by an administrator. Signing up, confirming an email, joining the waitlist or purchasing a sandbox subscription cannot add a tester. A live membership row takes precedence over a tester grant even if the subscription later expires. Keep canceled memberships as records. No test allowance converts to paid access. The initial four grants expire at 2027-01-17 06:00 UTC. The beta and paid routes share the owner's saved plan.

## Releasing editor changes

1. Apply the workspace migration once. The private schema must remain outside the exposed API schemas. Run supabase/tests/workspace_access.sql as a rollback-only regression.
2. Run `node scripts/workspace-release.mjs --sql` from the trusted release commit and run its generated SQL in the target database before deploying the static build. This is an idempotent insert of the editor markup and bootstrap script. Never publish the generated SQL, .editor-fixture or raw template as a site asset.
3. Build with `node scripts/build-public-site.mjs`. Check that the digest in dist/app.html and dist/beta.html exists in money_reboot_private.workspace_releases. Retain the previous version through rollback. Test the public pages, both access routes and account recovery.
4. Deploy dist only. The editor fetches a release by digest on first authorization and checks it in the browser. Missing or altered releases fail closed. This controls access to the hosted service. Client code and public repository history cannot be treated as confidential or copy protected.

## Billing boundary

Existing checkout and webhook functions are sandbox only. Keep them isolated. Before offering paid signup, connect the merchant's live account, verify tax and pricing configuration, and deploy a separate live payment lifecycle that authenticates Stripe events, reconciles successful payment, renewal, past-due status, cancellation, disputes and refunds, and updates the server-owned membership. Test successful purchase through revocation before advertising sales. Never manually convert sandbox rows into live entitlements.
