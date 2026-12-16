-- STAGING ONLY. Never apply to live or grant runtime learner access.
-- Depends on the already deployed Money Reboot session and sandbox billing
-- contracts, plus the staged Academy schema/RPCs. Sandbox is not live entitlement.
begin;
-- The function returns only a self-scoped boolean, never billing records.
create function academy_private.can_write_sandbox_progress()
returns boolean language sql stable security definer set search_path = ''
as $$
 select coalesce(
   money_reboot_private.has_current_session()
   and exists(select 1 from academy_private.parent_permissions p
              where p.owner_id=auth.uid() and p.approved)
   and public.money_reboot_family_test_eligible(auth.uid())
   and not exists(select 1 from public.money_reboot_deletion_requests d
                  where d.user_id=auth.uid() and d.status in ('pending','processing')),false);
$$;
revoke all on function academy_private.can_write_sandbox_progress() from public,anon,authenticated;
-- Existing owner predicates remain; restrictive policies add session freshness
-- for every operation, including export/deletion after consent or billing lapse.
create policy academy_current_session_permission on academy_private.parent_permissions
 as restrictive for select to authenticated using ((select money_reboot_private.has_current_session()));
create policy academy_current_session_slots on academy_private.learner_slots
 as restrictive for all to authenticated
 using ((select money_reboot_private.has_current_session()))
 with check ((select money_reboot_private.has_current_session()));
-- Replace the synthetic flag with the authoritative sandbox paid-period check.
-- Never treat test billing as live entitlement.
drop policy insert_own_slots on academy_private.learner_slots;
drop policy update_own_slots on academy_private.learner_slots;
create policy insert_own_slots on academy_private.learner_slots
 for insert to authenticated with check (
 owner_id=(select auth.uid()) and (select auth.jwt()->>'is_anonymous')='false'
 and (select academy_private.can_write_sandbox_progress()));
create policy update_own_slots on academy_private.learner_slots
 for update to authenticated using (
 owner_id=(select auth.uid()) and (select auth.jwt()->>'is_anonymous')='false'
 and (select academy_private.can_write_sandbox_progress()))
 with check (
 owner_id=(select auth.uid()) and (select auth.jwt()->>'is_anonymous')='false'
 and (select academy_private.can_write_sandbox_progress()));
create or replace function academy_private.assert_request_identity(p_expected_owner uuid)
returns void language plpgsql stable security invoker set search_path = pg_catalog
as $$
begin
 if p_expected_owner is null or (select auth.uid()) is distinct from p_expected_owner
    or (select auth.jwt()->>'is_anonymous') is distinct from 'false'
    or not money_reboot_private.has_current_session() then
   raise exception 'Academy current account session required' using errcode='42501';
 end if;
end;
$$;
-- Even if fixture permissions existed, the combined staging contract remains
-- inaccessible until a separate, reviewed activation explicitly grants access.
revoke all on schema academy_private from public,anon,authenticated;
revoke all on all tables in schema academy_private from public,anon,authenticated;
revoke insert(owner_id,slot_number),update(progress) on academy_private.learner_slots from public,anon,authenticated;
revoke all on all functions in schema academy_private from public,anon,authenticated;
revoke all on function public.academy_list_slots(uuid),public.academy_create_slot(uuid,smallint),
public.academy_read_slot(uuid,uuid),public.academy_save_slot(uuid,uuid,uuid,jsonb),
public.academy_remove_slot(uuid,uuid,uuid) from public,anon,authenticated;
commit;
