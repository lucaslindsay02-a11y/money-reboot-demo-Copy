-- Operator-only, read-only aggregate snapshot. Run with a trusted DB operator
-- who can inspect all referenced tables, never an API/browser user.
-- This reports dependencies, NOT eligibility or authority to erase accounts.
-- Counts can overlap. Any missing relation/privilege must fail the entire query.
-- No output includes owner IDs, provider identifiers, tokens, records or payloads.
with dependencies as (
 select d.status,
   exists(select 1 from auth.sessions s where s.user_id=d.user_id) as has_session,
   exists(select 1 from public.money_reboot_documents x where x.user_id=d.user_id) as has_plan,
   exists(select 1 from public.money_reboot_memberships x where x.user_id=d.user_id) as has_membership,
   exists(select 1 from public.money_reboot_checkout_reservations x where x.user_id=d.user_id) as has_checkout,
   exists(select 1 from public.money_reboot_stripe_events x where x.user_id=d.user_id) as has_stripe_events,
   exists(select 1 from public.money_reboot_family_test_state x where x.user_id=d.user_id) as has_family_state,
   exists(select 1 from money_reboot_private.renewal_change_claims x where x.user_id=d.user_id) as has_renewal_claim,
   exists(select 1 from money_reboot_private.renewal_quotes x where x.user_id=d.user_id) as has_renewal_quote,
   exists(select 1 from money_reboot_private.renewal_worker_allowlist x where x.user_id=d.user_id) as has_renewal_allowlist,
   exists(select 1 from bank_sandbox_private.connections x where x.owner_id=d.user_id) as has_bank_connection,
   exists(select 1 from bank_sandbox_private.link_intents x where x.owner_id=d.user_id) as has_bank_intent,
   exists(select 1 from bank_sandbox_private.transactions x where x.owner_id=d.user_id) as has_bank_rows,
   exists(select 1 from bank_sandbox_private.disconnect_receipts x where x.owner_id=d.user_id) as has_bank_receipts,
   exists(select 1 from bank_sandbox_private.allowed_owners x where x.owner_id=d.user_id) as has_bank_allowlist,
   (exists(select 1 from storage.objects x where x.owner_id=d.user_id::text or x.owner=d.user_id)
    or exists(select 1 from storage.buckets x where x.owner_id=d.user_id::text or x.owner=d.user_id)
    or exists(select 1 from storage.s3_multipart_uploads x where x.owner_id=d.user_id::text)
    or exists(select 1 from storage.s3_multipart_uploads_parts x where x.owner_id=d.user_id::text)) as has_storage
 from public.money_reboot_deletion_requests d
)
select jsonb_build_object(
 'request_count',count(*),
 'pending',count(*) filter(where status='pending'),
 'processing',count(*) filter(where status='processing'),
 'unknown_status',count(*) filter(where status not in ('pending','processing') or status is null),
 'has_session',count(*) filter(where has_session),
 'has_plan',count(*) filter(where has_plan),
 'has_membership',count(*) filter(where has_membership),
 'has_checkout',count(*) filter(where has_checkout),
 'has_stripe_events',count(*) filter(where has_stripe_events),
 'has_family_state',count(*) filter(where has_family_state),
 'has_renewal_claim',count(*) filter(where has_renewal_claim),
 'has_renewal_quote',count(*) filter(where has_renewal_quote),
 'has_renewal_allowlist',count(*) filter(where has_renewal_allowlist),
 'has_bank_connection',count(*) filter(where has_bank_connection),
 'has_bank_intent',count(*) filter(where has_bank_intent),
 'has_bank_rows',count(*) filter(where has_bank_rows),
 'has_bank_receipts',count(*) filter(where has_bank_receipts),
 'has_bank_allowlist',count(*) filter(where has_bank_allowlist),
 'has_storage',count(*) filter(where has_storage),
 'has_restrict_dependency',count(*) filter(where has_renewal_claim or has_renewal_allowlist or has_bank_connection or has_bank_intent),
 'automatic_erasure_permitted',false,
 'provider_state_verified',false
) as closure_triage
from dependencies;
