-- Disposable database only, after academy_db_security.sql and RPC definitions.
\set ON_ERROR_STOP on
do $$
begin
 if has_function_privilege('authenticated','public.academy_list_slots(uuid)','EXECUTE') or
    has_function_privilege('anon','public.academy_save_slot(uuid,uuid,uuid,jsonb)','EXECUTE') then
  raise exception 'RPC exposed before activation';
 end if;
end $$;
grant execute on function public.academy_list_slots(uuid),public.academy_create_slot(uuid,smallint),
public.academy_read_slot(uuid,uuid),public.academy_save_slot(uuid,uuid,uuid,jsonb),
public.academy_remove_slot(uuid,uuid,uuid) to authenticated;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","is_anonymous":false}',false);
do $$
declare owner uuid := '00000000-0000-4000-8000-000000000001'; new_slot uuid; old_rev uuid; new_rev uuid;
begin
 select slot_id,revision into new_slot,old_rev from public.academy_create_slot(owner,2::smallint);
 if new_slot is null or old_rev is null then raise exception 'Create failed'; end if;
 if (select count(*) from public.academy_list_slots(owner))<>2 then raise exception 'List did not return own slots'; end if;
 if (select count(*) from public.academy_read_slot(owner,new_slot))<>1 then raise exception 'Read failed'; end if;
 select revision into new_rev from public.academy_save_slot(owner,new_slot,old_rev,'{"version":1,"courses":{"money":{"lessons":1,"exam":false,"project":false}}}');
 if new_rev is null or old_rev=new_rev then raise exception 'Save did not advance revision'; end if;
 if exists(select 1 from public.academy_save_slot(owner,new_slot,old_rev,'{"version":1,"courses":{}}')) then raise exception 'Stale write succeeded'; end if;
 begin
   perform public.academy_save_slot(owner,new_slot,new_rev,'{"version":1,"courses":{"money":{"lessons":2,"exam":true,"project":true}}}');
   raise exception 'Multi-checkpoint skip accepted';
 exception when check_violation then null; end;
 begin
   perform public.academy_save_slot(owner,new_slot,new_rev,'{"version":1,"courses":{}}');
   raise exception 'Regression accepted';
 exception when check_violation then null; end;
 begin
   perform public.academy_save_slot(owner,new_slot,new_rev,'{"version":1,"courses":{"money":{"lessons":1,"exam":false,"project":false}}}');
   raise exception 'No-op advanced revision';
 exception when check_violation then null; end;
 if not exists(select 1 from public.academy_read_slot(owner,new_slot) where revision=new_rev) then
   raise exception 'Rejected save changed revision';
 end if;
 select revision into new_rev from public.academy_save_slot(owner,new_slot,new_rev,'{"version":1,"courses":{"money":{"lessons":2,"exam":false,"project":false}}}');
 if new_rev is null then raise exception 'Second lesson rejected'; end if;
 select revision into new_rev from public.academy_save_slot(owner,new_slot,new_rev,'{"version":1,"courses":{"money":{"lessons":2,"exam":true,"project":false}}}');
 if new_rev is null then raise exception 'Exam rejected'; end if;
 select revision into new_rev from public.academy_save_slot(owner,new_slot,new_rev,'{"version":1,"courses":{"money":{"lessons":2,"exam":true,"project":true}}}');
 if new_rev is null then raise exception 'Project rejected'; end if;
 select revision into new_rev from public.academy_save_slot(owner,new_slot,new_rev,'{"version":1,"courses":{"money":{"lessons":2,"exam":true,"project":true},"saving":{"lessons":1,"exam":false,"project":false}}}');
 if new_rev is null then raise exception 'Next course rejected'; end if;
 if public.academy_remove_slot(owner,new_slot,old_rev) then raise exception 'Stale delete succeeded'; end if;
 if not public.academy_remove_slot(owner,new_slot,new_rev) then raise exception 'Current delete failed'; end if;
 if exists(select 1 from public.academy_read_slot(owner,new_slot)) then raise exception 'Deleted slot remains'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","is_anonymous":false}',false);
do $$
declare owner uuid := '00000000-0000-4000-8000-000000000002';
begin
 if exists(select 1 from public.academy_list_slots(owner)) then raise exception 'Cross-account list'; end if;
 begin
   perform public.academy_create_slot(owner,1::smallint);
   raise exception 'Unentitled create succeeded';
 exception when insufficient_privilege then null; end;
end $$;
-- A second, fully entitled account must not receive/write records on a
-- request intended for the first account, even when the second can write.
reset role;
update academy_private.parent_permissions set approved=true,family_entitled=true
 where owner_id='00000000-0000-4000-8000-000000000002';
set role authenticated;
do $$
declare owner uuid := '00000000-0000-4000-8000-000000000002';
 expected_owner uuid := '00000000-0000-4000-8000-000000000001'; own_slot uuid; own_rev uuid;
begin
 select slot_id,revision into own_slot,own_rev from public.academy_create_slot(owner,1::smallint);
 begin perform public.academy_list_slots(expected_owner); raise exception 'Wrong-account list accepted';
 exception when insufficient_privilege then null; end;
 begin perform public.academy_create_slot(expected_owner,2::smallint); raise exception 'Wrong-account create accepted';
 exception when insufficient_privilege then null; end;
 begin perform public.academy_read_slot(expected_owner,own_slot); raise exception 'Wrong-account read accepted';
 exception when insufficient_privilege then null; end;
 begin perform public.academy_save_slot(expected_owner,own_slot,own_rev,'{"version":1,"courses":{"money":{"lessons":1,"exam":false,"project":false}}}'); raise exception 'Wrong-account save accepted';
 exception when insufficient_privilege then null; end;
 begin perform public.academy_remove_slot(expected_owner,own_slot,own_rev); raise exception 'Wrong-account removal accepted';
 exception when insufficient_privilege then null; end;
 begin perform public.academy_list_slots(null); raise exception 'Null owner accepted';
 exception when insufficient_privilege then null; end;
 if (select count(*) from public.academy_list_slots(owner))<>1 or
    not exists(select 1 from public.academy_read_slot(owner,own_slot) where revision=own_rev and progress='{"version":1,"courses":{}}'::jsonb) then
   raise exception 'Wrong-account request changed stored data';
 end if;
 if not public.academy_remove_slot(owner,own_slot,own_rev) then raise exception 'Cleanup failed'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","is_anonymous":true}',false);
do $$ begin
 begin perform public.academy_list_slots('00000000-0000-4000-8000-000000000001');
   raise exception 'Anonymous list succeeded';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{}',false);
do $$ begin
 begin perform public.academy_list_slots('00000000-0000-4000-8000-000000000001');
   raise exception 'Missing identity list succeeded';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Staged parent RPC checks passed' as result;
