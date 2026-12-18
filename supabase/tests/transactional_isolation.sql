-- Synthetic two-account tenant-isolation regression for authorized beta/staging QA.
-- No existing user IDs or payloads are read, and no emails or Stripe calls occur.
-- All fixture writes roll back. Simulated database roles/JWT claims do NOT verify signed API sessions.
-- Run on an isolated staging project when available; never use real customer data.
BEGIN;
DO $test$
DECLARE
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); n integer; rev bigint; denied boolean;
 claims jsonb;
BEGIN
 -- Simulate verified account sessions with the JWT fields used by the current RLS policies.
 INSERT INTO auth.users(id,email_confirmed_at,is_anonymous)
  SELECT id,now(),false FROM unnest(ARRAY[a,b]) AS accounts(id);
 WITH sessions AS (
  INSERT INTO auth.sessions(id,user_id)
  SELECT gen_random_uuid(),id FROM unnest(ARRAY[a,b]) AS accounts(id)
  RETURNING id,user_id
 ) SELECT jsonb_object_agg(user_id,jsonb_build_object('sub',user_id,'session_id',id,
    'role','authenticated','exp',floor(extract(epoch FROM now()))+3600)) INTO claims FROM sessions;
 -- Give both accounts a valid workspace so cross-account tests exercise owner isolation.
 INSERT INTO money_reboot_private.workspace_testers(user_id,expires_at)
 VALUES (a,now()+interval '1 hour'),(b,now()+interval '1 hour');
 PERFORM set_config('role','authenticated',true);
 PERFORM set_config('request.jwt.claims',claims->>a::text,true);
 IF auth.uid() IS DISTINCT FROM a THEN RAISE EXCEPTION 'identity mismatch'; END IF;
 INSERT INTO public.money_reboot_documents(user_id) VALUES(a);
 SELECT revision INTO rev FROM public.money_reboot_documents WHERE user_id=a;
 IF rev IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'initial revision wrong'; END IF;
 denied:=false;
 BEGIN
  UPDATE public.money_reboot_documents SET payload='{}'::jsonb WHERE user_id=a;
 EXCEPTION WHEN check_violation THEN denied:=true;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'invalid payload accepted'; END IF;
 UPDATE public.money_reboot_documents SET payload=payload WHERE user_id=a AND revision=1;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'owner update failed'; END IF;
 UPDATE public.money_reboot_documents SET payload=payload WHERE user_id=a AND revision=1;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'stale write allowed'; END IF;
 SELECT revision INTO rev FROM public.money_reboot_documents WHERE user_id=a;
 IF rev IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'revision wrong'; END IF;
 PERFORM set_config('request.jwt.claims',claims->>b::text,true);
 SELECT count(*) INTO n FROM public.money_reboot_documents WHERE user_id=a;
 IF n<>0 THEN RAISE EXCEPTION 'cross-account read'; END IF;
 UPDATE public.money_reboot_documents SET payload=payload WHERE user_id=a;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'cross-account update'; END IF;
 DELETE FROM public.money_reboot_documents WHERE user_id=a;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'cross-account delete'; END IF;
 denied:=false;
 BEGIN
  INSERT INTO public.money_reboot_documents(user_id) VALUES(a);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'forged insert allowed'; END IF;
 INSERT INTO public.money_reboot_documents(user_id) VALUES(b);
 SELECT count(*) INTO n FROM public.money_reboot_documents WHERE user_id IN(a,b);
 IF n<>1 THEN RAISE EXCEPTION 'tenant isolation failed'; END IF;
 DELETE FROM public.money_reboot_documents WHERE user_id=b;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'owner delete failed'; END IF;
 PERFORM set_config('role','anon',true);
 denied:=false;
 BEGIN
  PERFORM 1 FROM public.money_reboot_documents WHERE user_id=a;
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'anon read allowed'; END IF;
END $test$;
ROLLBACK;
SELECT 'PASS: synthetic two-account CRUD, forged inserts, invalid payload, revision conflicts, anonymous denial; transaction rolled back' AS result;
