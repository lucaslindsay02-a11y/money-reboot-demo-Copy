-- Preserves the disabled Sandbox interlock; abort on any active rollout.
do $$
begin
 if exists(select 1 from money_reboot_private.renewal_change_claims)
 or exists(select 1 from money_reboot_private.renewal_worker_allowlist)
 or exists(select 1 from pg_roles where rolname in ('money_reboot_renewal_worker','money_reboot_renewal_engine') and rolcanlogin)
 then raise exception 'renewal schema is no longer inert'; end if;
end $$;
-- Inert schema upgrade; worker remains NOLOGIN. A historical receipt is never
-- deleted. Only conclusively settled claims stop blocking future renewals.
alter table money_reboot_private.renewal_change_claims
 drop constraint renewal_change_claims_status_check,
 drop constraint renewal_change_claims_user_id_key,
 drop constraint renewal_change_claims_subscription_id_key,
 add column completion_invoice_id text,
 add column completion_period_start timestamptz,
 add column completion_period_end timestamptz,
 add column completion_terminal_at timestamptz,
 add column completed_at timestamptz,
 add constraint renewal_change_claims_status_check
  check (status in ('reserved','calling_provider','schedule_created','updating_provider','needs_review','scheduled','completed')),
 add constraint renewal_change_claims_completion_check check (
  (status <> 'completed' and completion_invoice_id is null and completion_period_start is null and completion_period_end is null and completion_terminal_at is null and completed_at is null)
  or (status='completed' and schedule_id is not null and completion_invoice_id is not null and completion_invoice_id ~ '^in_[A-Za-z0-9]+$'
   and completion_invoice_id<>expected_invoice_id and completion_period_start is not null and completion_period_end is not null
   and completion_terminal_at is not null and completed_at is not null
   and completion_period_start>effective_at and completion_period_end>completion_period_start and completion_terminal_at>effective_at
   and completed_at>=completion_period_start and completed_at>=completion_terminal_at));
create unique index renewal_active_owner_unique on money_reboot_private.renewal_change_claims(user_id) where status<>'completed';
create unique index renewal_active_subscription_unique on money_reboot_private.renewal_change_claims(subscription_id) where status<>'completed';
grant update(completion_invoice_id,completion_period_start,completion_period_end,completion_terminal_at,completed_at)
 on money_reboot_private.renewal_change_claims to money_reboot_renewal_engine;

-- Independent least-privilege membership proof; only the NOLOGIN engine
-- can ask this boolean question. No direct customer data access is granted.
create function money_reboot_private.renewal_completion_membership_matches(
 p_user uuid,p_session uuid,p_sub text,p_effective timestamptz,p_customer text,p_plan text
) returns boolean language sql volatile security definer set search_path='' as $$
 select money_reboot_private.renewal_claim_eligible(p_user,p_session,p_sub,p_effective)
 and exists(select 1 from public.money_reboot_memberships m
  where m.user_id=p_user and m.stripe_subscription_id=p_sub and m.stripe_customer_id=p_customer
  and m.plan=p_plan and m.billing_mode='test' and m.status='active' and m.current_period_end=p_effective);
$$;
revoke all on function money_reboot_private.renewal_completion_membership_matches(uuid,uuid,text,timestamptz,text,text) from public,anon,authenticated,service_role,money_reboot_renewal_worker;
grant execute on function money_reboot_private.renewal_completion_membership_matches(uuid,uuid,text,timestamptz,text,text) to money_reboot_renewal_engine;

-- Trusted worker only; actual provider evidence is independently fetched and
-- verified in server code. This CAS also checks current session, closure,
-- the new paid membership term, and exact historical receipt under the lock.
create function money_reboot_private.complete_renewal_claim(
 p_quote uuid,p_user uuid,p_session uuid,p_sub text,p_schedule text,p_invoice text,
 p_period_start timestamptz,p_period_end timestamptz,p_terminal timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
declare r record; next_end numeric;
begin
 if p_quote is null or p_user is null or p_session is null or p_sub is null or p_schedule is null or p_invoice is null
 or p_invoice !~ '^in_[A-Za-z0-9]+$' or p_period_start is null or p_period_end is null or p_terminal is null
 or p_period_start>now() or p_terminal>now() or p_period_end<=now()+interval '60 seconds'
 or p_period_end<=p_period_start then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,191216));
 if not money_reboot_private.renewal_claim_eligible(p_user,p_session,p_sub,p_period_end) then return false; end if;
 select c.*,q.record into r from money_reboot_private.renewal_change_claims c
 join money_reboot_private.renewal_quotes q on q.quote_id=c.quote_id
 where c.quote_id=p_quote and c.user_id=p_user and c.subscription_id=p_sub and c.schedule_id=p_schedule for update of c;
 if not found or r.status<>'scheduled' or r.expected_invoice_id=p_invoice
 or jsonb_typeof(r.record->'nextPeriodEnd') is distinct from 'number'
 or not money_reboot_private.renewal_completion_membership_matches(p_user,p_session,p_sub,p_period_end,r.record#>>'{proposal,customerId}',r.record#>>'{proposal,targetPlan}')
 then return false; end if;
 next_end:=(r.record->>'nextPeriodEnd')::numeric;
 if next_end-extract(epoch from r.effective_at) not between 27*86400 and 32*86400
 or extract(epoch from p_period_start)<next_end or extract(epoch from p_terminal)<next_end then return false; end if;
 update money_reboot_private.renewal_change_claims set status='completed',completion_invoice_id=p_invoice,
  completion_period_start=p_period_start,completion_period_end=p_period_end,completion_terminal_at=p_terminal,
  completed_at=now(),updated_at=now() where quote_id=p_quote and status='scheduled';
 return found;
end; $$;
revoke all on function money_reboot_private.complete_renewal_claim(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant create on schema money_reboot_private to money_reboot_renewal_engine;
alter function money_reboot_private.complete_renewal_claim(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz,timestamptz) owner to money_reboot_renewal_engine;
revoke create on schema money_reboot_private from money_reboot_renewal_engine;
grant execute on function money_reboot_private.complete_renewal_claim(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz,timestamptz) to money_reboot_renewal_worker;

-- Preserve the existing procedure ownership and grants.
create or replace function money_reboot_private.store_renewal_quote(
 p_quote uuid,p_user uuid,p_session uuid,p_sub text,p_invoice text,
 p_effective timestamptz,p_expires timestamptz,p_record jsonb
) returns boolean language plpgsql security definer set search_path='' as $$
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
 or exists(select 1 from money_reboot_private.renewal_change_claims where user_id=p_user and status<>'completed')
 then return false; end if;
 insert into money_reboot_private.renewal_quotes(quote_id,user_id,session_id,subscription_id,expected_invoice_id,effective_at,expires_at,record)
 values(p_quote,p_user,p_session,p_sub,p_invoice,p_effective,p_expires,p_record) on conflict do nothing;
 return found;
end; $$;
create or replace function money_reboot_private.read_renewal_claim_receipt(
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
 where c.user_id=p_user and c.subscription_id=p_sub and c.status<>'completed';
 -- A claim for a different subscription is not invisible or retryable.
 if receipt is null and exists(select 1 from money_reboot_private.renewal_change_claims c where c.user_id=p_user and c.status<>'completed')
 then return jsonb_build_object('eligible',false); end if;
 return jsonb_build_object('eligible',true,'claim',receipt);
end; $$;
