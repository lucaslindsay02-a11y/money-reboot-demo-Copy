-- STAGING ONLY; requires bank-sandbox-store.sql and bank-sandbox-link-intent.sql.
-- This is an isolated reviewed bank ledger, NOT the app's manual financial plan.
begin;
alter table bank_sandbox_private.connections add column disconnect_claim uuid,
 add column disconnect_session uuid,add column disconnect_started timestamptz,
 add column disconnect_review boolean not null default false, add column last_sync_started timestamptz,
 add check((disconnect_claim is null)=(disconnect_session is null) and
 (disconnect_claim is null)=(disconnect_started is null) and
 (disconnect_claim is null or state='disconnecting') and
 (not disconnect_review or disconnect_claim is not null));
alter table bank_sandbox_private.transactions add column review_id uuid not null default gen_random_uuid(),
 add column review_version uuid not null default gen_random_uuid(),
 add column decision text not null default 'unreviewed' check(decision in ('unreviewed','approved','ignored')),
 add unique(review_id);
create index bank_sandbox_review_page on bank_sandbox_private.transactions(owner_id,connection_id,((row_data->>'date')) desc,review_id);
-- Receipt contains no provider identifier, bank data or encryption envelope.
-- Exact service-only claim permits safe local finalization replay (not remote
-- revocation replay) if a database response was lost after commit.
create table bank_sandbox_private.disconnect_receipts(
 owner_id uuid not null references auth.users(id) on delete cascade,
 connection_id uuid not null,
 claim_id uuid not null,
 session_id uuid not null,
 completed_at timestamptz not null default now(),
 primary key(owner_id,connection_id)
);
alter table bank_sandbox_private.disconnect_receipts enable row level security;
alter table bank_sandbox_private.disconnect_receipts force row level security;
-- Preserve internal review IDs and decisions only when the entire normalized
-- row is unchanged. Corrections invalidate previous approval; removals delete
-- its reviewed entry. One atomic snapshot, no manual-record writes.
create or replace function public.money_reboot_bank_sandbox_commit(p_owner uuid,p_session uuid,p_connection uuid,p_expected_revision bigint,p_expected_cursor text,p_next_cursor text,p_rows jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 if p_expected_revision is null or p_expected_revision<1 or p_expected_cursor is null or p_next_cursor is null
 or length(p_next_cursor)>4096 or p_next_cursor='now' or (p_expected_cursor<>'' and p_next_cursor='')
 or not bank_sandbox_private.valid_rows(p_rows)
 then raise exception 'Invalid bank batch' using errcode='23514'; end if;
 update bank_sandbox_private.connections set cursor=p_next_cursor,revision=revision+1
 where owner_id=p_owner and connection_id=p_connection and state='active'
 and revision=p_expected_revision and cursor=p_expected_cursor;
 if not found then return false; end if;
 delete from bank_sandbox_private.transactions t where t.owner_id=p_owner and t.connection_id=p_connection
 and not exists(select 1 from jsonb_array_elements(p_rows) as v(value) where v.value->>'id'=t.source_id);
 insert into bank_sandbox_private.transactions as t(owner_id,connection_id,source_id,row_data)
 select p_owner,p_connection,value->>'id',value from jsonb_array_elements(p_rows)
 on conflict(owner_id,connection_id,source_id) do update set row_data=excluded.row_data,decision='unreviewed',review_version=gen_random_uuid()
 where t.row_data is distinct from excluded.row_data;
 return true;
end;
$$;
-- Bounded page. Public response contains internal review identifiers and
-- display fields only. Offset beyond page zero requires exact revision.
create function public.money_reboot_bank_review_list(p_owner uuid,p_session uuid,p_connection uuid,p_offset integer,p_revision bigint)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare rev bigint; n bigint; rows jsonb;
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 if p_offset is null or p_offset<0 or p_offset>30000 or (p_offset>0 and p_revision is null) then raise exception 'Invalid page' using errcode='23514'; end if;
 select revision into rev from bank_sandbox_private.connections where owner_id=p_owner and connection_id=p_connection and state='active';
 if not found then return null; end if;
 if p_revision is not null and p_revision<>rev then return jsonb_build_object('status','stale'); end if;
 select count(*) into n from bank_sandbox_private.transactions where owner_id=p_owner and connection_id=p_connection;
 select coalesce(jsonb_agg(r.data order by r.day desc,r.review_id),'[]'::jsonb) into rows from (
 select t.review_id,t.row_data->>'date' as day,jsonb_build_object(
 'reviewId',t.review_id,'version',t.review_version,'date',t.row_data->>'date','label',t.row_data->>'label',
 'cents',t.row_data->'cents','currency',t.row_data->'currency','direction',t.row_data->>'direction',
 'pending',t.row_data->'pending','type',t.row_data->'suggestedType','category',t.row_data->>'suggestedCategory',
 'reason',t.row_data->'reviewReason','decision',t.decision) as data
 from bank_sandbox_private.transactions t where t.owner_id=p_owner and t.connection_id=p_connection
 order by t.row_data->>'date' desc,t.review_id offset p_offset limit 50
 ) r;
 return jsonb_build_object('status','ready','revision',rev,'rows',rows,'nextOffset',case when p_offset+50<n then p_offset+50 else null end);
end;
$$;
-- Approval is reversible in the isolated bank ledger. A row marked approved
-- is NOT posted to manual budget, balance or spending data. Changing or
-- removing a provider row invalidates approval. Excluded rows cannot approve.
create function public.money_reboot_bank_review_decide(p_owner uuid,p_session uuid,p_connection uuid,p_review uuid,p_version uuid,p_decision text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 if p_review is null or p_version is null or p_decision is null or p_decision not in ('approved','ignored','unreviewed') then raise exception 'Invalid review' using errcode='23514'; end if;
 perform 1 from bank_sandbox_private.connections where owner_id=p_owner and connection_id=p_connection and state='active' for update;
 if not found then return false; end if;
 update bank_sandbox_private.transactions set decision=p_decision,review_version=gen_random_uuid()
 where owner_id=p_owner and connection_id=p_connection and review_id=p_review and review_version=p_version
 and (p_decision<>'approved' or (row_data->'reviewReason'='null'::jsonb and row_data->'pending'='false'::jsonb and row_data->>'currency'='USD'
 and (row_data->>'cents')::numeric>0 and ( (row_data->>'direction'='outflow' and row_data->>'suggestedType'='Expense')
 or (row_data->>'direction'='inflow' and row_data->>'suggestedType'='Income'))));
 if not found then return false; end if;
 -- Serialize decisions with sync and ensure page snapshots invalidate.
 update bank_sandbox_private.connections set revision=revision+1 where owner_id=p_owner and connection_id=p_connection;
 return true;
end;
$$;
-- One-way claim: state flips and revision moves before any remote call.
-- Neither a stale sync commit nor a new read can use the active store after it.
create function public.money_reboot_bank_disconnect_begin(p_owner uuid,p_session uuid,p_connection uuid,p_claim uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r bank_sandbox_private.connections%rowtype;
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 if p_claim is null then raise exception 'Invalid claim' using errcode='23514'; end if;
 select * into r from bank_sandbox_private.connections where owner_id=p_owner and connection_id=p_connection for update;
 if not found then
  if exists(select 1 from bank_sandbox_private.disconnect_receipts where owner_id=p_owner and connection_id=p_connection) then return jsonb_build_object('status','disconnected'); end if;
  return null;
 end if;
 if r.state<>'active' then return jsonb_build_object('status',case when r.disconnect_review then 'review' else 'disconnecting' end); end if;
 update bank_sandbox_private.connections set state='disconnecting',revision=revision+1,disconnect_claim=p_claim,disconnect_session=p_session,disconnect_started=now()
 where owner_id=p_owner and connection_id=p_connection;
 return jsonb_build_object('status','claimed','sealed',r.sealed);
end;
$$;
-- The exact internal claim is required, even after session revocation/closure.
-- Only call after a successful Plaid API /item/remove response. No browser RPC.
create function public.money_reboot_bank_disconnect_finish(p_owner uuid,p_session uuid,p_connection uuid,p_claim uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_owner is null or p_session is null or p_connection is null or p_claim is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text,191216));
 if exists(select 1 from bank_sandbox_private.disconnect_receipts where owner_id=p_owner and connection_id=p_connection and claim_id=p_claim and session_id=p_session) then return true; end if;
 perform 1 from bank_sandbox_private.connections where owner_id=p_owner and connection_id=p_connection and state='disconnecting' and disconnect_claim=p_claim and disconnect_session=p_session for update;
 if not found then return false; end if;
 delete from bank_sandbox_private.transactions where owner_id=p_owner and connection_id=p_connection;
 -- Terminal historical intent stays for rate limits. Never expose sealed token.
 update bank_sandbox_private.link_intents set state='abandoned',sealed_link=null,review_item=null,review_access=null
 where owner_id=p_owner and intent_id=p_connection and state='connected';
 delete from bank_sandbox_private.connections where owner_id=p_owner and connection_id=p_connection;
 insert into bank_sandbox_private.disconnect_receipts(owner_id,connection_id,claim_id,session_id) values(p_owner,p_connection,p_claim,p_session);
 return true;
end;
$$;
-- On an uncertain provider result retain encrypted token for authorized
-- operator reconciliation, keep sync/review blocked, never blindly retry.
create function public.money_reboot_bank_disconnect_review(p_owner uuid,p_session uuid,p_connection uuid,p_claim uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_owner is null or p_session is null or p_connection is null or p_claim is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text,191216));
 update bank_sandbox_private.connections set disconnect_review=true
 where owner_id=p_owner and connection_id=p_connection and disconnect_claim=p_claim and disconnect_session=p_session and state='disconnecting';
 return found;
end;
$$;
-- Status lookup works across a newly verified session for the same owner;
-- unrelated owners are denied, and no tokens/rows/claim IDs are returned.
create function public.money_reboot_bank_connection_status(p_owner uuid,p_session uuid,p_connection uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare s text;
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 select case when state='active' then 'active' when disconnect_review then 'review' else 'disconnecting' end into s
 from bank_sandbox_private.connections where owner_id=p_owner and connection_id=p_connection;
 if found then return s; end if;
 if exists(select 1 from bank_sandbox_private.disconnect_receipts where owner_id=p_owner and connection_id=p_connection) then return 'disconnected'; end if;
 return null;
end;
$$;
-- Rate-limit manual QA sync attempts, including failed provider calls.
create function public.money_reboot_bank_sync_permit(p_owner uuid,p_session uuid,p_connection uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 update bank_sandbox_private.connections set last_sync_started=now()
 where owner_id=p_owner and connection_id=p_connection and state='active'
 and (last_sync_started is null or last_sync_started<now()-interval '30 seconds');
 return found;
end;
$$;
create function public.money_reboot_bank_connection_current(p_owner uuid,p_session uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r bank_sandbox_private.connections%rowtype;
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 select * into r from bank_sandbox_private.connections where owner_id=p_owner order by connection_id limit 1;
 if not found then return null; end if;
 return jsonb_build_object('connectionId',r.connection_id,'status',case when r.state='active' then 'active' when r.disconnect_review then 'review' else 'disconnecting' end);
end;
$$;
revoke all on bank_sandbox_private.disconnect_receipts from public,anon,authenticated,service_role;
revoke all on function public.money_reboot_bank_sandbox_commit(uuid,uuid,uuid,bigint,text,text,jsonb),public.money_reboot_bank_review_list(uuid,uuid,uuid,integer,bigint),public.money_reboot_bank_review_decide(uuid,uuid,uuid,uuid,uuid,text),public.money_reboot_bank_disconnect_begin(uuid,uuid,uuid,uuid),public.money_reboot_bank_disconnect_finish(uuid,uuid,uuid,uuid),public.money_reboot_bank_disconnect_review(uuid,uuid,uuid,uuid),public.money_reboot_bank_connection_status(uuid,uuid,uuid),public.money_reboot_bank_connection_current(uuid,uuid),public.money_reboot_bank_sync_permit(uuid,uuid,uuid) from public,anon,authenticated,service_role;
commit;
