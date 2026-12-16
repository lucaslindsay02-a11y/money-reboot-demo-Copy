-- Run only on the disposable PostgreSQL fixture with staged CAS RPC installed.
\set ON_ERROR_STOP on
do $$ begin
 if has_function_privilege('authenticated','public.money_reboot_apply_stripe_event_cas(text,bigint,uuid,text,text,text,text,timestamptz,timestamptz)','execute')
 or has_function_privilege('anon','public.money_reboot_apply_stripe_event_cas(text,bigint,uuid,text,text,text,text,timestamptz,timestamptz)','execute')
 then raise exception 'Webhook write RPC exposed to browser'; end if;
 if has_function_privilege('service_role','public.money_reboot_apply_stripe_event(text,bigint,uuid,text,text,text,text,timestamptz)','execute')
 then raise exception 'Legacy unbound write remains available'; end if;
end $$;
insert into public.money_reboot_memberships(user_id,plan,status,billing_mode,current_period_end,verified_at,stripe_customer_id,stripe_subscription_id)
values('00000000-0000-4000-8000-000000000002','plus','active','live',now()+interval '1 day',now(),'cus_liveFixture','sub_liveFixture');
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001';
 b uuid:='00000000-0000-4000-8000-000000000002';
 initial_rev timestamptz; current_rev timestamptz; live_rev timestamptz;
 expiration timestamptz:=now()+interval '1 day';
begin
 if not public.money_reboot_apply_stripe_event_cas('evt_initial',100,a,'basic','active','cus_fixture','sub_fixture',expiration,null)
 then raise exception 'Initial membership not stored'; end if;
 select updated_at into initial_rev from public.money_reboot_memberships where user_id=a;
 if public.money_reboot_apply_stripe_event_cas('evt_initial',100,a,'basic','active','cus_fixture','sub_fixture',expiration,null)
 then raise exception 'Duplicate event accepted'; end if;
 if not public.money_reboot_apply_stripe_event_cas('evt_cancel',100,a,'basic','canceled','cus_fixture','sub_fixture',expiration,initial_rev)
 then raise exception 'Same-second cancellation rejected'; end if;
 select updated_at into current_rev from public.money_reboot_memberships where user_id=a;
 if current_rev<=initial_rev then raise exception 'Revision not advanced'; end if;
 begin
  perform public.money_reboot_apply_stripe_event_cas('evt_delayed',100,a,'basic','active','cus_fixture','sub_fixture',expiration,initial_rev);
  raise exception 'Stale evidence reactivated canceled membership';
 exception when serialization_failure then null; end;
 if exists(select 1 from public.money_reboot_stripe_events where event_id='evt_delayed')
 then raise exception 'Stale event was consumed'; end if;
 if not exists(select 1 from public.money_reboot_memberships where user_id=a and status='canceled' and updated_at=current_rev)
 then raise exception 'Stale event changed stored membership'; end if;
 -- The retry re-fetches Stripe, so even an older event timestamp carries current cancellation evidence.
 if not public.money_reboot_apply_stripe_event_cas('evt_delayed',99,a,'basic','canceled','cus_fixture','sub_fixture',expiration,current_rev)
 then raise exception 'Fresh retry of out-of-order event failed'; end if;
 select updated_at into current_rev from public.money_reboot_memberships where user_id=a;
 if not exists(select 1 from public.money_reboot_memberships where user_id=a and stripe_last_event_created=100 and status='canceled')
 then raise exception 'Event watermark regressed'; end if;
 if public.money_reboot_apply_stripe_event_cas('evt_wrongCustomer',101,a,'basic','active','cus_wrong','sub_other',expiration,current_rev)
 then raise exception 'Different customer overwrote membership'; end if;
 if public.money_reboot_apply_stripe_event_cas('evt_oldSub',101,a,'basic','inactive','cus_fixture','sub_other',expiration,current_rev)
 then raise exception 'Inactive foreign subscription overwrote membership'; end if;
 select updated_at into live_rev from public.money_reboot_memberships where user_id=b;
 if public.money_reboot_apply_stripe_event_cas('evt_live',101,b,'basic','canceled','cus_liveFixture','sub_liveFixture',expiration,live_rev)
 then raise exception 'Test event changed live membership'; end if;
 if not exists(select 1 from public.money_reboot_memberships where user_id=b and billing_mode='live' and status='active' and updated_at=live_rev)
 then raise exception 'Live membership not preserved'; end if;
end $$;
reset role;
select 'Sandbox CAS transition tests passed' as result;
