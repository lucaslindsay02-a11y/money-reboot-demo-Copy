-- Synthetic users only. No provider calls. All changes roll back.
begin;
do $test$
declare
 u uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
 s uuid:=gen_random_uuid(); c record; old record;
 suffix text:=replace(u::text,'-',''); customer text:='cus_'||suffix; sub text:='sub_'||suffix;
 sid text:='cs_live_'||suffix; evt text:='evt_'||suffix;
begin
 insert into auth.users(id,email_confirmed_at,is_anonymous) values(u,now(),false),(t,now(),false),(d,now(),false);
 insert into auth.sessions(id,user_id) values(s,u);
 insert into public.money_reboot_memberships(user_id,billing_mode) values(t,'test');
 insert into public.money_reboot_deletion_requests(user_id) values(d);
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated',
  'session_id',s,'exp',floor(extract(epoch from now()))+3600)::text,true);
 set local role authenticated;
 begin
  perform public.money_reboot_live_reserve(u,'basic',null);raise exception 'client reserved';
 exception when insufficient_privilege then null;end;
 begin
  perform public.money_reboot_live_sync(u,s,s,sid,customer,sub,evt,'active',now()+interval '1 day');
  raise exception 'client synced';
 exception when insufficient_privilege then null;end;
 begin
  perform * from public.money_reboot_live_checkout;raise exception 'client read checkout';
 exception when insufficient_privilege then null;end;
 set local role service_role;
 begin
  perform public.money_reboot_live_reserve(t,'basic',null);raise exception 'overwrote sandbox';
 exception when raise_exception then if sqlerrm<>'Checkout state changed' then raise;end if;end;
 begin
  perform public.money_reboot_live_reserve(d,'basic',null);raise exception 'ignored closure';
 exception when raise_exception then if sqlerrm<>'Account closure in progress' then raise;end if;end;
 select * into c from public.money_reboot_live_reserve(u,'basic',null);
 begin
  perform public.money_reboot_live_reserve(u,'plus',null);raise exception 'race';
 exception when raise_exception then if sqlerrm<>'Checkout state changed' then raise;end if;end;
 begin
  update public.money_reboot_live_checkout set session_id='cs_test_wrong' where user_id=u;
  raise exception 'sandbox ID accepted';
 exception when check_violation then null;end;
 update public.money_reboot_live_checkout set session_id=sid where user_id=u;
 set local role authenticated;
 if public.money_reboot_workspace_access(false) is not null then raise exception 'hold unlocked';end if;
 set local role service_role;
 if not public.money_reboot_live_sync(u,c.version,c.attempt,sid,customer,sub,evt,'active',now()+interval '28 days')
 then raise exception 'not paid';end if;
 if public.money_reboot_live_sync(u,c.version,c.attempt,sid,customer,sub,evt,'active',now()+interval '28 days')
 then raise exception 'duplicate replay';end if;
 set local role authenticated;
 if public.money_reboot_workspace_access(false)->>'tier' is distinct from 'basic' then raise exception 'no access';end if;
 set local role service_role;
 begin
  perform public.money_reboot_live_sync(u,c.version,c.attempt,sid,customer,sub,evt||'2','inactive',null);
  raise exception 'stale evidence applied';
 exception when serialization_failure then null;end;
 select * into c from public.money_reboot_live_checkout where user_id=u;
 begin
  perform public.money_reboot_live_sync(u,c.version,c.attempt,sid,customer||'2',sub,evt||'2','inactive',null);
  raise exception 'substituted customer';
 exception when raise_exception then if sqlerrm<>'Invalid live subscription binding' then raise;end if;end;
 perform public.money_reboot_live_sync(u,c.version,c.attempt,sid,customer,sub,evt||'2','past_due',null);
 set local role authenticated;
 if public.money_reboot_workspace_access(false) is not null then raise exception 'past due unlocked';end if;
 set local role service_role;
 select * into c from public.money_reboot_live_checkout where user_id=u;
 perform public.money_reboot_live_sync(u,c.version,c.attempt,sid,customer,sub,evt||'3','canceled',null);
 select * into old from public.money_reboot_live_checkout where user_id=u;
 select * into c from public.money_reboot_live_reserve(u,'plus',old.version);
 if c.customer_id<>customer or c.subscription_id is not null or c.attempt=old.attempt then raise exception 'replacement';end if;
 if public.money_reboot_live_sync(u,old.version,old.attempt,sid,customer,sub,evt||'4','active',now()+interval '28 days')
 then raise exception 'replaced subscription reactivated';end if;
 reset role;
end $test$;
rollback;
select 'PASS live checkout permissions, reservation, lifecycle and replay' as result;
