# Signup and password reset email readiness — staged
December 16, 2026. Do not enable these templates or solicit external customers until the verified email sender works and the complete Auth lifecycle has passed.

## Implemented
- `supabase/templates/confirmation.html` — subject: **Confirm your Money Reboot email**
- `supabase/templates/recovery.html` — subject: **Reset your Money Reboot password**
- `auth-confirm.html` — first-party, accessible confirmation action page. Opening the email link only loads local assets; it does not consume the token. Explicitly clicking the button navigates to the exact approved Supabase verification endpoint. The nested link lives in a fragment, is removed from the address bar, is not stored or logged by this page, and is never placed in an automatically fetched hyperlink. The page fails closed for unknown hosts, duplicate parameters, unapproved callback paths, unexpected Auth flow types, and malformed links.
- The existing Supabase implicit callback still handles email confirmation and recovery events. No session, password, email delivery, or billing setting is changed by this staged work.
- All templates stay outside the public static build. The public page contains no provider credentials, tracking, or external dependencies. Scanners that actively simulate clicking buttons or corrupt fragments may still invalidate a link; this is mitigation, not a guarantee.

## Activation sequence
1. Confirm ownership of the intended business domain, and verified sender address with a monitored business inbox. Do not use an unverified or invented From/Reply-To. Configure an authorized SMTP provider, SPF/DKIM, and DMARC per provider instructions; disable link tracking/rewrite. Check sending rates, abuse controls, and expected costs before enabling external email. Credentials belong only in provider dashboard settings, never GitHub.
2. After verifying custom-domain HTTPS and deploying the reviewed two-origin confirmation parser, set the Site URL to precisely `https://mymoneyreboot.com` (no trailing slash). Allow only the exact HTTPS `/` and `/index.html` callbacks on `https://mymoneyreboot.com` and the legacy `https://money-reboot-demo.onrender.com` during migration; do not add wildcard hosts or paths. The `www` host redirects to the canonical root. Keep Confirm Email enabled. Do not bypass confirmation to solve SMTP.
3. Deploy the tested confirmation page first; verify a visit without a token safely displays the unavailable message and resources load. Save a secure copy of the current templates before changes. Do not export SMTP credentials.
4. In Supabase Authentication > Email Templates, apply the exact staged subjects and rendered HTML bodies for Confirm signup and Reset password only. Do not change unrelated email templates, email providers, password settings, or redirect allowlists. Verify preview rendering and disable link tracking. Real email delivery and callbacks remain **pending** until authorized.
5. With authorized external test inboxes (no real financial information), request signup and confirm that the message arrives, opening the link does not consume it, clicking confirms the exact account, and the app returns to the expected authenticated state. Sign out, sign in, refresh, and verify account isolation.
6. Independently request recovery for those test accounts. Check resend behavior, expiry and used-link rejection; open the recovery link, verify the recovery-only UI and 15-character minimum for a new password, complete reset and confirm fresh login using the new password. Verify no financial UI access or cross-account data while resetting, and no unintended active session. Check mobile email clients, keyboard activation and common security-scanning mailboxes. Never use real user passwords/tokens for testing logs.
7. If rendering, navigation, recovery or delivering fails, stop customer rollout and restore the saved prior template bodies. Do not disable verification to work around it. Log only aggregate pass/fail, never the link, token, real email address or raw provider error. Keep the demo fictional-data-only until all production gates pass.

## References
- https://supabase.com/docs/guides/auth/auth-email-templates
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/deployment/going-into-prod
