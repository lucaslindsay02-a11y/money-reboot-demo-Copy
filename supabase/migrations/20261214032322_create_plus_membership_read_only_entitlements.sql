-- Money Reboot Plus membership foundation. No checkout or automatic enrollment.
-- Trusted server-side billing/webhook process is the only writer.
create table if not exists public.money_reboot_plus_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'plus' check (plan = 'plus'),
  status text not null default 'inactive'
    check (status in ('inactive','active','past_due','canceled')),
  current_period_end timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plus_active_requires_verification check
    (status <> 'active' or (verified_at is not null and current_period_end is not null))
);
comment on table public.money_reboot_plus_memberships is
  'Server-managed subscription entitlements. No payment integration is active. Only active rows with an unexpired paid period are eligible.';
alter table public.money_reboot_plus_memberships enable row level security;
revoke all privileges on table public.money_reboot_plus_memberships from public, anon, authenticated;
grant select on table public.money_reboot_plus_memberships to authenticated;
grant select, insert, update, delete on table public.money_reboot_plus_memberships to service_role;
drop policy if exists plus_membership_select_own on public.money_reboot_plus_memberships;
create policy plus_membership_select_own
on public.money_reboot_plus_memberships
for select to authenticated
using ((select auth.uid()) = user_id);
