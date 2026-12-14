-- Separate sandbox subscriptions from live paid feature authorization.
alter table public.money_reboot_memberships
  add column if not exists billing_mode text not null default 'test'
  check (billing_mode in ('test','live'));
comment on column public.money_reboot_memberships.billing_mode is
  'Test Stripe payments cannot grant real paid access. A separately reviewed live integration is required.';

create or replace function public.money_reboot_has_active_plan(required_plan text)
returns boolean language sql stable security invoker
set search_path = ''
as $body$
 select required_plan in ('basic','plus')
    and exists (
      select 1 from public.money_reboot_memberships m
      where m.user_id=(select auth.uid())
        and m.billing_mode='live'
        and m.status='active'
        and m.verified_at is not null
        and m.current_period_end>now()
        and m.stripe_subscription_id is not null
        and m.stripe_customer_id is not null
        and (m.plan='plus' or (required_plan='basic' and m.plan='basic'))
    );
$body$;
revoke all on function public.money_reboot_has_active_plan(text)
  from public,anon,authenticated;
grant execute on function public.money_reboot_has_active_plan(text) to authenticated;
