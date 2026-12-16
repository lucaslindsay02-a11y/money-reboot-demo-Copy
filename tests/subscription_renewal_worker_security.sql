-- Disposable PostgreSQL only. The worker is NOLOGIN even in this fixture;
-- admin SET LOCAL ROLE simulates its exact runtime permissions.
begin;
do $$
declare role_name text; f record;
begin
 foreach role_name in array array['money_reboot_renewal_engine','money_reboot_renewal_worker'] loop
  if not exists(select 1 from pg_roles where rolname=role_name and not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolinherit) then raise exception 'unsafe role attributes'; end if;
  if has_any_column_privilege(role_name,'auth.users','select,insert,update,references') or has_any_column_privilege(role_name,'auth.sessions','select,insert,update,references') or has_any_column_privilege(role_name,'public.money_reboot_memberships','select,insert,update,references') or has_any_column_privilege(role_name,'public.money_reboot_deletion_requests','select,insert,update,references') then raise exception 'protected customer data directly accessible'; end if;
  if has_schema_privilege(role_name,'money_reboot_private','create') then raise exception 'worker can create objects'; end if;
 end loop;
 if pg_has_role('money_reboot_renewal_worker','money_reboot_renewal_engine','member') or pg_has_role('money_reboot_renewal_worker','postgres','member') then raise exception 'privilege escalation'; end if;
 foreach role_name in array array['anon','authenticated','service_role','money_reboot_renewal_worker'] loop
  if has_any_column_privilege(role_name,'money_reboot_private.renewal_quotes','select,insert,update,references') or has_any_column_privilege(role_name,'money_reboot_private.renewal_change_claims','select,insert,update,references') or has_any_column_privilege(role_name,'money_reboot_private.renewal_worker_allowlist','select,insert,update,references') then raise exception 'direct table access'; end if;
  if has_function_privilege(role_name,'money_reboot_private.renewal_claim_eligible(uuid,uuid,text,timestamptz)','execute') then raise exception 'private eligibility exposed'; end if;
  for f in select p.oid, p.prosecdef,pg_get_userbyid(p.proowner) as owner, p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='money_reboot_private' and p.proname in ('store_renewal_quote','load_renewal_quote','reserve_renewal_claim','begin_renewal_provider_call','record_renewal_schedule_created','begin_renewal_schedule_update','finish_renewal_provider_call','read_renewal_claim_receipt') loop
   if has_function_privilege(role_name,f.oid,'execute') is distinct from (role_name='money_reboot_renewal_worker') then raise exception 'wrong procedure grant'; end if;
   if not f.prosecdef or f.owner<>'money_reboot_renewal_engine' or f.proconfig is null then raise exception 'wrong procedure owner/config'; end if;
  end loop;
 end loop;
 if has_table_privilege('money_reboot_renewal_engine','money_reboot_private.renewal_quotes','delete,update') or has_table_privilege('money_reboot_renewal_engine','money_reboot_private.renewal_change_claims','delete') or has_column_privilege('money_reboot_renewal_engine','money_reboot_private.renewal_change_claims','intent','update') then raise exception 'engine has excessive mutation privileges'; end if;
end $$;

delete from public.money_reboot_deletion_requests where user_id in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
insert into public.money_reboot_memberships(user_id,plan,status) values ('00000000-0000-4000-8000-000000000002','basic','inactive') on conflict(user_id) do nothing;
update public.money_reboot_memberships set billing_mode='test',plan='basic',status='active',verified_at=now(),current_period_end=date_trunc('second',now())+interval '1 day',
 stripe_subscription_id=case when user_id='00000000-0000-4000-8000-000000000001' then 'sub_fixture' else 'sub_other' end,
 stripe_customer_id=case when user_id='00000000-0000-4000-8000-000000000001' then 'cus_fixture' else 'cus_other' end
 where user_id in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
insert into auth.sessions values ('10000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001',null);

set local role money_reboot_renewal_worker;
do $$
declare e timestamptz:=date_trunc('second',now())+interval '1 day';
begin
 if money_reboot_private.read_renewal_claim_receipt('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','sub_fixture',e) is distinct from '{"eligible":false}'::jsonb then raise exception 'empty allowlist enabled'; end if;
 begin perform 1 from money_reboot_private.renewal_quotes; raise exception 'worker read table'; exception when insufficient_privilege then null; end;
 begin perform 1 from auth.sessions; raise exception 'worker read auth sessions'; exception when insufficient_privilege then null; end;
 begin perform 1 from public.money_reboot_memberships; raise exception 'worker read membership'; exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into money_reboot_private.renewal_worker_allowlist(user_id) values('00000000-0000-4000-8000-000000000001');
set local role money_reboot_renewal_worker;
do $$
declare
 u uuid:='00000000-0000-4000-8000-000000000001'; v uuid:='00000000-0000-4000-8000-000000000002';
 s uuid:='10000000-0000-4000-8000-000000000001'; other_s uuid:='10000000-0000-4000-8000-000000000002'; new_s uuid:='10000000-0000-4000-8000-000000000004';
 q uuid:='20000000-0000-4000-8000-000000000001';
 e timestamptz:=date_trunc('second',now())+interval '1 day';
 x timestamptz:=date_trunc('second',now())+interval '4 minutes';
 i jsonb; record jsonb; receipt jsonb;
