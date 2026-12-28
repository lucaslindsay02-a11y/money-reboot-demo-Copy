-- Disposable database only. The entire schema and every fixture roll back.
begin;
do $$ begin
 if current_database()<>'money_reboot_trial_fixture' then raise exception 'Use isolated database'; end if;
end $$;
\ir ../docs/staging/founder-bank-access.sql
\ir ../docs/staging/founder-bank-pilot.sql
do $test$
declare
 u uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 sid2 uuid:=gen_random_uuid(); c record; cipher text:='v1.'||repeat('x',16)||'.'||repeat('y',42); receipt text; hold uuid; fixture record;
begin
 insert into auth.users(id,email_confirmed_at,is_anonymous) values(u,now(),false),(other,now(),false);
 insert into auth.sessions(id,user_id) values(sid,u),(sid2,other);
 insert into public.money_reboot_live_catalog(account_id,basic_product,basic_price,plus_product,plus_price,portal_id,
 endpoint_id,tax_code,registration_id,tax_reviewed,terms_reviewed,founding_product,founding_price,founding_ready)
 values('acct_a','prod_b','price_b','prod_p','price_p','bpc_c','we_h','txcd_10103000','taxreg_r',true,true,'prod_f','price_f',true);
 for fixture in select * from (values (u,sid,'a'),(other,sid2,'b')) x(who,session,suffix) loop
  set local role service_role;
  select * into c from public.money_reboot_live_reserve(fixture.who,'founding',null);
  update public.money_reboot_live_checkout set session_id='cs_live_'||fixture.suffix where user_id=fixture.who;
  reset role;
  if founder_bank_private.eligible(fixture.who,fixture.session) is not null then raise exception 'unpaid grant';end if;
  set local role service_role;
  perform public.money_reboot_live_sync(fixture.who,c.version,c.attempt,'cs_live_'||fixture.suffix,'cus_'||fixture.suffix,'sub_'||fixture.suffix,'evt_paid'||fixture.suffix,'active',now()+interval '30 days');
  reset role;
 end loop;
 set local role authenticated;
 begin
  perform founder_bank_private.reserve(u,sid,'v1');raise exception 'client could reserve';
 exception when insufficient_privilege then null;end;
 reset role;
 if founder_bank_private.reserve(u,sid,'v1') is not null then raise exception 'default open';end if;
 update founder_bank_private.policy set enabled=true,terms_version='v1',maximum_items=2;
 if founder_bank_private.reserve(u,sid2,'v1') is not null or founder_bank_private.reserve(u,sid,null) is not null or
    founder_bank_private.reserve(u,sid,'old') is not null then raise exception 'session or consent'; end if;
 hold:=founder_bank_private.reserve(u,sid,'v1');
 if hold is null or not founder_bank_private.current_hold(u,sid,hold) or
    founder_bank_private.current_hold(other,sid2,hold) or founder_bank_private.reserve(u,sid,'v1') is not null then raise exception 'bad reservation';end if;
 update founder_bank_private.policy set maximum_items=1;
 if founder_bank_private.reserve(other,sid2,'v1') is not null then raise exception 'exceeded cap'; end if;
 update public.money_reboot_memberships set founding_family=false where user_id=u;
 if founder_bank_private.current_hold(u,sid,hold) then raise exception 'regular plus'; end if;
 update public.money_reboot_memberships set founding_family=true,current_period_end=now()-interval '1 hour' where user_id=u;
 if founder_bank_private.current_hold(u,sid,hold) then raise exception 'expired'; end if;
 update public.money_reboot_memberships set current_period_end=now()+interval '1 hour' where user_id=u;
 insert into public.money_reboot_deletion_requests(user_id) values(u);
 if founder_bank_private.current_hold(u,sid,hold) then raise exception 'pending closure'; end if;
 delete from public.money_reboot_deletion_requests where user_id=u;
 if not founder_bank_private.current_hold(u,sid,hold) then raise exception 'recovery'; end if;
 delete from auth.sessions where id=sid;
 if founder_bank_private.current_hold(u,sid,hold) then raise exception 'revoked';end if;
 insert into auth.sessions(id,user_id) values(sid,u);
 -- The old holds are not yet live Items. Start the trial tests with a clean slate.
 delete from founder_bank_private.holds;
 update founder_bank_private.policy set maximum_items=2;
 insert into founder_bank_private.pilot values(u,now()+interval '1 hour');
 if founder_bank_private.transition('reserve',u,sid,null,'v1') is not null then raise exception 'unconfigured trial';end if;
 update founder_bank_private.policy set trial_limit=3;
 if founder_bank_private.transition('status',u,sid,null,'v1')->>'phase' is distinct from 'ready' or
    founder_bank_private.transition('status',other,sid2,null,'v1') is not null then raise exception 'pilot status';end if;
 if founder_bank_private.transition('reserve',other,sid2,null,'v1') is not null then raise exception 'non-pilot';end if;
 insert into founder_bank_private.pilot values(other,now()+interval '1 hour');
 if founder_bank_private.transition('reserve',u,sid,null,'expired') is not null then raise exception 'old consent';end if;
 hold:=(founder_bank_private.transition('reserve',u,sid,null,'v1')->>'intent')::uuid;
 if hold is null then raise exception 'trial reservation';end if;
 if founder_bank_private.transition('exchange',u,sid,hold) is not null then raise exception 'missing link';end if;
 update founder_bank_private.holds set accepted_at=now()-interval '11 minutes';
 if founder_bank_private.transition('link',u,sid,hold,cipher) is not null then raise exception 'stale intent';end if;
 hold:=(founder_bank_private.transition('reserve',u,sid,null,'v1')->>'intent')::uuid;
 if hold is null or founder_bank_private.transition('link',u,sid,hold,cipher) is null then raise exception 'new link';end if;
 if (select trial_used from founder_bank_private.policy)<>1 then raise exception 'unmetered URL';end if;
 if founder_bank_private.transition('cancel',u,sid,hold) is null then raise exception 'cancel link';end if;
 receipt:=hold::text;
 hold:=(founder_bank_private.transition('reserve',u,sid,null,'v1')->>'intent')::uuid;
 if founder_bank_private.transition('cancel',u,sid,receipt::uuid) is not null or
    founder_bank_private.transition('status',u,sid)->>'intent' is distinct from hold::text or
    founder_bank_private.transition('link',u,sid,hold,cipher) is null then raise exception 'replaced link';end if;
 if founder_bank_private.transition('poll',other,sid2,hold) is not null or
   founder_bank_private.transition('poll',u,sid2,hold) is not null then raise exception 'incorrect caller';end if;
 if founder_bank_private.transition('exchange',u,sid,hold) is null then raise exception 'claim';end if;
 if founder_bank_private.transition('exchange',u,sid,hold) is not null or
   founder_bank_private.transition('cancel',u,sid,hold) is not null or
   founder_bank_private.transition('reserve',u,sid,null,'v1') is not null then raise exception 'ambiguous exchange replay';end if;
 update founder_bank_private.holds set changed_at=now()-interval '3 minutes' where owner_id=u;
 if founder_bank_private.unconfirmed()<>1 then raise exception 'missing overdue alert';end if;
 if founder_bank_private.transition('store',u,sid,hold,cipher) is null then raise exception 'save credential';end if;
 if founder_bank_private.transition('read',u,sid,hold)->>'sealed' is distinct from cipher then raise exception 'owner review';end if;
 if founder_bank_private.transition('read',u,sid2,hold) is not null then raise exception 'another session';end if;
 update public.money_reboot_memberships set current_period_end=now()-interval '1 hour' where user_id=u;
 if founder_bank_private.transition('read',u,sid,hold) is not null or
   not exists(select from founder_bank_private.due() where person=u) then raise exception 'expired user still connected';end if;
 receipt:=founder_bank_private.transition('disconnect',u,sid,hold)->>'receipt';
 if receipt is null or founder_bank_private.transition('removed',u,sid,hold,'bad') is not null then raise exception 'invalid receipt';end if;
 if founder_bank_private.transition('removed',u,sid,hold,receipt) is null then raise exception 'confirmed disconnect';end if;
 if (select trial_used from founder_bank_private.policy)<>2 then raise exception 'refunded a trial slot';end if;
 hold:=(founder_bank_private.transition('reserve',other,sid2,null,'v1')->>'intent')::uuid;
 perform founder_bank_private.transition('link',other,sid2,hold,cipher);
 perform founder_bank_private.transition('exchange',other,sid2,hold);
 insert into public.money_reboot_deletion_requests(user_id) values(other);
 perform founder_bank_private.transition('store',other,sid2,hold,cipher);
 if founder_bank_private.transition('read',other,sid2,hold) is not null then raise exception 'closure';end if;
 receipt:=founder_bank_private.transition('expire',other,null,hold)->>'receipt';
 if receipt is null or founder_bank_private.transition('removed',other,null,hold,receipt) is null then raise exception 'cleanup';end if;
 delete from public.money_reboot_deletion_requests where user_id=other;
 if exists(select from founder_bank_private.holds) or founder_bank_private.transition('reserve',other,sid2,null,'v1') is not null then raise exception 'lifetime cap';end if;
 set local role service_role;
 begin
   perform * from founder_bank_private.due();raise exception 'service role leaked private queue';
 exception when insufficient_privilege then null;end;
 reset role;
end $test$;
rollback;
