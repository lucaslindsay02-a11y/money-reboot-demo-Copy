-- Run as database owner in the SQL editor. Synthetic records are rolled back.
begin;
set local role service_role;
do $$
declare
  k text:=gen_random_uuid()::text;
  example text:=k||'@example.invalid';
  p jsonb:=jsonb_build_object('key',k,'email',example,'recipient',k,'ip',k,'confirm',k,'remove',k||'x','source','facebook');
begin
  if public.mr_waitlist_step('check',p)<>'test' then raise exception 'probe'; end if;
  if public.mr_waitlist_step('verified',p)<>'ready' then raise exception 'verification'; end if;
  if public.mr_waitlist_step('reserve',p)<>'send' then raise exception 'request'; end if;
  if public.mr_waitlist_step('reserve',p)<>'duplicate' then raise exception 'duplicate'; end if;
  if exists(select 1 from public.mr_waitlist where email=example) then raise exception 'premature signup'; end if;
  if public.mr_waitlist_step('confirm',p)<>'confirmed' then raise exception 'confirm'; end if;
  if public.mr_waitlist_step('confirm',p)<>'expired' then raise exception 'replay'; end if;
  if not exists(select 1 from public.mr_waitlist where email=example and source='facebook') then raise exception 'attribution'; end if;
  if public.mr_waitlist_step('remove',p)<>'removed' then raise exception 'remove'; end if;
  if exists(select 1 from public.mr_waitlist where email=example) then raise exception 'retained subscriber'; end if;
end $$;
select 'Passed waitlist lifecycle' as result;
rollback;
