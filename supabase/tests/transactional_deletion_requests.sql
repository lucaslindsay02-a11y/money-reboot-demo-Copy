-- Synthetic accounts only; no actual account deletion or billing calls.
BEGIN;
DO $t$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); n integer; denied boolean;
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
 PERFORM set_config('role','authenticated',true);
 PERFORM set_config('request.jwt.claims',claims->>a::text,true);
 INSERT INTO public.money_reboot_deletion_requests(user_id) VALUES(a);
 SELECT count(*) INTO n FROM public.money_reboot_deletion_requests WHERE user_id=a AND status='pending';
 IF n<>1 THEN RAISE EXCEPTION 'owner request failed'; END IF;
 denied:=false; BEGIN INSERT INTO public.money_reboot_deletion_requests(user_id) VALUES(a); EXCEPTION WHEN unique_violation THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'duplicate accepted'; END IF;
 denied:=false; BEGIN UPDATE public.money_reboot_deletion_requests SET status='processing' WHERE user_id=a; EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'customer can mutate operator status'; END IF;
 PERFORM set_config('request.jwt.claims',claims->>b::text,true);
 SELECT count(*) INTO n FROM public.money_reboot_deletion_requests WHERE user_id=a;
 IF n<>0 THEN RAISE EXCEPTION 'other account request exposed'; END IF;
 DELETE FROM public.money_reboot_deletion_requests WHERE user_id=a;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'other account cancellation'; END IF;
 denied:=false; BEGIN INSERT INTO public.money_reboot_deletion_requests(user_id) VALUES(a); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'forged request accepted'; END IF;
 INSERT INTO public.money_reboot_deletion_requests(user_id) VALUES(b);
 DELETE FROM public.money_reboot_deletion_requests WHERE user_id=b;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'owner cancellation failed'; END IF;
 PERFORM set_config('role','service_role',true);
 UPDATE public.money_reboot_deletion_requests SET status='processing' WHERE user_id=a AND status='pending';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'operator claim failed'; END IF;
 PERFORM set_config('role','authenticated',true);
 PERFORM set_config('request.jwt.claims',claims->>a::text,true);
 DELETE FROM public.money_reboot_deletion_requests WHERE user_id=a;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'processing cancellation allowed'; END IF;
 PERFORM set_config('role','anon',true);
 denied:=false; BEGIN PERFORM 1 FROM public.money_reboot_deletion_requests WHERE user_id=a; EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'anonymous access'; END IF;
END $t$;
ROLLBACK;
SELECT 'PASS: closure request owner scope, pending cancellation, processing lock, duplicate and anonymous denial; all writes rolled back' AS result;
