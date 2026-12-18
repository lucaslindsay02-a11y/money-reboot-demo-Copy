# Workspace access

The public tour and waitlist remain free. The app.html sign-in route requires a current Supabase session and a server-verified active live Basic or Plus entitlement. The database checks the period end on every document operation. The browser renews access every 40 seconds with a maximum 60-second lifetime, shortened by JWT or plan expiry. A declined check locks the workspace. Account closure requests remain available separately.

The beta.html route uses an expiring private tester list maintained by an administrator. Signing up, confirming an email, joining the waitlist or purchasing a sandbox subscription cannot add a tester. A live membership row takes precedence over a tester grant even if the subscription later expires. Keep canceled memberships as records. No test allowance converts to paid access. The initial four grants expire at 2027-01-17 06:00 UTC. The beta and paid routes share the owner's saved plan.

## Manual membership and the practice beta

The paid route starts with an empty account plan. It does not read or write the browser demo ledger, start practice checking, accept an upload from the demo, or connect a financial institution. The customer selects Create my plan and saves each draft with Save to Cloud. A failed load must leave editing unavailable. Never fall back to saving account entries on a shared device.

The private beta remains fictional. Its sample purchases and local demo are separate from member plans. An existing test plan must be reviewed before switching its owner to paid access. Never copy practice entries into a paid plan automatically. A plan containing sample checking is rejected by the member editor.

Automatic imports and review of bank transactions are planned for Plus. Neither live plan currently has bank access. Keep real bank linking off. A future service will need to verify a current live Plus subscription on the server before allowing any bank operation. A UI selection alone cannot grant access.

After expiration or cancellation the editor and stored plan are inaccessible. Signed-in account holders can still request account closure or withdraw a pending request. Requests require identity and retention review. Account deletion and cancellation of recurring billing are separate operations.

## Releasing editor changes

1. Apply the workspace migration once. The private schema must remain outside the exposed API schemas. Run supabase/tests/workspace_access.sql as a rollback-only regression.
2. Run `node scripts/workspace-release.mjs --sql` from the trusted release commit and run its generated SQL in the target database before deploying the static build. This is an idempotent insert of the editor markup and bootstrap script. Never publish the generated SQL, .editor-fixture or raw template as a site asset.
3. Build with `node scripts/build-public-site.mjs`. Check that the digest in dist/app.html and dist/beta.html exists in money_reboot_private.workspace_releases. Retain the previous version through rollback. Test the public pages, both access routes and account recovery.
4. Deploy dist only. The editor fetches a release by digest on first authorization and checks it in the browser. Missing or altered releases fail closed. This controls access to the hosted service. Client code and public repository history cannot be treated as confidential or copy protected.

## Billing boundary

The original billing and webhook functions remain sandbox only. The separate live service is staged with sales disabled. See [the production checklist](LIVE-BILLING.md) for merchant configuration, verification, rollout and rollback. Never convert a test membership to a live entitlement.
