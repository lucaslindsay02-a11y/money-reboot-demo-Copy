-- Disabled bank QA foundation. No owners enabled, no grants, no customer data.
-- STAGING ONLY. Isolated Postgres fixture; do not install on hosted Supabase
-- until endpoint, key rotation, retention and account closure/revocation reviewed.

create schema bank_sandbox_private;
revoke all on schema bank_sandbox_private from public,anon,authenticated;
create table bank_sandbox_private.allowed_owners (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 enabled boolean not null default false
);
create table bank_sandbox_private.connections (
 connection_id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete restrict,
 item_id text not null unique check (length(item_id) between 1 and 256),
 mode text not null default 'sandbox' check (mode='sandbox'),
 state text not null default 'active' check (state in ('active','disconnecting')),
 sealed jsonb not null check (
   jsonb_typeof(sealed)='object' and sealed ?& array['version','iv','ciphertext']
   and sealed - array['version','iv','ciphertext']='{}'::jsonb
   and sealed->'version'='1'::jsonb and jsonb_typeof(sealed->'iv')='string' and jsonb_typeof(sealed->'ciphertext')='string' and sealed->>'iv' ~ '^[A-Za-z0-9_-]{16}$'
   and length(sealed->>'ciphertext') between 23 and 1024 and sealed->>'ciphertext' ~ '^[A-Za-z0-9_-]+$'),
 cursor text not null default '' check (length(cursor)<=4096 and cursor <> 'now'),
 revision bigint not null default 1 check (revision>=1),
 unique(owner_id,connection_id)
);
create table bank_sandbox_private.transactions (
 owner_id uuid not null,
 connection_id uuid not null,
 source_id text not null check(length(source_id) between 1 and 256),
 row_data jsonb not null,
 primary key(owner_id,connection_id,source_id),
 foreign key(owner_id,connection_id) references bank_sandbox_private.connections(owner_id,connection_id) on delete restrict,
 check(jsonb_typeof(row_data)='object' and row_data->>'id'=source_id)
);
alter table bank_sandbox_private.allowed_owners enable row level security;
alter table bank_sandbox_private.connections enable row level security;
alter table bank_sandbox_private.transactions enable row level security;
alter table bank_sandbox_private.allowed_owners force row level security;
alter table bank_sandbox_private.connections force row level security;
alter table bank_sandbox_private.transactions force row level security;
-- No client policies; all data, including provider IDs and encrypted tokens,
-- stays private. Authenticated API users cannot use these service RPCs.
-- Session binding is based on a cryptographically verified bearer in the Edge
-- Function. The service-role-only helper rechecks database state, no browser
-- supplied identity or flags are trusted. Lock same owner as closure request
-- insertion; lock the session row to serialize with session revocation.
create function bank_sandbox_private.assert_active(p_owner uuid,p_session uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if p_owner is null or p_session is null then raise exception 'Sandbox access denied' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text,191216));
 -- FOR SHARE conflicts with deletion or revocation updates of the session,
 -- owner and allowlist rows. These locks are held only for the DB transaction.
 perform 1 from auth.sessions s join auth.users u on u.id=s.user_id
 join bank_sandbox_private.allowed_owners a on a.owner_id=u.id
 where s.id=p_session and s.user_id=p_owner
 and (s.not_after is null or s.not_after>now()) and u.email_confirmed_at is not null
 and not u.is_anonymous and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now()) and a.enabled
 for share of s,u,a;
 if not found or exists(select 1 from public.money_reboot_deletion_requests d where d.user_id=p_owner)
 then raise exception 'Sandbox access denied' using errcode='42501'; end if;
