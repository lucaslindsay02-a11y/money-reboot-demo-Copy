-- STAGING ONLY. Run only after the feature flag is off and provider cleanup
-- has been verified, or to lock an unresolved test for operator reconciliation.
-- Never erase encrypted provider state as part of shutdown.
begin;
-- The allowlist is dedicated exclusively to fictional Sandbox QA.
update bank_sandbox_private.allowed_owners set enabled=false where enabled;
revoke usage on schema bank_sandbox_private from service_role;
revoke select,insert,update,delete on bank_sandbox_private.connections,bank_sandbox_private.transactions from service_role;
revoke select,insert,update on bank_sandbox_private.link_intents from service_role;
revoke select,insert on bank_sandbox_private.disconnect_receipts from service_role;
revoke execute on function bank_sandbox_private.assert_active(uuid,uuid),bank_sandbox_private.valid_rows(jsonb),bank_sandbox_private.valid_envelope(jsonb) from service_role;
revoke execute on function public.money_reboot_bank_link_reserve(uuid,uuid,uuid),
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
 from service_role;
-- Deliberately preserve encrypted intent/connection state and receipts.
commit;
