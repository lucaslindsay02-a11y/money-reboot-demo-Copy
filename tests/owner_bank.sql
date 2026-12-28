-- Disposable fixture only. No real secrets, scheduling or network.
begin;
do $$begin if current_database()<>'money_reboot_trial_fixture' then raise exception 'test database only';end if;end$$;
do $test$
declare
 u uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); h uuid;
 c text:='v1.'||repeat('x',16)||'.'||repeat('y',45); receipt text;
begin
 insert into auth.users(id,email,email_confirmed_at,is_anonymous) values(u,'pilot@example.invalid',now(),false),(other,'other@example.invalid',now(),false);
 insert into auth.sessions(id,user_id) values(s,u),(b,other);
 set local role authenticated;
 begin
  perform public.money_reboot_owner_bank('status',u,s,null,'owner-us-1');
  raise exception 'client may read RPC';
 exception when insufficient_privilege then null;end;
 reset role;
 if has_function_privilege('anon','public.money_reboot_owner_bank(text,uuid,uuid,uuid,text)','EXECUTE') or
 has_table_privilege('service_role','mr_bank_private.session','SELECT') or
 has_function_privilege('service_role','mr_bank_private.kick(boolean)','EXECUTE') then raise exception 'incorrect ACL';end if;
 if mr_bank_private.dispatch('reserve',u,s,null,'owner-us-1') is not null then raise exception 'open at install';end if;
 update mr_bank_private.control set enabled=true,operator_id=u,email_hash=sha256(convert_to('pilot@example.invalid','UTF8')),
  available_until=now()+interval '7 days',worker_due=now()+interval '90 seconds',worker_hash=sha256(convert_to('test','UTF8'));
 if mr_bank_private.dispatch('reserve',u,s,null,'owner-us-1') is not null then raise exception 'runner not ready'; end if;
 if mr_bank_private.dispatch('worker',null,null,null,'wrong') is not null or
   mr_bank_private.dispatch('worker',null,null,null,'test') is null or
   mr_bank_private.dispatch('worker',null,null,null,'test') is not null then raise exception 'ticket';end if;
 set local role service_role;
 if public.money_reboot_owner_bank('status',u,s,null,'owner-us-1')->>'phase' is distinct from 'ready'
   or public.money_reboot_owner_bank('status',other,b,null,'owner-us-1') is not null or
   public.money_reboot_owner_bank('reserve',u,b,null,'owner-us-1') is not null or
   public.money_reboot_owner_bank('reserve',u,s,null,'expired') is not null then raise exception 'eligibility';end if;
 h:=(public.money_reboot_owner_bank('reserve',u,s,null,'owner-us-1')->>'intent')::uuid;
 if h is null or public.money_reboot_owner_bank('link',u,s,h,c) is null or
 public.money_reboot_owner_bank('poll',u,b,h,null) is not null or
 public.money_reboot_owner_bank('exchange',u,s,h,null) is null or
 public.money_reboot_owner_bank('exchange',u,s,h,null) is not null or
 public.money_reboot_owner_bank('store',u,s,h,c) is null or
 public.money_reboot_owner_bank('preview',u,s,h,null)->>'sealed' is distinct from c or
 public.money_reboot_owner_bank('preview',u,s,h,null)->>'slow' is distinct from 'true'
 then raise exception 'transition';end if;
 reset role;
 update auth.users set email='new@example.invalid' where id=u;
 if mr_bank_private.dispatch('read',u,s,h,null) is not null then raise exception 'email changed';end if;
 update auth.users set email='pilot@example.invalid' where id=u;
 insert into public.money_reboot_deletion_requests(user_id) values(u);
 if mr_bank_private.dispatch('read',u,s,h,null) is not null or
 jsonb_array_length(mr_bank_private.dispatch('due',null,null,null,null))<>1 then raise exception 'closure';end if;
 delete from public.money_reboot_deletion_requests where user_id=u;
 update mr_bank_private.session set valid_until=now()-interval '1 second';
 if mr_bank_private.dispatch('read',u,s,h,null) is not null then raise exception 'expired'; end if;
 receipt:=mr_bank_private.dispatch('expire',u,null,h,null)->>'receipt';
 if receipt is null or mr_bank_private.dispatch('disconnect',u,s,h,null) is not null or
 mr_bank_private.dispatch('removed',u,null,h,'bad') is not null or
 mr_bank_private.dispatch('removed',u,null,h,receipt) is null or
 mr_bank_private.dispatch('reserve',u,s,null,'owner-us-1') is not null then raise exception 'removal';end if;
end $test$;
rollback;
