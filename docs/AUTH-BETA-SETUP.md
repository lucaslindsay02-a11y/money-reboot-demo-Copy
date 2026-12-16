# Money Reboot — Account Beta Setup

## Status

Supabase Auth identity screens are integrated with the static Render demo.
This is an **account beta**, NOT production-ready financial-data storage.
No financial entries are uploaded, synced, or read from Supabase.
The app still stores fictional demo entries in the local browser.

**Website:** https://money-reboot-demo.onrender.com  
**Supabase project:** `abgkkvkcslezrmbqxbht`  
**Auth library:** `@supabase/supabase-js@2.117.1` pinned browser UMD build  
**Client key:** the Supabase publishable key only. NEVER embed a secret/service-role key.

## One required Supabase dashboard configuration

1. Open https://supabase.com/dashboard/project/abgkkvkcslezrmbqxbht/auth/url-configuration
2. Set **Site URL** to exactly `https://money-reboot-demo.onrender.com`.
3. Add **Redirect URL** `https://money-reboot-demo.onrender.com/` (trailing slash).
4. Save these settings.
5. Open https://supabase.com/dashboard/project/abgkkvkcslezrmbqxbht/auth/providers and check the Email provider and **Confirm Email** setting. Email confirmation is recommended.
6. Review Supabase's email send limits and SMTP before inviting more users. Default Supabase email delivery is not necessarily suitable for production.
7. Test signup with an email address you control. Open the confirmation email and verify it returns to the website and establishes a session.
8. Test Log Out, Log In, Forgot Password, the recovery-link callback, and setting a new password.
9. Test refresh/session restoration and mobile Safari/Chrome. Test invalid passwords and unreachable-service messages.

**Why the redirect matters:** Supabase may otherwise use the default Site URL (often localhost for new projects), which breaks email-confirmation and recovery links. The connector used here does not expose project-level URL configuration or email-provider management; these steps need to be completed in the dashboard.

## Security boundaries / remaining launch gates

- Auth accounts are identities only. Do not enter real financial details.
- Browser-local demo data is NOT account-specific; no private cloud sync is enabled.
- Never treat "logged in" as evidence of saved financial information.
- Account deletion, export, consent to cloud migration and robust cross-account authorization tests are still not implemented in the website.
- New financial-data cloud sync remains disconnected until security and privacy testing.
- Before real users are invited: add Terms of Service, Privacy Policy, acceptable email delivery and recovery testing, rate limits/CAPTCHA as appropriate, accessibility QA, and incident/backup plan.
- Avoid embedding production credentials in public GitHub source. The included publishable key is intentionally public and is restricted by Supabase Auth/RLS.

## QA performed

- `auth.js` and the application inline JavaScript parse without syntax errors.
- Mocked, offline identity-flow tests passed **13 of 13 checks**: signup request, exact HTTPS callback URL, confirmation notice, login, account indicator, closing the dialog, logout, forgotten password request, reset callback URL, password update, recovery-session sign-out, return to login, and completion notice.
- Password recovery now ends the recovery session before asking for a fresh login.
- Error messages now explain Supabase's default email sender restrictions and rate limits.
- No real Supabase test users, financial documents or bank connections were created by these mock tests.
- **Actual email delivery and end-to-end Supabase Auth tests are still pending.**
- `tests/browser_smoke.py` includes an account dialog test; full browser execution on the current site is still outstanding.

### Email delivery limitation

Supabase's built-in sender only delivers mail to members of the Supabase organization, and normally allows two emails per hour. For the initial email-confirmation test, use your **own organization-member email**. To let external customers sign up with other email addresses, configure your own verified SMTP service or Send Email hook; don't disable email confirmation as a shortcut.

See https://supabase.com/docs/guides/auth/auth-smtp and https://supabase.com/docs/guides/auth/testing-auth-flows.

Reference: https://supabase.com/docs/guides/auth/redirect-urls

### December 15 account interface

The sign-up and recovery screens now identify that email delivery is restricted to approved beta testers, remove provider-specific raw error details from public feedback, and clear password/confirmation inputs and reveal state when changing modes or dismissing the modal (including Escape). The hosted demo remains anonymous and fictional-data only; no provider settings or production permissions changed. Browser regression checks exercise these local UI behaviors without creating an account or sending email.

### December 16: recovery-session binding
A password reset is now tied to the account ID and session ID received from the SDK's PASSWORD_RECOVERY event. That non-secret binding stays in the originating tab's session storage; the existing cross-tab marker still blocks financial and billing UI. A restored or secondary tab with only the old pending marker cannot update a password. Before the update, the app checks the current session, verifies its explicit access token with Supabase Auth, rechecks the session, and sends the password only to the Auth user endpoint using the captured bearer token. A late response cannot target another account's password or automatically initiate sign-out if the current account/session has changed. No recovery token or password appears in logs or the binding storage. Actual verified-email delivery and reset-link lifecycle are still pending.

Provider-level leaked-password detection is a separate setting, available on Supabase Pro or above; confirm the project plan and owner approval before any paid upgrade. The connected database tools do not expose Auth settings. Do not disable confirmation or switch email policy to bypass the required signup/recovery test.
