-- Verified sandbox-only CAS reconciliation RPC; no membership data changes.
-- All writes remain service-role only, and no live membership may be changed.
-- This new RPC must be installed before deploying the matching webhook source.
create function public.money_reboot_apply_stripe_event_cas(
 p_event_id text,p_event_timestamp bigint,p_user_id uuid,p_plan text,
 p_status text,p_customer_id text,p_subscription_id text,p_period_end timestamptz,
 p_expected_updated_at timestamptz
) returns boolean language plpgsql security invoker set search_path=''
as $$
declare current_row public.money_reboot_memberships%rowtype; existing boolean;
begin
 if p_event_id is null or p_event_id !~ '^evt_[A-Za-z0-9]+$'
    or p_event_timestamp is null or p_event_timestamp<=0 or p_user_id is null
    or p_plan is null or p_plan not in ('basic','plus')
    or p_status is null or p_status not in ('active','past_due','canceled','inactive')
    or p_customer_id is null or p_customer_id !~ '^cus_[A-Za-z0-9]+$'
    or p_subscription_id is null or p_subscription_id !~ '^sub_[A-Za-z0-9]+$'
 then raise exception 'Invalid trusted Stripe state'; end if;
 if p_status='active' and (p_period_end is null or p_period_end<=now())
 then raise exception 'Cannot grant expired subscription'; end if;
 -- Serialize even a first-ever membership (there is no row to lock yet).
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,0));
 if exists(select 1 from public.money_reboot_stripe_events where event_id=p_event_id) then return false; end if;
 select * into current_row from public.money_reboot_memberships where user_id=p_user_id for update;
 existing := found;
 if (existing and current_row.updated_at is distinct from p_expected_updated_at)
    or (not existing and p_expected_updated_at is not null) then
   -- No event ledger entry is consumed on a conflicting write.
   raise exception 'Membership changed; re-fetch current Stripe evidence' using errcode='40001';
 end if;
 -- Reject cross-mode/customer writes and retain the existing replacement guard.
 if existing and (current_row.billing_mode<>'test'
    or (current_row.stripe_customer_id is not null and current_row.stripe_customer_id<>p_customer_id)
    or (current_row.stripe_subscription_id is not null and current_row.stripe_subscription_id<>p_subscription_id
       and (current_row.stripe_last_event_created>p_event_timestamp
          or (current_row.status='active' and current_row.current_period_end>now())
          or p_status<>'active'))) then
   return false;
 end if;
 insert into public.money_reboot_stripe_events(event_id,event_timestamp,user_id)
 values(p_event_id,p_event_timestamp,p_user_id) on conflict(event_id) do nothing;
 if not found then return false; end if;
 if existing then
   update public.money_reboot_memberships
   set plan=p_plan,status=p_status,billing_mode='test',current_period_end=p_period_end,
     verified_at=case when p_status='active' then now() else null end,
     updated_at=greatest(clock_timestamp(),current_row.updated_at+interval '1 microsecond'),
     stripe_customer_id=p_customer_id,stripe_subscription_id=p_subscription_id,
     stripe_last_event_created=greatest(current_row.stripe_last_event_created,p_event_timestamp)
   where user_id=p_user_id and updated_at=p_expected_updated_at;
   if not found then raise exception 'Membership changed' using errcode='40001'; end if;
 else
   insert into public.money_reboot_memberships(user_id,plan,status,billing_mode,current_period_end,verified_at,
      updated_at,stripe_customer_id,stripe_subscription_id,stripe_last_event_created)
   values(p_user_id,p_plan,p_status,'test',p_period_end,case when p_status='active' then now() else null end,
      clock_timestamp(),p_customer_id,p_subscription_id,p_event_timestamp)
   on conflict(user_id) do nothing;
   if not found then raise exception 'Membership created concurrently' using errcode='40001'; end if;
 end if;
 return true;
end;
$$;
revoke all on function public.money_reboot_apply_stripe_event_cas(text,bigint,uuid,text,text,text,text,timestamptz,timestamptz)
from public,anon,authenticated;
grant execute on function public.money_reboot_apply_stripe_event_cas(text,bigint,uuid,text,text,text,text,timestamptz,timestamptz)
to service_role;