begin
 if money_reboot_private.read_renewal_claim_receipt(u,s,'sub_fixture',e) is distinct from '{"eligible":true,"claim":null}'::jsonb then raise exception 'valid current session not available'; end if;
 if money_reboot_private.read_renewal_claim_receipt(v,other_s,'sub_other',e) is distinct from '{"eligible":false}'::jsonb then raise exception 'non-allowlisted account accepted'; end if;
 if money_reboot_private.read_renewal_claim_receipt(u,other_s,'sub_fixture',e) is distinct from '{"eligible":false}'::jsonb then raise exception 'other account session accepted'; end if;
 i:=jsonb_build_object('environment','test','userId',u,'subscriptionId','sub_fixture','expectedInvoiceId','in_fixture',
 'effectiveAt',extract(epoch from e)::bigint,'prorationBehavior','none','accessAfterPaidRenewal',true,
 'items',jsonb_build_array(jsonb_build_object('price','price_fixture','quantity',1)),
 'metadata',jsonb_build_object('money_reboot_user_id',u,'money_reboot_plan','plus','money_reboot_family_pack',''));
 record:=jsonb_build_object('quoteId',q,'ownerId',u,'sessionId',s,
 'proposal',jsonb_build_object('environment','test','userId',u,'subscriptionId','sub_fixture','invoiceId','in_fixture','effectiveAt',extract(epoch from e)::bigint,'nextItems',i->'items','targetPlan','plus','targetFamily',false),
 'quote',jsonb_build_object('environment','test','userId',u,'subscriptionId','sub_fixture','invoiceId','in_fixture','effectiveAt',extract(epoch from e)::bigint,'expiresAt',extract(epoch from x)::bigint,'confirmed',false,'immediateChargeCents',0));
 if not money_reboot_private.store_renewal_quote(q,u,s,'sub_fixture','in_fixture',e,x,record) then raise exception 'restricted worker quote rejected'; end if;
 if money_reboot_private.load_renewal_quote(q,u,s) is distinct from record then raise exception 'restricted worker load rejected'; end if;
 if money_reboot_private.load_renewal_quote(q,v,other_s) is not null or money_reboot_private.load_renewal_quote(q,u,new_s) is not null then raise exception 'quote leaked across accounts/sessions'; end if;
 if not money_reboot_private.reserve_renewal_claim(q,u,s,'sub_fixture','in_fixture',e,x,i) then raise exception 'restricted worker reserve failed'; end if;
 if money_reboot_private.reserve_renewal_claim(q,u,s,'sub_fixture','in_fixture',e,x,i) then raise exception 'duplicate claim'; end if;
 if money_reboot_private.begin_renewal_provider_call(q,u,new_s) then raise exception 'new session resumed old session write'; end if;
 if not money_reboot_private.begin_renewal_provider_call(q,u,s) then raise exception 'worker create CAS failed'; end if;
 if not money_reboot_private.record_renewal_schedule_created(q,u,s,'sub_sched_fixture') then raise exception 'worker receipt failed'; end if;
 if not money_reboot_private.begin_renewal_schedule_update(q,u,s,'sub_sched_fixture') then raise exception 'worker update CAS failed'; end if;
 if not money_reboot_private.finish_renewal_provider_call(q,u,s,'sub_sched_fixture',true) then raise exception 'worker final receipt failed'; end if;
 receipt:=money_reboot_private.read_renewal_claim_receipt(u,new_s,'sub_fixture',e);
 if receipt#>>'{claim,status}' is distinct from 'scheduled' or receipt#>>'{claim,scheduleId}' is distinct from 'sub_sched_fixture' or receipt#>'{claim,record}' is distinct from record then raise exception 'verified stored receipt unavailable'; end if;
 if money_reboot_private.read_renewal_claim_receipt(v,other_s,'sub_other',e) is distinct from '{"eligible":false}'::jsonb then raise exception 'other account read leaked'; end if;
end $$;
reset role;
do $$
begin
 if not exists(select 1 from public.money_reboot_memberships where user_id='00000000-0000-4000-8000-000000000001' and status='active' and plan='basic') then raise exception 'worker changed membership'; end if;
end $$;
update auth.sessions set not_after=now()-interval '1 second' where id='10000000-0000-4000-8000-000000000004';
set local role money_reboot_renewal_worker;
do $$
begin
 if money_reboot_private.read_renewal_claim_receipt('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004','sub_fixture',date_trunc('second',now())+interval '1 day') is distinct from '{"eligible":false}'::jsonb then raise exception 'expired session read receipt'; end if;
end $$;
reset role;
insert into public.money_reboot_deletion_requests(user_id,status) values('00000000-0000-4000-8000-000000000001','pending');
set local role money_reboot_renewal_worker;
do $$
begin
 if money_reboot_private.read_renewal_claim_receipt('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','sub_fixture',date_trunc('second',now())+interval '1 day') is distinct from '{"eligible":false}'::jsonb then raise exception 'closure ignored'; end if;
end $$;
reset role;
rollback;
