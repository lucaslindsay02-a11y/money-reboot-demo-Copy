-- Keep private testing and paid access separate. Both grants are server-only.
create table money_reboot_private.workspace_testers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);
alter table money_reboot_private.workspace_testers enable row level security;
revoke all on money_reboot_private.workspace_testers from public,anon,authenticated;
grant select on money_reboot_private.workspace_testers to authenticated;
create policy self_only on money_reboot_private.workspace_testers for select to authenticated
  using (user_id=(select auth.uid()) and (select money_reboot_private.has_current_session()));

-- A live customer never falls back to tester access, even after cancellation.
create function money_reboot_private.workspace_grant()
returns table(tier text, valid_until timestamptz)
language sql stable security invoker set search_path='' as $$
  select m.plan, m.current_period_end
    from public.money_reboot_memberships m
   where m.user_id=(select auth.uid()) and m.billing_mode='live'
     and m.verified_at<=now() and public.money_reboot_has_active_plan('basic')
  union all
  select 'beta', t.expires_at
    from money_reboot_private.workspace_testers t
   where t.user_id=(select auth.uid()) and t.expires_at>now()
     and not exists (select 1 from public.money_reboot_memberships m
                      where m.user_id=t.user_id and m.billing_mode='live');
$$;
revoke all on function money_reboot_private.workspace_grant() from public,anon,authenticated;
grant execute on function money_reboot_private.workspace_grant() to authenticated;

-- This is ANDed with current-session and row ownership checks on every operation.
create policy mr_workspace_access on public.money_reboot_documents
  as restrictive for all to authenticated
  using (exists (select 1 from money_reboot_private.workspace_grant()))
  with check (exists (select 1 from money_reboot_private.workspace_grant()));

-- The static site only ships a sign-in page. Serve the editor from a private,
-- immutable, content-addressed release. The browser pins its SHA-256 digest.
create table money_reboot_private.workspace_releases (
  digest text primary key, source text not null,
  constraint release_hash check (digest=encode(sha256(convert_to(source,'UTF8')),'hex'))
);
alter table money_reboot_private.workspace_releases enable row level security;
revoke all on money_reboot_private.workspace_releases from public,anon,authenticated;
grant select on money_reboot_private.workspace_releases to authenticated;
create policy subscribers_only on money_reboot_private.workspace_releases for select to authenticated
  using (exists (select 1 from money_reboot_private.workspace_grant()));

create function public.money_reboot_workspace_access(private_beta boolean, release_hash text default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'owner',auth.uid(),'tier',g.tier,
    'ttl',floor(least(60,extract(epoch from g.valid_until-now()),
                 (auth.jwt()->>'exp')::bigint-extract(epoch from now()))),
    'source',(select source from money_reboot_private.workspace_releases where digest=release_hash)
  )
  from money_reboot_private.workspace_grant() g
  where (select money_reboot_private.has_current_session())
    and (g.tier='beta')=private_beta;
$$;
revoke all on function public.money_reboot_workspace_access(boolean,text) from public,anon,authenticated;
grant execute on function public.money_reboot_workspace_access(boolean,text) to authenticated;
