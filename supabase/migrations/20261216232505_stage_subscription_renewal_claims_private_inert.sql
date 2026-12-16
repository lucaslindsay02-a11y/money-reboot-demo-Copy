-- Private inert schema only: no customer permissions, provider call, or entitlement mutation.
-- One immutable, service-created claim per subscription/account. Never clear
-- an uncertain external mutation automatically, even when a quote has expired.
-- Quotes are server-produced, owner/session-bound and short-lived. They can
-- be purged only if no durable provider claim references them.
create table money_reboot_private.renewal_quotes (
 quote_id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null,
 subscription_id text not null check (subscription_id ~ '^sub_[A-Za-z0-9]+$'),
 expected_invoice_id text not null check (expected_invoice_id ~ '^in_[A-Za-z0-9]+$'),
 effective_at timestamptz not null,
 expires_at timestamptz not null,
 record jsonb not null check (jsonb_typeof(record)='object' and pg_column_size(record)<=32768),
 created_at timestamptz not null default now(),
 check (expires_at<effective_at)
);
create index renewal_quotes_owner_created_idx on money_reboot_private.renewal_quotes(user_id,created_at);
alter table money_reboot_private.renewal_quotes enable row level security;
alter table money_reboot_private.renewal_quotes force row level security;
revoke all on money_reboot_private.renewal_quotes from public,anon,authenticated,service_role;

