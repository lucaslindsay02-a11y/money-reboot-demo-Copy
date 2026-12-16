create table public.money_reboot_deletion_requests (
 user_id uuid primary key references auth.users(id) on delete cascade,
 requested_at timestamptz not null default now(),
 status text not null default 'pending' check (status in ('pending','processing'))
);
alter table public.money_reboot_deletion_requests enable row level security;
alter table public.money_reboot_deletion_requests force row level security;
revoke all on table public.money_reboot_deletion_requests from public, anon, authenticated;
grant select, delete on table public.money_reboot_deletion_requests to authenticated;
grant insert(user_id) on table public.money_reboot_deletion_requests to authenticated;
grant select, insert, update, delete on table public.money_reboot_deletion_requests to service_role;
create policy mr_deletion_request_select on public.money_reboot_deletion_requests for select to authenticated using ((select auth.uid())=user_id and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
create policy mr_deletion_request_insert on public.money_reboot_deletion_requests for insert to authenticated with check ((select auth.uid())=user_id and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false' and status='pending');
create policy mr_deletion_request_cancel on public.money_reboot_deletion_requests for delete to authenticated using ((select auth.uid())=user_id and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false' and status='pending');
comment on table public.money_reboot_deletion_requests is 'Beta account closure request queue. No automatic account deletion, subscription cancellation or data erasure. Operator must verify and process securely.';
