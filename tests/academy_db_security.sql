-- Run only after academy_db_fixture.sql and the staging schema in a disposable DB.
\set ON_ERROR_STOP on
do $$
begin
 if has_schema_privilege('anon','academy_private','USAGE') or
    has_schema_privilege('authenticated','academy_private','USAGE') or
    has_table_privilege('authenticated','academy_private.learner_slots','SELECT') then
   raise exception 'Unexpected direct access to private schema';
 end if;
 if not academy_private.valid_progress('{"version":1,"courses":{"money":{"lessons":2,"exam":true,"project":true}}}') then raise exception 'Valid progress rejected'; end if;
 if academy_private.valid_progress('{"version":1,"courses":{"money":{"lessons":1,"exam":true,"project":false}}}')
 or academy_private.valid_progress('{"version":1,"courses":{"unknown":{"lessons":1,"exam":false,"project":false}}}')
 or academy_private.valid_progress('{"version":1,"courses":{"money":{"lessons":1,"exam":false,"project":true}}}')
 or academy_private.valid_progress('{"version":1,"courses":{"money":{"lessons":0.5,"exam":false,"project":false}}}')
 or academy_private.valid_progress('{"version":1,"courses":{},"email":"fictional@example.invalid"}')
 or academy_private.valid_progress('{"version":2,"courses":{}}')
 or academy_private.valid_progress('{"version":1,"courses":{"banking":{"lessons":2,"exam":true,"project":true}}}')
 or academy_private.valid_progress('{"version":1,"courses":{"money":{"lessons":2,"exam":true,"project":false},"saving":{"lessons":1,"exam":false,"project":false}}}')
 then raise exception 'Invalid progress accepted'; end if;
end $$;

insert into academy_private.parent_permissions values
 ('00000000-0000-4000-8000-000000000001',true,true),
 ('00000000-0000-4000-8000-000000000002',false,true);
insert into academy_private.learner_slots(slot_id,owner_id,slot_number,revision) values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',1,'20000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002',1,'20000000-0000-4000-8000-000000000002');

-- Test-only grants exercise RLS through a non-superuser role. The actual
-- staging schema has no client grants and this fixture never ships to production.
grant usage on schema academy_private to authenticated;
grant select on academy_private.parent_permissions to authenticated;
grant select,delete on academy_private.learner_slots to authenticated;
grant insert(owner_id,slot_number) on academy_private.learner_slots to authenticated;
grant update(progress) on academy_private.learner_slots to authenticated;
grant execute on all functions in schema academy_private to authenticated;

set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","is_anonymous":false}',false);
do $$
declare next_revision uuid; result_count integer;
begin
 if (select count(*) from academy_private.learner_slots) <> 1 then raise exception 'Owner read isolation failed'; end if;
 if exists(select 1 from academy_private.learner_slots where slot_id='10000000-0000-4000-8000-000000000002') then raise exception 'Cross-account read'; end if;
 select revision into next_revision from academy_private.save_progress('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','{"version":1,"courses":{"money":{"lessons":1,"exam":false,"project":false}}}');
 if next_revision is null or next_revision='20000000-0000-4000-8000-000000000001' then raise exception 'Save did not advance revision'; end if;
 select count(*) into result_count from academy_private.save_progress('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','{"version":1,"courses":{}}');
 if result_count<>0 then raise exception 'Stale save overwrote progress'; end if;
 if academy_private.remove_progress('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001') then raise exception 'Stale delete accepted'; end if;
 select count(*) into result_count from academy_private.save_progress('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','{"version":1,"courses":{}}');
 if result_count<>0 or academy_private.remove_progress('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002') then raise exception 'Cross-account write/delete'; end if;
 begin
   perform academy_private.save_progress('10000000-0000-4000-8000-000000000001',next_revision,'{"version":1,"courses":{"money":{"lessons":3,"exam":false,"project":false}}}');
   raise exception 'Invalid payload write succeeded';
 exception when check_violation then null; end;
 begin
   update academy_private.learner_slots set owner_id='00000000-0000-4000-8000-000000000002' where slot_id='10000000-0000-4000-8000-000000000001';
   raise exception 'Owner reassignment succeeded';
 exception when insufficient_privilege then null; end;
 begin
   update academy_private.learner_slots set progress='{"version":1,"courses":{"money":{"lessons":2,"exam":true,"project":true}}}' where slot_id='10000000-0000-4000-8000-000000000001';
   raise exception 'Direct multi-step write succeeded';
 exception when check_violation then null; end;
 begin
   update academy_private.learner_slots set revision=gen_random_uuid();
   raise exception 'Direct revision spoofing succeeded';
 exception when insufficient_privilege then null; end;
 if not academy_private.remove_progress('10000000-0000-4000-8000-000000000001',next_revision) then raise exception 'Current-revision delete failed'; end if;
 if exists(select 1 from academy_private.learner_slots) then raise exception 'Deleted slot remains visible'; end if;
 select count(*) into result_count from academy_private.save_progress('10000000-0000-4000-8000-000000000001',next_revision,'{"version":1,"courses":{}}');
 if result_count<>0 then raise exception 'Deleted slot resurrected'; end if;
end $$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","is_anonymous":false}',false);
do $$
begin
 if (select count(*) from academy_private.learner_slots)<>1 then raise exception 'Export after consent withdrawal failed'; end if;
 if exists(select 1 from academy_private.save_progress('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','{"version":1,"courses":{}}')) then raise exception 'Unapproved save succeeded'; end if;
 begin
   insert into academy_private.learner_slots(owner_id,slot_number) values ('00000000-0000-4000-8000-000000000002',2);
   raise exception 'Unapproved slot creation succeeded';
 exception when insufficient_privilege then null; end;
 if not academy_private.remove_progress('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002') then raise exception 'Deletion after consent withdrawal failed'; end if;
end $$;
reset role;
-- Consent alone is insufficient when the Family Pack is not entitled.
update academy_private.parent_permissions set approved=true,family_entitled=false
 where owner_id='00000000-0000-4000-8000-000000000002';
insert into academy_private.learner_slots(slot_id,owner_id,slot_number,revision) values
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002',1,'20000000-0000-4000-8000-000000000002');
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","is_anonymous":false}',false);
do $$
begin
 if (select count(*) from academy_private.learner_slots)<>1 then raise exception 'Export after membership lapse failed'; end if;
 if exists(select 1 from academy_private.save_progress('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','{"version":1,"courses":{}}')) then raise exception 'Unentitled save succeeded'; end if;
 begin
   insert into academy_private.learner_slots(owner_id,slot_number) values ('00000000-0000-4000-8000-000000000002',2);
   raise exception 'Unentitled slot creation succeeded';
 exception when insufficient_privilege then null; end;
 begin
   update academy_private.parent_permissions set family_entitled=true;
   raise exception 'Self-granted entitlement';
 exception when insufficient_privilege then null; end;
 if not academy_private.remove_progress('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002') then raise exception 'Deletion after membership lapse failed'; end if;
end $$;
reset role;
insert into academy_private.learner_slots(owner_id,slot_number) values ('00000000-0000-4000-8000-000000000001',1);
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","is_anonymous":true}',false);
do $$
begin
 if exists(select 1 from academy_private.learner_slots) then raise exception 'Anonymous authenticated user could read'; end if;
end $$;
select set_config('request.jwt.claims','{}',false);
do $$
begin
 if exists(select 1 from academy_private.learner_slots) then raise exception 'Missing identity could read'; end if;
end $$;
reset role;
select 'Academy database isolation and revision checks passed' as result;
