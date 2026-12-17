-- Only the waitlist edge function uses these tables. No Auth user is created.
create table public.mr_waitlist (
  email text primary key check(length(email) between 5 and 254),
  source text not null check(source in ('facebook','instagram','direct','other')),
  consent_version text not null,
  requested_at timestamptz not null,
  confirmed_at timestamptz not null default now(),
  remove_hash text unique not null
);
create table public.mr_waitlist_requests (
  confirm_hash text primary key,
  remove_hash text unique not null,
  recipient text not null,
  network_hash text not null,
  source text not null check(source in ('facebook','instagram','direct','other')),
  requested_at timestamptz not null default now(),
  used boolean not null default false
);
create index mr_waitlist_recent on public.mr_waitlist_requests(requested_at);
create table public.mr_waitlist_mailer (
  singleton boolean primary key default true check(singleton),
  fingerprint text not null,
  verified boolean not null default false,
  checked_at timestamptz not null default now()
);
alter table public.mr_waitlist enable row level security;
alter table public.mr_waitlist_requests enable row level security;
alter table public.mr_waitlist_mailer enable row level security;
revoke all on public.mr_waitlist, public.mr_waitlist_requests, public.mr_waitlist_mailer from public,anon,authenticated;
grant select,insert,update,delete on public.mr_waitlist, public.mr_waitlist_requests, public.mr_waitlist_mailer to service_role;

-- Only hashed capabilities and pseudonymous throttle keys touch the request log.
create function public.mr_waitlist_step(op text, args jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare
  r public.mr_waitlist_requests%rowtype;
  m public.mr_waitlist_mailer%rowtype;
begin
  perform pg_advisory_xact_lock(1847563,27003);
  delete from public.mr_waitlist_requests where requested_at <= now()-interval '24 hours';
  if op='check' then
    select * into m from public.mr_waitlist_mailer;
    if m.fingerprint=args->>'key' and m.verified then return 'ready'; end if;
    if m.fingerprint=args->>'key' and m.checked_at>now()-interval '15 minutes' then return 'paused'; end if;
    insert into public.mr_waitlist_mailer(fingerprint) values (args->>'key')
      on conflict(singleton) do update set fingerprint=excluded.fingerprint,verified=false,checked_at=now();
    return 'test';
  elsif op='verified' then
    update public.mr_waitlist_mailer set verified=true where fingerprint=args->>'key';
    if found then return 'ready'; end if;
    return 'paused';
  elsif op='reserve' then
    if not exists(select 1 from public.mr_waitlist_mailer where fingerprint=args->>'key' and verified) then return 'paused'; end if;
    if (select count(*) from public.mr_waitlist_requests)>=70
       or (select count(*) from public.mr_waitlist_requests where network_hash=args->>'ip' and requested_at>now()-interval '1 hour')>=8
       then return 'limited'; end if;
    if exists(select 1 from public.mr_waitlist_requests where recipient=args->>'recipient' and requested_at>now()-interval '10 minutes')
       or (select count(*) from public.mr_waitlist_requests where recipient=args->>'recipient')>=3
       then return 'duplicate'; end if;
    insert into public.mr_waitlist_requests(confirm_hash,remove_hash,recipient,network_hash,source)
      values(args->>'confirm',args->>'remove',args->>'recipient',args->>'ip',args->>'source');
    return 'send';
  elsif op='confirm' then
    update public.mr_waitlist_requests set used=true
      where confirm_hash=args->>'confirm' and recipient=args->>'recipient' and not used
      returning * into r;
    if not found then return 'expired'; end if;
    insert into public.mr_waitlist(email,source,consent_version,requested_at,remove_hash)
      values(args->>'email',r.source,'launch-v1',r.requested_at,r.remove_hash)
      on conflict(email) do nothing;
    return 'confirmed';
  elsif op='remove' then
    -- A fresh link can remove an older signup if the original message is lost.
    if not exists(select 1 from public.mr_waitlist where email=args->>'email' and remove_hash=args->>'remove')
       and not exists(select 1 from public.mr_waitlist_requests where recipient=args->>'recipient' and remove_hash=args->>'remove')
       then return 'expired'; end if;
    delete from public.mr_waitlist where email=args->>'email';
    update public.mr_waitlist_requests set used=true,remove_hash='revoked-'||confirm_hash
      where recipient=args->>'recipient' and remove_hash not like 'revoked-%';
    return 'removed';
  end if;
  raise exception 'Invalid waitlist operation';
end $$;
revoke all on function public.mr_waitlist_step(text,jsonb) from public,anon,authenticated;
grant execute on function public.mr_waitlist_step(text,jsonb) to service_role;
