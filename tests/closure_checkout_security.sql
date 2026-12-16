-- Disposable fixtures only. Existing pending requests prevent reservation.
begin;
do $$
declare u uuid:='00000000-0000-4000-8000-000000000001';
begin
 if not exists(select 1 from public.money_reboot_deletion_requests where user_id=u) then raise exception 'fixture request missing'; end if;
 if public.money_reboot_reserve_checkout(u,'basic') then raise exception 'closure allowed new reserve'; end if;
 delete from public.money_reboot_deletion_requests where user_id=u;
 delete from public.money_reboot_checkout_reservations where user_id=u;
 update public.money_reboot_memberships set status='inactive' where user_id=u;
 if not public.money_reboot_reserve_checkout(u,'basic') then raise exception 'withdrawn request blocks otherwise eligible reserve'; end if;
 insert into public.money_reboot_deletion_requests(user_id,status) values(u,'pending');
 if public.money_reboot_reserve_checkout(u,'plus') then raise exception 'new pending request allowed reserve'; end if;
 if not exists(select 1 from public.money_reboot_checkout_reservations where user_id=u) then raise exception 'existing checkout hold erased'; end if;
 if has_function_privilege('authenticated','public.money_reboot_reserve_checkout(uuid,text)','execute') then raise exception 'client reserve exposed'; end if;
end $$;
rollback;
