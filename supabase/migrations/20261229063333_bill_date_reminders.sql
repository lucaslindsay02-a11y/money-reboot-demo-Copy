-- New reminder choices are off until saved. Existing devices retain their settings.
-- weekday -2 disables routine check-ins. One device gets one generic wake-up
-- if multiple due dates and/or check-ins fall on the same local day.
alter table mr_reminders.device
  add column bill_lead smallint check(bill_lead in (0,1,3)),
  drop constraint device_weekday_check,
  add constraint device_weekday_check check(weekday between -2 and 6 and (weekday<>-2 or bill_lead is not null));

create or replace function mr_reminders.settings(op text, address text, tz text, dow int, hr int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lead_days smallint; person uuid:=auth.uid(); login uuid; pk text; d mr_reminders.device%rowtype;
begin
 if not money_reboot_private.has_current_session() then raise exception 'sign in required'; end if;
 login:=(auth.jwt()->>'session_id')::uuid;
 select public_key into pk from mr_reminders.control where one;
 if op='off' then
   delete from mr_reminders.device where owner_id=person and sid=login;
 elsif op='test' then
   perform 1 from mr_reminders.control where one for update;
   update mr_reminders.device set test_due=now(),last_test=now() where owner_id=person and sid=login
    and (last_test is null or last_test < now()-interval '10 minutes');
   if not found or mr_reminders.kick(true) is null then raise exception 'try later';end if;
 elsif op in ('save','save_due','save_one','save_three') then
   lead_days:=case op when 'save_due' then 0 when 'save_one' then 1 when 'save_three' then 3 end;
   if dow is null or (dow=-2 and lead_days is null) then raise exception 'schedule missing';end if;
   if pk is null or not exists(select from money_reboot_private.workspace_grant() where tier in ('trial','basic','plus','founding') and valid_until>now())
      or exists(select from public.money_reboot_deletion_requests where user_id=person)
      or length(tz)>64 or tz !~ '^(UTC|[A-Za-z_]+/[A-Za-z0-9_+/-]+)$'
      or not exists(select from pg_catalog.pg_timezone_names where name=tz)
      or hr not between 6 and 22 or dow not between -2 and 6 then raise exception 'unavailable';end if;
   perform pg_advisory_xact_lock(hashtextextended(person::text,19));
   delete from mr_reminders.device where owner_id=person and sid<>login and
     (endpoint=address or not exists(select from auth.sessions s where s.id=sid and s.user_id=person));
   if (select count(*) from mr_reminders.device where owner_id=person and sid<>login)>=5 then raise exception 'device limit';end if;
   insert into mr_reminders.device(owner_id,sid,endpoint,zone,weekday,at_hour,bill_lead)
    values(person,login,address,tz,dow,hr,lead_days)
    on conflict(sid) do update set endpoint=excluded.endpoint,zone=excluded.zone,
      weekday=excluded.weekday,at_hour=excluded.at_hour,bill_lead=excluded.bill_lead,changed=now(),failures=0,attempt=null,test_due=null
    where mr_reminders.device.owner_id=person;
 elsif op is distinct from 'status' then raise exception 'unavailable';end if;
 select * into d from mr_reminders.device where owner_id=person and sid=login;
 return jsonb_build_object('key',pk,'active',found,'day',d.weekday,'hour',d.at_hour,'zone',d.zone,'billLead',d.bill_lead);
exception when others then raise exception 'Check-in settings unavailable';
end $$;
revoke all on function mr_reminders.settings(text,text,text,int,int) from public,anon,authenticated,service_role;
grant execute on function mr_reminders.settings(text,text,text,int,int) to authenticated;

-- No copied dates, names or amounts. Check the latest cloud-saved calendar again
-- at dispatch time. Only a boolean exits the private scheduler helper.
create function mr_reminders.bill_due(person uuid, today date, lead_days int)
returns boolean language sql stable strict security invoker set search_path='' as $$
 select exists(
   select 1 from public.money_reboot_documents p
   cross join lateral jsonb_array_elements(p.payload->'bills') b
   cross join lateral (values(today),(today+lead_days)) targets(target)
   where p.user_id=person and lead_days in (0,1,3)
     and b->>'id' ~ '^[a-zA-Z0-9_-]{1,100}$'
     and (p.payload->'billPaid'->((b->>'id')||'@'||to_char(target,'YYYY-MM'))) is distinct from 'true'::jsonb
     and case
       when b->>'recurrence'='once' then b->>'date'=to_char(target,'YYYY-MM-DD')
       when b->>'recurrence'='monthly' and b->>'day' ~ '^([1-9]|[12][0-9]|3[01])$'
         then extract(day from target)=least((b->>'day')::int,
            extract(day from (date_trunc('month',target::timestamp)+interval '1 month - 1 day')))
       else false end
 )
$$;
revoke all on function mr_reminders.bill_due(uuid,date,int) from public,anon,authenticated,service_role;

create or replace function mr_reminders.due(instant timestamptz)
returns setof uuid language sql stable security invoker set search_path='' as $$
 select id from mr_reminders.device d cross join lateral (select instant at time zone d.zone as t) l
 where test_due>instant-interval '2 minutes' or (
   at_hour=extract(hour from t) and last_local is distinct from t::date
   and (last_sent is null or last_sent<instant-interval '20 hours')
   and (weekday=-1 or weekday=extract(dow from t)
        or case when bill_lead is not null then mr_reminders.bill_due(d.owner_id,t::date,bill_lead::int) else false end))
 order by test_due desc nulls last, changed limit 100
$$;
revoke all on function mr_reminders.due(timestamptz) from public,anon,authenticated,service_role;
