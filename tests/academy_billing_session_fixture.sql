-- Disposable fixture for the exact currently installed session and Family
-- sandbox read contracts. No actual account, billing or child records.
alter table auth.users add column email_confirmed_at timestamptz default now(),
 add column is_anonymous boolean not null default false,
 add column deleted_at timestamptz, add column banned_until timestamptz;
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users,not_after timestamptz);
insert into auth.sessions values
 ('30000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',null),
 ('30000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002',null);
create schema money_reboot_private;
revoke all on schema money_reboot_private from public,anon,authenticated;
create table public.money_reboot_memberships(user_id uuid primary key, billing_mode text,status text,verified_at timestamptz,stripe_subscription_id text,updated_at timestamptz,current_period_end timestamptz);
create table public.money_reboot_family_test_state(user_id uuid primary key,eligible boolean,stripe_subscription_id text,base_revision timestamptz,current_period_end timestamptz);
create table public.money_reboot_deletion_requests(user_id uuid primary key,status text);
revoke all on public.money_reboot_memberships,public.money_reboot_family_test_state,public.money_reboot_deletion_requests from public,anon,authenticated;
CREATE OR REPLACE FUNCTION money_reboot_private.has_current_session()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION public.money_reboot_family_test_eligible(p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists(
  select 1 from public.money_reboot_family_test_state f
  join public.money_reboot_memberships m on m.user_id=f.user_id
  where f.user_id=p_user_id and f.eligible
   and m.billing_mode='test' and m.status='active' and m.verified_at is not null
   and m.stripe_subscription_id=f.stripe_subscription_id
   and m.updated_at=f.base_revision
   and m.current_period_end=f.current_period_end and m.current_period_end>now()
 );
$function$;

revoke all on function money_reboot_private.has_current_session(),public.money_reboot_family_test_eligible(uuid) from public,anon,authenticated;
grant usage on schema money_reboot_private to authenticated;
grant execute on function money_reboot_private.has_current_session() to authenticated;
insert into public.money_reboot_memberships values
 ('00000000-0000-4000-8000-000000000001','test','active',now(),'fixture_a',now(),now()+interval '1 day'),
 ('00000000-0000-4000-8000-000000000002','test','active',now(),'fixture_b',now(),now()+interval '1 day');
insert into public.money_reboot_family_test_state select user_id,true,stripe_subscription_id,updated_at,current_period_end from public.money_reboot_memberships;
