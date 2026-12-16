-- Run from privileged Supabase SQL console on the beta database only.
-- No financial payloads, account identifiers or writes are returned.
-- Simulated JWT subjects, not real signed sessions. A beta document must exist.
begin read only;
do $audit$
declare owner_id uuid;
        outsider uuid := gen_random_uuid();
        owned_count integer;
        other_count integer;
        expected_count integer;
begin
  select user_id into owner_id from public.money_reboot_documents limit 1;
  if owner_id is null then raise exception 'No beta document available for read-only isolation test'; end if;
  select count(*) into expected_count from public.money_reboot_documents where user_id=owner_id;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner_id,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  select count(*) into owned_count from public.money_reboot_documents;
  if owned_count<>expected_count then raise exception 'Owner visibility mismatch'; end if;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',outsider,'role','authenticated')::text,true);
  select count(*) into other_count from public.money_reboot_documents;
  if other_count<>0 then raise exception 'Cross-account read not isolated'; end if;
  if exists(select 1 from public.money_reboot_memberships) then raise exception 'Cross-account membership read not isolated'; end if;
  execute 'reset role';
  if has_table_privilege('anon','public.money_reboot_documents','SELECT') or
     has_table_privilege('anon','public.money_reboot_memberships','SELECT') or
     has_column_privilege('authenticated','public.money_reboot_documents','user_id','UPDATE') or
     has_table_privilege('authenticated','public.money_reboot_memberships','INSERT,UPDATE,DELETE') or
     has_table_privilege('authenticated','public.money_reboot_checkout_reservations','SELECT') or
     has_table_privilege('authenticated','public.money_reboot_stripe_events','SELECT') then
     raise exception 'Unexpected grants'; end if;
end
$audit$;
select 'PASS: owner visibility, outsider isolation, membership isolation, anonymous and billing grants' as result;
rollback;
