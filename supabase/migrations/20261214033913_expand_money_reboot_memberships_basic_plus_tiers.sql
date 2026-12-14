-- Money Reboot Basic $9.99 and Plus $14.99 subscriber entitlements.
-- Applied in sandbox/production Supabase project on 2026-12-14.
-- The original Plus-only table contained zero membership rows when renamed.
alter table public.money_reboot_plus_memberships rename to money_reboot_memberships;
alter table public.money_reboot_memberships
  drop constraint if exists money_reboot_plus_memberships_plan_check;
alter table public.money_reboot_memberships
  add constraint money_reboot_memberships_plan_check
  check (plan in ('basic','plus'));

alter table public.money_reboot_memberships
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text;
alter table public.money_reboot_memberships
  add constraint money_reboot_memberships_stripe_customer_unique unique (stripe_customer_id),
  add constraint money_reboot_memberships_stripe_subscription_unique unique (stripe_subscription_id);
alter table public.money_reboot_memberships
  add constraint active_paid_plan_requires_subscription_ids
  check (status <> 'active' or (
    stripe_customer_id is not null and stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'
    and stripe_subscription_id is not null and stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'
    and verified_at is not null and current_period_end is not null
  ));
comment on table public.money_reboot_memberships is
  'Server-managed Basic/Plus paid entitlements. No live billing is active.';
alter policy plus_membership_select_own
  on public.money_reboot_memberships rename to membership_select_own;

create or replace function public.money_reboot_has_active_plan(required_plan text)
returns boolean language sql stable security invoker
set search_path = ''
as $body$
 select required_plan in ('basic','plus')
    and exists(
      select 1 from public.money_reboot_memberships m
       where m.user_id=(select auth.uid())
         and m.status='active'
         and m.verified_at is not null
         and m.current_period_end>now()
         and m.stripe_subscription_id is not null
         and m.stripe_customer_id is not null
         and (m.plan='plus' or (required_plan='basic' and m.plan='basic'))
    );
$body$;
revoke all on function public.money_reboot_has_active_plan(text)
from public, anon, authenticated;
grant execute on function public.money_reboot_has_active_plan(text) to authenticated;

create or replace function public.money_reboot_has_active_plus()
returns boolean language sql stable security invoker
set search_path = ''
as $body$
 select public.money_reboot_has_active_plan('plus');
$body$;
revoke all on function public.money_reboot_has_active_plus()
from public, anon, authenticated;
grant execute on function public.money_reboot_has_active_plus() to authenticated;
