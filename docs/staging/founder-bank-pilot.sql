-- Disposable fixture only, AFTER founder-bank-access.sql. No public RPC or
-- worker grant. A trial Item counts for life, including after disconnection.
alter table founder_bank_private.policy
 add column trial_limit smallint not null default 0 check(trial_limit between 0 and 10),
 add column trial_used smallint not null default 0 check(trial_used between 0 and 10);
create table founder_bank_private.pilot (
 owner_id uuid primary key references auth.users on delete cascade,
 until_at timestamptz not null
);
alter table founder_bank_private.holds
 add column phase text not null default 'reserved'
   check(phase in ('reserved','link','exchanging','connected','removing')),
 add column changed_at timestamptz not null default now(),
 add column sealed text check(length(sealed)<=532 and sealed ~ '^v1[.][A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{32,}$'),
 add column removal uuid,
 add constraint token_by_phase check (
   (phase in ('reserved','exchanging') and sealed is null and removal is null) or
   (phase in ('link','connected') and sealed is not null and removal is null) or
   (phase='removing' and sealed is not null and removal is not null)
 );
revoke all on founder_bank_private.pilot from public, anon, authenticated, service_role;

-- No user session needed to detect expiry, a consent change or a closure.
-- Pausing new connections also stops access and schedules removal.
create function founder_bank_private.entitled(person uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists (
  select from founder_bank_private.holds h
  join founder_bank_private.pilot a on a.owner_id=h.owner_id and a.until_at>now()
  join founder_bank_private.policy p on p.enabled and p.terms_version=h.consent_version
  join public.money_reboot_memberships m on m.user_id=h.owner_id
  join public.money_reboot_founding_slots f on f.user_id=m.user_id and f.claimed_at is not null
  join auth.users u on u.id=m.user_id
  where h.owner_id=person and m.plan='plus' and m.founding_family and m.billing_mode='live'
    and m.stripe_subscription_id=h.subscription and m.stripe_customer_id is not null
    and m.status='active' and m.current_period_end>now() and m.verified_at<=now()
    and u.is_anonymous is false and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now())
    and not exists(select from public.money_reboot_deletion_requests d where d.user_id=person)
 );
$$;

-- One autocommit SQL statement per transition. Never hold a database
-- transaction across a Plaid request. No raw provider tokens or transaction data.
create function founder_bank_private.transition(op text, person uuid, sid uuid,
 attempt uuid default null, value text default null) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare p founder_bank_private.policy%rowtype; h founder_bank_private.holds%rowtype;
 current_login boolean; handle uuid; allowed boolean;
begin
 select * into strict p from founder_bank_private.policy where singleton for update;
 current_login:=exists(select from auth.sessions s where s.user_id=person and s.id=sid
    and (s.not_after is null or s.not_after>now()));
 if op='reserve' then
   if not current_login or not p.enabled or p.terms_version is distinct from value
    or not exists(select from founder_bank_private.pilot where owner_id=person and until_at>now())
    or founder_bank_private.eligible(person,sid) is null then return null; end if;
   -- A link URL alone cannot cause an exchange. Only expire pre-claim states.
   delete from founder_bank_private.holds where phase in ('reserved','link')
    and accepted_at<=now()-interval '10 minutes';
   if p.trial_used+(select count(*) from founder_bank_private.holds where phase='reserved')>=p.trial_limit then return null; end if;
   handle:=founder_bank_private.reserve(person,sid,value);
   if handle is null then return null; end if;
   return jsonb_build_object('intent',handle);
 end if;
 select * into h from founder_bank_private.holds where owner_id=person for update;
 if op='status' and current_login then
   if h.intent is not null then
     return jsonb_build_object('phase',h.phase,'intent',h.intent);
   end if;
   if p.enabled and p.terms_version=value and founder_bank_private.eligible(person,sid) is not null
    and exists(select from founder_bank_private.pilot where owner_id=person and until_at>now())
    and (select count(*) from founder_bank_private.holds)<p.maximum_items
    and p.trial_used+(select count(*) from founder_bank_private.holds where phase='reserved')<p.trial_limit
    then return '{"phase":"ready"}'; end if;
   return null;
 end if;
 if h.intent is null then return null; end if;
 if h.intent is distinct from attempt then return null; end if;
 allowed:=founder_bank_private.entitled(person);
 if op in ('link','poll','exchange') then
   if not allowed or not current_login or not founder_bank_private.current_hold(person,sid,attempt)
      or h.accepted_at<=now()-interval '10 minutes' then return null; end if;
   if op='link' and h.phase='reserved' and p.trial_used<p.trial_limit then
    -- Debit conservatively before the member ever receives a Hosted Link.
    -- Even an abandoned or canceled URL could have reached the provider.
    update founder_bank_private.policy set trial_used=trial_used+1 where singleton;
    update founder_bank_private.holds set phase='link',sealed=value,changed_at=now() where owner_id=person;
    return '{"ok":true}';
   elsif op='poll' and h.phase='link' then
    return jsonb_build_object('sealed',h.sealed);
   elsif op='exchange' and h.phase='link' then
    -- Commit a one-time claim before exchange. Do not retry on timeouts.
    update founder_bank_private.holds set phase='exchanging',sealed=null,changed_at=now() where owner_id=person;
    return '{"ok":true}';
   end if;
 elsif op='store' and h.phase='exchanging' then
   -- Always retain a revocable credential, even if access ended mid-exchange.
   update founder_bank_private.holds set phase='connected',sealed=value,changed_at=now() where owner_id=person;
   return '{"ok":true}';
 elsif op='read' and h.phase='connected' and allowed and current_login
   and founder_bank_private.eligible(person,sid)=h.subscription then
   return jsonb_build_object('sealed',h.sealed);
 elsif op='cancel' and current_login and h.phase in ('reserved','link') then
   delete from founder_bank_private.holds where owner_id=person;
   return '{"ok":true}';
 elsif h.phase='connected' and ((op='disconnect' and current_login) or (op='expire' and not allowed)) then
   handle:=gen_random_uuid();
   update founder_bank_private.holds set phase='removing',removal=handle,changed_at=now() where owner_id=person;
   return jsonb_build_object('sealed',h.sealed,'receipt',handle);
 elsif op='removed' and h.phase='removing' and h.removal::text=value then
   delete from founder_bank_private.holds where owner_id=person;
   return '{"ok":true}';
 end if;
 return null;
end $$;

create function founder_bank_private.due() returns table(person uuid,attempt uuid)
 language sql stable security definer set search_path='' as $$
 select h.owner_id,h.intent from founder_bank_private.holds h
 where h.phase='connected' and not founder_bank_private.entitled(h.owner_id)
 order by h.changed_at limit 10;
$$;
-- Alert operations even if a previous worker died or a member never returned.
create function founder_bank_private.unconfirmed() returns bigint
 language sql stable security definer set search_path='' as $$
 select count(*) from founder_bank_private.holds
 where phase in ('exchanging','removing') and changed_at<now()-interval '2 minutes';
$$;
revoke all on all functions in schema founder_bank_private from public, anon, authenticated, service_role;