create table money_reboot_private.renewal_change_claims (
 quote_id uuid primary key references money_reboot_private.renewal_quotes(quote_id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 session_id uuid not null,
 subscription_id text not null check (subscription_id ~ '^sub_[A-Za-z0-9]+$'),
 expected_invoice_id text not null check (expected_invoice_id ~ '^in_[A-Za-z0-9]+$'),
 effective_at timestamptz not null,
 expires_at timestamptz not null,
 intent jsonb not null check (jsonb_typeof(intent)='object'),
 status text not null default 'reserved' check (status in ('reserved','calling_provider','schedule_created','updating_provider','needs_review','scheduled')),
 schedule_id text unique check (schedule_id ~ '^sub_sched_[A-Za-z0-9]+$'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(user_id),unique(subscription_id),
 check (expires_at<effective_at),
 check (status not in ('schedule_created','updating_provider','scheduled') or schedule_id is not null),
 check (status not in ('reserved','calling_provider') or schedule_id is null)
);
alter table money_reboot_private.renewal_change_claims enable row level security;
alter table money_reboot_private.renewal_change_claims force row level security;
revoke all on money_reboot_private.renewal_change_claims from public,anon,authenticated,service_role;

-- Server supplies a validated confirmStoredRenewalQuote intent, never browser JSON.
-- Keep the DB guard independently fail-closed for active session, closure and
-- current sandbox membership at time of reservation and before provider claim.
create function money_reboot_private.renewal_claim_eligible(
 p_user uuid,p_session uuid,p_sub text,p_effective timestamptz
) returns boolean language sql volatile security invoker set search_path='' as $$
 select exists(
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
-- Only a trusted backend may write the strict server-issued record. Even
-- that caller may not change an already-issued record or read another session.
create function money_reboot_private.store_renewal_quote(
 p_quote uuid,p_user uuid,p_session uuid,p_sub text,p_invoice text,
 p_effective timestamptz,p_expires timestamptz,p_record jsonb
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_quote is null or p_user is null or p_session is null or p_sub is null or p_invoice is null
 or p_effective is null or p_expires is null or p_record is null or jsonb_typeof(p_record)<>'object'
 or pg_column_size(p_record)>32768 or p_expires<=now() or p_expires>now()+interval '5 minutes'
 or p_expires>=p_effective or p_effective<=now()+interval '60 seconds'
 or p_record->>'quoteId' is distinct from p_quote::text or p_record->>'ownerId' is distinct from p_user::text
 or p_record->>'sessionId' is distinct from p_session::text
 or p_record#>>'{proposal,environment}' is distinct from 'test'
 or p_record#>>'{proposal,userId}' is distinct from p_user::text
 or p_record#>>'{proposal,subscriptionId}' is distinct from p_sub
 or p_record#>>'{proposal,invoiceId}' is distinct from p_invoice
 or p_record#>>'{proposal,effectiveAt}' is distinct from extract(epoch from p_effective)::bigint::text
 or p_record#>>'{quote,environment}' is distinct from 'test'
 or p_record#>>'{quote,userId}' is distinct from p_user::text
 or p_record#>>'{quote,subscriptionId}' is distinct from p_sub
 or p_record#>>'{quote,invoiceId}' is distinct from p_invoice
 or p_record#>>'{quote,effectiveAt}' is distinct from extract(epoch from p_effective)::bigint::text
 or p_record#>>'{quote,expiresAt}' is distinct from extract(epoch from p_expires)::bigint::text
 or p_record#>'{quote,confirmed}' is distinct from 'false'::jsonb
 or p_record#>'{quote,immediateChargeCents}' is distinct from '0'::jsonb
 then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,191216));
 if not money_reboot_private.renewal_claim_eligible(p_user,p_session,p_sub,p_effective)
 or (select count(*) from money_reboot_private.renewal_quotes where user_id=p_user and created_at>now()-interval '10 minutes')>=10
 or exists(select 1 from money_reboot_private.renewal_change_claims where user_id=p_user)
 then return false; end if;
 insert into money_reboot_private.renewal_quotes(quote_id,user_id,session_id,subscription_id,expected_invoice_id,effective_at,expires_at,record)
 values(p_quote,p_user,p_session,p_sub,p_invoice,p_effective,p_expires,p_record) on conflict do nothing;
 return found;
end; $$;
create function money_reboot_private.load_renewal_quote(
 p_quote uuid,p_user uuid,p_session uuid
) returns jsonb language sql volatile security invoker set search_path='' as $$
 select q.record from money_reboot_private.renewal_quotes q
 where q.quote_id=p_quote and q.user_id=p_user and q.session_id=p_session and q.expires_at>now()
 and money_reboot_private.renewal_claim_eligible(q.user_id,q.session_id,q.subscription_id,q.effective_at);
$$;

create function money_reboot_private.reserve_renewal_claim(
 p_quote uuid,p_user uuid,p_session uuid,p_sub text,p_invoice text,
 p_effective timestamptz,p_expires timestamptz,p_intent jsonb
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_quote is null or p_user is null or p_session is null or p_sub is null or p_invoice is null
 or p_effective is null or p_expires is null or p_intent is null
 or p_expires<=now() or p_expires>now()+interval '5 minutes' or p_expires>=p_effective
 or p_effective<=now()+interval '60 seconds'
 or p_intent->>'environment' is distinct from 'test'
 or p_intent->>'userId' is distinct from p_user::text
 or p_intent->>'subscriptionId' is distinct from p_sub
 or p_intent->>'expectedInvoiceId' is distinct from p_invoice
 or p_intent->>'effectiveAt' is distinct from (extract(epoch from p_effective)::bigint)::text
 or p_intent->>'prorationBehavior' is distinct from 'none'
 or p_intent->'accessAfterPaidRenewal' is distinct from 'true'::jsonb then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,191216));
 if not money_reboot_private.renewal_claim_eligible(p_user,p_session,p_sub,p_effective) or not exists(
  select 1 from money_reboot_private.renewal_quotes q where q.quote_id=p_quote and q.user_id=p_user and q.session_id=p_session
   and q.subscription_id=p_sub and q.expected_invoice_id=p_invoice and q.effective_at=p_effective and q.expires_at=p_expires
   and q.expires_at>now() and q.record#>'{proposal,nextItems}'=p_intent->'items'
   and q.record#>>'{proposal,targetPlan}' in ('basic','plus')
   and jsonb_typeof(q.record#>'{proposal,targetFamily}')='boolean'
   and p_intent->'metadata'=jsonb_build_object('money_reboot_user_id',p_user::text,'money_reboot_plan',q.record#>>'{proposal,targetPlan}',
      'money_reboot_family_pack',case when q.record#>'{proposal,targetFamily}'='true'::jsonb then 'true' else '' end)
 ) then return false; end if;
 insert into money_reboot_private.renewal_change_claims
 (quote_id,user_id,session_id,subscription_id,expected_invoice_id,effective_at,expires_at,intent)
 values(p_quote,p_user,p_session,p_sub,p_invoice,p_effective,p_expires,p_intent)
 on conflict do nothing;
 return found;
end; $$;

-- Return true only for the first caller. Even if the process crashes after
-- claiming but before talking to Stripe, the claim stays locked for review.
create function money_reboot_private.begin_renewal_provider_call(
 p_quote uuid,p_user uuid,p_session uuid
) returns boolean language plpgsql security invoker set search_path='' as $$
declare r money_reboot_private.renewal_change_claims%rowtype;
begin
 if p_quote is null or p_user is null or p_session is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,191216));
 select * into r from money_reboot_private.renewal_change_claims
 where quote_id=p_quote and user_id=p_user and session_id=p_session for update;
 if not found or r.status<>'reserved' or r.expires_at<=now()
 or r.effective_at<=now()+interval '60 seconds'
 or not money_reboot_private.renewal_claim_eligible(p_user,p_session,r.subscription_id,r.effective_at) then return false; end if;
 update money_reboot_private.renewal_change_claims set status='calling_provider',updated_at=now()
 where quote_id=p_quote and status='reserved';
 return found;
end; $$;

-- Persist the provider schedule ID immediately after a verified creation
-- response. An ambiguous update then retains the exact schedule for review.
create function money_reboot_private.record_renewal_schedule_created(
 p_quote uuid,p_user uuid,p_session uuid,p_schedule text
) returns boolean language plpgsql security invoker set search_path='' as $$
declare r money_reboot_private.renewal_change_claims%rowtype;
begin
 if p_quote is null or p_user is null or p_session is null or p_schedule is null or p_schedule !~ '^sub_sched_[A-Za-z0-9]+$' then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,191216));
 select * into r from money_reboot_private.renewal_change_claims where quote_id=p_quote and user_id=p_user and session_id=p_session for update;
 if not found then return false; end if;
 if r.status='schedule_created' then return r.schedule_id=p_schedule; end if;
 if r.status<>'calling_provider' then return false; end if;
 update money_reboot_private.renewal_change_claims set status='schedule_created',schedule_id=p_schedule,updated_at=now()
 where quote_id=p_quote and status='calling_provider';
 return found;
