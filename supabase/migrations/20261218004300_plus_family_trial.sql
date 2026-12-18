-- Each trial belongs to one verified user. No Stripe subscription is created.
create table money_reboot_private.trial_clock (
 singleton boolean primary key default true check(singleton),
 available_since timestamptz not null default now(),
 checkout_opened_at timestamptz,
 accepting boolean not null default false
);
insert into money_reboot_private.trial_clock default values;
create table money_reboot_private.trials (
 user_id uuid primary key references auth.users on delete cascade,
 started_at timestamptz not null default now(),
 terms_version text not null check(terms_version='trial-2026-12-17')
);
create table money_reboot_private.trial_requests (
 token_hash text primary key check(length(token_hash)=64),
 email text, recipient text not null, network text not null,
 issued_at timestamptz not null default now()
);
create index trial_request_time on money_reboot_private.trial_requests(issued_at);
alter table money_reboot_private.trial_clock enable row level security;
alter table money_reboot_private.trials enable row level security;
alter table money_reboot_private.trial_requests enable row level security;
revoke all on money_reboot_private.trials,money_reboot_private.trial_requests,money_reboot_private.trial_clock from public,anon,authenticated,service_role;

-- Private implementation. The public invoker is restricted to the email service.
create function money_reboot_private.trial_mail(op text, args jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare address text;
begin
 if not exists(select 1 from money_reboot_private.trial_clock where accepting) then return 'paused'; end if;
 if op='ready' then return 'ready'; end if;
 perform pg_advisory_xact_lock(613916217);
 delete from money_reboot_private.trial_requests where issued_at<=now()-interval '24 hours';
 update money_reboot_private.trial_requests set email=null where issued_at<=now()-interval '30 minutes' and email is not null;
 if op='consume' then
   select email into address from money_reboot_private.trial_requests
    where token_hash=args->>'hash' and issued_at>now()-interval '30 minutes' for update;
   if address is null then return 'expired'; end if;
   update money_reboot_private.trial_requests set email=null where token_hash=args->>'hash';
   return address;
 end if;
 if op<>'request' or length(args->>'email') not between 5 and 254 then return 'invalid'; end if;
 if (select count(*) from money_reboot_private.trial_requests)>=250 or
    (select count(*) from money_reboot_private.trial_requests where network=args->>'network' and issued_at>now()-interval '1 hour')>=12
   then return 'limited'; end if;
 if exists(select 1 from money_reboot_private.trial_requests where recipient=args->>'recipient' and issued_at>now()-interval '2 minutes') or
    (select count(*) from money_reboot_private.trial_requests where recipient=args->>'recipient')>=5
   then return 'duplicate'; end if;
 update money_reboot_private.trial_requests set email=null where recipient=args->>'recipient' and email is not null;
 insert into money_reboot_private.trial_requests(token_hash,email,recipient,network)
 values(args->>'hash',args->>'email',args->>'recipient',args->>'network');
 return 'send';
end;$$;
grant usage on schema money_reboot_private to service_role;
create function public.mr_trial_mail(op text,args jsonb) returns text
 language sql security invoker set search_path='' as $$select money_reboot_private.trial_mail(op,args)$$;
revoke all on function public.mr_trial_mail(text,jsonb),money_reboot_private.trial_mail(text,jsonb) from public,anon,authenticated;
grant execute on function public.mr_trial_mail(text,jsonb),money_reboot_private.trial_mail(text,jsonb) to service_role;

-- One-way launch signal from the billing service after successful Stripe preflight.
create function money_reboot_private.mark_checkout_open() returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.money_reboot_live_catalog where terms_reviewed and tax_reviewed and registration_id is not null) then return false;end if;
 update money_reboot_private.trial_clock set checkout_opened_at=now() where checkout_opened_at is null;
 return true;
end;$$;
create function public.mr_mark_checkout_open() returns boolean language sql security invoker set search_path=''
 as $$select money_reboot_private.mark_checkout_open()$$;
