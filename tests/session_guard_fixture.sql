-- Disposable PostgreSQL only. No external accounts or data.
alter table auth.users add column email_confirmed_at timestamptz default now(), add column is_anonymous boolean default false, add column deleted_at timestamptz, add column banned_until timestamptz;
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),not_after timestamptz);
insert into auth.sessions values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',null),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002',null),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',now()-interval '1 minute');
create table public.money_reboot_documents(user_id uuid primary key references auth.users(id),payload jsonb not null);
create table public.money_reboot_deletion_requests(user_id uuid primary key references auth.users(id),status text not null);
alter table public.money_reboot_documents enable row level security;
alter table public.money_reboot_deletion_requests enable row level security;
grant select,insert,update,delete on public.money_reboot_documents,public.money_reboot_deletion_requests to authenticated;
create policy own_doc on public.money_reboot_documents for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own_request on public.money_reboot_deletion_requests for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
insert into public.money_reboot_documents values ('00000000-0000-4000-8000-000000000001','{}'),('00000000-0000-4000-8000-000000000002','{}');
insert into public.money_reboot_deletion_requests values ('00000000-0000-4000-8000-000000000001','pending'),('00000000-0000-4000-8000-000000000002','pending');

insert into public.money_reboot_memberships(user_id,plan,status) values ('00000000-0000-4000-8000-000000000001','basic','inactive') on conflict(user_id) do nothing;
