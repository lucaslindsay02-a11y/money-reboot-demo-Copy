-- A single, separately authorized operator. No grants of paid features.
-- No owner, provider key, connectivity or access is configured by this migration.
create schema mr_bank_private;
revoke all on schema mr_bank_private from public,anon,authenticated,service_role;
create table mr_bank_private.control (
 singleton boolean primary key default true check(singleton),
 operator_id uuid references auth.users(id) on delete set null,
 email_hash bytea,
 available_until timestamptz,
 enabled boolean not null default false,
 used boolean not null default false,
 ack_version text,
 acknowledged timestamptz,
 worker_hash bytea,
 worker_due timestamptz,
 last_check timestamptz,
 last_failure timestamptz,
 failures int not null default 0,
 last_issue text,
 last_attempt timestamptz,
 attempts smallint not null default 0,
 closed_at timestamptz
);
insert into mr_bank_private.control default values;
create table mr_bank_private.session (
 singleton boolean primary key default true check(singleton),
 owner_id uuid not null references auth.users(id) on delete restrict,
 intent uuid unique default gen_random_uuid() not null,
 sid uuid not null,
 started timestamptz not null default now(),
 changed_at timestamptz not null default now(),
 valid_until timestamptz not null,
 phase text not null default 'reserved' check(phase in ('reserved','link','exchanging','connected','removing')),
 sealed text check(length(sealed)<=532 and sealed ~ '^v1[.][A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{32,}$'),
 receipt uuid,
 last_read timestamptz,
 last_poll timestamptz,
 check ((phase in ('reserved','exchanging') and sealed is null and receipt is null) or
   (phase in ('link','connected') and sealed is not null and receipt is null) or
   (phase='removing' and sealed is not null and receipt is not null))
);
alter table mr_bank_private.control enable row level security;
alter table mr_bank_private.session enable row level security;
revoke all on all tables in schema mr_bank_private from public,anon,authenticated,service_role;

create function mr_bank_private.allowed(person uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select from mr_bank_private.control c join auth.users u on u.id=c.operator_id
  where c.enabled and c.operator_id=person and c.available_until>now()
  and c.email_hash=sha256(convert_to(lower(u.email),'UTF8'))
  and u.is_anonymous is false and u.email_confirmed_at is not null and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=now())
  and not exists(select from public.money_reboot_deletion_requests where user_id=person)
 );
$$;

