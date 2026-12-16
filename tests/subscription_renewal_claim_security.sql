-- Disposable only; this staged claim table/RPC deliberately remains disabled.
begin;
do $$
declare
 u uuid:='00000000-0000-4000-8000-000000000001';
 v uuid:='00000000-0000-4000-8000-000000000002';
 s uuid:='10000000-0000-4000-8000-000000000001';
 q uuid:='20000000-0000-4000-8000-000000000001';
 q2 uuid:='20000000-0000-4000-8000-000000000002';
 e timestamptz:=date_trunc('second',now())+interval '1 day';
 x timestamptz:=now()+interval '4 minutes';
 i jsonb;
 r text;
begin
 i:=jsonb_build_object('environment','test','userId',u,'subscriptionId','sub_fixture','expectedInvoiceId','in_fixture',
 'effectiveAt',extract(epoch from e)::bigint,'prorationBehavior','none','accessAfterPaidRenewal',true);
 update public.money_reboot_memberships set billing_mode='test',plan='basic',status='active',verified_at=now(),current_period_end=e,
 stripe_subscription_id='sub_fixture',stripe_customer_id='cus_fixture' where user_id=u;
 if money_reboot_private.reserve_renewal_claim(q,u,s,'sub_fixture','in_fixture',e,x,i) then raise exception 'closure ignored'; end if;
 delete from public.money_reboot_deletion_requests where user_id=u;
 if money_reboot_private.reserve_renewal_claim(q,u,'10000000-0000-4000-8000-000000000002','sub_fixture','in_fixture',e,x,i) then raise exception 'cross-owner session'; end if;
 if money_reboot_private.reserve_renewal_claim(q,u,s,'sub_fixture','in_other',e,x,i) then raise exception 'mismatched invoice'; end if;
 if money_reboot_private.reserve_renewal_claim(q,u,s,'sub_fixture','in_fixture',e,now()-interval '1 second',i) then raise exception 'expired quote'; end if;
 if money_reboot_private.reserve_renewal_claim(q,u,s,'sub_fixture','in_fixture',e,x,i||'{"environment":"live"}') then raise exception 'live intent'; end if;
 if not money_reboot_private.reserve_renewal_claim(q,u,s,'sub_fixture','in_fixture',e,x,i) then raise exception 'valid claim denied'; end if;
 if money_reboot_private.reserve_renewal_claim(q2,u,s,'sub_fixture','in_fixture',e,x,i) then raise exception 'duplicate reservation'; end if;
 if money_reboot_private.begin_renewal_provider_call(q,v,s) then raise exception 'cross-owner claim'; end if;
 if money_reboot_private.finish_renewal_provider_call(q,u,s,'sub_sched_fixture',true) then raise exception 'unclaimed mutation accepted'; end if;
 update auth.sessions set not_after=now()-interval '1 second' where id=s;
 if money_reboot_private.begin_renewal_provider_call(q,u,s) then raise exception 'revoked session accepted'; end if;
 update auth.sessions set not_after=null where id=s;
 insert into public.money_reboot_deletion_requests(user_id,status) values(u,'pending');
 if money_reboot_private.begin_renewal_provider_call(q,u,s) then raise exception 'pending closure accepted'; end if;
 delete from public.money_reboot_deletion_requests where user_id=u;
 if not money_reboot_private.begin_renewal_provider_call(q,u,s) then raise exception 'first claim denied'; end if;
 if money_reboot_private.begin_renewal_provider_call(q,u,s) then raise exception 'double provider call'; end if;
 if not money_reboot_private.finish_renewal_provider_call(q,u,s,null,false) then raise exception 'uncertain outcome not held'; end if;
 if not money_reboot_private.finish_renewal_provider_call(q,u,s,null,false) then raise exception 'exact receipt not idempotent'; end if;
 if money_reboot_private.finish_renewal_provider_call(q,u,s,'sub_sched_fixture',true) then raise exception 'ambiguous status silently promoted'; end if;
 if money_reboot_private.reserve_renewal_claim(q2,u,s,'sub_fixture','in_fixture',e,x,i) then raise exception 'ambiguous status released'; end if;
 select status into r from money_reboot_private.renewal_change_claims where quote_id=q;
 if r<>'needs_review' then raise exception 'bad review state'; end if;
 -- Reset fixture only to test the successful branch; no production reset RPC.
 delete from money_reboot_private.renewal_change_claims where quote_id=q;
 if not money_reboot_private.reserve_renewal_claim(q2,u,s,'sub_fixture','in_fixture',e,x,i) or
 not money_reboot_private.begin_renewal_provider_call(q2,u,s) then raise exception 'second fixture claim failed'; end if;
 if not money_reboot_private.finish_renewal_provider_call(q2,u,s,'sub_sched_fixture',true) then raise exception 'verified receipt failed'; end if;
 if not money_reboot_private.finish_renewal_provider_call(q2,u,s,'sub_sched_fixture',true) then raise exception 'verified receipt not idempotent'; end if;
 if money_reboot_private.finish_renewal_provider_call(q2,u,s,'sub_sched_other',true) then raise exception 'receipt overwritten'; end if;
 if money_reboot_private.begin_renewal_provider_call(q2,u,s) then raise exception 'verified schedule repeated'; end if;
 if not exists(select 1 from public.money_reboot_memberships where user_id=u and status='active' and plan='basic' and current_period_end=e) then raise exception 'membership changed'; end if;
end $$;
do $$
declare role_name text; f record;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,'money_reboot_private.renewal_change_claims','select,insert,update,delete') then raise exception 'claim table exposed'; end if;
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='money_reboot_private' and p.proname in ('renewal_claim_eligible','reserve_renewal_claim','begin_renewal_provider_call','finish_renewal_provider_call') loop
   if has_function_privilege(role_name,f.oid,'execute') then raise exception 'claim RPC exposed'; end if;
  end loop;
 end loop;
 if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='money_reboot_private' and c.relname='renewal_change_claims' and c.relrowsecurity and c.relforcerowsecurity) then raise exception 'RLS not enforced'; end if;
end $$;
rollback;
