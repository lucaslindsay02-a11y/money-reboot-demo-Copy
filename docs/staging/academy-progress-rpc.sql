-- STAGING ONLY. Requires academy-progress-schema.sql in an isolated database.
-- Public RPC names are reserved for the future reviewed API. No runtime grants.
begin;
create function public.academy_list_slots()
returns table(slot_id uuid, slot_number smallint, revision uuid)
language sql stable security invoker set search_path = pg_catalog
as $$
 select s.slot_id,s.slot_number,s.revision from academy_private.learner_slots s
 where s.owner_id=(select auth.uid()) order by s.slot_number;
$$;
create function public.academy_create_slot(p_number smallint)
returns table(slot_id uuid,slot_number smallint,revision uuid,progress jsonb)
language sql security invoker set search_path = pg_catalog
as $$
 insert into academy_private.learner_slots(owner_id,slot_number)
 values ((select auth.uid()),p_number)
 returning learner_slots.slot_id,learner_slots.slot_number,learner_slots.revision,learner_slots.progress;
$$;
create function public.academy_read_slot(p_slot uuid)
returns table(slot_id uuid,revision uuid,progress jsonb)
language sql stable security invoker set search_path = pg_catalog
as $$
 select s.slot_id,s.revision,s.progress from academy_private.learner_slots s
 where s.owner_id=(select auth.uid()) and s.slot_id=p_slot;
$$;
create function public.academy_save_slot(p_slot uuid,p_expected_revision uuid,p_progress jsonb)
returns table(slot_id uuid,revision uuid,progress jsonb)
language sql security invoker set search_path = pg_catalog
as $$
 select * from academy_private.save_progress(p_slot,p_expected_revision,p_progress);
$$;
create function public.academy_remove_slot(p_slot uuid,p_expected_revision uuid)
returns boolean language sql security invoker set search_path = pg_catalog
as $$
 select academy_private.remove_progress(p_slot,p_expected_revision);
$$;
revoke all on function public.academy_list_slots(),public.academy_create_slot(smallint),
public.academy_read_slot(uuid),public.academy_save_slot(uuid,uuid,jsonb),
public.academy_remove_slot(uuid,uuid) from public,anon,authenticated;
commit;
