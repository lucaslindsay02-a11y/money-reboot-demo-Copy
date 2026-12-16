-- STAGED ONLY: no hosted migration, provider call, or entitlement mutation.
-- One immutable, service-created claim per subscription/account. Never clear
-- an uncertain external mutation automatically, even when a quote has expired.
create table money_reboot_private.renewal_change_claims (
 quote_id uuid primary key,
 user_id uuid not null references auth.users(id) on delete restrict,
 session_id uuid not null,
 subscription_id text not null check (subscription_id ~ '^sub_[A-Za-z0-9]+$'),
 expected_invoice_id text not null check (expected_invoice_id ~ '^in_[A-Za-z0-9]+$'),
 effective_at timestamptz not null,
 expires_at timestamptz not null,
 intent jsonb not null check (jsonb_typeof(intent)='object'),
 status text not null default 'reserved' check (status in ('reserved','calling_provider','needs_review','scheduled')),
 schedule_id text unique check (schedule_id ~ '^sub_sched_[A-Za-z0-9]+$'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(user_id),unique(subscription_id),
 check (expires_at<effective_at),
 check ((status='scheduled')=(schedule_id is not null))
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
 if not money_reboot_private.renewal_claim_eligible(p_user,p_session,p_sub,p_effective) then return false; end if;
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

-- Finalize only a server-verified provider readback, or hold as ambiguous.
-- Idempotent exact receipt; no automatic retry/release, even on expired session.
-- Worker MUST verify schedule ownership, both phases, zero proration and exact
-- renewal parameters before recording success (not implemented by this SQL).
create function money_reboot_private.finish_renewal_provider_call(
 p_quote uuid,p_user uuid,p_session uuid,p_schedule text,p_verified boolean
) returns boolean language plpgsql security invoker set search_path='' as $$
declare r money_reboot_private.renewal_change_claims%rowtype;
begin
 if p_quote is null or p_user is null or p_session is null or p_verified is null
 or (p_verified and (p_schedule is null or p_schedule !~ '^sub_sched_[A-Za-z0-9]+$'))
 or (not p_verified and p_schedule is not null) then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,191216));
 select * into r from money_reboot_private.renewal_change_claims
 where quote_id=p_quote and user_id=p_user and session_id=p_session for update;
 if not found then return false; end if;
 if r.status='scheduled' then return p_verified and r.schedule_id=p_schedule; end if;
 if r.status='needs_review' then return not p_verified; end if;
 if r.status<>'calling_provider' then return false; end if;
 update money_reboot_private.renewal_change_claims set status=case when p_verified then 'scheduled' else 'needs_review' end,
 schedule_id=p_schedule,updated_at=now() where quote_id=p_quote and status='calling_provider';
 return found;
end; $$;

-- Explicitly inert until an independently reviewed deployment and worker.
revoke all on function money_reboot_private.renewal_claim_eligible(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.reserve_renewal_claim(uuid,uuid,uuid,text,text,timestamptz,timestamptz,jsonb) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.begin_renewal_provider_call(uuid,uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function money_reboot_private.finish_renewal_provider_call(uuid,uuid,uuid,text,boolean) from public,anon,authenticated,service_role;
