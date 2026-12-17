-- Disposable PostgreSQL ONLY. Minimal synthetic relation shapes for report
-- aggregation; not a production schema, not a deletion procedure.
create schema auth;
create schema money_reboot_private;
create schema bank_sandbox_private;
create schema storage;
create table auth.sessions(user_id uuid);
create table public.money_reboot_deletion_requests(user_id uuid primary key,status text);
create table public.money_reboot_documents(user_id uuid);
create table public.money_reboot_memberships(user_id uuid);
create table public.money_reboot_checkout_reservations(user_id uuid);
create table public.money_reboot_stripe_events(user_id uuid);
create table public.money_reboot_family_test_state(user_id uuid);
create table money_reboot_private.renewal_change_claims(user_id uuid);
create table money_reboot_private.renewal_quotes(user_id uuid);
create table money_reboot_private.renewal_worker_allowlist(user_id uuid);
create table bank_sandbox_private.connections(owner_id uuid);
create table bank_sandbox_private.link_intents(owner_id uuid);
create table bank_sandbox_private.transactions(owner_id uuid);
create table bank_sandbox_private.disconnect_receipts(owner_id uuid);
create table bank_sandbox_private.allowed_owners(owner_id uuid);
create table storage.objects(owner_id text,owner uuid);
create table storage.buckets(owner_id text,owner uuid);
create table storage.s3_multipart_uploads(owner_id text);
create table storage.s3_multipart_uploads_parts(owner_id text);
-- Two request owners plus foreign owner fixtures. Duplicate rows must not
-- inflate per-owner review flags. No owner identity is in report output.
insert into public.money_reboot_deletion_requests values
 ('00000000-0000-4000-8000-000000000001','pending'),
 ('00000000-0000-4000-8000-000000000002','processing');
insert into auth.sessions values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000001');
insert into public.money_reboot_documents values ('00000000-0000-4000-8000-000000000003');
insert into public.money_reboot_memberships values ('00000000-0000-4000-8000-000000000001');
insert into public.money_reboot_checkout_reservations values ('00000000-0000-4000-8000-000000000001');
insert into public.money_reboot_stripe_events values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.money_reboot_family_test_state values ('00000000-0000-4000-8000-000000000001');
insert into money_reboot_private.renewal_change_claims values ('00000000-0000-4000-8000-000000000002');
insert into money_reboot_private.renewal_quotes values ('00000000-0000-4000-8000-000000000002');
insert into money_reboot_private.renewal_worker_allowlist values ('00000000-0000-4000-8000-000000000002');
insert into bank_sandbox_private.connections values ('00000000-0000-4000-8000-000000000001');
insert into bank_sandbox_private.link_intents values ('00000000-0000-4000-8000-000000000001');
insert into bank_sandbox_private.transactions values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000001');
insert into bank_sandbox_private.disconnect_receipts values ('00000000-0000-4000-8000-000000000002');
insert into bank_sandbox_private.allowed_owners values ('00000000-0000-4000-8000-000000000001');
insert into storage.objects values (null,'00000000-0000-4000-8000-000000000001');
insert into storage.s3_multipart_uploads_parts values ('00000000-0000-4000-8000-000000000002');
