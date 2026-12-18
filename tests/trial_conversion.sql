-- Disposable PostgreSQL only, with the complete migration history.
-- Simulate the verified payment writer. No Stripe, Supabase or email calls.
begin;
do $$
declare
 customer uuid := gen_random_uuid();
 second_user uuid := gen_random_uuid();
 sid uuid := gen_random_uuid();
 other_sid uuid := gen_random_uuid();
 checkout public.money_reboot_live_checkout%rowtype;
 release_id text := encode(sha256(convert_to('fixture','UTF8')),'hex');
 claims text;
begin
 if current_database() <> 'money_reboot_trial_fixture' then
  raise exception 'Run only on the disposable trial database';
 end if;
 if has_function_privilege('authenticated','public.money_reboot_live_reserve(uuid,text,uuid)','execute')
  or has_function_privilege('authenticated','public.money_reboot_live_sync(uuid,uuid,uuid,text,text,text,text,text,timestamptz)','execute')
  or has_function_privilege('anon','public.mr_start_trial(text)','execute') then
  raise exception 'unexpected public billing or signup privilege';
 end if;
 insert into auth.users(id,email,created_at,invited_at,email_confirmed_at) values
  (customer,'first@example.com',now(),now(),now()),
  (second_user,'second@example.com',now(),now(),now());
 insert into auth.sessions(id,user_id) values(sid,customer),(other_sid,second_user);
 insert into money_reboot_private.workspace_releases values (release_id,'fixture');
 insert into public.money_reboot_live_catalog(account_id,basic_product,basic_price,plus_product,plus_price,
   portal_id,endpoint_id,tax_code) values ('acct_QA','prod_QA1','price_QA1','prod_QA2','price_QA2',
   'bpc_QA','we_QA','txcd_00000000');
 claims := jsonb_build_object('sub',customer,'session_id',sid,'role','authenticated',
                              'exp',floor(extract(epoch from now()))+3600)::text;
 perform set_config('request.jwt.claims',claims,true);
 set local role service_role;
 if public.mr_mark_checkout_open() is distinct from false then raise exception 'unreviewed checkout'; end if;
 set local role authenticated;
 if public.mr_start_trial('trial-2026-12-17') is not null then raise exception 'signup while paused'; end if;
 reset role;
 update money_reboot_private.trial_clock set accepting=true;
 set local role authenticated;
 if public.mr_start_trial('trial-2026-12-17')->>'state' is distinct from 'trial'
  then raise exception 'failed to start'; end if;
 insert into public.money_reboot_documents(user_id) values(customer);
 update public.money_reboot_documents set payload=jsonb_set(payload,'{budget}','{"Food":125}') where user_id=customer;
 if not found or public.money_reboot_workspace_access(false,release_id)->>'source' is distinct from 'fixture'
  then raise exception 'trial workspace'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',second_user,'session_id',other_sid,
   'role','authenticated','exp',floor(extract(epoch from now()))+3600)::text,true);
 perform public.mr_start_trial('trial-2026-12-17');
 if public.money_reboot_workspace_access(false)->>'tier' is distinct from 'trial'
   or exists(select from public.money_reboot_documents) then raise exception 'cross-account read'; end if;
 update public.money_reboot_documents set payload='{}' where user_id=customer;
 if found then raise exception 'cross-account write'; end if;
 perform set_config('request.jwt.claims',claims,true);
 reset role;
 update money_reboot_private.trials set started_at=now()-interval '336 hours' where user_id=customer;
 update money_reboot_private.trial_clock set accepting=false;
 set local role authenticated;
 if public.mr_trial_state()->>'state' is distinct from 'extended'
  or not exists(select from public.money_reboot_documents) then raise exception 'free extension'; end if;
 reset role;
 update public.money_reboot_live_catalog set terms_reviewed=true,tax_reviewed=true,registration_id='taxreg_QA';
 set local role service_role;
 if public.mr_mark_checkout_open() is distinct from true then raise exception 'launch'; end if;
 set local role authenticated;
 if public.mr_trial_state()->>'state' is distinct from 'ended'
  or exists(select from money_reboot_private.workspace_releases)
  or exists(select from public.money_reboot_documents) then raise exception 'trial expiration'; end if;
 -- A second customer's 14 days are protected even if launch happens today.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',second_user,'session_id',other_sid,
   'role','authenticated','exp',floor(extract(epoch from now()))+3600)::text,true);
 if public.money_reboot_workspace_access(false)->>'tier' is distinct from 'trial'
  or public.mr_trial_state()->>'checkout_open' is distinct from 'true'
  then raise exception 'shortened trial'; end if;
 reset role;
 delete from auth.sessions where id=other_sid;
 set local role authenticated;
 if public.money_reboot_workspace_access(false,release_id) is not null
  or public.mr_trial_state() is not null then raise exception 'revoked trial session'; end if;
 perform set_config('request.jwt.claims',claims,true);
 set local role service_role;
 checkout:=public.money_reboot_live_reserve(customer,'basic',null);
 update public.money_reboot_live_checkout set session_id='cs_live_fixture',version=gen_random_uuid()
  where user_id=customer returning * into checkout;
 set local role authenticated;
 if public.money_reboot_workspace_access(false,release_id) is not null
  or public.mr_start_trial('trial-2026-12-17') is not null then raise exception 'checkout without payment'; end if;
 set local role service_role;
 if public.money_reboot_live_sync(customer,checkout.version,checkout.attempt,'cs_live_fixture','cus_QA','sub_QA',
    'evt_paid','active',now()+interval '30 days') is distinct from true then raise exception 'verification'; end if;
 if public.money_reboot_live_sync(customer,checkout.version,checkout.attempt,'cs_live_fixture','cus_QA','sub_QA',
    'evt_paid','active',now()+interval '30 days') is distinct from false then raise exception 'duplicate receipt'; end if;
 set local role authenticated;
 if public.money_reboot_workspace_access(false,release_id)->>'tier' is distinct from 'basic'
  or public.money_reboot_has_active_plan('plus') or public.mr_trial_state() is not null
  or (select payload#>>'{budget,Food}' from public.money_reboot_documents) is distinct from '125'
  then raise exception 'paid Basic access or saved plan'; end if;
 set local role service_role;
 select * into strict checkout from public.money_reboot_live_checkout where user_id=customer;
 if public.money_reboot_live_sync(customer,checkout.version,checkout.attempt,'cs_live_fixture','cus_QA','sub_QA',
    'evt_cancel','canceled',null) is distinct from true then raise exception 'cancellation'; end if;
 reset role;
 update money_reboot_private.trial_clock set accepting=true;
 set local role authenticated;
 if public.money_reboot_workspace_access(false) is not null
  or public.mr_start_trial('trial-2026-12-17') is not null
  or exists(select from public.money_reboot_documents) then raise exception 'canceled member regained access'; end if;
 reset role;
 if not exists(select from public.money_reboot_documents where user_id=customer and payload#>>'{budget,Food}'='125')
  then raise exception 'cancellation removed data'; end if;
end;$$;
rollback;
