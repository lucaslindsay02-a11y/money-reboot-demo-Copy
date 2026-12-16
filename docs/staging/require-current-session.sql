-- Staged: require a current Supabase session in addition to existing owner RLS.
-- Restrictive policies AND with all existing owner policies. Service role stays unchanged.
create schema if not exists money_reboot_private;
revoke all on schema money_reboot_private from public, anon, authenticated;
grant usage on schema money_reboot_private to authenticated;

-- No arguments, no cross-user lookup, no data returned beyond a self boolean.
-- SECURITY DEFINER is necessary because auth.sessions/users are not client-readable.
-- Keep it in a non-exposed schema with an empty search path.
create or replace function money_reboot_private.has_current_session()
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := auth.jwt();
  subject text := claims->>'sub';
  session_key text := claims->>'session_id';
  expiry text := claims->>'exp';
begin
  if claims->>'role' is distinct from 'authenticated'
    or coalesce(claims->>'is_anonymous','false') <> 'false'
    or subject is null or subject !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or session_key is null or session_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or expiry is null or expiry !~ '^[0-9]{1,12}$' then
    return false;
  end if;
  if auth.uid() is distinct from subject::uuid or expiry::bigint <= extract(epoch from now()) then return false; end if;
  return exists (
    select 1 from auth.sessions s join auth.users u on u.id=s.user_id
    where s.id=session_key::uuid and s.user_id=subject::uuid
      and (s.not_after is null or s.not_after > now())
      and u.email_confirmed_at is not null
      and u.is_anonymous is false and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
  );
end;
$$;
revoke all on function money_reboot_private.has_current_session() from public, anon, authenticated;
grant execute on function money_reboot_private.has_current_session() to authenticated;

-- A public invoker wrapper exposes no auth data and can only verify the caller.
-- Used by service endpoints that otherwise bypass RLS with an administrator key.
create or replace function public.money_reboot_has_current_session()
returns boolean language sql stable security invoker set search_path = '' as $$
  select money_reboot_private.has_current_session();
$$;
revoke all on function public.money_reboot_has_current_session() from public, anon, authenticated;
grant execute on function public.money_reboot_has_current_session() to authenticated;

create policy mr_current_session on public.money_reboot_documents
  as restrictive for all to authenticated
  using ((select money_reboot_private.has_current_session()))
  with check ((select money_reboot_private.has_current_session()));
create policy mr_current_session on public.money_reboot_deletion_requests
  as restrictive for all to authenticated
  using ((select money_reboot_private.has_current_session()))
  with check ((select money_reboot_private.has_current_session()));
create policy mr_current_session on public.money_reboot_memberships
  as restrictive for select to authenticated
  using ((select money_reboot_private.has_current_session()));
