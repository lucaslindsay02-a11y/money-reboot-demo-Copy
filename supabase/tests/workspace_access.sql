-- Run against migrated DB as admin. Only synthetic records, always rolled back.
begin;
do $test$
declare
  u uuid; s uuid; scenario text; result jsonb;
  release_id text := encode(sha256(convert_to('test release','UTF8')),'hex');
  allowed boolean;
begin
  insert into money_reboot_private.workspace_releases values (release_id,'test release');
  foreach scenario in array array['unpaid','sandbox','beta','ended_beta','basic','plus',
    'expired','past_due','canceled','unverified_time','invalid_session'] loop
    u:=gen_random_uuid(); s:=gen_random_uuid();
    insert into auth.users(id,email_confirmed_at,is_anonymous) values(u,now(),false);
    insert into auth.sessions(id,user_id) values(s,u);
    if scenario in ('beta','ended_beta','canceled') then
      insert into money_reboot_private.workspace_testers values(u,now()+
        case when scenario='ended_beta' then interval '-1 day' else interval '1 day' end);
    end if;
    if scenario not in ('unpaid','beta','ended_beta') then
      insert into public.money_reboot_memberships(user_id,plan,status,billing_mode,verified_at,
        current_period_end,stripe_customer_id,stripe_subscription_id)
      values(u,case when scenario='basic' then 'basic' else 'plus' end,
        case when scenario in ('past_due','canceled') then scenario else 'active' end,
        case when scenario='sandbox' then 'test' else 'live' end,
        case when scenario='unverified_time' then now()+interval '1 hour' else now() end,
        case when scenario='expired' then now()-interval '1 day' else now()+interval '1 day' end,
        'cus_'||replace(u::text,'-',''),'sub_'||replace(u::text,'-',''));
    end if;
    allowed:=scenario in ('basic','plus','beta');
    if not allowed then insert into public.money_reboot_documents(user_id) values(u); end if;
    perform set_config('request.jwt.claim.sub',u::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated',
      'session_id',case when scenario='invalid_session' then gen_random_uuid() else s end,
      'exp',floor(extract(epoch from now()))+3600)::text,true);
    set local role authenticated;
    result:=public.money_reboot_workspace_access(scenario='beta',release_id);
    if allowed then
      if result->>'tier' is distinct from scenario or result->>'source' is distinct from 'test release'
        or result->>'owner' is distinct from u::text or result->>'ttl' is distinct from '60'
        then raise exception 'Wrong grant %',scenario; end if;
      insert into public.money_reboot_documents(user_id) values(u);
      update public.money_reboot_documents set payload=payload where user_id=u;
      if not found then raise exception 'Cannot edit %',scenario; end if;
      if exists(select from public.money_reboot_documents where user_id<>u) then raise exception 'Isolation'; end if;
    else
      if result is not null or exists(select from public.money_reboot_documents)
        or exists(select from money_reboot_private.workspace_releases) then raise exception 'Leak %',scenario; end if;
      update public.money_reboot_documents set payload=payload where user_id=u;
      if found then raise exception 'Write %',scenario; end if;
      delete from public.money_reboot_documents where user_id=u;
      if found then raise exception 'Delete %',scenario; end if;
      begin
        insert into public.money_reboot_documents(user_id) values(u);
        raise exception 'Insert %',scenario;
      exception when insufficient_privilege then null; end;
    end if;
    -- Account closure must remain available after losing paid workspace access.
    if scenario in ('canceled','expired','past_due') then
      insert into public.money_reboot_deletion_requests(user_id) values(u);
      if not exists(select from public.money_reboot_deletion_requests where user_id=u and status='pending') then
        raise exception 'Cannot request closure %',scenario; end if;
      if public.money_reboot_workspace_access(false,release_id) is not null or
         exists(select from public.money_reboot_documents) then raise exception 'Unlocked after closure %',scenario; end if;
      delete from public.money_reboot_deletion_requests where user_id=u and status='pending';
      if not found then raise exception 'Cannot retract %',scenario; end if;
    end if;
    if public.money_reboot_workspace_access(scenario<>'beta',release_id) is not null then
      raise exception 'Wrong route %',scenario; end if;
    begin
      insert into money_reboot_private.workspace_testers values(u,now()+interval '1 day');
      raise exception 'Self-grant';
    exception when insufficient_privilege then null; end;
    begin
      update public.money_reboot_memberships set billing_mode='live' where user_id=u;
      raise exception 'Upgrade';
    exception when insufficient_privilege then null; end;
    reset role;
  end loop;
  set local role anon;
  begin
    perform public.money_reboot_workspace_access(false,release_id);
    raise exception 'Anonymous access';
  exception when insufficient_privilege then null; end;
  reset role;
end $test$;
rollback;
select 'PASS workspace, route and release authorization' as result;
