-- Private preflight for a future Transactions-only worker. No public RPC.
-- Never put provider credentials, item identifiers or bank records here.
create schema founder_bank_private;
revoke all on schema founder_bank_private from public, anon, authenticated, service_role;
create table founder_bank_private.policy (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 maximum_items smallint not null default 0 check(maximum_items between 0 and 100),
 terms_version text check(length(terms_version) between 1 and 64),
 check(not enabled or (maximum_items>0 and terms_version is not null))
);
insert into founder_bank_private.policy default values;
create table founder_bank_private.holds (
 owner_id uuid primary key references auth.users(id) on delete restrict,
 session_id uuid not null,
 subscription text not null,
 intent uuid unique not null default gen_random_uuid(),
 consent_version text not null,
 accepted_at timestamptz not null default now()
);
revoke all on all tables in schema founder_bank_private from public, anon, authenticated, service_role;

-- The worker must verify the short-lived JWT (including exp, sub and session_id)
-- and capture affirmative consent before calling. No browser-supplied identity.
create function founder_bank_private.eligible(person uuid, sid uuid)
returns text stable language sql security definer set search_path='' as $$
 select m.stripe_subscription_id
 from public.money_reboot_memberships m
 join public.money_reboot_founding_slots f on f.user_id=m.user_id and f.claimed_at is not null
 join auth.users u on u.id=m.user_id
 join auth.sessions s on s.user_id=u.id and s.id=sid
 where m.user_id=person and m.plan='plus' and m.founding_family and m.billing_mode='live'
 and m.status='active' and m.current_period_end>now() and m.verified_at<=now()
 and m.stripe_customer_id is not null and m.stripe_subscription_id is not null
 and u.is_anonymous is false and u.email_confirmed_at is not null and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now()) and (s.not_after is null or s.not_after>now())
 and not exists(select from public.money_reboot_deletion_requests d where d.user_id=u.id)
$$;

-- Serialize across founders to bound aggregate costs. A timeout or abandoned
-- flow keeps its hold until the worker positively verifies no billable Item.
create function founder_bank_private.reserve(person uuid,sid uuid,consent text)
returns uuid language plpgsql security definer set search_path='' as $$
declare policy founder_bank_private.policy%rowtype; result uuid; sub text;
begin
 select * into policy from founder_bank_private.policy where singleton for update;
 if policy.enabled is not true or policy.terms_version is distinct from consent then return null; end if;
 sub:=founder_bank_private.eligible(person,sid);
 if sub is null or (select count(*) from founder_bank_private.holds)>=policy.maximum_items then return null; end if;
 insert into founder_bank_private.holds(owner_id,session_id,subscription,consent_version)
 values(person,sid,sub,consent) on conflict(owner_id) do nothing returning intent into result;
 return result;
end $$;

-- Require a fresh grant before exchange. A successful check is not an exchange
-- claim. Bind the actual one-time exchange to the durable Link intent state.
create function founder_bank_private.current_hold(person uuid,sid uuid,attempt uuid)
returns boolean stable language sql security definer set search_path='' as $$
 select exists(select from founder_bank_private.holds h join founder_bank_private.policy p
 on p.enabled and p.terms_version=h.consent_version
 where h.owner_id=person and h.session_id=sid and h.intent=attempt
 and h.subscription=founder_bank_private.eligible(person,sid))
$$;
revoke all on all functions in schema founder_bank_private from public, anon, authenticated,service_role;
-- No worker grant until the exchange, independent disconnect, account closure
-- and provider-removal jobs are ready and a budget has been approved.
