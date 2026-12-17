-- Disposable PostgreSQL only; never call Stripe or alter customer entitlements.
begin;
do $$
declare f text:='money_reboot_private.complete_renewal_claim(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz,timestamptz)'; r text;
begin
 foreach r in array array['anon','authenticated','service_role','money_reboot_renewal_worker'] loop
  if has_function_privilege(r,f,'execute') is distinct from (r='money_reboot_renewal_worker') then raise exception 'incorrect completion grant'; end if;
  if has_function_privilege(r,'money_reboot_private.renewal_completion_membership_matches(uuid,uuid,text,timestamptz,text,text)','execute') then raise exception 'membership helper exposed'; end if;
 end loop;
 if has_any_column_privilege('money_reboot_renewal_worker','money_reboot_private.renewal_change_claims','select,insert,update,references') then raise exception 'direct claim access'; end if;
end $$;
delete from public.money_reboot_deletion_requests where user_id='00000000-0000-4000-8000-000000000001';
update public.money_reboot_memberships set billing_mode='test',plan='basic',status='active',verified_at=now(),
 current_period_end=date_trunc('second',now())+interval '29 days',stripe_subscription_id='sub_fixture',stripe_customer_id='cus_fixture'
 where user_id='00000000-0000-4000-8000-000000000001';
insert into money_reboot_private.renewal_worker_allowlist(user_id) values('00000000-0000-4000-8000-000000000001');
insert into auth.sessions values ('10000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001',null);
-- Synthetic previously scheduled receipt (old term and planned phase expired).
do $$
declare u uuid:='00000000-0000-4000-8000-000000000001'; s uuid:='10000000-0000-4000-8000-000000000001';
 q uuid:='20000000-0000-4000-8000-000000000001'; e timestamptz:=date_trunc('second',now())-interval '31 days'; x timestamptz:=e-interval '1 day';
 rec jsonb; i jsonb;
begin
 rec:=jsonb_build_object('quoteId',q,'ownerId',u,'sessionId',s,'nextPeriodEnd',extract(epoch from e+interval '30 days')::bigint,
 'proposal',jsonb_build_object('environment','test','userId',u,'customerId','cus_fixture','subscriptionId','sub_fixture','invoiceId','in_old','effectiveAt',extract(epoch from e)::bigint,'targetPlan','basic','targetFamily',false));
 i:=jsonb_build_object('environment','test','userId',u);
 insert into money_reboot_private.renewal_quotes(quote_id,user_id,session_id,subscription_id,expected_invoice_id,effective_at,expires_at,record,created_at)
 values(q,u,s,'sub_fixture','in_old',e,x,rec,e-interval '2 days');
 insert into money_reboot_private.renewal_change_claims(quote_id,user_id,session_id,subscription_id,expected_invoice_id,effective_at,expires_at,intent,status,schedule_id)
 values(q,u,s,'sub_fixture','in_old',e,x,i,'scheduled','sub_sched_old');
end $$;
set local role money_reboot_renewal_worker;
do $$
declare u uuid:='00000000-0000-4000-8000-000000000001'; s uuid:='10000000-0000-4000-8000-000000000004'; q uuid:='20000000-0000-4000-8000-000000000001';
 other_s uuid:='10000000-0000-4000-8000-000000000002'; e timestamptz:=date_trunc('second',now())+interval '29 days'; t timestamptz:=date_trunc('second',now())-interval '1 day';
 x timestamptz:=date_trunc('second',now())+interval '4 minutes'; q2 uuid:='20000000-0000-4000-8000-000000000002'; rec jsonb; i jsonb;
begin
 if money_reboot_private.complete_renewal_claim(q,u,other_s,'sub_fixture','sub_sched_old','in_new',t,e,t) then raise exception 'foreign session accepted'; end if;
 if money_reboot_private.complete_renewal_claim(q,u,s,'sub_fixture','sub_sched_old','in_old',t,e,t) then raise exception 'old invoice accepted'; end if;
 if money_reboot_private.complete_renewal_claim(q,u,s,'sub_fixture','sub_sched_other','in_new',t,e,t) then raise exception 'wrong schedule accepted'; end if;
 if money_reboot_private.complete_renewal_claim(q,u,s,'sub_fixture','sub_sched_old','in_new',t,e,t-interval '1 second') then raise exception 'early completion accepted'; end if;
 if money_reboot_private.complete_renewal_claim(q,u,s,'sub_fixture','sub_sched_old','in_new',t,e+interval '1 day',t) then raise exception 'wrong current term accepted'; end if;
 if not money_reboot_private.complete_renewal_claim(q,u,s,'sub_fixture','sub_sched_old','in_new',t,e,t) then raise exception 'eligible completion failed'; end if;
 if money_reboot_private.complete_renewal_claim(q,u,s,'sub_fixture','sub_sched_old','in_new',t,e,t) then raise exception 'duplicate completion accepted'; end if;
 if money_reboot_private.read_renewal_claim_receipt(u,s,'sub_fixture',e) is distinct from '{"eligible":true,"claim":null}'::jsonb then raise exception 'historical receipt still blocks'; end if;
 i:=jsonb_build_object('environment','test','userId',u,'subscriptionId','sub_fixture','expectedInvoiceId','in_new',
 'effectiveAt',extract(epoch from e)::bigint,'prorationBehavior','none','accessAfterPaidRenewal',true,
 'items',jsonb_build_array(jsonb_build_object('price','price_fixture','quantity',1)),
 'metadata',jsonb_build_object('money_reboot_user_id',u,'money_reboot_plan','plus','money_reboot_family_pack',''));
 rec:=jsonb_build_object('quoteId',q2,'ownerId',u,'sessionId',s,
 'proposal',jsonb_build_object('environment','test','userId',u,'subscriptionId','sub_fixture','invoiceId','in_new','effectiveAt',extract(epoch from e)::bigint,'nextItems',i->'items','targetPlan','plus','targetFamily',false),
 'quote',jsonb_build_object('environment','test','userId',u,'subscriptionId','sub_fixture','invoiceId','in_new','effectiveAt',extract(epoch from e)::bigint,'expiresAt',extract(epoch from x)::bigint,'confirmed',false,'immediateChargeCents',0));
 if not money_reboot_private.store_renewal_quote(q2,u,s,'sub_fixture','in_new',e,x,rec) then raise exception 'next quote blocked'; end if;
 if not money_reboot_private.reserve_renewal_claim(q2,u,s,'sub_fixture','in_new',e,x,i) then raise exception 'next claim blocked'; end if;
 if money_reboot_private.reserve_renewal_claim(q2,u,s,'sub_fixture','in_new',e,x,i) then raise exception 'duplicate new claim'; end if;
end $$;
reset role;
do $$
begin
 if not exists(select 1 from money_reboot_private.renewal_change_claims where quote_id='20000000-0000-4000-8000-000000000001' and status='completed' and completion_invoice_id='in_new' and schedule_id='sub_sched_old') then raise exception 'audit history lost'; end if;
 if not exists(select 1 from money_reboot_private.renewal_change_claims where quote_id='20000000-0000-4000-8000-000000000002' and status='reserved') then raise exception 'new claim missing'; end if;
 if not exists(select 1 from public.money_reboot_memberships where user_id='00000000-0000-4000-8000-000000000001' and status='active' and plan='basic') then raise exception 'entitlement changed'; end if;
end $$;
rollback;
