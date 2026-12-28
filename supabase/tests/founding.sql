-- Disposable database only. Every account and checkout is synthetic.
begin;
do $test$
declare
 u uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 c record; v uuid; s text:='cs_live_qa'; customer text:='cus_qaff'; sub text:='sub_qaff';
begin
 if current_database()<>'money_reboot_trial_fixture' then raise exception 'Use isolated database'; end if;
 insert into auth.users(id,email_confirmed_at,is_anonymous) values(u,now(),false),(other,now(),false);
 insert into auth.sessions(id,user_id) values(sid,u);
 insert into public.money_reboot_live_catalog(account_id,basic_product,basic_price,plus_product,plus_price,portal_id,
 endpoint_id,tax_code,registration_id,tax_reviewed,terms_reviewed,founding_product,founding_price)
 values('acct_a','prod_b','price_b','prod_p','price_p','bpc_c','we_h','txcd_10103000','taxreg_r',true,true,'prod_f','price_f');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated',
  'session_id',sid,'exp',floor(extract(epoch from now()))+3600)::text,true);
 set local role authenticated;
 begin
  perform * from public.money_reboot_founding_slots;raise exception 'client read slots';
 exception when insufficient_privilege then null;end;
 begin
  perform public.mr_release_founder(u,s);raise exception 'client released a hold';
 exception when insufficient_privilege then null;end;
 set local role service_role;
 begin
  perform public.money_reboot_live_reserve(u,'founding',null);raise exception 'disabled offer';
 exception when raise_exception then if sqlerrm<>'Offer unavailable' then raise;end if;end;
 reset role;
 update public.money_reboot_live_catalog set founding_ready=true;
 insert into public.money_reboot_founding_slots(slot,attempt,claimed_at)
  select n,gen_random_uuid(),now() from generate_series(1,99) n;
 set local role service_role;
 select * into c from public.money_reboot_live_reserve(u,'founding',null);
 if (select count(*) from public.money_reboot_founding_slots)<>100 then raise exception 'missing hold';end if;
 update public.money_reboot_live_checkout set session_id=s where user_id=u;
 begin
  perform public.money_reboot_live_reserve(other,'founding',null);raise exception '101st family';
 exception when raise_exception then if sqlerrm<>'All founding places taken or reserved' then raise;end if;end;
 if public.mr_release_founder(c.attempt,'cs_live_bad') or not public.mr_release_founder(c.attempt,s) or
    public.mr_release_founder(c.attempt,s) then raise exception 'expiry mismatch';end if;
 select * into c from public.money_reboot_live_reserve(u,'founding',c.version);
 s:='cs_live_second';
 update public.money_reboot_live_checkout set session_id=s where user_id=u;
 set local role authenticated;
 if public.money_reboot_workspace_access(false) is not null then raise exception 'unpaid access';end if;
 set local role service_role;
 perform public.money_reboot_live_sync(u,c.version,c.attempt,s,customer,sub,'evt_ffpaid','active',now()+interval '30 days');
 if public.mr_release_founder(c.attempt,s) then raise exception 'released paid place';end if;
 set local role authenticated;
 if public.money_reboot_workspace_access(false)->>'tier' is distinct from 'founding' then raise exception 'missing family access';end if;
 set local role service_role;
 select version into v from public.money_reboot_live_checkout where user_id=u;
 perform public.money_reboot_live_sync(u,v,c.attempt,s,customer,sub,'evt_ffend','canceled',null);
 select version into v from public.money_reboot_live_checkout where user_id=u;
 begin
  perform public.money_reboot_live_reserve(u,'founding',v);raise exception 'allowed repeat';
 exception when raise_exception then if sqlerrm<>'Offer unavailable' then raise;end if;end;
 if (select count(claimed_at) from public.money_reboot_founding_slots)<>100 then raise exception 'lost paid claim';end if;
 set local role authenticated;
 if public.money_reboot_workspace_access(false) is not null then raise exception 'canceled access';end if;
 set local role service_role;
 perform public.money_reboot_live_reserve(u,'basic',v);
 if exists(select 1 from public.money_reboot_memberships where user_id=u and founding_family) then raise exception 'stale grant';end if;
end $test$;
rollback;
