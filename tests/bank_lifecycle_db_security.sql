-- Disposable transaction only. Verify lifecycle without touching a hosted DB.
begin;
\set ON_ERROR_STOP on
do $$begin
 if has_function_privilege('authenticated','public.money_reboot_bank_review_list(uuid,uuid,uuid,integer,bigint)','EXECUTE')
 or has_function_privilege('anon','public.money_reboot_bank_disconnect_finish(uuid,uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('service_role','public.money_reboot_bank_disconnect_begin(uuid,uuid,uuid,uuid)','EXECUTE')
 or has_table_privilege('authenticated','bank_sandbox_private.disconnect_receipts','SELECT') then raise exception 'Lifecycle exposed before activation';end if;
end$$;
insert into bank_sandbox_private.allowed_owners values ('00000000-0000-4000-8000-000000000001',true),('00000000-0000-4000-8000-000000000002',true);
insert into bank_sandbox_private.connections(connection_id,owner_id,item_id,sealed) values
 ('60000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','fixture-lifecycle-a','{"version":1,"iv":"AAAAAAAAAAAAAAAA","ciphertext":"AAAAAAAAAAAAAAAAAAAAAAAAAAAA"}'),
 ('60000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','fixture-lifecycle-b','{"version":1,"iv":"BBBBBBBBBBBBBBBB","ciphertext":"BBBBBBBBBBBBBBBBBBBBBBBBBBBB"}');
insert into bank_sandbox_private.link_intents(intent_id,owner_id,session_id,state) values
 ('60000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','connected'),
 ('60000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','connected');
-- Independent manual record fixture: lifecycle has no grants here and never
-- references manual records. Verify the row survives removal unchanged.
create table public.bank_lifecycle_manual_fixture(owner_id uuid primary key, financial_plan jsonb not null);
insert into public.bank_lifecycle_manual_fixture values('00000000-0000-4000-8000-000000000001','{"manualIncome":123456,"manualExpense":4567}');
revoke all on public.bank_lifecycle_manual_fixture from public,anon,authenticated,service_role;
grant usage on schema bank_sandbox_private to service_role;
grant select,insert,update,delete on bank_sandbox_private.connections,bank_sandbox_private.transactions,bank_sandbox_private.disconnect_receipts to service_role;
grant select,update on bank_sandbox_private.link_intents to service_role;
grant execute on all functions in schema bank_sandbox_private to service_role;
grant execute on function public.money_reboot_bank_sandbox_read(uuid,uuid,uuid),public.money_reboot_bank_sandbox_commit(uuid,uuid,uuid,bigint,text,text,jsonb),
public.money_reboot_bank_review_list(uuid,uuid,uuid,integer,bigint),public.money_reboot_bank_review_decide(uuid,uuid,uuid,uuid,uuid,text),
public.money_reboot_bank_disconnect_begin(uuid,uuid,uuid,uuid),public.money_reboot_bank_disconnect_finish(uuid,uuid,uuid,uuid),
public.money_reboot_bank_disconnect_review(uuid,uuid,uuid,uuid),public.money_reboot_bank_connection_status(uuid,uuid,uuid),
public.money_reboot_bank_connection_current(uuid,uuid),public.money_reboot_bank_sync_permit(uuid,uuid,uuid) to service_role;
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002';
 sa uuid:='30000000-0000-4000-8000-000000000001'; sb uuid:='30000000-0000-4000-8000-000000000002';
 ca uuid:='60000000-0000-4000-8000-000000000001'; cb uuid:='60000000-0000-4000-8000-000000000002';
 claim uuid:='70000000-0000-4000-8000-000000000001'; wrong uuid:='70000000-0000-4000-8000-000000000002';
 tx jsonb:='{"id":"provider-source-1","accountId":"private-account","pendingId":null,"date":"2026-12-15","label":"Test purchase","cents":1234,"currency":"USD","direction":"outflow","pending":false,"suggestedType":"Expense","suggestedCategory":"Shopping","reviewReason":null}';
 pending jsonb:='{"id":"provider-source-2","accountId":"private-account","pendingId":null,"date":"2026-12-16","label":"Pending purchase","cents":2222,"currency":"USD","direction":"outflow","pending":true,"suggestedType":null,"suggestedCategory":"Shopping","reviewReason":"pending"}';
 page jsonb; r jsonb; rid uuid; v uuid; prev bigint; newv uuid;
begin
 if public.money_reboot_bank_connection_current(a,sa)->>'connectionId'<>ca::text then raise exception 'Current connection missing';end if;
 if public.money_reboot_bank_connection_status(a,sa,cb) is not null then raise exception 'Cross owner connection status';end if;
 if not public.money_reboot_bank_sync_permit(a,sa,ca) or public.money_reboot_bank_sync_permit(a,sa,ca) then raise exception 'Sync throttle failed';end if;
 if not public.money_reboot_bank_sandbox_commit(a,sa,ca,1,'','cursor1',jsonb_build_array(tx,pending)) then raise exception 'initial sync failed';end if;
 page:=public.money_reboot_bank_review_list(a,sa,ca,0,null);
 if page->>'status'<>'ready' or jsonb_array_length(page->'rows')<>2 or page::text like '%provider-source%' or page::text like '%private-account%' then raise exception 'Review payload unsafe';end if;
 if public.money_reboot_bank_review_list(b,sb,ca,0,null) is not null then raise exception 'Cross owner review list';end if;
 begin perform public.money_reboot_bank_review_list(a,sb,ca,0,null);raise exception 'Wrong session accepted';exception when insufficient_privilege then null;end;
 select value into r from jsonb_array_elements(page->'rows') where value->>'label'='Pending purchase';
 if public.money_reboot_bank_review_decide(a,sa,ca,(r->>'reviewId')::uuid,(r->>'version')::uuid,'approved') then raise exception 'Pending approved';end if;
 select value into r from jsonb_array_elements(page->'rows') where value->>'label'='Test purchase';rid:=(r->>'reviewId')::uuid;v:=(r->>'version')::uuid;
 if public.money_reboot_bank_review_decide(b,sb,ca,rid,v,'approved') then raise exception 'Cross owner approval';end if;
 if not public.money_reboot_bank_review_decide(a,sa,ca,rid,v,'approved') or public.money_reboot_bank_review_decide(a,sa,ca,rid,v,'ignored') then raise exception 'Decision CAS failed';end if;
 if public.money_reboot_bank_review_list(a,sa,ca,0,2)->>'status'<>'stale' then raise exception 'Stale page not rejected';end if;
 if not public.money_reboot_bank_sandbox_commit(a,sa,ca,3,'cursor1','cursor2',jsonb_build_array(tx,pending)) then raise exception 'Unchanged sync failed';end if;
 page:=public.money_reboot_bank_review_list(a,sa,ca,0,null);
 select value into r from jsonb_array_elements(page->'rows') where value->>'reviewId'=rid::text;
 if r->>'decision'<>'approved' then raise exception 'Unchanged row lost approval';end if;newv:=(r->>'version')::uuid;
 if not public.money_reboot_bank_sandbox_commit(a,sa,ca,4,'cursor2','cursor3',jsonb_build_array(tx||'{"cents":9999}'::jsonb)) then raise exception 'Correction sync failed';end if;
 page:=public.money_reboot_bank_review_list(a,sa,ca,0,null);r:=page->'rows'->0;
 if jsonb_array_length(page->'rows')<>1 or r->>'reviewId'<>rid::text or r->>'decision'<>'unreviewed' or r->>'version'=newv::text or r->>'cents'<>'9999' then raise exception 'Correction/removal wrong';end if;
 if public.money_reboot_bank_review_decide(a,sa,ca,rid,newv,'approved') then raise exception 'Stale approval accepted';end if;
 if public.money_reboot_bank_disconnect_begin(b,sb,ca,wrong) is not null then raise exception 'Cross owner disconnect';end if;
 r:=public.money_reboot_bank_disconnect_begin(a,sa,ca,claim);
 if r->>'status'<>'claimed' or r->'sealed' is null then raise exception 'Claim failed';end if;
 if public.money_reboot_bank_disconnect_begin(a,sa,ca,wrong) <> '{"status":"disconnecting"}'::jsonb then raise exception 'Repeated remote claim';end if;
 if public.money_reboot_bank_sandbox_read(a,sa,ca) is not null or public.money_reboot_bank_review_list(a,sa,ca,0,null) is not null
 or public.money_reboot_bank_sync_permit(a,sa,ca) or public.money_reboot_bank_sandbox_commit(a,sa,ca,5,'cursor3','bad','[]') then raise exception 'Disconnect allowed sync/review';end if;
 if public.money_reboot_bank_disconnect_finish(a,sa,ca,wrong) then raise exception 'Wrong internal claim finalized';end if;
 if not public.money_reboot_bank_disconnect_review(a,sa,ca,claim) or public.money_reboot_bank_connection_status(a,sa,ca)<>'review' then raise exception 'Unknown revocation not held';end if;
 if not exists(select 1 from bank_sandbox_private.transactions where connection_id=ca) then raise exception 'Unknown revocation erased data';end if;
 if not public.money_reboot_bank_disconnect_finish(a,sa,ca,claim) or not public.money_reboot_bank_disconnect_finish(a,sa,ca,claim) then raise exception 'Confirmed cleanup/idempotence failed';end if;
 if public.money_reboot_bank_connection_current(a,sa) is not null or public.money_reboot_bank_connection_status(a,sa,ca)<>'disconnected' then raise exception 'Disconnected status invalid';end if;
 if exists(select 1 from bank_sandbox_private.transactions where connection_id=ca) or exists(select 1 from bank_sandbox_private.connections where connection_id=ca) then raise exception 'Private data retained after confirmed cleanup';end if;
 if not exists(select 1 from bank_sandbox_private.connections where connection_id=cb) then raise exception 'Other owner data deleted';end if;
 if (public.money_reboot_bank_disconnect_begin(b,sb,cb,wrong)->>'status')<>'claimed' then raise exception 'B claim failed';end if;
end$$;
reset role;
-- Closure/session revoked during confirmed provider call: internal claim
-- remains valid for cleanup, but authenticated browser must be denied.
delete from auth.sessions where id='30000000-0000-4000-8000-000000000002';
set local role service_role;
do $$begin
 if not public.money_reboot_bank_disconnect_finish('00000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','60000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000002') then raise exception 'Confirmed cleanup blocked after session revoked';end if;
end$$;
reset role;
do $$begin
 if (select financial_plan from public.bank_lifecycle_manual_fixture where owner_id='00000000-0000-4000-8000-000000000001')<>'{"manualIncome":123456,"manualExpense":4567}'::jsonb then raise exception 'Manual plan changed';end if;
end$$;
rollback;
select 'Bank lifecycle: review CAS, stale approval, sync throttle, isolation and confirmed cleanup passed' as result;