end; $$;

-- Second CAS, separately rechecking eligibility and time. Neither create
-- nor update may be issued more than once through normal request handling.
create function money_reboot_private.begin_renewal_schedule_update(
 p_quote uuid,p_user uuid,p_session uuid,p_schedule text
) returns boolean language plpgsql security invoker set search_path='' as $$
declare r money_reboot_private.renewal_change_claims%rowtype;
begin
 if p_quote is null or p_user is null or p_session is null or p_schedule is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,191216));
 select * into r from money_reboot_private.renewal_change_claims where quote_id=p_quote and user_id=p_user and session_id=p_session for update;
 if not found or r.status<>'schedule_created' or r.schedule_id is distinct from p_schedule
 or r.expires_at<=now() or r.effective_at<=now()+interval '60 seconds'
 or not money_reboot_private.renewal_claim_eligible(p_user,p_session,r.subscription_id,r.effective_at) then return false; end if;
 update money_reboot_private.renewal_change_claims set status='updating_provider',updated_at=now()
 where quote_id=p_quote and status='schedule_created';
 return found;
end; $$;

-- Finalize only a server-verified readback after the update CAS. The hold
-- path preserves a known provider ID instead of losing the recovery handle.
-- No automatic retry/release even on an expired session.
create function money_reboot_private.finish_renewal_provider_call(
 p_quote uuid,p_user uuid,p_session uuid,p_schedule text,p_verified boolean
) returns boolean language plpgsql security invoker set search_path='' as $$
declare r money_reboot_private.renewal_change_claims%rowtype;
begin
 if p_quote is null or p_user is null or p_session is null or p_verified is null
 or (p_schedule is not null and p_schedule !~ '^sub_sched_[A-Za-z0-9]+$')
 or (p_verified and p_schedule is null) then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,191216));
 select * into r from money_reboot_private.renewal_change_claims
 where quote_id=p_quote and user_id=p_user and session_id=p_session for update;
 if not found or (r.schedule_id is not null and p_schedule is not null and r.schedule_id<>p_schedule) then return false; end if;
 if r.status='scheduled' then return p_verified and r.schedule_id=p_schedule; end if;
 if r.status='needs_review' then return not p_verified and (p_schedule is null or r.schedule_id=p_schedule); end if;
 if p_verified and (r.status<>'updating_provider' or r.schedule_id is distinct from p_schedule) then return false; end if;
 if not p_verified and r.status not in ('reserved','calling_provider','schedule_created','updating_provider') then return false; end if;
 update money_reboot_private.renewal_change_claims set status=case when p_verified then 'scheduled' else 'needs_review' end,
 schedule_id=coalesce(r.schedule_id,p_schedule),updated_at=now() where quote_id=p_quote;
 return found;
end; $$;

-- Explicitly inert until an independently reviewed deployment and worker.
revoke all on function money_reboot_private.renewal_claim_eligible(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.reserve_renewal_claim(uuid,uuid,uuid,text,text,timestamptz,timestamptz,jsonb) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.begin_renewal_provider_call(uuid,uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.finish_renewal_provider_call(uuid,uuid,uuid,text,boolean) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.record_renewal_schedule_created(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.begin_renewal_schedule_update(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.store_renewal_quote(uuid,uuid,uuid,text,text,timestamptz,timestamptz,jsonb) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.load_renewal_quote(uuid,uuid,uuid) from public,anon,authenticated,service_role;
