-- Used in one rolled back test only.
create function pg_temp.prepare_pilot(u uuid,sid uuid) returns void language plpgsql as $test$
declare c record;
begin
 if current_database()<>'money_reboot_trial_fixture' then raise exception 'Use isolated database'; end if;
 insert into auth.users(id,email_confirmed_at,is_anonymous) values(u,now(),false);
 insert into auth.sessions(id,user_id) values(sid,u);
 insert into public.money_reboot_live_catalog(account_id,basic_product,basic_price,plus_product,plus_price,portal_id,
 endpoint_id,tax_code,registration_id,tax_reviewed,terms_reviewed,founding_product,founding_price,founding_ready)
 values('acct_a','prod_b','price_b','prod_p','price_p','bpc_c','we_h','txcd_10103000','taxreg_r',true,true,'prod_f','price_f',true);
  set local role service_role;
  select * into c from public.money_reboot_live_reserve(u,'founding',null);
  update public.money_reboot_live_checkout set session_id='cs_live_a' where user_id=u;
  reset role;
  if founder_bank_private.eligible(u,sid) is not null then raise exception 'unpaid grant';end if;
  set local role service_role;
  perform public.money_reboot_live_sync(u,c.version,c.attempt,'cs_live_a','cus_a','sub_a','evt_paida','active',now()+interval '30 days');
  reset role;
 update founder_bank_private.policy set enabled=true,terms_version='v1',maximum_items=1,trial_limit=2;
 insert into founder_bank_private.pilot values(u,now()+interval '1 hour');
end $test$;
