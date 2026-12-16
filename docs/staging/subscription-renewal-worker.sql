-- Staged, inert least-privilege worker. Both identities are NOLOGIN and the
-- singleton QA allowlist is empty; no provider call, credential or live access.
-- Review and test in disposable PostgreSQL before applying to hosted Supabase.
create role money_reboot_renewal_engine nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role money_reboot_renewal_worker nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
-- The existing database administrator must be able to administer new owners.
-- The worker is NEVER a member of the engine or of an administrator role.
grant money_reboot_renewal_engine to postgres;
grant usage,create on schema money_reboot_private to money_reboot_renewal_engine;
grant usage on schema money_reboot_private to money_reboot_renewal_worker;

create table money_reboot_private.renewal_worker_allowlist (
 singleton boolean primary key default true check (singleton),
 user_id uuid not null unique references auth.users(id) on delete restrict
);
alter table money_reboot_private.renewal_worker_allowlist enable row level security;
alter table money_reboot_private.renewal_worker_allowlist force row level security;
revoke all on money_reboot_private.renewal_worker_allowlist from public,anon,authenticated,service_role,money_reboot_renewal_worker;
grant select on money_reboot_private.renewal_worker_allowlist to money_reboot_renewal_engine;
create policy renewal_engine_allowlist_read on money_reboot_private.renewal_worker_allowlist
 for select to money_reboot_renewal_engine using (true);

-- Only the NOLOGIN engine receives table privileges, and forced RLS limits
-- them to the SINGLE explicitly opted-in QA owner. No delete/update of quotes
-- or direct modification of entitlements, users, sessions, or closure requests.
grant select,insert on money_reboot_private.renewal_quotes to money_reboot_renewal_engine;
grant select,insert on money_reboot_private.renewal_change_claims to money_reboot_renewal_engine;
grant update(status,schedule_id,updated_at) on money_reboot_private.renewal_change_claims to money_reboot_renewal_engine;
create policy renewal_engine_quote_select on money_reboot_private.renewal_quotes
 for select to money_reboot_renewal_engine
 using (exists(select 1 from money_reboot_private.renewal_worker_allowlist a where a.user_id=renewal_quotes.user_id));
create policy renewal_engine_quote_insert on money_reboot_private.renewal_quotes
 for insert to money_reboot_renewal_engine
 with check (exists(select 1 from money_reboot_private.renewal_worker_allowlist a where a.user_id=renewal_quotes.user_id));
create policy renewal_engine_claim_select on money_reboot_private.renewal_change_claims
 for select to money_reboot_renewal_engine
 using (exists(select 1 from money_reboot_private.renewal_worker_allowlist a where a.user_id=renewal_change_claims.user_id));
create policy renewal_engine_claim_insert on money_reboot_private.renewal_change_claims
 for insert to money_reboot_renewal_engine
 with check (exists(select 1 from money_reboot_private.renewal_worker_allowlist a where a.user_id=renewal_change_claims.user_id));
create policy renewal_engine_claim_update on money_reboot_private.renewal_change_claims
 for update to money_reboot_renewal_engine
 using (exists(select 1 from money_reboot_private.renewal_worker_allowlist a where a.user_id=renewal_change_claims.user_id))
 with check (exists(select 1 from money_reboot_private.renewal_worker_allowlist a where a.user_id=renewal_change_claims.user_id));

