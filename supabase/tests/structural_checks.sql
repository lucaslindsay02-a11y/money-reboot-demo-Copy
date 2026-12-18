-- Money Reboot staging-only structural safety checks.
-- Run AFTER applying the proposed migration in a separate DEV/STAGING project.
-- This checks grants and RLS flags; it is NOT a substitute for actual
-- anonymous/tenant A/tenant B authentication tests.
--
-- Example: psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1
--   -f supabase/tests/structural_checks.sql

do $checks$
declare
  enabled boolean;
  forced boolean;
  policy_count integer;
  role_exists boolean;
begin
  select c.relrowsecurity, c.relforcerowsecurity
    into enabled, forced
    from pg_class c
    join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname='money_reboot_documents';

  if not coalesce(enabled,false) then
    raise exception 'SECURITY FAIL: RLS is not enabled';
  end if;
  if not coalesce(forced,false) then
    raise exception 'SECURITY FAIL: FORCE RLS is not enabled';
  end if;

  select count(*) into policy_count
    from pg_policies
   where schemaname='public'
     and tablename='money_reboot_documents'
     and policyname in ('mr_select_own','mr_insert_own','mr_update_own','mr_delete_own');
  if policy_count <> 4 then
    raise exception 'SECURITY FAIL: expected 4 ownership policies, got %',policy_count;
  end if;

  select count(*) into policy_count from pg_policies
   where schemaname='public' and tablename='money_reboot_documents'
     and policyname in ('mr_current_session','mr_workspace_access')
     and permissive='RESTRICTIVE' and cmd='ALL' and 'authenticated'=any(roles);
  if policy_count <> 2 then
    raise exception 'Missing session or subscription policy on saved plans';
  end if;

  select exists(select 1 from pg_roles where rolname='anon') into role_exists;
  if not role_exists then
    raise exception 'SECURITY FAIL: anonymous role missing';
  end if;

  if has_table_privilege('anon','public.money_reboot_documents','SELECT')
     or has_table_privilege('anon','public.money_reboot_documents','INSERT')
     or has_table_privilege('anon','public.money_reboot_documents','UPDATE')
     or has_table_privilege('anon','public.money_reboot_documents','DELETE') then
    raise exception 'SECURITY FAIL: anon has direct document permissions';
  end if;

  if has_column_privilege('authenticated','public.money_reboot_documents','revision','UPDATE')
     or has_column_privilege('authenticated','public.money_reboot_documents','user_id','UPDATE') then
    raise exception 'SECURITY FAIL: authenticated users can change protected metadata';
  end if;

  if not has_table_privilege('authenticated','public.money_reboot_documents','SELECT') then
    raise exception 'SECURITY FAIL: authenticated users cannot select own data';
  end if;
  raise notice 'PASS: table RLS, four policies, anon grants and protected columns verified';
end;
$checks$;

-- REQUIRED MANUAL STAGING TESTS:
-- 1. Sign in as test user A, create a document and save the revision.
-- 2. Sign in as test user B, verify A's user_id returns zero rows.
-- 3. As B, attempt INSERT with A's user_id; expect an RLS rejection.
-- 4. As B, attempt UPDATE and DELETE filtering A's user_id; expect zero affected rows.
-- 5. As anonymous, attempt SELECT/INSERT/UPDATE/DELETE; expect permission denial.
-- 6. As A in two sessions, UPDATE with revision=r from session 1;
--    UPDATE again with revision=r from session 2 must affect zero rows.
-- 7. As A, attempt direct UPDATE of revision/user_id: denied by column grants.
-- 8. Delete test account A via approved admin process; document cascades.
-- Never run tests with actual customer accounts or service-role keys in frontend.
