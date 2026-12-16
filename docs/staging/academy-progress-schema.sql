-- STAGING PROTOTYPE ONLY. Not a migration. Do not apply to production.
-- This schema is intentionally not exposed through the Data API and grants no
-- browser access. A future reviewed server adapter must verify identity,
-- consent, entitlement, slot ownership and session freshness on every request.
begin;
create schema academy_private;
revoke all on schema academy_private from public, anon, authenticated;

create function academy_private.valid_progress(p jsonb)
returns boolean language plpgsql immutable security invoker
set search_path = pg_catalog
as $$
declare
  limits constant jsonb := '{"money":2,"saving":2,"banking":2,"decisions":2,"money-habits":3,"money-math":3,"smart-choices":3,"savings-routines":3,"debit-cards":3,"bank-statements":3,"bank-fees":3,"digital-payments":3,"weekly-budgets":3,"bills-calendar":3,"food-budgets":3,"housing-basics":3,"job-pay":3,"taxes-intro":3,"work-benefits":3,"freelance-basics":3,"borrow-basics":3,"credit-reports":3,"interest-math":3,"debt-planning":3,"online-shopping":3,"account-security":3,"fraud-awareness":3,"consumer-rights":3,"compound-growth":3,"stocks-and-funds":3,"risk-and-diversification":3,"retirement-basics":3,"investment-costs":3,"business-ideas":3,"pricing-profit":3,"business-cashflow":3,"business-ethics":3,"education-planning":3,"transport-costs":3,"insurance-concepts":3,"emergency-plans":3}'::jsonb;
  item record;
  n numeric;
  maximum integer;
  course_id text;
  unfinished boolean := false;
begin
  if p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text)>16384 then return false; end if;
  if (select count(*) from jsonb_object_keys(p)) <> 2 or not (p ?& array['version','courses'])
    or p->'version' <> '1'::jsonb or jsonb_typeof(p->'courses') <> 'object' then return false; end if;
  for item in select key,value from jsonb_each(p->'courses') loop
    maximum := (limits->>item.key)::integer;
    if maximum is null or jsonb_typeof(item.value) <> 'object' then return false; end if;
    if (select count(*) from jsonb_object_keys(item.value)) <> 3
       or not (item.value ?& array['lessons','exam','project'])
       or jsonb_typeof(item.value->'lessons') <> 'number'
       or jsonb_typeof(item.value->'exam') <> 'boolean'
       or jsonb_typeof(item.value->'project') <> 'boolean' then return false; end if;
    n := (item.value->>'lessons')::numeric;
    if n <> trunc(n) or n < 0 or n > maximum then return false; end if;
    if item.value->'exam' = 'true'::jsonb and n <> maximum then return false; end if;
    if item.value->'project' = 'true'::jsonb and item.value->'exam' <> 'true'::jsonb then return false; end if;
  end loop;
  -- Course sequence is canonical, independent of JSONB key ordering.
  foreach course_id in array array['money','saving','banking','decisions','money-habits','money-math','smart-choices','savings-routines','debit-cards','bank-statements','bank-fees','digital-payments','weekly-budgets','bills-calendar','food-budgets','housing-basics','job-pay','taxes-intro','work-benefits','freelance-basics','borrow-basics','credit-reports','interest-math','debt-planning','online-shopping','account-security','fraud-awareness','consumer-rights','compound-growth','stocks-and-funds','risk-and-diversification','retirement-basics','investment-costs','business-ideas','pricing-profit','business-cashflow','business-ethics','education-planning','transport-costs','insurance-concepts','emergency-plans'] loop
    if unfinished and (p->'courses' ? course_id) then return false; end if;
    if coalesce(p->'courses'->course_id->'project','false'::jsonb) <> 'true'::jsonb then unfinished := true; end if;
  end loop;
  return true;
end;
$$;

-- Each cloud save must advance precisely one checkpoint in the ordered path.
-- This proves ordering, not mastery; assess answers separately before activation.
create function academy_private.valid_progress_step(p_before jsonb,p_after jsonb)
returns boolean language plpgsql immutable security invoker set search_path = pg_catalog
as $$
declare
 course_id text;
 empty_row constant jsonb := '{"lessons":0,"exam":false,"project":false}';
 a jsonb; b jsonb; dl integer; de integer; dp integer; advances integer := 0;
begin
 if not academy_private.valid_progress(p_before) or not academy_private.valid_progress(p_after) then return false; end if;
 for course_id in
   select k from jsonb_object_keys(p_before->'courses') as x(k)
   union select k from jsonb_object_keys(p_after->'courses') as y(k)
 loop
   a := coalesce(p_before->'courses'->course_id,empty_row);
   b := coalesce(p_after->'courses'->course_id,empty_row);
   dl := (b->>'lessons')::numeric::integer - (a->>'lessons')::numeric::integer;
   de := (b->>'exam')::boolean::integer - (a->>'exam')::boolean::integer;
   dp := (b->>'project')::boolean::integer - (a->>'project')::boolean::integer;
   if least(dl,de,dp)<0 then return false; end if;
   advances := advances+dl+de+dp;
 end loop;
 return advances=1;
