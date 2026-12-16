-- Run after the staged migration in disposable PostgreSQL.
begin;
set local role authenticated;
do $$
declare
 base jsonb := jsonb_build_object('sub','00000000-0000-4000-8000-000000000001','role','authenticated','session_id','10000000-0000-4000-8000-000000000001','exp',extract(epoch from now()+interval '5 minutes')::bigint);
 bad jsonb;
 n integer;
begin
 perform set_config('request.jwt.claims',base::text,true);
 if not public.money_reboot_has_current_session() then raise exception 'valid session rejected'; end if;
 if (select count(*) from public.money_reboot_documents)<>1 or (select count(*) from public.money_reboot_deletion_requests)<>1 then raise exception 'owner isolation broken'; end if;
 update public.money_reboot_documents set payload='{"test":true}';
 get diagnostics n=row_count;
 if n<>1 then raise exception 'authorized write failed'; end if;
 for bad in select value from jsonb_array_elements(jsonb_build_array(
  base-'session_id',base||'{"session_id":"invalid"}',base||'{"session_id":"10000000-0000-4000-8000-000000000002"}',
  base||'{"session_id":"10000000-0000-4000-8000-000000000003"}',base||'{"session_id":"10000000-0000-4000-8000-000000000099"}',
  base||'{"exp":1}',base||'{"exp":"invalid"}',base||'{"is_anonymous":true}',base||'{"role":"anon"}'
 )) loop
  perform set_config('request.jwt.claims',bad::text,true);
  if public.money_reboot_has_current_session() then raise exception 'invalid session accepted'; end if;
  if exists(select 1 from public.money_reboot_documents) or exists(select 1 from public.money_reboot_deletion_requests) or exists(select 1 from public.money_reboot_memberships) then raise exception 'invalid session read private row'; end if;
  update public.money_reboot_documents set payload='{"blocked":true}';
  get diagnostics n=row_count;
  if n<>0 then raise exception 'invalid session wrote private row'; end if;
  delete from public.money_reboot_deletion_requests;
  get diagnostics n=row_count;
  if n<>0 then raise exception 'invalid session canceled request'; end if;
 end loop;
 perform set_config('request.jwt.claims',base::text,true);
 if has_table_privilege('authenticated','auth.sessions','select') or has_table_privilege('authenticated','auth.users','select') then raise exception 'auth table exposed'; end if;
 if has_function_privilege('anon','public.money_reboot_has_current_session()','execute') then raise exception 'anon RPC access'; end if;
end $$;
reset role;
update auth.users set banned_until=now()+interval '1 hour' where id='00000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin if public.money_reboot_has_current_session() then raise exception 'banned account accepted'; end if; end $$;
reset role;
update auth.users set banned_until=null,email_confirmed_at=null where id='00000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin if public.money_reboot_has_current_session() then raise exception 'unconfirmed account accepted'; end if; end $$;
reset role;
update auth.users set email_confirmed_at=now() where id='00000000-0000-4000-8000-000000000001';
delete from auth.sessions where id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin if public.money_reboot_has_current_session() or exists(select 1 from public.money_reboot_documents) then raise exception 'revoked session accepted'; end if; end $$;
reset role;
rollback;
