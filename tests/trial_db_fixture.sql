-- Disposable PostgreSQL only. Load after academy_db_fixture.sql.
-- Supply only the Supabase Auth fields and built-in trigger signature the
-- migrations reference. All member tables, policies and grants come from them.
create role service_role nologin bypassrls;
alter table auth.users
 add column email text,
 add column created_at timestamptz,
 add column invited_at timestamptz,
 add column email_confirmed_at timestamptz,
 add column is_anonymous boolean default false,
 add column deleted_at timestamptz,
 add column banned_until timestamptz;
create table auth.sessions (
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 not_after timestamptz
);
create function public.rls_auto_enable() returns event_trigger language plpgsql
 as $$ begin return; end; $$;
