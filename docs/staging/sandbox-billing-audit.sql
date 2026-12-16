-- Read-only, sandbox-only diagnostic input; run using authorized operator access.
-- This selects identifiers solely to match billing records. Never log or commit results.
select jsonb_build_object(
 'complete', true,
 'checked_at', statement_timestamp(),
 'live_membership_count',(select count(*) from public.money_reboot_memberships where billing_mode='live'),
 'memberships',(select coalesce(jsonb_agg(jsonb_build_object(
  'user_id',user_id,'plan',plan,'status',status,'billing_mode',billing_mode,
  'stripe_customer_id',stripe_customer_id,'stripe_subscription_id',stripe_subscription_id,
  'current_period_end',current_period_end,'verified_at',verified_at,'updated_at',updated_at
  )),'[]'::jsonb) from public.money_reboot_memberships where billing_mode='test'),
 'family',(select coalesce(jsonb_agg(jsonb_build_object(
  'user_id',user_id,'stripe_subscription_id',stripe_subscription_id,'base_revision',base_revision,
  'eligible',eligible,'current_period_end',current_period_end
  )),'[]'::jsonb) from public.money_reboot_family_test_state),
 'reservations',(select coalesce(jsonb_agg(jsonb_build_object(
  'has_session',session_id is not null,'created_at',created_at,'expires_at',expires_at
  )),'[]'::jsonb) from public.money_reboot_checkout_reservations)
) as db;
