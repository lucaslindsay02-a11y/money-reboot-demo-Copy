-- Transactional entitlement regression. Fictional accounts only; no Stripe calls.
BEGIN;
DO $test$
DECLARE
  a uuid:=gen_random_uuid();
  b uuid:=gen_random_uuid();
  c uuid:=gen_random_uuid();
  d uuid:=gen_random_uuid();
  e uuid:=gen_random_uuid();
  f uuid:=gen_random_uuid();
  g uuid:=gen_random_uuid();
  suffix text:=replace(gen_random_uuid()::text,'-','');
  n integer;
  denied boolean:=false;
  claims jsonb;
BEGIN
  -- Simulate verified account sessions with the JWT fields used by the current RLS policies.
  INSERT INTO auth.users(id,email_confirmed_at,is_anonymous)
   SELECT id,now(),false FROM unnest(ARRAY[a,b,c,d,e,f,g]) AS accounts(id);
  WITH sessions AS (
   INSERT INTO auth.sessions(id,user_id)
   SELECT gen_random_uuid(),id FROM unnest(ARRAY[a,b,c,d,e,f,g]) AS accounts(id)
   RETURNING id,user_id
  ) SELECT jsonb_object_agg(user_id,jsonb_build_object('sub',user_id,'session_id',id,
     'role','authenticated','exp',floor(extract(epoch FROM now()))+3600)) INTO claims FROM sessions;
  INSERT INTO public.money_reboot_memberships(user_id,plan,status,billing_mode,verified_at,current_period_end,stripe_customer_id,stripe_subscription_id)
  SELECT v.id,v.plan,v.status,v.mode,now(),v.expiry,'cus_QA'||suffix||v.i,'sub_QA'||suffix||v.i
  FROM (VALUES
    (a,'plus','active','test',now()+interval '1 day','1'),
    (b,'basic','active','live',now()+interval '1 day','2'),
    (c,'plus','active','live',now()+interval '1 day','3'),
    (d,'plus','active','live',now()-interval '1 day','4'),
    (e,'plus','canceled','live',now()+interval '1 day','5'),
    (f,'plus','past_due','live',now()+interval '1 day','6')
  ) v(id,plan,status,mode,expiry,i);
  PERFORM set_config('role','authenticated',true);
  PERFORM set_config('request.jwt.claims',claims->>a::text,true);
  IF auth.uid() IS DISTINCT FROM a THEN RAISE EXCEPTION 'Identity simulation failed'; END IF;
  IF public.money_reboot_has_active_plan('basic') IS DISTINCT FROM false OR public.money_reboot_has_active_plus() IS DISTINCT FROM false THEN RAISE EXCEPTION 'Sandbox granted live access'; END IF;
  SELECT count(*) INTO n FROM public.money_reboot_memberships WHERE user_id IN(a,b,c,d,e,f,g);
  IF n<>1 THEN RAISE EXCEPTION 'Cross-account read'; END IF;
  BEGIN
    UPDATE public.money_reboot_memberships SET billing_mode='live' WHERE user_id=a;
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Customer could update entitlement'; END IF;
  PERFORM set_config('request.jwt.claims',claims->>b::text,true);
  IF public.money_reboot_has_active_plan('basic') IS DISTINCT FROM true OR public.money_reboot_has_active_plus() IS DISTINCT FROM false THEN RAISE EXCEPTION 'Basic tier incorrect'; END IF;
  PERFORM set_config('request.jwt.claims',claims->>c::text,true);
  IF public.money_reboot_has_active_plan('basic') IS DISTINCT FROM true OR public.money_reboot_has_active_plus() IS DISTINCT FROM true OR public.money_reboot_has_active_plan('admin') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Plus tier incorrect'; END IF;
  FOREACH a IN ARRAY ARRAY[d,e,f,g] LOOP
    PERFORM set_config('request.jwt.claims',claims->>a::text,true);
    IF public.money_reboot_has_active_plan('basic') IS DISTINCT FROM false OR public.money_reboot_has_active_plus() IS DISTINCT FROM false THEN RAISE EXCEPTION 'Inactive or missing membership granted access'; END IF;
  END LOOP;
  PERFORM set_config('role','anon',true);
  denied:=false;
  BEGIN
    PERFORM public.money_reboot_has_active_plan('plus');
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Anonymous RPC allowed'; END IF;
END $test$;
ROLLBACK;
SELECT 'PASS: simulated entitlement matrix, isolation, tamper denial and anonymous denial; rolled back' AS result;
