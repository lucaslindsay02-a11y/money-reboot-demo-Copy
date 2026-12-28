-- Device-specific opt-in. No balance, transaction, email, or push payload keys.
create schema mr_reminders;
revoke all on schema mr_reminders from public,anon,authenticated,service_role;
create table mr_reminders.device (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 sid uuid unique not null,
 endpoint text not null unique check(length(endpoint) between 40 and 1800 and endpoint ~
  '^https://(web[.]push[.]apple[.]com/|fcm[.]googleapis[.]com/(fcm/send/|wp/)|updates[.]push[.]services[.]mozilla[.]com/wpush/v[12]/)[A-Za-z0-9_:=~-]{12,}$'),
 zone text not null, weekday smallint not null check(weekday between -1 and 6),
 at_hour smallint not null check(at_hour between 6 and 22),
 test_due timestamptz, last_test timestamptz, last_sent timestamptz, last_local date, changed timestamptz not null default now(),
 attempt uuid, failures int not null default 0
);
create index on mr_reminders.device(owner_id);
create table mr_reminders.control(
 one boolean primary key default true check(one), public_key text, ticket_hash bytea,
 deadline timestamptz, last_run timestamptz
);
insert into mr_reminders.control default values;
alter table mr_reminders.device enable row level security;
alter table mr_reminders.control enable row level security;
revoke all on all tables in schema mr_reminders from public,anon,authenticated,service_role;

-- A session may inspect its own schedule, never an endpoint or another device.
create function mr_reminders.settings(op text, address text, tz text, dow int, hr int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); login uuid; pk text; d mr_reminders.device%rowtype;
begin
 if not money_reboot_private.has_current_session() then raise exception 'sign in required'; end if;
 login:=(auth.jwt()->>'session_id')::uuid;
 select public_key into pk from mr_reminders.control where one;
 if op='off' then
   delete from mr_reminders.device where owner_id=person and sid=login;
 elsif op='test' then
   perform 1 from mr_reminders.control where one for update;
   update mr_reminders.device set test_due=now(),last_test=now() where owner_id=person and sid=login
    and (last_test is null or last_test < now()-interval '10 minutes');
   if not found or mr_reminders.kick(true) is null then raise exception 'try later';end if;
 elsif op='save' then
   if pk is null or not exists(select from money_reboot_private.workspace_grant() where tier in ('trial','basic','plus','founding') and valid_until>now())
      or exists(select from public.money_reboot_deletion_requests where user_id=person)
      or length(tz)>64 or tz !~ '^(UTC|[A-Za-z_]+/[A-Za-z0-9_+/-]+)$'
      or not exists(select from pg_catalog.pg_timezone_names where name=tz)
      or hr not between 6 and 22 or dow not between -1 and 6 then raise exception 'unavailable';end if;
   perform pg_advisory_xact_lock(hashtextextended(person::text,19));
   delete from mr_reminders.device where owner_id=person and sid<>login and
     (endpoint=address or not exists(select from auth.sessions s where s.id=sid and s.user_id=person));
   if (select count(*) from mr_reminders.device where owner_id=person and sid<>login)>=5 then raise exception 'device limit';end if;
   insert into mr_reminders.device(owner_id,sid,endpoint,zone,weekday,at_hour)
    values(person,login,address,tz,dow,hr)
    on conflict(sid) do update set endpoint=excluded.endpoint,zone=excluded.zone,
      weekday=excluded.weekday,at_hour=excluded.at_hour,changed=now(),failures=0,attempt=null,test_due=null
    where mr_reminders.device.owner_id=person;
 elsif op is distinct from 'status' then raise exception 'unavailable';end if;
 select * into d from mr_reminders.device where owner_id=person and sid=login;
 return jsonb_build_object('key',pk,'active',found,'day',d.weekday,'hour',d.at_hour,'zone',d.zone);
exception when others then raise exception 'Check-in settings unavailable';
end $$;
revoke all on function mr_reminders.settings(text,text,text,int,int) from public,anon,authenticated,service_role;
grant usage on schema mr_reminders to authenticated;
grant execute on function mr_reminders.settings(text,text,text,int,int) to authenticated;
create function public.mr_device_reminder(op text,address text default null,tz text default null,dow int default null,hr int default null)
returns jsonb language sql security invoker set search_path='' as $$
 select mr_reminders.settings(op,address,tz,dow,hr)
$$;
revoke all on function public.mr_device_reminder(text,text,text,int,int) from public,anon,authenticated,service_role;
grant execute on function public.mr_device_reminder(text,text,text,int,int) to authenticated;

create function mr_reminders.prune() returns void language sql security invoker set search_path='' as $$
 delete from mr_reminders.device d where not exists(
  select from auth.sessions s join auth.users u on u.id=s.user_id where s.id=d.sid and u.id=d.owner_id
  and (s.not_after is null or s.not_after>now()) and u.deleted_at is null and u.email_confirmed_at is not null
  and u.is_anonymous is false and (u.banned_until is null or u.banned_until<=now()))
 or exists(select from public.money_reboot_deletion_requests where user_id=d.owner_id)
