-- Disposable CI only. Never connect this suite to real Supabase.
\set ON_ERROR_STOP on
do $$ begin
 if has_schema_privilege('authenticated','academy_private','USAGE')
 or has_column_privilege('authenticated','academy_private.learner_slots','progress','UPDATE')
 or has_function_privilege('authenticated','public.academy_list_slots(uuid)','EXECUTE')
 or has_function_privilege('anon','academy_private.can_write_sandbox_progress()','EXECUTE')
 then raise exception 'Staging exposed before approval'; end if;
end $$;
grant usage on schema academy_private to authenticated;
grant select on academy_private.parent_permissions to authenticated;
grant select,delete on academy_private.learner_slots to authenticated;
grant insert(owner_id,slot_number),update(progress) on academy_private.learner_slots to authenticated;
grant execute on all functions in schema academy_private to authenticated;
grant execute on function public.academy_list_slots(uuid),public.academy_create_slot(uuid,smallint),
public.academy_read_slot(uuid,uuid),public.academy_save_slot(uuid,uuid,uuid,jsonb),
public.academy_remove_slot(uuid,uuid,uuid) to authenticated;
-- Synthetic adult A has a current session and an exact matching paid sandbox period.
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000001','session_id','30000000-0000-4000-8000-000000000001','role','authenticated','is_anonymous',false,'exp',extract(epoch from now())::bigint+3600)::text,false);
update academy_private.parent_permissions set approved=true,family_entitled=false where owner_id='00000000-0000-4000-8000-000000000001';
set role authenticated;
do $$ declare owner uuid:='00000000-0000-4000-8000-000000000001'; slot uuid; rev uuid; next_rev uuid; begin
 if not academy_private.can_write_sandbox_progress() then raise exception 'Verified sandbox Family denied'; end if;
 select slot_id,revision into slot,rev from public.academy_create_slot(owner,3::smallint);
 select revision into next_rev from public.academy_save_slot(owner,slot,rev,'{"version":1,"courses":{"money":{"lessons":1,"exam":false,"project":false}}}');
 if next_rev is null or next_rev=rev then raise exception 'Current paid sandbox save denied'; end if;
end $$;
reset role;
-- Helper verifies denied writes and retained privacy controls without creating data.
create function public.fixture_academy_read_only() returns void language plpgsql security invoker as $$
declare owner uuid:='00000000-0000-4000-8000-000000000001'; slot uuid; rev uuid;
begin
 if academy_private.can_write_sandbox_progress() then raise exception 'Ineligible payment/consent passed'; end if;
 select slot_id,revision into slot,rev from public.academy_list_slots(owner) where slot_number=3;
 if slot is null or not exists(select 1 from public.academy_read_slot(owner,slot)) then raise exception 'Privacy read blocked'; end if;
 if exists(select 1 from public.academy_save_slot(owner,slot,rev,'{"version":1,"courses":{"money":{"lessons":2,"exam":false,"project":false}}}')) then raise exception 'Ineligible save accepted'; end if;
 begin perform public.academy_create_slot(owner,4::smallint); raise exception 'Ineligible creation accepted';
 exception when insufficient_privilege then null; end;
end $$;
grant execute on function public.fixture_academy_read_only() to authenticated;
-- A stale synthetic entitlement can never override billing evidence.
update academy_private.parent_permissions set family_entitled=true where owner_id='00000000-0000-4000-8000-000000000001';
update public.money_reboot_family_test_state set eligible=false where user_id='00000000-0000-4000-8000-000000000001';
set role authenticated; select public.fixture_academy_read_only(); reset role;
update public.money_reboot_family_test_state set eligible=true,base_revision=base_revision-interval '1 second' where user_id='00000000-0000-4000-8000-000000000001';
set role authenticated; select public.fixture_academy_read_only(); reset role;
update public.money_reboot_family_test_state f set base_revision=m.updated_at from public.money_reboot_memberships m where f.user_id=m.user_id;
update public.money_reboot_memberships set billing_mode='live' where user_id='00000000-0000-4000-8000-000000000001';
set role authenticated; select public.fixture_academy_read_only(); reset role;
update public.money_reboot_memberships set billing_mode='test',current_period_end=now()-interval '1 day' where user_id='00000000-0000-4000-8000-000000000001';
update public.money_reboot_family_test_state f set current_period_end=m.current_period_end from public.money_reboot_memberships m where f.user_id=m.user_id;
set role authenticated; select public.fixture_academy_read_only(); reset role;
update public.money_reboot_memberships set current_period_end=now()+interval '1 day' where user_id='00000000-0000-4000-8000-000000000001';
update public.money_reboot_family_test_state f set current_period_end=m.current_period_end from public.money_reboot_memberships m where f.user_id=m.user_id;
update academy_private.parent_permissions set approved=false where owner_id='00000000-0000-4000-8000-000000000001';
set role authenticated; select public.fixture_academy_read_only(); reset role;
update academy_private.parent_permissions set approved=true where owner_id='00000000-0000-4000-8000-000000000001';
insert into public.money_reboot_deletion_requests values ('00000000-0000-4000-8000-000000000001','processing');
set role authenticated; select public.fixture_academy_read_only(); reset role;
-- Stale, wrong-owner, or revoked sessions cannot even read/export/delete.
delete from auth.sessions where id='30000000-0000-4000-8000-000000000001';
set role authenticated;
do $$ declare owner uuid:='00000000-0000-4000-8000-000000000001'; begin
 if academy_private.can_write_sandbox_progress() or exists(select 1 from academy_private.learner_slots) then raise exception 'Revoked session accessed Academy'; end if;
 begin perform public.academy_list_slots(owner); raise exception 'Revoked RPC accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into auth.sessions values ('30000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',null);
set role authenticated;
do $$ declare owner uuid:='00000000-0000-4000-8000-000000000001'; slot uuid; rev uuid; begin
 select slot_id,revision into slot,rev from public.academy_list_slots(owner) where slot_number=3;
 if not public.academy_remove_slot(owner,slot,rev) then raise exception 'Closure blocked parent deletion'; end if;
 if exists(select 1 from public.academy_read_slot(owner,slot)) then raise exception 'Deleted slot still visible'; end if;
end $$;
reset role;
select 'Academy current-session and exact sandbox Family billing checks passed' as result;
