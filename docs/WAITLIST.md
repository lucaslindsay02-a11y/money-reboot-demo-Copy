# Early access waitlist

Use https://mymoneyreboot.com/waitlist.html?utm_source=instagram or replace instagram with facebook. The landing page and payday checklist preserve these source tags when linking to early access. Other tagged sources become other. Untagged visits default to direct. Counts measure confirmed signups only.

## Activation

The static page checks money-reboot-waitlist. The function requires a dedicated WAITLIST_RESEND_API_KEY with sending access on notify.mymoneyreboot.com in Supabase Edge Function Secrets. Never put a key in Git or the static site. Supabase Auth SMTP configuration stays separate. With no key the page offers the checklist and preview only.

The first readiness check for a new key sends a probe to the Resend test sink delivered@resend.dev. Only a successful provider response with a message ID enables the form. Failed probes have a 15-minute cooldown. Removing the key pauses new signups and leaves confirmation and deletion available. A probe shows provider acceptance only. Before promoting the link, verify inbox placement and links using a controlled test address. Keep click tracking off for private links. Test sign-up, confirmation, repeated confirmation and removal. Confirm only the expected aggregate counts change. No real subscriber is needed for the rollback test in supabase/tests/waitlist.sql.

## Operations

The initial email combines the welcome, confirmation request, free printable guide and deletion link. Only clicking the explicit confirm button within 24 hours subscribes the recipient. Confirmation records the launch-v1 notice, source and timestamps. Each sender can request a fresh link after ten minutes, up to three times per rolling day per address. Additional limits are eight requests per network identifier per hour and 70 total per rolling day to leave capacity for account mail. Monitor provider usage separately. The request log stores hashes and is pruned on the next database operation after 24 hours.

The service role key is used to derive the link encryption key. Rotating it invalidates prior email links. Request a new link with the same address to manage an existing entry. The unsubscribe action deletes only the waitlist row and revokes outstanding confirmation requests. No auth accounts or billing records are touched.

Use this query in Supabase SQL Editor. Do not publish or copy the address list.

```sql
select source, count(*) as confirmed
from public.mr_waitlist group by source order by confirmed desc;
```

The only later communication covered by this consent is one early access announcement. No broadcast is scheduled. Before that mailing, get owner approval, check current suppression and consent, provide a fresh working unsubscribe link and comply with applicable sender requirements. Delete those waitlist records after the announcement as promised.
