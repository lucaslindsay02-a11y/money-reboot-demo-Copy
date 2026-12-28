-- No service key in cron commands, database settings or the HTTP queue.
-- The ticket is single-use, valid for 90 seconds and can only start a due check.
create function mr_bank_private.kick(probe boolean default false) returns bigint
language plpgsql security invoker set search_path='' as $$
declare v text; c mr_bank_private.control%rowtype; job bigint;
begin
 select * into strict c from mr_bank_private.control where singleton for update;
 if c.worker_due>now() then return null; end if;
 if not probe and not (coalesce(c.enabled and c.available_until>now() and not c.used,false)
    or exists(select from mr_bank_private.session)) then return null;end if;
 v:=encode(extensions.gen_random_bytes(32),'hex');
 update mr_bank_private.control set worker_hash=sha256(convert_to(v,'UTF8')),worker_due=now()+interval '90 seconds' where singleton;
 select net.http_post(
    url:='https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-owner-bank/cleanup',
    headers:='{"Content-Type":"application/json"}'::jsonb,
    body:=jsonb_build_object('ticket',v), timeout_milliseconds:=30000
 ) into job;
 return job;
end $$;
revoke all on function mr_bank_private.kick(boolean) from public,anon,authenticated,service_role;
-- Disposable test databases supply test doubles instead of real outbound jobs.
do $$
begin
 if current_database()='money_reboot_trial_fixture' then return;end if;
 create extension if not exists pg_cron;
 create extension if not exists pg_net with schema extensions;
 if not exists(select from vault.secrets where name='mr_owner_bank_v1') then
   perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'mr_owner_bank_v1','Money Reboot independent bank pilot token encryption');
 end if;
 perform cron.schedule('mr_owner_bank_remove','*/5 * * * *','select mr_bank_private.kick()');
end $$;
