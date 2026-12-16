-- STAGING ONLY. Requires academy-progress-schema.sql in an isolated database.
-- Public RPC names are reserved for the future reviewed API. No runtime grants.
begin;
-- Expected owner is only a binding guard, NEVER a substitute for auth.uid/RLS.
create function public.academy_list_slots(p_expected_owner uuid)
returns table(slot_id uuid, slot_number smallint, revision uuid)
language plpgsql stable security invoker set search_path = pg_catalog
as $$
begin
 perform academy_private.assert_request_identity(p_expected_owner);
 return query select s.slot_id,s.slot_number,s.revision from academy_private.learner_slots s
 where s.owner_id=(select auth.uid()) order by s.slot_number;
end;
$$;
create function public.academy_create_slot(p_expected_owner uuid,p_number smallint)
returns table(slot_id uuid,slot_number smallint,revision uuid,progress jsonb)
language plpgsql security invoker set search_path = pg_catalog
as $$
begin
 perform academy_private.assert_request_identity(p_expected_owner);
 return query insert into academy_private.learner_slots as s(owner_id,slot_number)
 values ((select auth.uid()),p_number)
 returning s.slot_id,s.slot_number,s.revision,s.progress;
end;
$$;
create function public.academy_read_slot(p_expected_owner uuid,p_slot uuid)
returns table(slot_id uuid,revision uuid,progress jsonb)
language plpgsql stable security invoker set search_path = pg_catalog
as $$
begin
 perform academy_private.assert_request_identity(p_expected_owner);
 return query select s.slot_id,s.revision,s.progress from academy_private.learner_slots s
 where s.owner_id=(select auth.uid()) and s.slot_id=p_slot;
end;
$$;
create function public.academy_save_slot(p_expected_owner uuid,p_slot uuid,p_expected_revision uuid,p_progress jsonb)
returns table(slot_id uuid,revision uuid,progress jsonb)
language plpgsql security invoker set search_path = pg_catalog
as $$
begin
 perform academy_private.assert_request_identity(p_expected_owner);
 return query select * from academy_private.save_progress(p_slot,p_expected_revision,p_progress);
end;
$$;
create function public.academy_remove_slot(p_expected_owner uuid,p_slot uuid,p_expected_revision uuid)
returns boolean language plpgsql security invoker set search_path = pg_catalog
as $$
begin
 perform academy_private.assert_request_identity(p_expected_owner);
 return academy_private.remove_progress(p_slot,p_expected_revision);
end;
$$;
revoke all on function public.academy_list_slots(uuid),public.academy_create_slot(uuid,smallint),
public.academy_read_slot(uuid,uuid),public.academy_save_slot(uuid,uuid,uuid,jsonb),
public.academy_remove_slot(uuid,uuid,uuid) from public,anon,authenticated;
commit;