revoke all on function public.mr_mark_checkout_open(),money_reboot_private.mark_checkout_open() from public,anon,authenticated;
grant execute on function public.mr_mark_checkout_open(),money_reboot_private.mark_checkout_open() to service_role;

create function money_reboot_private.trial_state() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); deadline timestamptz; opened timestamptz;
begin
 if not money_reboot_private.has_current_session()
  or exists(select 1 from money_reboot_private.workspace_testers where user_id=uid)
  or exists(select 1 from public.money_reboot_memberships where user_id=uid)
  or not exists(select 1 from auth.users u cross join money_reboot_private.trial_clock c
        where u.id=uid and u.created_at>=c.available_since and u.invited_at is not null)
 then return null;end if;
 select started_at+interval '336 hours' into deadline from money_reboot_private.trials where user_id=uid;
 if deadline is null then
   if exists(select 1 from public.money_reboot_deletion_requests where user_id=uid)
      or not exists(select 1 from money_reboot_private.trial_clock where accepting) then return null;end if;
   return jsonb_build_object('state','eligible');
 end if;
 select checkout_opened_at into opened from money_reboot_private.trial_clock;
 return jsonb_build_object('state',case when now()<deadline then 'trial' when opened is null then 'extended' else 'ended' end,
   'ends_at',deadline,'checkout_open',opened is not null);
end;$$;
create function money_reboot_private.begin_trial(terms text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if terms is distinct from 'trial-2026-12-17' then return null; end if;
 if money_reboot_private.trial_state()->>'state'='eligible' then
   insert into money_reboot_private.trials(user_id,terms_version) values(auth.uid(),terms)
   on conflict (user_id) do nothing;
 end if;
 return money_reboot_private.trial_state();
end;$$;
create function public.mr_start_trial(terms text) returns jsonb language sql security invoker set search_path=''
 as $$select money_reboot_private.begin_trial(terms)$$;
create function public.mr_trial_state() returns jsonb language sql stable security invoker set search_path=''
 as $$select money_reboot_private.trial_state()$$;
revoke all on function money_reboot_private.trial_state(),money_reboot_private.begin_trial(text),public.mr_start_trial(text),public.mr_trial_state() from public,anon,authenticated;
grant execute on function money_reboot_private.trial_state(),money_reboot_private.begin_trial(text),public.mr_start_trial(text),public.mr_trial_state() to authenticated;

create or replace function money_reboot_private.workspace_grant()
returns table(tier text,valid_until timestamptz)
language sql stable security invoker set search_path='' as $$
 select m.plan,m.current_period_end from public.money_reboot_memberships m
 where m.user_id=(select auth.uid()) and m.billing_mode='live'
 and m.verified_at<=now() and public.money_reboot_has_active_plan('basic')
 union all
 select 'beta',t.expires_at from money_reboot_private.workspace_testers t
 where t.user_id=(select auth.uid()) and t.expires_at>now()
 and not exists(select 1 from public.money_reboot_memberships m where m.user_id=t.user_id and m.billing_mode='live')
 union all
 select 'trial',case when s->>'state'='extended' or s->>'checkout_open'='false'
      then now()+interval '60 seconds' else (s->>'ends_at')::timestamptz end
 from (select money_reboot_private.trial_state() s offset 0) x
 where s->>'state' in ('trial','extended')
$$;
create or replace function public.money_reboot_workspace_access(private_beta boolean, release_hash text default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('owner',auth.uid(),'tier',g.tier,
  'ttl',floor(least(60,extract(epoch from g.valid_until-now()),(auth.jwt()->>'exp')::bigint-extract(epoch from now()))),
  'source',(select source from money_reboot_private.workspace_releases where digest=release_hash))
  || case when g.tier='trial' then jsonb_build_object('trial',money_reboot_private.trial_state()) else '{}'::jsonb end
 from money_reboot_private.workspace_grant() g
 where (select money_reboot_private.has_current_session()) and (g.tier='beta')=private_beta
$$;