-- Internal boolean lookup legitimately needs to verify private auth.sessions
-- and the membership/closure tables. Do not grant SELECT on auth or public
-- tables to either renewal role. This one narrowly scoped lookup is owned
-- by the administrator, private, fixed search_path, and executable ONLY by
-- the engine. It checks both the exact explicitly allowlisted owner and the
-- actual confirmed, non-anonymous, current auth session; no JWT metadata.
create or replace function money_reboot_private.renewal_claim_eligible(
 p_user uuid,p_session uuid,p_sub text,p_effective timestamptz
) returns boolean language sql volatile security definer set search_path='' as $$
 select exists(select 1 from money_reboot_private.renewal_worker_allowlist a where a.user_id=p_user)
 and exists(
  select 1 from auth.sessions s join auth.users u on u.id=s.user_id
  where s.id=p_session and s.user_id=p_user
  and (s.not_after is null or s.not_after>now())
  and u.email_confirmed_at is not null and u.is_anonymous is false
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 ) and not exists(select 1 from public.money_reboot_deletion_requests d where d.user_id=p_user)
 and exists(select 1 from public.money_reboot_memberships m
 where m.user_id=p_user and m.billing_mode='test' and m.status='active'
 and m.verified_at is not null and m.current_period_end=p_effective
 and m.current_period_end>now() and m.stripe_subscription_id=p_sub
 and m.stripe_customer_id is not null);
$$;
revoke all on function money_reboot_private.renewal_claim_eligible(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role,money_reboot_renewal_worker;
grant execute on function money_reboot_private.renewal_claim_eligible(uuid,uuid,text,timestamptz) to money_reboot_renewal_engine;

-- Read-only receipt for the authenticated current session. A new session may
-- see its own pending claim, but never resume an old session's writes.
-- The provider and stored quote still need independent verification before
-- presenting a schedule as confirmed; a receipt alone cannot grant access.
create function money_reboot_private.read_renewal_claim_receipt(
 p_user uuid,p_session uuid,p_sub text,p_effective timestamptz
) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare receipt jsonb;
begin
 if not money_reboot_private.renewal_claim_eligible(p_user,p_session,p_sub,p_effective)
 then return jsonb_build_object('eligible',false); end if;
 select jsonb_build_object('status',c.status,'scheduleId',c.schedule_id,
  'effectiveAt',extract(epoch from c.effective_at)::bigint,'record',q.record,'intent',c.intent)
 into receipt
 from money_reboot_private.renewal_change_claims c join money_reboot_private.renewal_quotes q on q.quote_id=c.quote_id
 where c.user_id=p_user and c.subscription_id=p_sub;
 -- A claim for a different subscription is not invisible or retryable.
 if receipt is null and exists(select 1 from money_reboot_private.renewal_change_claims c where c.user_id=p_user)
 then return jsonb_build_object('eligible',false); end if;
 return jsonb_build_object('eligible',true,'claim',receipt);
end; $$;
revoke all on function money_reboot_private.read_renewal_claim_receipt(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;

-- The seven existing fixed, guarded procedures and read-only receipt run as a
-- narrowly privileged NOLOGIN engine, not the administrator. RLS stays active
-- because the engine neither owns the tables nor has BYPASSRLS.
do $$
declare procedure_signature text;
begin
 foreach procedure_signature in array array[
 'store_renewal_quote(uuid,uuid,uuid,text,text,timestamptz,timestamptz,jsonb)',
 'load_renewal_quote(uuid,uuid,uuid)',
 'reserve_renewal_claim(uuid,uuid,uuid,text,text,timestamptz,timestamptz,jsonb)',
 'begin_renewal_provider_call(uuid,uuid,uuid)',
 'record_renewal_schedule_created(uuid,uuid,uuid,text)',
 'begin_renewal_schedule_update(uuid,uuid,uuid,text)',
 'finish_renewal_provider_call(uuid,uuid,uuid,text,boolean)',
 'read_renewal_claim_receipt(uuid,uuid,text,timestamptz)'
 ] loop
  execute 'alter function money_reboot_private.'||procedure_signature||' security definer';
  execute 'alter function money_reboot_private.'||procedure_signature||' owner to money_reboot_renewal_engine';
  execute 'revoke all on function money_reboot_private.'||procedure_signature||' from public,anon,authenticated,service_role';
  execute 'grant execute on function money_reboot_private.'||procedure_signature||' to money_reboot_renewal_worker';
 end loop;
end $$;
revoke create on schema money_reboot_private from money_reboot_renewal_engine;