end;
$$;
-- Validate normalized JSON. Unknown fields rejected to avoid raw provider
-- payload or user data accidentally entering this store.
create function bank_sandbox_private.valid_rows(p_rows jsonb)
returns boolean language plpgsql immutable security invoker set search_path=''
as $$
declare r jsonb;
begin
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>30000 or octet_length(p_rows::text)>8000000 then return false; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(r)<>'object' or not (r ?& array['id','accountId','pendingId','date','label','cents','currency','direction','pending','suggestedType','suggestedCategory','reviewReason'])
  or r - array['id','accountId','pendingId','date','label','cents','currency','direction','pending','suggestedType','suggestedCategory','reviewReason'] <> '{}'::jsonb
  or jsonb_typeof(r->'id')<>'string' or length(r->>'id') not between 1 and 256
  or jsonb_typeof(r->'accountId')<>'string' or length(r->>'accountId') not between 1 and 256
  or (r->'pendingId'<>'null'::jsonb and (jsonb_typeof(r->'pendingId')<>'string' or length(r->>'pendingId') not between 1 and 256))
  or jsonb_typeof(r->'date')<>'string' or r->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  or jsonb_typeof(r->'label')<>'string' or length(r->>'label')>120
  or (r->'cents'<>'null'::jsonb and (jsonb_typeof(r->'cents')<>'number' or r->>'cents' !~ '^[0-9]{1,11}$' or (r->>'cents')::numeric>10000000000 or r->>'currency' is distinct from 'USD'))
  or (r->'currency'<>'null'::jsonb and (jsonb_typeof(r->'currency')<>'string' or r->>'currency' !~ '^[A-Z]{3}$'))
  or jsonb_typeof(r->'direction')<>'string' or coalesce(r->>'direction','') not in ('inflow','outflow','none')
  or jsonb_typeof(r->'pending')<>'boolean'
  or (r->'suggestedType'<>'null'::jsonb and coalesce(r->>'suggestedType','') not in ('Income','Expense'))
  or coalesce(r->>'suggestedCategory','') not in ('Housing','Food','Transport','Shopping','Entertainment','Utilities','Other')
  or (r->'reviewReason'<>'null'::jsonb and coalesce(r->>'reviewReason','') not in ('pending','non_usd','amount_review','transfer_or_debt_payment','unclassified_or_refund'))
  or (r->'reviewReason'='null'::jsonb and (r->'suggestedType'='null'::jsonb or r->'cents'='null'::jsonb or r->'cents'='0'::jsonb or r->'pending'='true'::jsonb))
  or (r->'reviewReason'<>'null'::jsonb and r->'suggestedType'<>'null'::jsonb)
  then return false; end if;
  -- Invalid calendar dates fail with an exception, aborting the transaction.
  if to_char((r->>'date')::date,'YYYY-MM-DD')<>r->>'date' then return false; end if;
 end loop;
 return (select count(*)=count(distinct value->>'id') from jsonb_array_elements(p_rows));
end;
$$;
create function public.money_reboot_bank_sandbox_read(p_owner uuid,p_session uuid,p_connection uuid)
returns jsonb language plpgsql security invoker set search_path=''
as $$
declare result jsonb;
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 select jsonb_build_object('owner',c.owner_id,'connectionId',c.connection_id,'mode',c.mode,'state',c.state,
 'revision',c.revision,'cursor',c.cursor,'sealed',c.sealed,
 'transactions',coalesce((select jsonb_agg(t.row_data order by t.source_id) from bank_sandbox_private.transactions t
 where t.owner_id=p_owner and t.connection_id=p_connection),'[]'::jsonb)) into result
 from bank_sandbox_private.connections c where c.owner_id=p_owner and c.connection_id=p_connection and c.state='active';
 return result;
end;
$$;
create function public.money_reboot_bank_sandbox_commit(p_owner uuid,p_session uuid,p_connection uuid,p_expected_revision bigint,p_expected_cursor text,p_next_cursor text,p_rows jsonb)
returns boolean language plpgsql security invoker set search_path=''
as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 if p_expected_revision is null or p_expected_revision<1 or p_expected_cursor is null or p_next_cursor is null
 or length(p_next_cursor)>4096 or p_next_cursor='now' or not bank_sandbox_private.valid_rows(p_rows)
 then raise exception 'Invalid bank batch' using errcode='23514'; end if;
 update bank_sandbox_private.connections set cursor=p_next_cursor,revision=revision+1
 where owner_id=p_owner and connection_id=p_connection and mode='sandbox' and state='active'
 and revision=p_expected_revision and cursor=p_expected_cursor;
 if not found then return false; end if;
 -- Entire replacement is atomic with revision/cursor advancement. No manual
 -- financial plan data touched; later review decisions live separately.
 delete from bank_sandbox_private.transactions where owner_id=p_owner and connection_id=p_connection;
 insert into bank_sandbox_private.transactions(owner_id,connection_id,source_id,row_data)
 select p_owner,p_connection,value->>'id',value from jsonb_array_elements(p_rows);
 return true;
end;
$$;
-- No runtime grants in the staging contract; test harness alone grants
-- service role. Never grant these RPCs to anon/authenticated.
revoke all on all tables in schema bank_sandbox_private from public,anon,authenticated,service_role;
revoke all on all functions in schema bank_sandbox_private from public,anon,authenticated,service_role;
revoke all on schema bank_sandbox_private from service_role;
revoke all on function public.money_reboot_bank_sandbox_read(uuid,uuid,uuid),public.money_reboot_bank_sandbox_commit(uuid,uuid,uuid,bigint,text,text,jsonb) from public,anon,authenticated,service_role;

