-- STAGED ONLY: disposable fixture, not a Supabase migration. No real access.
-- Apply only after the existing sandbox CAS RPC is installed.
create table public.money_reboot_family_test_state (
 user_id uuid primary key references public.money_reboot_memberships(user_id) on delete cascade,
 stripe_subscription_id text not null check(stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
 base_revision timestamptz not null,
 eligible boolean not null,
 current_period_end timestamptz,
 check(not eligible or current_period_end is not null)
);
alter table public.money_reboot_family_test_state enable row level security;
revoke all on public.money_reboot_family_test_state from public,anon,authenticated;
grant select,insert,update on public.money_reboot_family_test_state to service_role;

-- Existing CAS and its event ledger remain the single mutation fence. If
-- either base or Family update fails, the whole transaction rolls back.
create function public.money_reboot_apply_family_test_event(
 p_event_id text,p_event_timestamp bigint,p_user_id uuid,p_plan text,
 p_status text,p_customer_id text,p_subscription_id text,p_period_end timestamptz,
 p_expected_updated_at timestamptz,p_family_eligible boolean
) returns boolean language plpgsql security invoker set search_path=''
as $$
declare rev timestamptz;
begin
 if p_family_eligible is null or (p_family_eligible and
   (p_status is distinct from 'active' or p_period_end is null or p_period_end<=now()))
 then raise exception 'Family requires a verified active base paid period'; end if;
 if not public.money_reboot_apply_stripe_event_cas(p_event_id,p_event_timestamp,p_user_id,p_plan,
   p_status,p_customer_id,p_subscription_id,p_period_end,p_expected_updated_at)
 then return false; end if;
 select updated_at into strict rev from public.money_reboot_memberships where user_id=p_user_id;
 insert into public.money_reboot_family_test_state(user_id,stripe_subscription_id,base_revision,eligible,current_period_end)
 values(p_user_id,p_subscription_id,rev,p_family_eligible,p_period_end)
 on conflict(user_id) do update set stripe_subscription_id=excluded.stripe_subscription_id,
 base_revision=excluded.base_revision,eligible=excluded.eligible,current_period_end=excluded.current_period_end;
 return true;
end;
$$;
revoke all on function public.money_reboot_apply_family_test_event(text,bigint,uuid,text,text,text,text,timestamptz,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.money_reboot_apply_family_test_event(text,bigint,uuid,text,text,text,text,timestamptz,timestamptz,boolean) to service_role;

-- Backend-only sandbox signal. Old base-only webhook updates invalidate the
-- Family revision automatically; even a stored eligible row cannot confer
-- access against a different or expired base revision. No live entitlement.
create function public.money_reboot_family_test_eligible(p_user_id uuid)
returns boolean language sql stable security invoker set search_path=''
as $$
 select exists(
  select 1 from public.money_reboot_family_test_state f
  join public.money_reboot_memberships m on m.user_id=f.user_id
  where f.user_id=p_user_id and f.eligible
   and m.billing_mode='test' and m.status='active' and m.verified_at is not null
   and m.stripe_subscription_id=f.stripe_subscription_id
   and m.updated_at=f.base_revision
   and m.current_period_end=f.current_period_end and m.current_period_end>now()
 );
$$;
revoke all on function public.money_reboot_family_test_eligible(uuid) from public,anon,authenticated;
grant execute on function public.money_reboot_family_test_eligible(uuid) to service_role;
