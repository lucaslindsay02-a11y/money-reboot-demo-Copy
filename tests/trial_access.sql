-- Execute as a migration test on isolated data. Always roll back.
begin;
update money_reboot_private.trial_clock set accepting=true, checkout_opened_at=null;
do $$
declare u uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); r text:=repeat('a',64); deadline text;
begin
 if has_function_privilege('anon','public.mr_trial_mail(text,jsonb)','execute') or
    has_function_privilege('authenticated','public.mr_mark_checkout_open()','execute') or
    has_table_privilege('authenticated','money_reboot_private.trials','update') then raise exception 'permissions';end if;
 if public.mr_trial_mail('request',jsonb_build_object('email','qa@example.com','recipient',u::text,'network',s::text,'hash',r))<>'send' then raise exception 'reserve';end if;
 if public.mr_trial_mail('consume',jsonb_build_object('hash',r))<>'qa@example.com' or
    public.mr_trial_mail('consume',jsonb_build_object('hash',r))<>'expired' then raise exception 'replay';end if;
 if public.mr_trial_mail('request',jsonb_build_object('email','qa@example.com','recipient',u::text,'network',s::text,'hash',repeat('b',64))) is distinct from 'duplicate'
    then raise exception 'no resend cooldown';end if;
 update money_reboot_private.trial_requests set issued_at=now()-interval '3 minutes' where recipient=u::text;
 if public.mr_trial_mail('request',jsonb_build_object('email','qa@example.com','recipient',u::text,'network',s::text,'hash',repeat('b',64))) is distinct from 'send'
    then raise exception 'second reservation';end if;
 update money_reboot_private.trial_requests set issued_at=now()-interval '3 minutes' where recipient=u::text;
 if public.mr_trial_mail('request',jsonb_build_object('email','qa@example.com','recipient',u::text,'network',s::text,'hash',repeat('c',64))) is distinct from 'send'
    then raise exception 'replacement';end if;
 if public.mr_trial_mail('consume',jsonb_build_object('hash',repeat('b',64))) is distinct from 'expired'
    then raise exception 'superseded link';end if;
 update money_reboot_private.trial_requests set issued_at=now()-interval '30 minutes' where recipient=u::text;
 if public.mr_trial_mail('consume',jsonb_build_object('hash',repeat('c',64))) is distinct from 'expired'
    then raise exception 'expired link';end if;
 insert into auth.users(id,email,created_at,invited_at,email_confirmed_at,is_anonymous) values(u,'test-'||u||'@example.com',now(),now(),null,false);
 insert into auth.sessions(id,user_id) values(s,u);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',s,'role','authenticated','exp',floor(extract(epoch from now()))+3600)::text,true);
 set local role authenticated;
 if public.mr_start_trial('trial-2026-12-17') is not null then raise exception 'unverified';end if;
 reset role;
 update auth.users set email_confirmed_at=now() where id=u;
 set local role authenticated;
 if public.mr_trial_state()->>'state' is distinct from 'eligible' or public.mr_start_trial('other') is not null then raise exception 'eligibility';end if;
 deadline:=public.mr_start_trial('trial-2026-12-17')->>'ends_at';
 if deadline::timestamptz is distinct from now()+interval '336 hours' or
    public.money_reboot_workspace_access(false)->>'tier' is distinct from 'trial' or
    public.money_reboot_workspace_access(true) is not null then raise exception 'start';end if;
 insert into public.money_reboot_documents(user_id) values(auth.uid());
 if (select count(*) from public.money_reboot_documents)<>1 then raise exception 'isolation';end if;
 reset role;
 update money_reboot_private.trial_clock set checkout_opened_at=now();
 set local role authenticated;
 if public.money_reboot_workspace_access(false)->>'tier' is distinct from 'trial' then raise exception 'early lock';end if;
 reset role;
 update money_reboot_private.trial_clock set checkout_opened_at=null;
 update money_reboot_private.trials set started_at=now()-interval '16 days' where user_id=u;
 set local role authenticated;
 if public.mr_start_trial('trial-2026-12-17')->>'state' is distinct from 'extended' or
    public.money_reboot_workspace_access(false)->>'tier' is distinct from 'trial' then raise exception 'extension';end if;
 reset role;
 update money_reboot_private.trial_clock set checkout_opened_at=now();
 set local role authenticated;
 if public.mr_start_trial('trial-2026-12-17')->>'state' is distinct from 'ended' or
    public.money_reboot_workspace_access(false) is not null or exists(select from public.money_reboot_documents)
    then raise exception 'lock';end if;
 delete from public.money_reboot_documents where user_id=auth.uid();
 if found then raise exception 'write after expiration';end if;
 reset role;
 if not exists(select 1 from public.money_reboot_documents where user_id=u) then raise exception 'lost plan';end if;
end;$$;
select 'ok' as trial_tests;
rollback;
