-- STAGING ONLY. Isolated Postgres fixture; do not install on hosted Supabase
-- until endpoint, key rotation, retention and account closure/revocation reviewed.
begin;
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
   and length(sealed->>'ciphertext') between 23 and 1024 and sealed->>'ciphertext' ~ '^[A-Za-z0-9_-]+),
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
  or jsonb_typeof(r->'date')<>'string' or r->>'date' !~ '^\d{4}-\d{2}-\d{2}$'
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
commit;
),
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
  or jsonb_typeof(r->'date')<>'string' or r->>'date' !~ '^\d{4}-\d{2}-\d{2}$'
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
commit;
