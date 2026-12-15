-- Disposable database only, after academy_db_security.sql and RPC definitions.
\set ON_ERROR_STOP on
do $$
begin
 if has_function_privilege('authenticated','public.academy_list_slots()','EXECUTE') or
    has_function_privilege('anon','public.academy_save_slot(uuid,uuid,jsonb)','EXECUTE') then
  raise exception 'RPC exposed before activation';
 end if;
end $$;
grant execute on function public.academy_list_slots(),public.academy_create_slot(smallint),
public.academy_read_slot(uuid),public.academy_save_slot(uuid,uuid,jsonb),
public.academy_remove_slot(uuid,uuid) to authenticated;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","is_anonymous":false}',false);
do $$
declare new_slot uuid; old_rev uuid; new_rev uuid;
begin
 select slot_id,revision into new_slot,old_rev from public.academy_create_slot(2::smallint);
 if new_slot is null or old_rev is null then raise exception 'Create failed'; end if;
 if (select count(*) from public.academy_list_slots())<>2 then raise exception 'List did not return own slots'; end if;
 if (select count(*) from public.academy_read_slot(new_slot))<>1 then raise exception 'Read failed'; end if;
 select revision into new_rev from public.academy_save_slot(new_slot,old_rev,'{"version":1,"courses":{"money":{"lessons":1,"exam":false,"project":false}}}');
 if new_rev is null or old_rev=new_rev then raise exception 'Save did not advance revision'; end if;
 if exists(select 1 from public.academy_save_slot(new_slot,old_rev,'{"version":1,"courses":{}}')) then raise exception 'Stale write succeeded'; end if;
 if public.academy_remove_slot(new_slot,old_rev) then raise exception 'Stale delete succeeded'; end if;
 if not public.academy_remove_slot(new_slot,new_rev) then raise exception 'Current delete failed'; end if;
 if exists(select 1 from public.academy_read_slot(new_slot)) then raise exception 'Deleted slot remains'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","is_anonymous":false}',false);
do $$
begin
 if exists(select 1 from public.academy_list_slots()) then raise exception 'Cross-account list'; end if;
 begin
   perform public.academy_create_slot(1::smallint);
   raise exception 'Unapproved create succeeded';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","is_anonymous":true}',false);
do $$ begin
 if exists(select 1 from public.academy_list_slots()) then raise exception 'Anonymous list succeeded'; end if;
end $$;
reset role;
select 'Staged parent RPC checks passed' as result;
