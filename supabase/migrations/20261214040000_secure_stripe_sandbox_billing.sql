-- Sandbox Stripe billing scaffolding. No checkout is enabled by this migration.
-- All write APIs are service_role-only; browsers have no access.
create table if not exists public.money_reboot_checkout_reservations (
 user_id uuid primary key references auth.users(id) on delete cascade,
 plan text not null check (plan in ('basic','plus')),
 session_id text unique,
 expires_at timestamptz not null,
 created_at timestamptz not null default now()
);
alter table public.money_reboot_checkout_reservations enable row level security;
revoke all on public.money_reboot_checkout_reservations from public, anon, authenticated;
grant select, insert, update, delete on public.money_reboot_checkout_reservations to service_role;

create table if not exists public.money_reboot_stripe_events (
 event_id text primary key check (event_id ~ '^evt_[A-Za-z0-9]+$'),
 created_at timestamptz not null default now(),
 event_timestamp bigint not null,
 user_id uuid not null references auth.users(id) on delete cascade
);
alter table public.money_reboot_stripe_events enable row level security;
revoke all on public.money_reboot_stripe_events from public, anon, authenticated;
grant select, insert on public.money_reboot_stripe_events to service_role;

alter table public.money_reboot_memberships
 add column if not exists stripe_last_event_created bigint not null default 0;

create or replace function public.money_reboot_reserve_checkout(p_user_id uuid,p_plan text)
returns boolean language plpgsql security invoker set search_path = ''
as $$
begin
 if p_user_id is null or p_plan not in ('basic','plus') then return false; end if;
 if exists (
   select 1 from public.money_reboot_memberships m
   where m.user_id=p_user_id and m.status='active'
    and m.current_period_end>now()
 ) then return false; end if;
 insert into public.money_reboot_checkout_reservations (user_id,plan,session_id,expires_at)
 values (p_user_id,p_plan,null,now()+interval '35 minutes')
 on conflict (user_id) do update
   set plan=excluded.plan, session_id=null, expires_at=excluded.expires_at,
       created_at=now()
   where public.money_reboot_checkout_reservations.expires_at<=now();
 return found;
end;
$$;
revoke all on function public.money_reboot_reserve_checkout(uuid,text)
 from public,anon,authenticated;
grant execute on function public.money_reboot_reserve_checkout(uuid,text) to service_role;

-- Atomic, monotonic, idempotent transition. Trusted Stripe webhooks only.
-- The caller verifies the event signature and re-fetches Stripe subscription data.
create or replace function public.money_reboot_apply_stripe_event(
 p_event_id text,
 p_event_timestamp bigint,
 p_user_id uuid,
 p_plan text,
 p_status text,
 p_customer_id text,
 p_subscription_id text,
 p_period_end timestamptz
) returns boolean language plpgsql security invoker set search_path=''
as $$
declare changed boolean;
begin
 if p_event_id !~ '^evt_[A-Za-z0-9]+$'
    or p_event_timestamp<=0 or p_user_id is null
    or p_plan not in ('basic','plus')
    or p_status not in ('active','past_due','canceled','inactive')
    or p_customer_id !~ '^cus_[A-Za-z0-9]+$'
    or p_subscription_id !~ '^sub_[A-Za-z0-9]+$'
 then raise exception 'Invalid trusted Stripe state'; end if;
 if p_status='active' and (p_period_end is null or p_period_end<=now())
 then raise exception 'Cannot grant expired subscription'; end if;
 insert into public.money_reboot_stripe_events(event_id,event_timestamp,user_id)
 values(p_event_id,p_event_timestamp,p_user_id)
 on conflict (event_id) do nothing;
 if not found then return false; end if;
 insert into public.money_reboot_memberships (
    user_id,plan,status,current_period_end,verified_at,updated_at,
    stripe_customer_id,stripe_subscription_id,stripe_last_event_created
 ) values (
    p_user_id,p_plan,p_status,p_period_end,
    case when p_status='active' then now() else null end,
    now(),p_customer_id,p_subscription_id,p_event_timestamp
 )
 on conflict (user_id) do update set
    plan=excluded.plan,status=excluded.status,
    current_period_end=excluded.current_period_end,
    verified_at=excluded.verified_at,updated_at=now(),
    stripe_customer_id=excluded.stripe_customer_id,
    stripe_subscription_id=excluded.stripe_subscription_id,
    stripe_last_event_created=excluded.stripe_last_event_created
 where public.money_reboot_memberships.stripe_last_event_created <= p_event_timestamp
   and (public.money_reboot_memberships.stripe_customer_id is null
        or public.money_reboot_memberships.stripe_customer_id=p_customer_id)
   and (public.money_reboot_memberships.stripe_subscription_id is null
        or public.money_reboot_memberships.stripe_subscription_id=p_subscription_id
        or public.money_reboot_memberships.status<>'active'
        or public.money_reboot_memberships.current_period_end<=now());
 get diagnostics changed = row_count;
 return changed;
end;
$$;
revoke all on function public.money_reboot_apply_stripe_event(text,bigint,uuid,text,text,text,text,timestamptz)
 from public,anon,authenticated;
grant execute on function public.money_reboot_apply_stripe_event(text,bigint,uuid,text,text,text,text,timestamptz)
 to service_role;
