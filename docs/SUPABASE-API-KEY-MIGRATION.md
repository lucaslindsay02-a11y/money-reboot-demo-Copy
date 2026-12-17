# Backend API-key migration — sandbox billing stage
December 16, 2026. Supabase documents independently rotatable publishable and secret API keys; the frontend already uses the publishable key. This change migrates the two active sandbox billing functions to prefer the platform-managed default modern keys. A service secret is sent only as an apikey header; genuine user JWTs remain in the Authorization header for identity and session verification. A present-but-invalid modern key dictionary fails closed instead of using a legacy fallback. The legacy path remains solely for environments where the modern dictionary is absent.

No credentials are copied, generated, logged or committed. No production keys, payment, entitlement or customer data changes. The webhook signature and provider payment verification rules are unchanged.

63 targeted local lifecycle and UI tests pass, including modern/legacy request header verification and malformed dictionary rejection. New-key hosted billing status and webhook verification must pass prior to retiring the legacy configuration. Renewal and bank functions, other private workers and all cached clients must be reviewed separately. Do not disable legacy API keys until every dependency is verified. Rollback by redeploying the prior known-good function sources; do not weaken server-side session, owner or signature checks.

References: https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys and https://supabase.com/docs/guides/functions/secrets .
