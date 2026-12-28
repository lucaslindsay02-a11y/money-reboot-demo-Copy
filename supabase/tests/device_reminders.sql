-- Run only on a disposable Money Reboot database. No network requests.
begin;
do $$begin if current_database()<>'money_reboot_trial_fixture' then raise exception 'isolated test only';end if;end$$;
create schema vault;
create view vault.decrypted_secrets as select 'fixture'::text decrypted_secret,'mr_checkin_vapid_v1'::text name;
update money_reboot_private.trial_clock set accepting=true,checkout_opened_at=null;
update mr_reminders.control set public_key='B'||repeat('q',86);
do $$
declare u uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); a text:='https://web.push.apple.com/'||repeat('X',80);
 d jsonb; testtime timestamptz:=now(); gate text:=repeat('9',64);
begin
 if has_function_privilege('anon','public.mr_device_reminder(text,text,text,int,int)','execute') or
    has_function_privilege('authenticated','public.mr_reminder_worker(text,jsonb)','execute') or
    has_table_privilege('authenticated','mr_reminders.device','SELECT') then raise exception 'bad permissions';end if;
 insert into auth.users(id,email,created_at,invited_at,email_confirmed_at,is_anonymous) values(u,'phone@example.invalid',now(),now(),now(),false);
 insert into auth.sessions(id,user_id) values(s,u);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',s,'role','authenticated','exp',floor(extract(epoch from now()))+3600)::text,true);
 set local role authenticated;
 if public.mr_device_reminder('status')->>'active' is distinct from 'false' then raise exception 'on by default'; end if;
 begin perform public.mr_device_reminder('save',a,'UTC',-1,8);raise exception 'inactive';
 exception when others then if sqlerrm<>'Check-in settings unavailable' then raise; end if;end;
 perform public.mr_start_trial('trial-2026-12-17');
 begin perform public.mr_device_reminder('save','https://evil.example/'||repeat('x',50),'UTC',-1,10);raise exception 'bad origin';
 exception when others then if sqlerrm<>'Check-in settings unavailable' then raise; end if;end;
 d:=public.mr_device_reminder('save',a,'America/Chicago',0,18);
 if d->>'active' is distinct from 'true' or d?'endpoint' then raise exception 'save';end if;
 reset role;
 if (select count(*) from mr_reminders.due('2026-12-28 00:00Z'))<>1 or
    (select count(*) from mr_reminders.due('2026-06-28 23:00Z'))<>1 or
    exists(select from mr_reminders.due('2026-12-27 23:00Z')) then raise exception 'zone or day';end if;
 update mr_reminders.device set zone=case when extract(hour from now() at time zone 'UTC') between 6 and 22 then 'UTC' else 'Asia/Tokyo' end;
 update mr_reminders.device set at_hour=extract(hour from now() at time zone zone),weekday=-1;
 update mr_reminders.control set deadline=now()+interval '1 minute',ticket_hash=sha256(convert_to(gate,'UTF8'));
 if public.mr_reminder_worker('take','{"ticket":"no"}') is not null then raise exception 'bad ticket';end if;
 d:=public.mr_reminder_worker('take',jsonb_build_object('ticket',gate));
 if d#>>'{jobs,0,endpoint}' is distinct from a or exists(select from mr_reminders.due(now())) or
    public.mr_reminder_worker('take',jsonb_build_object('ticket',gate)) is not null then raise exception 'claim';end if;
 perform public.mr_reminder_worker('result',jsonb_build_object('status','gone','attempt',d#>>'{jobs,0,attempt}'));
 if exists(select from mr_reminders.device) then raise exception 'expired subscription';end if;
 set local role authenticated;
 perform public.mr_device_reminder('save',a,'UTC',-1,16);
 perform public.mr_device_reminder('test');
 begin perform public.mr_device_reminder('test');raise exception 'no limit';
 exception when others then if sqlerrm<>'Check-in settings unavailable' then raise; end if;end;
 reset role;
 if not exists(select from mr_reminders.due(now())) then raise exception 'test not due'; end if;
 set local role authenticated;
 if public.mr_device_reminder('off')->>'active' is distinct from 'false' then raise exception 'opt-out'; end if;
 perform public.mr_device_reminder('save',a,'UTC',-1,16);
 reset role;
 delete from auth.sessions where id=s;
 perform mr_reminders.prune();
 if exists(select from mr_reminders.device) then raise exception 'logout';end if;
end $$;
rollback;
