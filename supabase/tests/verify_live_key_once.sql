begin;
do $test$
declare a uuid; expired uuid;
begin
  insert into public.money_reboot_key_check default values returning ticket into a;
  insert into public.money_reboot_key_check(issued_at) values(now()-interval '4 minutes') returning ticket into expired;
  set local role authenticated;
  begin
    perform public.money_reboot_consume_key_check(a);
    raise exception 'consumer not restricted';
  exception when insufficient_privilege then null;end;
  set local role anon;
  begin
    perform ticket from public.money_reboot_key_check;
    raise exception 'ticket leak';
  exception when insufficient_privilege then null;end;
  set local role service_role;
  begin
    insert into public.money_reboot_key_check default values;
    raise exception 'unauthorized issuance';
  exception when insufficient_privilege then null;end;
  if public.money_reboot_consume_key_check(expired) then raise exception 'expired ticket accepted';end if;
  if not public.money_reboot_consume_key_check(a) then raise exception 'ticket refused';end if;
  if public.money_reboot_consume_key_check(a) then raise exception 'replay allowed';end if;
  reset role;
end $test$;
rollback;
select 'OK' as verified;
