-- Live checkout attempts are server-only. The existing membership row remains
-- the single source of paid workspace permissions. No sandbox rows are converted.
create table public.money_reboot_live_checkout (
 user_id uuid primary key references auth.users(id) on delete restrict,
 attempt uuid unique not null default gen_random_uuid(),
 version uuid not null default gen_random_uuid(),
 plan text not null check(plan in ('basic','plus')),
 session_id text unique check(session_id ~ '^cs_live_[a-zA-Z0-9]+$'),
 customer_id text unique check(customer_id ~ '^cus_[a-zA-Z0-9]+$'),
 subscription_id text unique check(subscription_id ~ '^sub_[a-zA-Z0-9]+$'),
 started_at timestamptz not null default now(),
 check(subscription_id is null or (customer_id is not null and session_id is not null))
);
create table public.money_reboot_live_receipts (
 event_id text primary key check(event_id ~ '^evt_[a-zA-Z0-9]+$'),
 attempt uuid not null,
 recorded_at timestamptz not null default now()
);
alter table public.money_reboot_live_checkout enable row level security;
alter table public.money_reboot_live_receipts enable row level security;
revoke all on public.money_reboot_live_checkout,public.money_reboot_live_receipts from public,anon,authenticated,service_role;
grant select,insert,update on public.money_reboot_live_checkout to service_role;
grant select,insert on public.money_reboot_live_receipts to service_role;

-- Serialize with account closure and both membership writers. The caller verifies
-- expiry or terminal cancellation at Stripe before requesting a replacement.
create function public.money_reboot_live_reserve(p_user uuid,p_plan text,p_version uuid)
returns public.money_reboot_live_checkout language plpgsql security invoker set search_path='' as $$
declare
 c public.money_reboot_live_checkout%rowtype;
 m public.money_reboot_memberships%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,191216));
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 if exists(select 1 from public.money_reboot_deletion_requests where user_id=p_user) then
   raise exception 'Account closure in progress';
 end if;
 select * into c from public.money_reboot_live_checkout where user_id=p_user for update;
 select * into m from public.money_reboot_memberships where user_id=p_user for update;
 if c.version is distinct from p_version or (c.user_id is null and m.user_id is not null)
   or (c.user_id is not null and (c.session_id is null or m.billing_mode is distinct from 'live'
    or m.stripe_customer_id is distinct from c.customer_id or m.stripe_subscription_id is distinct from c.subscription_id
    or m.status not in ('inactive','canceled') or (c.subscription_id is not null and m.status<>'canceled')))
 then raise exception 'Checkout state changed'; end if;
 if c.user_id is null then
   -- Fence out sandbox writes before any production checkout URL can be issued.
   insert into public.money_reboot_memberships(user_id,billing_mode,plan,status)
    values(p_user,'live',p_plan,'inactive');
   insert into public.money_reboot_live_checkout(user_id,plan) values(p_user,p_plan) returning * into c;
 else
   update public.money_reboot_memberships set plan=p_plan,status='inactive',verified_at=null,
    current_period_end=null,stripe_subscription_id=null,updated_at=clock_timestamp() where user_id=p_user;
   update public.money_reboot_live_checkout set attempt=gen_random_uuid(),version=gen_random_uuid(),
    subscription_id=null,session_id=null,started_at=now(),plan=p_plan where user_id=p_user returning * into c;
 end if;
 return c;
end $$;

-- All events reconcile the current canonical Stripe objects. A concurrent
-- handler must fetch fresh evidence before it can overwrite a newer decision.
create function public.money_reboot_live_sync(p_user uuid,p_version uuid,p_attempt uuid,
 p_session text,p_customer text,p_subscription text,p_event text,p_status text,p_end timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.money_reboot_live_checkout%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 if exists(select 1 from public.money_reboot_live_receipts where event_id=p_event) then return false; end if;
 select * into strict c from public.money_reboot_live_checkout where user_id=p_user for update;
 if c.attempt is distinct from p_attempt then return false; end if;
 if c.version is distinct from p_version then raise exception 'Reconcile again' using errcode='40001'; end if;
 if c.session_id is null or c.session_id is distinct from p_session or p_customer is null or p_subscription is null
  or (c.customer_id is not null and c.customer_id<>p_customer)
  or (c.subscription_id is not null and c.subscription_id<>p_subscription)
  or p_status is null or p_status not in ('active','past_due','inactive','canceled')
  or (p_status='active' and (p_end is null or not isfinite(p_end) or p_end<=now() or p_end>now()+interval '32 days'))
 then raise exception 'Invalid live subscription binding'; end if;
 insert into public.money_reboot_live_receipts(event_id,attempt) values(p_event,c.attempt);
 update public.money_reboot_live_checkout set version=gen_random_uuid(),customer_id=p_customer,
   subscription_id=p_subscription where user_id=p_user;
 update public.money_reboot_memberships set status=p_status,current_period_end=p_end,
   stripe_customer_id=p_customer,stripe_subscription_id=p_subscription,
   verified_at=case when p_status='active' then now() else null end,updated_at=clock_timestamp()
   where user_id=p_user and billing_mode='live' and plan=c.plan
    and stripe_customer_id is not distinct from c.customer_id
    and stripe_subscription_id is not distinct from c.subscription_id;
 if not found then raise exception 'Membership mismatch'; end if;
 return true;
end $$;
revoke all on function public.money_reboot_live_reserve(uuid,text,uuid),
 public.money_reboot_live_sync(uuid,uuid,uuid,text,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.money_reboot_live_reserve(uuid,text,uuid),
 public.money_reboot_live_sync(uuid,uuid,uuid,text,text,text,text,text,timestamptz) to service_role;
