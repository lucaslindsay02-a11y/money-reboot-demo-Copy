-- Retire legacy unbound webhook writes after the CAS function is deployed.
revoke execute on function public.money_reboot_apply_stripe_event(text,bigint,uuid,text,text,text,text,timestamptz) from public,anon,authenticated,service_role;