$$;

-- Local wall clock and a date guard keep fall-back hours from delivering twice.
create function mr_reminders.due(instant timestamptz)
returns setof uuid language sql stable security invoker set search_path='' as $$
 select id from mr_reminders.device d cross join lateral (select instant at time zone d.zone as t) l
 where test_due>instant-interval '2 minutes' or ((weekday=-1 or weekday=extract(dow from t)) and at_hour=extract(hour from t)
 and last_local is distinct from t::date and (last_sent is null or last_sent<instant-interval '20 hours'))
 order by test_due desc nulls last, changed limit 100
$$;

-- Only a worker with a short-lived scheduler ticket can take a batch. A lost
-- response skips that reminder instead of redelivering it.
create function mr_reminders.worker(op text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare pk text; val text; jobs jsonb; c mr_reminders.control%rowtype;
begin
 if op='result' then
  if args->>'status'='gone' then
    delete from mr_reminders.device where attempt=(args->>'attempt')::uuid;
  else
    update mr_reminders.device set attempt=null,failures=case when args->>'status'='ok' then 0 else failures+1 end
    where attempt=(args->>'attempt')::uuid;
  end if;
  return 'true'::jsonb;
 end if;
 if op is distinct from 'take' then return null;end if;
 select * into c from mr_reminders.control where one for update;
 if c.ticket_hash is null or c.deadline is null or c.deadline<now() or
   c.ticket_hash is distinct from sha256(convert_to(args->>'ticket','UTF8')) then return null;end if;
 update mr_reminders.control set deadline=null,ticket_hash=null,last_run=now() where one;
 pk:=c.public_key;
 if pk is null then
  pk:=args->>'publicKey';val:=args->>'privateKey';
  if pk is null or pk !~ '^B[A-Za-z0-9_-]{86}$' or val is null or length(val) not between 100 and 550 then raise exception 'setup failed';end if;
  perform vault.create_secret(val,'mr_checkin_vapid_v1','Web Push signing key for opt-in device reminders');
  update mr_reminders.control set public_key=pk where one;
 end if;
 perform mr_reminders.prune();
 with picked as materialized (select * from mr_reminders.due(now())), claimed as (
  update mr_reminders.device set
    last_sent=case when test_due>now()-interval '2 minutes' then last_sent else now() end,
    last_local=case when test_due>now()-interval '2 minutes' then last_local else (now() at time zone zone)::date end,
    test_due=null,attempt=gen_random_uuid()
   where id in(select * from picked) returning endpoint,attempt)
 select coalesce(jsonb_agg(jsonb_build_object('endpoint',endpoint,'attempt',attempt)),'[]') into jobs from claimed;
 if jsonb_array_length(jobs)=0 then return jsonb_build_object('jobs',jobs);end if;
 select decrypted_secret into strict val from vault.decrypted_secrets where name='mr_checkin_vapid_v1';
 return jsonb_build_object('publicKey',pk,'privateKey',val,'jobs',jobs);
end $$;
revoke all on function mr_reminders.worker(text,jsonb) from public,anon,authenticated,service_role;
grant usage on schema mr_reminders to service_role;
grant execute on function mr_reminders.worker(text,jsonb) to service_role;
create function public.mr_reminder_worker(op text,args jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select mr_reminders.worker(op,args)
$$;
revoke all on function public.mr_reminder_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.mr_reminder_worker(text,jsonb) to service_role;

create function mr_reminders.kick(probe boolean default false) returns bigint
language plpgsql security invoker set search_path='' as $$
declare c mr_reminders.control%rowtype; token text; job bigint;
begin
 select * into c from mr_reminders.control where one for update;
 if current_database()='money_reboot_trial_fixture' then return 1;end if;
 if c.deadline>now() then return null;end if;
 perform mr_reminders.prune();
 if not probe and not exists(select from mr_reminders.due(now())) then return null;end if;
 token:=encode(extensions.gen_random_bytes(32),'hex');
 update mr_reminders.control set ticket_hash=sha256(convert_to(token,'UTF8')),deadline=now()+interval '90 seconds' where one;
 select net.http_post(
  url:='https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-reminders',
  headers:='{"Content-Type":"application/json"}'::jsonb,
  body:=jsonb_build_object('ticket',token,'setup',c.public_key is null),timeout_milliseconds:=55000
 ) into job;
 return job;
end $$;
revoke all on function mr_reminders.prune(),mr_reminders.due(timestamptz),mr_reminders.kick(boolean) from public,anon,authenticated,service_role;
do $$begin
 if current_database()='money_reboot_trial_fixture' then return;end if;
 perform cron.schedule('mr_device_checkins','*/15 * * * *','select mr_reminders.kick()');
end $$;
