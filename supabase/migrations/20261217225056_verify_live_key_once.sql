-- A single-use, two-minute authorization for a read-only integration check.
-- An operator can issue it through SQL. The Edge service can only consume it.
create table public.money_reboot_key_check (
  ticket uuid primary key default gen_random_uuid(),
  issued_at timestamptz not null default now()
);
alter table public.money_reboot_key_check enable row level security;
revoke all on public.money_reboot_key_check from public,anon,authenticated,service_role;
grant select,delete on public.money_reboot_key_check to service_role;

create function public.money_reboot_consume_key_check(p_ticket uuid) returns boolean
language sql volatile security invoker set search_path='' as $$
  with consumed as (
    delete from public.money_reboot_key_check where ticket=p_ticket returning issued_at
  )
  select exists(select from consumed where issued_at between now()-interval '2 minutes' and now());
$$;
revoke all on function public.money_reboot_consume_key_check(uuid) from public,anon,authenticated;
grant execute on function public.money_reboot_consume_key_check(uuid) to service_role;
