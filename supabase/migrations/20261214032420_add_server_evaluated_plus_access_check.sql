-- Canonical database-side active membership decision for future premium endpoints.
-- No browser-supplied paid flag is used. Uses database clock to expire access.
create or replace function public.money_reboot_has_active_plus()
returns boolean
language sql stable security invoker
set search_path = ''
as $body$
  select exists(
    select 1
    from public.money_reboot_plus_memberships m
    where m.user_id = (select auth.uid())
      and m.plan = 'plus'
      and m.status = 'active'
      and m.verified_at is not null
      and m.current_period_end > now()
  );
$body$;
revoke all on function public.money_reboot_has_active_plus() from public, anon, authenticated;
grant execute on function public.money_reboot_has_active_plus() to authenticated;
