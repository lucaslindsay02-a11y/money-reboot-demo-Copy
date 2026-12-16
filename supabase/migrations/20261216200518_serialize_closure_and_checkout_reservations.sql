-- Serialize closure request creation with the per-account checkout reservation.
-- Existing Stripe sessions are NOT canceled or assumed absent. Operator review
-- must independently reconcile them before any irreversible deletion.
create or replace function money_reboot_private.lock_closure_checkout()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text, 191216));
 return new;
end;
$$;
revoke all on function money_reboot_private.lock_closure_checkout() from public,anon,authenticated;
create trigger mr_closure_checkout_lock before insert on public.money_reboot_deletion_requests
for each row execute function money_reboot_private.lock_closure_checkout();

create or replace function public.money_reboot_reserve_checkout(p_user_id uuid,p_plan text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_user_id is null or p_plan is null or p_plan not in ('basic','plus') then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,191216));
 if exists(select 1 from public.money_reboot_deletion_requests d where d.user_id=p_user_id) then return false; end if;
 if exists(select 1 from public.money_reboot_memberships m where m.user_id=p_user_id and m.status='active' and m.current_period_end>now()) then return false; end if;
 insert into public.money_reboot_checkout_reservations (user_id,plan,session_id,expires_at)
 values (p_user_id,p_plan,null,now()+interval '35 minutes')
 on conflict (user_id) do update set plan=excluded.plan,session_id=null,expires_at=excluded.expires_at,created_at=now()
 where public.money_reboot_checkout_reservations.expires_at<=now();
 return found;
end;
$$;
-- Keep reserve RPC service-only.
revoke all on function public.money_reboot_reserve_checkout(uuid,text) from public,anon,authenticated;
grant execute on function public.money_reboot_reserve_checkout(uuid,text) to service_role;
