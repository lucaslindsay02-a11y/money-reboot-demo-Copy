-- Disposable fixture only; rollback test grants, rows, and session mutations.
begin;
\set ON_ERROR_STOP on
do $$ begin
 if has_function_privilege('anon','public.money_reboot_bank_link_reserve(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.money_reboot_bank_link_inspect(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.money_reboot_bank_link_finish(uuid,uuid,uuid,text,jsonb)','EXECUTE')
 or has_function_privilege('service_role','public.money_reboot_bank_link_claim(uuid,uuid,uuid)','EXECUTE')
 or has_table_privilege('authenticated','bank_sandbox_private.link_intents','SELECT') then raise exception 'Link state exposed before activation'; end if;
end $$;
insert into bank_sandbox_private.allowed_owners values
 ('00000000-0000-4000-8000-000000000001',true),('00000000-0000-4000-8000-000000000002',true);
grant usage on schema bank_sandbox_private to service_role;
grant execute on function bank_sandbox_private.assert_active(uuid,uuid),bank_sandbox_private.valid_envelope(jsonb) to service_role;
grant select,insert,update on bank_sandbox_private.link_intents to service_role;
grant select,insert on bank_sandbox_private.connections to service_role;
grant execute on function public.money_reboot_bank_link_reserve(uuid,uuid,uuid),public.money_reboot_bank_link_ready(uuid,uuid,uuid,jsonb,timestamptz),public.money_reboot_bank_link_inspect(uuid,uuid,uuid),public.money_reboot_bank_link_claim(uuid,uuid,uuid),public.money_reboot_bank_link_finish(uuid,uuid,uuid,text,jsonb),public.money_reboot_bank_link_review(uuid,uuid,uuid),public.money_reboot_bank_link_resume(uuid,uuid) to service_role;
set local role service_role;
do $$
declare
 a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002';
 sa uuid:='30000000-0000-4000-8000-000000000001'; sb uuid:='30000000-0000-4000-8000-000000000002';
 ia uuid:='50000000-0000-4000-8000-000000000001'; ib uuid:='50000000-0000-4000-8000-000000000002';
 other uuid:='50000000-0000-4000-8000-000000000003';
 token jsonb:='{"version":1,"iv":"AAAAAAAAAAAAAAAA","ciphertext":"AAAAAAAAAAAAAAAAAAAAAAAAAAAA"}'; r jsonb;
begin
 if not public.money_reboot_bank_link_reserve(a,sa,ia) then raise exception 'Reservation failed'; end if;
 if public.money_reboot_bank_link_reserve(a,sa,other) then raise exception 'Duplicate reservation'; end if;
 if public.money_reboot_bank_link_claim(a,sa,ia) then raise exception 'Unready intent claimed'; end if;
 if public.money_reboot_bank_link_resume(b,sb) is not null then raise exception 'Cross owner resume'; end if;
 if public.money_reboot_bank_link_resume(a,sa)->>'intentId'<>ia::text then raise exception 'Resume mismatch'; end if;
 if public.money_reboot_bank_link_inspect(b,sb,ia) is not null then raise exception 'Cross owner inspection'; end if;
 begin perform public.money_reboot_bank_link_inspect(a,sb,ia); raise exception 'Wrong session inspection'; exception when insufficient_privilege then null; end;
 begin perform public.money_reboot_bank_link_ready(a,sa,ia,token,null); raise exception 'Null expiry accepted'; exception when check_violation then null; end;
 if not public.money_reboot_bank_link_ready(a,sa,ia,token,now()+interval '5 minutes') then raise exception 'Ready failed'; end if;
 r:=public.money_reboot_bank_link_inspect(a,sa,ia);
 if r->>'state'<>'ready' or r->'sealed'<>token then raise exception 'Ready result wrong'; end if;
 if public.money_reboot_bank_link_inspect(a,sa,ia)->>'state'<>'throttled' then raise exception 'Poll rate limit failed'; end if;
 if public.money_reboot_bank_link_claim(b,sb,ia) then raise exception 'Cross owner claim'; end if;
 if not public.money_reboot_bank_link_claim(a,sa,ia) or public.money_reboot_bank_link_claim(a,sa,ia) then raise exception 'One-time exchange claim failed'; end if;
 if public.money_reboot_bank_link_finish(a,sa,ia,'fictional-item-a',token)<>'connected' then raise exception 'Activation failed'; end if;
 if public.money_reboot_bank_link_finish(a,sa,ia,'fictional-item-a',token)<>'conflict' then raise exception 'Replay finish accepted'; end if;
 if public.money_reboot_bank_link_review(a,sa,ia) then raise exception 'Connected intent regressed'; end if;
 if public.money_reboot_bank_link_inspect(a,sa,ia) <> '{"state":"connected"}'::jsonb then raise exception 'Connected inspection leaked'; end if;
 if public.money_reboot_bank_link_reserve(a,sa,other) then raise exception 'Second connection permitted'; end if;
 if not public.money_reboot_bank_link_reserve(b,sb,ib) or not public.money_reboot_bank_link_ready(b,sb,ib,token,now()+interval '5 minutes') or not public.money_reboot_bank_link_claim(b,sb,ib) then raise exception 'B claim failed'; end if;
end $$;
reset role;
insert into public.money_reboot_deletion_requests values('00000000-0000-4000-8000-000000000002','pending');
set local role service_role;
do $$
declare b uuid:='00000000-0000-4000-8000-000000000002'; sb uuid:='30000000-0000-4000-8000-000000000002'; ib uuid:='50000000-0000-4000-8000-000000000002';
 token jsonb:='{"version":1,"iv":"BBBBBBBBBBBBBBBB","ciphertext":"BBBBBBBBBBBBBBBBBBBBBBBBBBBB"}';
begin
 if public.money_reboot_bank_link_finish(b,sb,ib,'fictional-item-b',token)<>'review' then raise exception 'Closure result not quarantined'; end if;
 if exists(select 1 from bank_sandbox_private.connections where owner_id=b) then raise exception 'Closing account acquired connection'; end if;
 if not exists(select 1 from bank_sandbox_private.link_intents where owner_id=b and state='review' and review_access=token) then raise exception 'No encrypted recovery result'; end if;
 begin perform public.money_reboot_bank_link_inspect(b,sb,ib); raise exception 'Closure allowed inspect'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'Link intent owner, session, expiry, polling, one-time claim, quarantine and grants passed' as result;
