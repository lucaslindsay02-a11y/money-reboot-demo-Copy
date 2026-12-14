-- Money Reboot versioned financial-document schema.
-- Applied to the existing MoneyReboot Supabase project on 2026-12-13/14.
-- No users or records were created; frontend remains an isolated demo.
-- Design: Supabase Auth + PostgreSQL with per-user RLS.
-- This file is retained as source history: do not reapply blindly.
--
-- This table stores a versioned snapshot during the prototype -> cloud
-- migration. The authoritative auth.users table is controlled by Supabase.
-- It never stores passwords, tokens, payment details, or bank credentials.

begin;

create table if not exists public.money_reboot_documents (
  user_id uuid primary key references auth.users(id) on delete cascade,
  schema_version integer not null default 1
    constraint mr_supported_schema_version check (schema_version = 1),
  payload jsonb not null default '{
    "tx": [],
    "budget": {},
    "goal": [],
    "debt": [],
    "sub": [],
    "assets": [],
    "bills": [],
    "billPaid": {},
    "review": {},
    "paycheckPlans": []
  }'::jsonb,
  revision bigint not null default 1
    constraint mr_positive_revision check (revision >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mr_payload_is_object check (jsonb_typeof(payload) = 'object'),
  constraint mr_payload_size check (octet_length(payload::text) <= 1048576),
  constraint mr_required_collections check (
    jsonb_typeof(payload->'tx') = 'array'
    and jsonb_typeof(payload->'budget') = 'object'
    and jsonb_typeof(payload->'goal') = 'array'
    and jsonb_typeof(payload->'debt') = 'array'
    and jsonb_typeof(payload->'sub') = 'array'
    and jsonb_typeof(payload->'assets') = 'array'
    and jsonb_typeof(payload->'bills') = 'array'
    and jsonb_typeof(payload->'billPaid') = 'object'
    and jsonb_typeof(payload->'review') = 'object'
    and jsonb_typeof(payload->'paycheckPlans') = 'array'
  )
);

-- Clients can only update the payload. Revision and timestamps are
-- generated inside the database, so clients cannot forge them.
create or replace function public.mr_bump_document_revision()
returns trigger language plpgsql
set search_path = ''
as $function$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'Changing a document owner is not allowed';
  end if;
  if new.schema_version is distinct from old.schema_version then
    raise exception 'Changing schema version requires a controlled migration';
  end if;
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists mr_bump_revision on public.money_reboot_documents;
create trigger mr_bump_revision
  before update on public.money_reboot_documents
  for each row execute function public.mr_bump_document_revision();

alter table public.money_reboot_documents enable row level security;
-- FORCE ensures even the table owner is subject to RLS. Platform service
-- credentials may still bypass RLS: never ship them to the browser.
alter table public.money_reboot_documents force row level security;

revoke all on table public.money_reboot_documents from public, anon, authenticated;

grant select, delete on table public.money_reboot_documents to authenticated;
grant insert (user_id, payload)
  on table public.money_reboot_documents to authenticated;
grant update (payload)
  on table public.money_reboot_documents to authenticated;

drop policy if exists "mr_select_own" on public.money_reboot_documents;
create policy "mr_select_own"
  on public.money_reboot_documents
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "mr_insert_own" on public.money_reboot_documents;
create policy "mr_insert_own"
  on public.money_reboot_documents
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "mr_update_own" on public.money_reboot_documents;
create policy "mr_update_own"
  on public.money_reboot_documents
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "mr_delete_own" on public.money_reboot_documents;
create policy "mr_delete_own"
  on public.money_reboot_documents
  for delete to authenticated
  using (user_id = (select auth.uid()));

comment on table public.money_reboot_documents is
  'Proposed versioned user data snapshots. Demo remains browser-local until explicit opt-in.';
comment on column public.money_reboot_documents.payload is
  'Sensitive financial planning records. Store only after real auth and privacy review.';

commit;
