-- Serialize across accounts. Never recycle a paid place, even on cancellation.
alter table public.money_reboot_live_catalog
  add column founding_product text check (founding_product ~ '^prod_[a-zA-Z0-9]+$'),
  add column founding_price text check (founding_price ~ '^price_[a-zA-Z0-9]+$'),
  add column founding_ready boolean not null default false,
  add constraint founding_catalog_complete check (not founding_ready or (
    founding_product is not null and founding_price is not null and
    founding_product not in (basic_product,plus_product) and founding_price not in (basic_price,plus_price)));
alter table public.money_reboot_live_checkout
  drop constraint money_reboot_live_checkout_plan_check,
  add constraint money_reboot_live_checkout_plan_check check(plan in ('basic','plus','founding'));
alter table public.money_reboot_memberships add column founding_family boolean not null default false,
  add constraint founding_requires_live_plus check (not founding_family or (billing_mode='live' and plan='plus'));

create table public.money_reboot_founding_slots (
 slot smallint primary key check(slot between 1 and 100),
 user_id uuid unique references auth.users(id) on delete set null,
 attempt uuid not null unique,
 held_at timestamptz not null default clock_timestamp(),
 claimed_at timestamptz
);
alter table public.money_reboot_founding_slots enable row level security;
revoke all on public.money_reboot_founding_slots from public,anon,authenticated,service_role;
grant select,insert,delete on public.money_reboot_founding_slots to service_role;
grant update(claimed_at) on public.money_reboot_founding_slots to service_role;

-- Only after verifying the bound Stripe session is expired and unpaid.
create function public.mr_release_founder(p_attempt uuid,p_session text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare uid uuid;
begin
 select user_id into uid from public.money_reboot_live_checkout
 where attempt=p_attempt and session_id=p_session and subscription_id is null and plan='founding';
 if uid is null then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 delete from public.money_reboot_founding_slots f using public.money_reboot_live_checkout c
 where f.attempt=p_attempt and f.claimed_at is null and c.attempt=f.attempt and c.user_id=uid
   and c.session_id=p_session and c.subscription_id is null and c.plan='founding';
 return found;
end $$;
revoke all on function public.mr_release_founder(uuid,text) from public,anon,authenticated;
grant execute on function public.mr_release_founder(uuid,text) to service_role;

-- Serialize with account closure and both membership writers. The caller verifies
-- expiry or terminal cancellation at Stripe before requesting a replacement.
create or replace function public.money_reboot_live_reserve(p_user uuid,p_plan text,p_version uuid)
returns public.money_reboot_live_checkout language plpgsql security invoker set search_path='' as $$
declare
 c public.money_reboot_live_checkout%rowtype;
 m public.money_reboot_memberships%rowtype;
 slot_id integer;
 tier text := case when p_plan='founding' then 'plus' else p_plan end;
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
 if exists(select 1 from public.money_reboot_founding_slots where user_id=p_user and claimed_at is null) then
   raise exception 'Confirm previous session expiry';
 end if;
 if p_plan='founding' then
   if not exists(select 1 from public.money_reboot_live_catalog where founding_ready and tax_reviewed and terms_reviewed)
     or exists(select 1 from public.money_reboot_founding_slots where user_id=p_user)
     then raise exception 'Offer unavailable'; end if;
   perform pg_advisory_xact_lock(hashtextextended('mr-founding-v1',0));
   select n into slot_id from generate_series(1,100) n
     where not exists(select 1 from public.money_reboot_founding_slots f where f.slot=n)
     order by n limit 1;
   if slot_id is null then raise exception 'All founding places taken or reserved'; end if;
 end if;
 if c.user_id is null then
   -- Fence out sandbox writes before any production checkout URL can be issued.
   insert into public.money_reboot_memberships(user_id,billing_mode,plan,status)
    values(p_user,'live',tier,'inactive');
   insert into public.money_reboot_live_checkout(user_id,plan) values(p_user,p_plan) returning * into c;
 else
   update public.money_reboot_memberships set plan=tier,founding_family=false,status='inactive',verified_at=null,
    current_period_end=null,stripe_subscription_id=null,updated_at=clock_timestamp() where user_id=p_user;
   update public.money_reboot_live_checkout set attempt=gen_random_uuid(),version=gen_random_uuid(),
    subscription_id=null,session_id=null,started_at=now(),plan=p_plan where user_id=p_user returning * into c;
 end if;
 if slot_id is not null then
   insert into public.money_reboot_founding_slots(slot,user_id,attempt) values(slot_id,p_user,c.attempt);
 end if;
 return c;
end $$;

-- All events reconcile the current canonical Stripe objects. A concurrent
-- handler must fetch fresh evidence before it can overwrite a newer decision.
create or replace function public.money_reboot_live_sync(p_user uuid,p_version uuid,p_attempt uuid,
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
 if c.plan='founding' then
   update public.money_reboot_founding_slots set claimed_at=case when p_status='active'
    then coalesce(claimed_at,clock_timestamp()) else claimed_at end
    where user_id=p_user and attempt=c.attempt;
   if not found then raise exception 'Missing founding reservation'; end if;
 end if;
 insert into public.money_reboot_live_receipts(event_id,attempt) values(p_event,c.attempt);
 update public.money_reboot_live_checkout set version=gen_random_uuid(),customer_id=p_customer,
   subscription_id=p_subscription where user_id=p_user;
 update public.money_reboot_memberships set status=p_status,current_period_end=p_end,founding_family=(c.plan='founding'),
   stripe_customer_id=p_customer,stripe_subscription_id=p_subscription,
   verified_at=case when p_status='active' then now() else null end,updated_at=clock_timestamp()
   where user_id=p_user and billing_mode='live' and plan=(case when c.plan='founding' then 'plus' else c.plan end)
    and stripe_customer_id is not distinct from c.customer_id
    and stripe_subscription_id is not distinct from c.subscription_id;
 if not found then raise exception 'Membership mismatch'; end if;
 return true;
end $$;
revoke all on function public.money_reboot_live_reserve(uuid,text,uuid),
 public.money_reboot_live_sync(uuid,uuid,uuid,text,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.money_reboot_live_reserve(uuid,text,uuid),
 public.money_reboot_live_sync(uuid,uuid,uuid,text,text,text,text,text,timestamptz) to service_role;

create or replace function money_reboot_private.workspace_grant()
returns table(tier text,valid_until timestamptz)
language sql stable security invoker set search_path='' as $$
 select case when m.founding_family then 'founding' else m.plan end,m.current_period_end from public.money_reboot_memberships m
 where m.user_id=(select auth.uid()) and m.billing_mode='live'
 and m.verified_at<=now() and public.money_reboot_has_active_plan('basic')
 union all
 select 'beta',t.expires_at from money_reboot_private.workspace_testers t
 where t.user_id=(select auth.uid()) and t.expires_at>now()
 and not exists(select 1 from public.money_reboot_memberships m where m.user_id=t.user_id and m.billing_mode='live')
 union all
 select 'trial',case when s->>'state'='extended' or s->>'checkout_open'='false'
      then now()+interval '60 seconds' else (s->>'ends_at')::timestamptz end
 from (select money_reboot_private.trial_state() s offset 0) x
 where s->>'state' in ('trial','extended')
$$;
