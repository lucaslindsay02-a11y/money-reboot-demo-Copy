-- Disposable PostgreSQL only. Never delivers a notification.
begin;
do $$begin if current_database()<>'money_reboot_trial_fixture' then raise exception 'isolated test only';end if;end$$;
update money_reboot_private.trial_clock set accepting=true,checkout_opened_at=null;
update mr_reminders.control set public_key='B'||repeat('q',86);
do $$
declare u uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); a text:='https://web.push.apple.com/'||repeat('K',80);
 d jsonb;
begin
 if has_function_privilege('authenticated','mr_reminders.bill_due(uuid,date,int)','execute') or
    has_function_privilege('service_role','mr_reminders.bill_due(uuid,date,int)','execute') then raise exception 'unexpected calendar access';end if;
 insert into auth.users(id,email,created_at,invited_at,email_confirmed_at,is_anonymous) values(u,'bills@example.invalid',now(),now(),now(),false);
 insert into auth.sessions(id,user_id) values(s,u);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',s,'role','authenticated','exp',floor(extract(epoch from now()))+3600)::text,true);
 set local role authenticated;
 perform public.mr_start_trial('trial-2026-12-17');
 insert into public.money_reboot_documents(user_id) values(auth.uid());
 update public.money_reboot_documents set payload=jsonb_set(payload,'{bills}',
 '[{"id":"one","name":"Private utility","recurrence":"once","date":"2027-01-01","amount":88.12},
   {"id":"two","recurrence":"monthly","day":31,"amount":40},{"id":"bad","recurrence":"monthly","day":"xx"}]'::jsonb) where user_id=auth.uid();
 begin
   perform public.mr_device_reminder('save',a,'America/Chicago',-2,18);
   raise exception 'empty schedules should fail';
 exception when others then if sqlerrm<>'Check-in settings unavailable' then raise; end if; end;
 d:=public.mr_device_reminder('save_one',a,'America/Chicago',-2,18);
 if d->>'day'<>'-2' or d->>'billLead' is distinct from '1' or d::text like '%Private utility%' then raise exception 'bad config';end if;
 reset role;
 if (select count(*) from mr_reminders.due('2027-01-01 00:00Z'))<>1 or
   not exists(select from mr_reminders.due('2027-01-02 00:00Z')) or
   exists(select from mr_reminders.due('2027-01-03 00:00Z')) or
   exists(select from mr_reminders.due('2027-01-01 18:00Z')) or
   mr_reminders.bill_due(gen_random_uuid(),'2027-01-01',1) then raise exception 'zone, scope, duplicate or boundary';end if;
 if not mr_reminders.bill_due(u,'2028-02-29',0) or mr_reminders.bill_due(u,'2028-02-28',0) or
    not mr_reminders.bill_due(u,'2027-02-28',0) or not mr_reminders.bill_due(u,'2027-02-25',3) then raise exception 'short month';end if;
 update public.money_reboot_documents set payload=jsonb_set(payload,'{billPaid}','{"two@2026-12":true,"one@2027-01":true}'::jsonb) where user_id=u;
 if exists(select from mr_reminders.due('2027-01-01 00:00Z')) or
   not exists(select from mr_reminders.due('2027-02-01 00:00Z')) then raise exception 'paid status not respected';end if;
 set local role authenticated;
 perform public.mr_device_reminder('save_three',a,'America/Chicago',1,18);
 reset role;
 if not exists(select from mr_reminders.due('2027-01-29 00:00Z')) or
    not exists(select from mr_reminders.due('2027-01-12 00:00Z')) then raise exception 'combined schedule';end if;
 update mr_reminders.device set last_local='2027-01-28' where owner_id=u;
 if exists(select from mr_reminders.due('2027-01-29 00:15Z')) then raise exception 'resend';end if;
 set local role authenticated;
 perform public.mr_device_reminder('save',a,'America/Chicago',1,18);
 reset role;
 if exists(select from mr_reminders.due('2027-02-01 00:00Z')) then raise exception 'bill notifications not off';end if;
end $$;
rollback;
