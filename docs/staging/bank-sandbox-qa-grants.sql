-- STAGING ONLY, do not run automatically or against a project with live banking.
-- Run only after the three staged schema contracts are reviewed and installed,
-- before enabling the exact fictional QA owner; never grant to anon/authenticated.
begin;
grant usage on schema bank_sandbox_private to service_role;
grant select,insert,update,delete on bank_sandbox_private.connections,bank_sandbox_private.transactions to service_role;
grant select,insert,update on bank_sandbox_private.link_intents to service_role;
grant select,insert on bank_sandbox_private.disconnect_receipts to service_role;
grant execute on function bank_sandbox_private.assert_active(uuid,uuid),bank_sandbox_private.valid_rows(jsonb),bank_sandbox_private.valid_envelope(jsonb) to service_role;
grant execute on function public.money_reboot_bank_link_reserve(uuid,uuid,uuid),
 public.money_reboot_bank_link_ready(uuid,uuid,uuid,jsonb,timestamptz),
 public.money_reboot_bank_link_inspect(uuid,uuid,uuid),
 public.money_reboot_bank_link_claim(uuid,uuid,uuid),
 public.money_reboot_bank_link_finish(uuid,uuid,uuid,text,jsonb),
 public.money_reboot_bank_link_review(uuid,uuid,uuid),
 public.money_reboot_bank_link_resume(uuid,uuid),
 public.money_reboot_bank_sandbox_read(uuid,uuid,uuid),
 public.money_reboot_bank_sandbox_commit(uuid,uuid,uuid,bigint,text,text,jsonb),
 public.money_reboot_bank_connection_current(uuid,uuid),
 public.money_reboot_bank_connection_status(uuid,uuid,uuid),
 public.money_reboot_bank_sync_permit(uuid,uuid,uuid),
 public.money_reboot_bank_review_list(uuid,uuid,uuid,integer,bigint),
 public.money_reboot_bank_review_decide(uuid,uuid,uuid,uuid,uuid,text),
 public.money_reboot_bank_disconnect_begin(uuid,uuid,uuid,uuid),
 public.money_reboot_bank_disconnect_finish(uuid,uuid,uuid,uuid),
 public.money_reboot_bank_disconnect_review(uuid,uuid,uuid,uuid)
 to service_role;
-- Deliberately no allowed-owner insert. Explicit owner allowlist must be
-- verified against the dedicated fictional QA account, not a customer UUID.
commit;
