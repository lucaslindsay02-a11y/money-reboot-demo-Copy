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
declare changed bigint;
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
    user_id,plan,status,billing_mode,current_period_end,verified_at,updated_at,
    stripe_customer_id,stripe_subscription_id,stripe_last_event_created
 ) values (
    p_user_id,p_plan,p_status,'test',p_period_end,
    case when p_status='active' then now() else null end,
    now(),p_customer_id,p_subscription_id,p_event_timestamp
 )
 on conflict (user_id) do update set
    plan=excluded.plan,status=excluded.status,billing_mode=excluded.billing_mode,
    current_period_end=excluded.current_period_end,
    verified_at=excluded.verified_at,updated_at=now(),
    stripe_customer_id=excluded.stripe_customer_id,
    stripe_subscription_id=excluded.stripe_subscription_id,
    stripe_last_event_created=excluded.stripe_last_event_created
 where public.money_reboot_memberships.billing_mode='test'
   and public.money_reboot_memberships.stripe_last_event_created <= p_event_timestamp
   and (public.money_reboot_memberships.stripe_customer_id is null
        or public.money_reboot_memberships.stripe_customer_id=p_customer_id)
   and (public.money_reboot_memberships.stripe_subscription_id is null
        or public.money_reboot_memberships.stripe_subscription_id=p_subscription_id
        or public.money_reboot_memberships.status<>'active'
        or public.money_reboot_memberships.current_period_end<=now());
 get diagnostics changed = row_count;
 return changed > 0;
end;
$$;
revoke all on function public.money_reboot_apply_stripe_event(text,bigint,uuid,text,text,text,text,timestamptz)
 from public,anon,authenticated;
grant execute on function public.money_reboot_apply_stripe_event(text,bigint,uuid,text,text,text,text,timestamptz)
 to service_role;
