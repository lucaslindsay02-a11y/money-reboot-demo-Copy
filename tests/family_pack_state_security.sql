-- Disposable PostgreSQL only; follows tests/stripe_webhook_cas_security.sql.
\set ON_ERROR_STOP on
do $$ begin
 if has_table_privilege('authenticated','public.money_reboot_family_test_state','select')
 or has_table_privilege('anon','public.money_reboot_family_test_state','select')
 or has_function_privilege('authenticated','public.money_reboot_apply_family_test_event(text,bigint,uuid,text,text,text,text,timestamptz,timestamptz,boolean)','execute')
 or has_function_privilege('anon','public.money_reboot_apply_family_test_event(text,bigint,uuid,text,text,text,text,timestamptz,timestamptz,boolean)','execute')
 or has_function_privilege('authenticated','public.money_reboot_family_test_eligible(uuid)','execute')
 or has_function_privilege('anon','public.money_reboot_family_test_eligible(uuid)','execute')
 then raise exception 'Family test state exposed to browser'; end if;
end $$;
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001';
 b uuid:='00000000-0000-4000-8000-000000000002';
 rev timestamptz; previous timestamptz; expires timestamptz:=now()+interval '1 day';
begin
 select updated_at into rev from public.money_reboot_memberships where user_id=a;
 if not public.money_reboot_apply_family_test_event('evt_family_paid',200,a,'basic','active','cus_fixture','sub_fixture',expires,rev,true)
 then raise exception 'Verified paired state not stored'; end if;
 if not public.money_reboot_family_test_eligible(a) then raise exception 'Verified paired state missing'; end if;
 previous:=rev;
 select updated_at into rev from public.money_reboot_memberships where user_id=a;
 if public.money_reboot_apply_family_test_event('evt_family_paid',200,a,'basic','inactive','cus_fixture','sub_fixture',expires,rev,false)
 then raise exception 'Duplicate event changed Family'; end if;
 if not public.money_reboot_family_test_eligible(a) then raise exception 'Duplicate revoked paid state'; end if;
 begin
  perform public.money_reboot_apply_family_test_event('evt_family_stale',201,a,'basic','inactive','cus_fixture','sub_fixture',expires,previous,false);
  raise exception 'Stale reconciliation accepted';
 exception when serialization_failure then null; end;
 if exists(select 1 from public.money_reboot_stripe_events where event_id='evt_family_stale')
 then raise exception 'Stale event consumed'; end if;
 if not public.money_reboot_family_test_eligible(a) then raise exception 'Stale event changed state'; end if;
 if not public.money_reboot_apply_family_test_event('evt_family_removed',202,a,'basic','active','cus_fixture','sub_fixture',expires,rev,false)
 then raise exception 'Family removal not recorded'; end if;
 if public.money_reboot_family_test_eligible(a) or not exists(select 1 from public.money_reboot_memberships where user_id=a and status='active')
 then raise exception 'Family removal improperly affected base'; end if;
 select updated_at into rev from public.money_reboot_memberships where user_id=a;
 if not public.money_reboot_apply_family_test_event('evt_family_restored',203,a,'basic','active','cus_fixture','sub_fixture',expires,rev,true)
 then raise exception 'Family restoration failed'; end if;
 select updated_at into rev from public.money_reboot_memberships where user_id=a;
 if not public.money_reboot_apply_stripe_event_cas('evt_old_handler',204,a,'basic','active','cus_fixture','sub_fixture',expires,rev)
 then raise exception 'Base revision not updated'; end if;
 if public.money_reboot_family_test_eligible(a) then raise exception 'Stale Family state granted access'; end if;
 select updated_at into rev from public.money_reboot_memberships where user_id=b;
 if public.money_reboot_apply_family_test_event('evt_family_live',205,b,'plus','active','cus_liveFixture','sub_liveFixture',expires,rev,true)
 then raise exception 'Sandbox state affected live membership'; end if;
 if public.money_reboot_family_test_eligible(b) then raise exception 'Live membership yielded sandbox entitlement'; end if;
 if exists(select 1 from public.money_reboot_family_test_state where user_id=b) then raise exception 'Live Family state created'; end if;
end $$;
reset role;
select 'Staged Family state security passed' as result;