end;
$$;

-- Only a reviewed privileged workflow may create approval records. An
-- account's subscription or editable profile is not evidence of consent.
create table academy_private.parent_permissions (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  approved boolean not null default false,
  family_entitled boolean not null default false
);
create table academy_private.learner_slots (
  slot_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  slot_number smallint not null check (slot_number between 1 and 6),
  revision uuid not null default gen_random_uuid(),
  progress jsonb not null default '{"version":1,"courses":{}}',
  unique (owner_id,slot_number),
  check (academy_private.valid_progress(progress))
);
-- Enforce the same rule even if an authorized writer bypasses the RPC.
create function academy_private.guard_learner_slot()
returns trigger language plpgsql security invoker set search_path = pg_catalog
as $$
begin
 if tg_op='INSERT' then
   if new.progress is distinct from '{"version":1,"courses":{}}'::jsonb then
     raise exception 'New learner must start at the beginning' using errcode='23514';
   end if;
 else
   if new.slot_id is distinct from old.slot_id or new.owner_id is distinct from old.owner_id
      or new.slot_number is distinct from old.slot_number then
     raise exception 'Learner slot identity is immutable' using errcode='23514';
   end if;
   if not academy_private.valid_progress_step(old.progress,new.progress) then
     raise exception 'Save exactly one new Academy checkpoint' using errcode='23514';
   end if;
   new.revision := gen_random_uuid();
 end if;
 return new;
end;
$$;
create trigger guard_learner_slot before insert or update on academy_private.learner_slots
for each row execute function academy_private.guard_learner_slot();
alter table academy_private.parent_permissions enable row level security;
alter table academy_private.learner_slots enable row level security;
alter table academy_private.parent_permissions force row level security;
alter table academy_private.learner_slots force row level security;

-- No policy trusts user-editable metadata. Missing/anonymous identity fails closed.
create policy read_own_permission on academy_private.parent_permissions
for select to authenticated using (
 owner_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false'
);
create policy read_own_slots on academy_private.learner_slots
for select to authenticated using (
 owner_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false'
);
create policy insert_own_slots on academy_private.learner_slots
for insert to authenticated with check (
 owner_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false'
 and exists (select 1 from academy_private.parent_permissions p where p.owner_id=learner_slots.owner_id and p.approved and p.family_entitled)
);
create policy update_own_slots on academy_private.learner_slots
for update to authenticated using (
 owner_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false'
 and exists (select 1 from academy_private.parent_permissions p where p.owner_id=learner_slots.owner_id and p.approved and p.family_entitled)
) with check (
 owner_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false'
 and exists (select 1 from academy_private.parent_permissions p where p.owner_id=learner_slots.owner_id and p.approved and p.family_entitled)
);
-- Owner export/deletion must remain available when approval or billing ends.
create policy delete_own_slots on academy_private.learner_slots
for delete to authenticated using (
 owner_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false'
);

-- Reject stale account intent even if a mutable SDK switches tokens between
-- the client identity check and RPC dispatch. The expected account is a
-- consistency check only: authenticated identity and RLS authorize each row.
create function academy_private.assert_request_identity(p_expected_owner uuid)
returns void language plpgsql stable security invoker set search_path = pg_catalog
as $$
begin
 if p_expected_owner is null or (select auth.uid()) is distinct from p_expected_owner
    or (select auth.jwt()->>'is_anonymous') is distinct from 'false' then
   raise exception 'Academy request identity changed' using errcode='42501';
 end if;
end;
$$;

-- Compare-and-swap; do not upsert an absent/deleted slot, and do not report
-- success if no matching owner/revision exists. SECURITY INVOKER preserves RLS.
create function academy_private.save_progress(
 p_slot uuid, p_expected_revision uuid, p_progress jsonb
) returns table(slot_id uuid, revision uuid, progress jsonb)
language sql security invoker set search_path = pg_catalog
as $$
 update academy_private.learner_slots s
 set progress=p_progress
 where s.slot_id=p_slot and s.revision=p_expected_revision
   and s.owner_id=(select auth.uid())
 returning s.slot_id,s.revision,s.progress;
$$;
create function academy_private.remove_progress(p_slot uuid,p_expected_revision uuid)
returns boolean language sql security invoker set search_path = pg_catalog
as $$
 with removed as (
 delete from academy_private.learner_slots s
 where s.slot_id=p_slot and s.revision=p_expected_revision
   and s.owner_id=(select auth.uid())
 returning 1
 ) select exists(select 1 from removed);
$$;

-- No runtime grants yet: these objects remain inaccessible to browser roles.
revoke all on all tables in schema academy_private from public,anon,authenticated;
revoke all on all functions in schema academy_private from public,anon,authenticated;
commit;