-- Each transition is autocommitted before any external call. Never expose this
-- schema via PostgREST. Only the server can cross the role-restricted boundary.
create function mr_bank_private.dispatch(cmd text, person uuid, login_id uuid, attempt uuid, detail text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c mr_bank_private.control%rowtype; h mr_bank_private.session%rowtype;
 logged_in boolean; allowed boolean; eligible boolean; token text; receipt_id uuid;
begin
 select * into strict c from mr_bank_private.control where singleton for update;
 select * into h from mr_bank_private.session where singleton for update;
 if cmd='worker' then
   if c.worker_due>now() and c.worker_hash=sha256(convert_to(detail,'UTF8')) then
    update mr_bank_private.control set worker_due=null,worker_hash=null,last_check=now() where singleton;
    return '{"ok":true}';
   end if;
   return null;
 end if;
 -- Never reuse capacity or retry a provider exchange on an uncertain outcome.
 if cmd='due' then
   if h.phase in ('reserved','link') and h.valid_until<=now() then
    delete from mr_bank_private.session where intent=h.intent;
   elsif h.phase='connected' and (h.valid_until<=now() or not mr_bank_private.allowed(h.owner_id)) then
    return jsonb_build_array(jsonb_build_object('owner',h.owner_id,'intent',h.intent));
   end if;
   return '[]';
 elsif cmd='overdue' then
   if h.phase in ('exchanging','removing') and h.changed_at<now()-interval '2 minutes' then
    update mr_bank_private.control set last_issue=h.phase,last_failure=now(),failures=failures+1 where singleton;
    return '1';
   end if;
   return '0';
 end if;
 if person is null or person is distinct from c.operator_id then return null; end if;
 logged_in:=exists(select from auth.sessions where user_id=person and id=login_id and (not_after is null or not_after>now()));
 allowed:=mr_bank_private.allowed(person);
 eligible:=logged_in and allowed and not c.used and c.attempts<3 and c.last_check>now()-interval '14 minutes'
   and c.available_until>now()+interval '1 day 10 minutes';
 if cmd='status' and logged_in then
   if h.owner_id=person then return jsonb_build_object('phase',h.phase,'intent',h.intent,'until',h.valid_until,
    'paused',not allowed or h.valid_until<=now() or (h.phase='link' and h.sid<>login_id));end if;
   if c.used then return '{"phase":"complete"}';end if;
   if eligible and detail='owner-us-1' then return '{"phase":"ready"}';end if;
   return null;
 elsif cmd='reserve' then
   if eligible is not true or detail is distinct from 'owner-us-1' or h.intent is not null then return null;end if;
   update mr_bank_private.control set attempts=attempts+1,last_attempt=now(),ack_version=detail,acknowledged=now() where singleton;
   insert into mr_bank_private.session(owner_id,sid,valid_until) values(person,login_id,now()+interval '10 minutes') returning * into h;
   return jsonb_build_object('intent',h.intent);
 end if;
 if h.owner_id is distinct from person or h.intent is distinct from attempt or attempt is null then return null;end if;
 if cmd='vault' then
   -- An independent 256-bit key generated in Supabase Vault. Only retrieve
   -- inside the worker for a matching operation. Never send it to the browser.
   if (logged_in and allowed and h.valid_until>now() and h.phase in ('reserved','link','connected'))
      or h.phase in ('exchanging','removing') then
    execute 'select decrypted_secret from vault.decrypted_secrets where name=$1'
     into strict token using 'mr_owner_bank_v1';
    return to_jsonb(token);
   end if;
   return null;
 end if;
 if cmd in ('link','poll','exchange') then
  if not logged_in or h.sid<>login_id or not allowed or h.valid_until<=now() then return null;end if;
  if cmd='link' and h.phase='reserved' and not c.used then
    update mr_bank_private.session set phase='link',sealed=detail,changed_at=now() where singleton;
    update mr_bank_private.control set used=true where singleton;
    return '{"ok":true}';
  elsif cmd='poll' and h.phase='link' and (h.last_poll is null or h.last_poll<=now()-interval '2 seconds') then
    update mr_bank_private.session set last_poll=now() where singleton;
    return jsonb_build_object('sealed',h.sealed);
  elsif cmd='exchange' and h.phase='link' and c.used and c.last_check>now()-interval '14 minutes' then
    update mr_bank_private.session set phase='exchanging',sealed=null,changed_at=now() where singleton;
    return '{"ok":true}';
  end if;
 elsif cmd='store' and h.phase='exchanging' then
  -- Retain a revocable encrypted credential even if access ended mid-flight.
  update mr_bank_private.session set phase='connected',changed_at=now(),valid_until=now()+interval '24 hours',sealed=detail where singleton;
  return '{"ok":true}';
 elsif cmd in ('read','preview') and h.phase='connected' and logged_in and allowed and h.valid_until>now() then
  if cmd='preview' then
   if h.last_read>now()-interval '10 seconds' then return '{"slow":true}';end if;
   update mr_bank_private.session set last_read=now() where singleton;
  end if;
  return jsonb_build_object('sealed',h.sealed);
 elsif cmd='cancel' and logged_in and h.phase in ('reserved','link') then
  delete from mr_bank_private.session where singleton;
  return '{"ok":true}';
 elsif h.phase='connected' and ((cmd='disconnect' and logged_in) or
    (cmd='expire' and (not allowed or h.valid_until<=now()))) then
   receipt_id:=gen_random_uuid();
   update mr_bank_private.session set phase='removing',changed_at=now(),receipt=receipt_id where singleton;
   return jsonb_build_object('sealed',h.sealed,'receipt',receipt_id);
 elsif cmd='removed' and h.phase='removing' and h.receipt::text=detail then
   delete from mr_bank_private.session where singleton;
   update mr_bank_private.control set closed_at=now() where singleton;
   return '{"ok":true}';
 end if;
 return null;
end $$;

create function public.money_reboot_owner_bank(cmd text,person uuid,login_id uuid,attempt uuid,detail text) returns jsonb
language sql security invoker set search_path='' as $$
 select mr_bank_private.dispatch(cmd,person,login_id,attempt,detail);
$$;
revoke all on all functions in schema mr_bank_private from public,anon,authenticated,service_role;
revoke all on function public.money_reboot_owner_bank(text,uuid,uuid,uuid,text) from public,anon,authenticated;
grant usage on schema mr_bank_private to service_role;
grant execute on function mr_bank_private.dispatch(text,uuid,uuid,uuid,text) to service_role;
grant execute on function public.money_reboot_owner_bank(text,uuid,uuid,uuid,text) to service_role;
