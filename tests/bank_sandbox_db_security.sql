-- Isolated disposable database only, after academy fixtures and bank schema.
\set ON_ERROR_STOP on
-- Create synthetic bank connections; do not use real tokens or IDs.
insert into bank_sandbox_private.allowed_owners values
 ('00000000-0000-4000-8000-000000000001',true),
 ('00000000-0000-4000-8000-000000000002',true);
-- Academy fixture earlier tests reset A's session after revocation and left a
-- fictional processing closure, which this new independent test clears.
delete from public.money_reboot_deletion_requests;
insert into bank_sandbox_private.connections(connection_id,owner_id,item_id,sealed) values
 ('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','fictional-item-a','{"version":1,"iv":"AAAAAAAAAAAAAAAA","ciphertext":"AAAAAAAAAAAAAAAAAAAAAAAAAAAA"}'),
 ('40000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','fictional-item-b','{"version":1,"iv":"BBBBBBBBBBBBBBBB","ciphertext":"BBBBBBBBBBBBBBBBBBBBBBBBBBBB"}');
do $$ begin
 if has_schema_privilege('authenticated','bank_sandbox_private','USAGE')
 or has_function_privilege('anon','public.money_reboot_bank_sandbox_read(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.money_reboot_bank_sandbox_commit(uuid,uuid,uuid,bigint,text,text,jsonb)','EXECUTE')
 or has_function_privilege('service_role','public.money_reboot_bank_sandbox_read(uuid,uuid,uuid)','EXECUTE')
 then raise exception 'Bank store exposed before activation'; end if;
 begin
 insert into bank_sandbox_private.connections(owner_id,item_id,sealed) values ('00000000-0000-4000-8000-000000000002','fictional-item-a','{"version":1,"iv":"AAAAAAAAAAAAAAAA","ciphertext":"AAAAAAAAAAAAAAAAAAAAAAAAAAAA"}');
 raise exception 'Duplicate provider item accepted'; exception when unique_violation then null; end;
end $$;
-- Test-only grants, as the actual service boundary would have. Browser roles
-- remain denied. service_role has BYPASSRLS in the fixture, as on Supabase.
grant usage on schema bank_sandbox_private to service_role;
grant select,update on bank_sandbox_private.connections to service_role;
grant select,insert,update,delete on bank_sandbox_private.transactions to service_role;
grant execute on all functions in schema bank_sandbox_private to service_role;
grant execute on function public.money_reboot_bank_sandbox_read(uuid,uuid,uuid),
public.money_reboot_bank_sandbox_commit(uuid,uuid,uuid,bigint,text,text,jsonb) to service_role;
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001'; sa uuid:='30000000-0000-4000-8000-000000000001';
 sb uuid:='30000000-0000-4000-8000-000000000002'; ca uuid:='40000000-0000-4000-8000-000000000001';
 cb uuid:='40000000-0000-4000-8000-000000000002'; r jsonb;
 rows jsonb:='[{"id":"tx1","accountId":"checking","pendingId":null,"date":"2026-12-15","label":"Sample shop","cents":1234,"currency":"USD","direction":"outflow","pending":false,"suggestedType":"Expense","suggestedCategory":"Shopping","reviewReason":null}]';
begin
 r:=public.money_reboot_bank_sandbox_read(a,sa,ca);
 if r->>'revision'<>'1' or r->>'cursor'<>'' or r->'transactions'<>'[]'::jsonb then raise exception 'Initial read wrong'; end if;
 if public.money_reboot_bank_sandbox_read(a,sa,cb) is not null then raise exception 'Wrong owner read'; end if;
 if public.money_reboot_bank_sandbox_commit(a,sa,cb,1,'','cursor-1',rows) then raise exception 'Wrong owner write'; end if;
 begin perform public.money_reboot_bank_sandbox_read(a,sb,ca); raise exception 'Wrong session accepted'; exception when insufficient_privilege then null; end;
 if not public.money_reboot_bank_sandbox_commit(a,sa,ca,1,'','cursor-1',rows) then raise exception 'Initial commit failed'; end if;
 if public.money_reboot_bank_sandbox_commit(a,sa,ca,1,'','cursor-2','[]') then raise exception 'Stale revision accepted'; end if;
 if public.money_reboot_bank_sandbox_commit(a,sa,ca,2,'wrong','cursor-2','[]') then raise exception 'Stale cursor accepted'; end if;
 begin
 perform public.money_reboot_bank_sandbox_commit(a,sa,ca,2,'cursor-1','bad',jsonb_build_array(rows->0,rows->0));
 raise exception 'Duplicate row accepted'; exception when check_violation then null; end;
 begin
 perform public.money_reboot_bank_sandbox_commit(a,sa,ca,2,'cursor-1','bad',jsonb_build_array((rows->0)||'{"access_token":"never"}'::jsonb));
 raise exception 'Unexpected raw fields accepted'; exception when check_violation then null; end;
 r:=public.money_reboot_bank_sandbox_read(a,sa,ca);
 if r->>'revision'<>'2' or r->>'cursor'<>'cursor-1' or r->'transactions'<>rows then raise exception 'Rejected batch modified data'; end if;
 if not public.money_reboot_bank_sandbox_commit(a,sa,ca,2,'cursor-1','cursor-2','[]') then raise exception 'Removal commit failed'; end if;
 r:=public.money_reboot_bank_sandbox_read(a,sa,ca);
 if r->>'revision'<>'3' or r->>'cursor'<>'cursor-2' or r->'transactions'<>'[]'::jsonb then raise exception 'Removal not atomic'; end if;
end $$;
reset role;
insert into public.money_reboot_deletion_requests values ('00000000-0000-4000-8000-000000000001','pending');
set role service_role;
do $$ begin
 begin perform public.money_reboot_bank_sandbox_commit('00000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',3,'cursor-2','bad','[]'); raise exception 'Closure allowed commit'; exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from public.money_reboot_deletion_requests;
update bank_sandbox_private.connections set state='disconnecting' where connection_id='40000000-0000-4000-8000-000000000001';
set role service_role;
do $$ begin
 if public.money_reboot_bank_sandbox_commit('00000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',3,'cursor-2','bad','[]') then raise exception 'Disconnecting item accepted'; end if;
end $$;
reset role;
delete from auth.sessions where id='30000000-0000-4000-8000-000000000001';
set role service_role;
do $$ begin
 begin perform public.money_reboot_bank_sandbox_read('00000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001'); raise exception 'Revoked session accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Bank sandbox owner, session, CAS, lifecycle and payload checks passed' as result;