-- STAGING ONLY; requires bank-sandbox-store.sql. No hosted grants or migration.

create function bank_sandbox_private.valid_envelope(v jsonb)
returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(jsonb_typeof(v)='object' and v ?& array['version','iv','ciphertext']
 and v-array['version','iv','ciphertext']='{}'::jsonb and v->'version'='1'::jsonb
 and jsonb_typeof(v->'iv')='string' and v->>'iv' ~ '^[A-Za-z0-9_-]{16}$'
 and jsonb_typeof(v->'ciphertext')='string' and length(v->>'ciphertext') between 23 and 1024
 and v->>'ciphertext' ~ '^[A-Za-z0-9_-]+$',false);
$$;
create table bank_sandbox_private.link_intents (
 intent_id uuid primary key,
 owner_id uuid not null references auth.users(id) on delete restrict,
 session_id uuid not null,
 state text not null default 'reserved' check(state in ('reserved','ready','exchanging','connected','review','abandoned')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '10 minutes',
 last_checked timestamptz,
 sealed_link jsonb check(sealed_link is null or bank_sandbox_private.valid_envelope(sealed_link)),
 review_item text check(review_item is null or length(review_item) between 1 and 256),
 review_access jsonb check(review_access is null or bank_sandbox_private.valid_envelope(review_access)),
 check((review_item is null)=(review_access is null)),
 check(review_item is null or state='review'),
 check(state <> 'ready' or sealed_link is not null)
);
create unique index bank_sandbox_one_open_link on bank_sandbox_private.link_intents(owner_id)
 where state in ('reserved','ready','exchanging','review');
create index bank_sandbox_link_rate on bank_sandbox_private.link_intents(owner_id,created_at);
alter table bank_sandbox_private.link_intents enable row level security;
alter table bank_sandbox_private.link_intents force row level security;
-- Service RPCs only, session derived from verified Auth bearer, never browser.
-- Reserve before the provider call. At most one connection per fictional owner
-- pending more comprehensive duplicate account detection and revocation work.
create function public.money_reboot_bank_link_reserve(p_owner uuid,p_session uuid,p_intent uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 if p_intent is null then raise exception 'Invalid intent' using errcode='23514'; end if;
 -- Reserved means no URL has been returned to the user. A crashed reservation
 -- can expire safely. Ready/exchanging/review never auto-reset or re-exchange.
 update bank_sandbox_private.link_intents set state='abandoned'
 where owner_id=p_owner and state='reserved' and expires_at<=now();
 if exists(select 1 from bank_sandbox_private.connections where owner_id=p_owner)
 or exists(select 1 from bank_sandbox_private.link_intents where owner_id=p_owner and state in ('reserved','ready','exchanging','review'))
 or (select count(*) from bank_sandbox_private.link_intents where owner_id=p_owner and created_at>now()-interval '24 hours')>=5
 then return false; end if;
 insert into bank_sandbox_private.link_intents(intent_id,owner_id,session_id) values(p_intent,p_owner,p_session);
 return true;
end;
$$;
create function public.money_reboot_bank_link_ready(p_owner uuid,p_session uuid,p_intent uuid,p_sealed jsonb,p_expires timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 if not bank_sandbox_private.valid_envelope(p_sealed) or p_expires is null or p_expires<=now() or p_expires>now()+interval '11 minutes' then raise exception 'Invalid Link result' using errcode='23514'; end if;
 update bank_sandbox_private.link_intents set state='ready',sealed_link=p_sealed,expires_at=least(expires_at,p_expires)
 where owner_id=p_owner and session_id=p_session and intent_id=p_intent and state='reserved' and expires_at>now();
 return found;
end;
$$;
-- Owner/session guard and five-second polling throttle. Return only the sealed
-- link to the trusted service; the browser receives sanitized status.
create function public.money_reboot_bank_link_inspect(p_owner uuid,p_session uuid,p_intent uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r bank_sandbox_private.link_intents%rowtype;
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 select * into r from bank_sandbox_private.link_intents where owner_id=p_owner and session_id=p_session and intent_id=p_intent for update;
 if not found then return null; end if;
 if r.state='ready' and r.expires_at<=now() then
  update bank_sandbox_private.link_intents set state='review' where intent_id=p_intent;
  return jsonb_build_object('state','review');
 end if;
 if r.state<>'ready' then return jsonb_build_object('state',r.state); end if;
 if r.last_checked is not null and r.last_checked>now()-interval '5 seconds' then return jsonb_build_object('state','throttled'); end if;
 update bank_sandbox_private.link_intents set last_checked=now() where intent_id=p_intent;
 return jsonb_build_object('state','ready','sealed',r.sealed_link);
end;
$$;
-- Recover the current same-session intent after browser reload, without
-- returning the capability URL, provider IDs, credentials or bank records.
create function public.money_reboot_bank_link_resume(p_owner uuid,p_session uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r bank_sandbox_private.link_intents%rowtype;
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 select * into r from bank_sandbox_private.link_intents where owner_id=p_owner and session_id=p_session and state in ('reserved','ready','exchanging','review','connected') order by created_at desc limit 1 for update;
 if not found then return null; end if;
 if r.state='ready' and r.expires_at<=now() then
  update bank_sandbox_private.link_intents set state='review' where intent_id=r.intent_id;
  r.state:='review';
 end if;
 return jsonb_build_object('intentId',r.intent_id,'state',r.state);
end;
$$;
-- Critical one-way compare-and-swap. No retry of a provider exchange after
-- entering exchanging, even if the response is lost or the runtime crashes.
create function public.money_reboot_bank_link_claim(p_owner uuid,p_session uuid,p_intent uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 update bank_sandbox_private.link_intents set state='exchanging'
 where owner_id=p_owner and session_id=p_session and intent_id=p_intent and state='ready' and expires_at>now();
 return found;
end;
$$;
-- Internal service recovery only. If authorization changes after exchange,
-- retain encrypted result privately for revocation; never make it active.
-- If the database is unreachable, the exchanging row remains a durable hold.
create function public.money_reboot_bank_link_finish(p_owner uuid,p_session uuid,p_intent uuid,p_item text,p_sealed jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare active boolean:=true;
begin
 if p_owner is null or p_session is null or p_intent is null or p_item is null or length(p_item) not between 1 and 256 or not bank_sandbox_private.valid_envelope(p_sealed) then raise exception 'Invalid token result' using errcode='23514'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text,191216));
 begin perform bank_sandbox_private.assert_active(p_owner,p_session); exception when insufficient_privilege then active:=false; end;
 perform 1 from bank_sandbox_private.link_intents where owner_id=p_owner and session_id=p_session and intent_id=p_intent and state='exchanging' for update;
 if not found then return 'conflict'; end if;
 if active and not exists(select 1 from bank_sandbox_private.connections where owner_id=p_owner) then
  insert into bank_sandbox_private.connections(connection_id,owner_id,item_id,sealed) values(p_intent,p_owner,p_item,p_sealed) on conflict do nothing;
  if found then
   update bank_sandbox_private.link_intents set state='connected',sealed_link=null where intent_id=p_intent;
   return 'connected';
  end if;
 end if;
 -- A duplicate could be an existing legitimate Item: never revoke blindly.
 update bank_sandbox_private.link_intents set state='review',review_item=p_item,review_access=p_sealed where intent_id=p_intent;
 return 'review';
end;
$$;
create function public.money_reboot_bank_link_review(p_owner uuid,p_session uuid,p_intent uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_owner is null or p_session is null or p_intent is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text,191216));
 update bank_sandbox_private.link_intents set state='review'
 where owner_id=p_owner and session_id=p_session and intent_id=p_intent and state in ('ready','exchanging');
 return found;
end;
$$;
revoke all on bank_sandbox_private.link_intents from public,anon,authenticated,service_role;
revoke all on function bank_sandbox_private.valid_envelope(jsonb) from public,anon,authenticated,service_role;
revoke all on function public.money_reboot_bank_link_reserve(uuid,uuid,uuid),public.money_reboot_bank_link_ready(uuid,uuid,uuid,jsonb,timestamptz),public.money_reboot_bank_link_inspect(uuid,uuid,uuid),public.money_reboot_bank_link_claim(uuid,uuid,uuid),public.money_reboot_bank_link_finish(uuid,uuid,uuid,text,jsonb),public.money_reboot_bank_link_review(uuid,uuid,uuid),public.money_reboot_bank_link_resume(uuid,uuid) from public,anon,authenticated,service_role;

-- STAGING ONLY; requires bank-sandbox-store.sql and bank-sandbox-link-intent.sql.
-- This is an isolated reviewed bank ledger, NOT the app's manual financial plan.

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
